"""Adapt a pinned OPUS-MT model to conversational Hong Kong Cantonese for local evaluation."""
import argparse
import bz2
import hashlib
import json
import math
import os
import random
import re
import shutil
import sys
import unicodedata
from pathlib import Path

os.environ["USE_TF"] = "0"
import torch
from ctranslate2.converters import TransformersConverter
from huggingface_hub import snapshot_download
from sentencepiece import sentencepiece_model_pb2 as pb
from transformers import MarianMTModel, MarianTokenizer

HERE = Path(__file__).resolve().parent
sys.path.append(str(HERE.parent))
from weights import OPUS, write_metadata

ROOT = HERE.parents[2]
NOTES = ROOT / "main/dictionary/notes/yue.jsonl"
DIALOGUE = [HERE / "dialogue.tsv", HERE / "context.tsv"]
PROMPTS = [HERE / "test.en.txt", HERE.parent / "eval.en.txt", HERE.parent / "holdout.en.txt"]
BASE, REVISION = OPUS
TAG = ">>yue_Hant<<"
SEED = 433
NOTICE = f"""Miteiru experimental English to Hong Kong Cantonese translator
Adapted from Helsinki-NLP OPUS-MT English to Chinese, Apache License 2.0
https://huggingface.co/{BASE}/tree/{REVISION}
https://www.apache.org/licenses/LICENSE-2.0
Changes include an expanded target vocabulary and tokenizer, adaptation to
conversational Cantonese, and INT8 conversion. The source tokenizer is unchanged.
AI-assisted study examples and dialogue by Miteiru contributors, CC BY-SA 4.0
https://github.com/hockyy/miteiru/blob/265a8a9d30db483df3efb166e0db4e18e816f0de/main/dictionary/notes/yue.jsonl
Additional examples in scripts/nmt/yue/dialogue.tsv and scripts/nmt/yue/context.tsv
Miteiru additions and adaptations under CC BY-SA 4.0
https://creativecommons.org/licenses/by-sa/4.0/
Local experiment. Review licenses, notices and quality before distribution.
"""


def normalize(text):
    return re.sub("[^a-z0-9]+", "", text.lower())


def examples(rng):
    seen = {normalize(s) for p in PROMPTS for s in p.read_text(encoding="utf8").splitlines()}
    extra = []
    for path in DIALOGUE:
        for line in path.read_text(encoding="utf8").splitlines():
            en, yue = line.split("\t")
            if not normalize(en) or not yue.strip() or normalize(en) in seen:
                raise ValueError(f"Empty, duplicate or reserved prompt: {line}")
            seen.add(normalize(en))
            extra.append((en, yue))
    data = []
    for line in NOTES.read_text(encoding="utf8").splitlines():
        for row in json.loads(line)["examples"]:
            en, yue = row["meaning"].strip(), row["sentence"].strip()
            key = normalize(en)
            if not key or key in seen or re.search("[㐀-鿿𠀀-𯿿]", en):
                continue
            if 2 <= len(en.split()) <= 25 and 3 <= len(yue) <= 54:
                seen.add(key)
                data.append((en, yue))
    rng.shuffle(data)
    return data[:384], data[384:], extra, seen


def direct_pairs(folder, seen):
    """Use only directly linked Tatoeba sentences with credits on both sides."""
    def records(name):
        with bz2.open(folder / f"{name}.tsv.bz2", "rt", encoding="utf8") as stream:
            for line in stream:
                yield line.rstrip("\r\n").split("\t")

    links = list(records("yue-eng_links"))
    keep = {key for pair in links for key in pair}
    texts = {}
    for lang in ("yue", "eng"):
        for sid, code, text, user, *_ in records(lang + "_sentences_detailed"):
            if sid in keep and code == lang and user not in ("", "\\N"):
                cleaned = "".join(c for c in text if unicodedata.category(c) != "Cf")
                texts[sid] = (" ".join(cleaned.split()), user)
    pairs, credits = [], ["English ID\tEnglish contributor\tCantonese ID\tCantonese contributor"]
    for yid, eid in links:
        if yid not in texts or eid not in texts:
            continue
        en, author = texts[eid]
        yue, translator = texts[yid]
        key = normalize(en)
        if (not key or key in seen or not 3 <= len(en.split()) <= 18 or not 3 <= len(yue) <= 38
                or re.search("[㐀-鿿𠀀-𯿿]", en) or re.search("[们吗这说个过还让她他]", yue)
                or not re.search("[唔喺佢哋咗啲嚟緊返攞嘢冇講睇食咩啦囉呀嗰嘅畀係諗搵咁而呢]", yue)):
            continue
        seen.add(key)
        pairs.append((en, yue))
        credits.append("\t".join((eid, author, yid, translator)))
    return pairs, "\n".join(credits) + "\n"


def adapt(base, folder, rows):
    """Preserve all original token IDs except the special pad, which CT2 expects last."""
    folder.mkdir(parents=True)
    model = MarianMTModel.from_pretrained(base)
    vocab = json.loads((base / "vocab.json").read_text(encoding="utf8"))
    old_pad = vocab.pop("<pad>")
    assert old_pad == len(vocab) == model.config.pad_token_id and TAG in vocab
    target = pb.ModelProto.FromString((base / "target.spm").read_bytes())
    known = {p.piece for p in target.pieces}
    chars = {c for _, s in rows for c in unicodedata.normalize("NFKC", s) if not c.isspace()}
    added = []
    for c in sorted(chars):
        if c not in known:
            target.pieces.add(piece=c, score=-14.0, type=pb.ModelProto.SentencePiece.NORMAL)
    for c in sorted(chars | {p.piece for p in target.pieces if p.piece.startswith("▁")}):
        if c not in vocab:
            vocab[c] = len(vocab)
            added.append(c)
    target.trainer_spec.vocab_size = len(target.pieces)
    (folder / "target.spm").write_bytes(target.SerializeToString())
    for name in ["source.spm", "tokenizer_config.json"]:
        shutil.copyfile(base / name, folder / name)
    pad = len(vocab)
    vocab["<pad>"] = pad
    (folder / "vocab.json").write_text(json.dumps(vocab, ensure_ascii=False), encoding="utf8")
    tokenizer = MarianTokenizer.from_pretrained(folder)
    assert tokenizer.pad_token_id == pad
    # Start new characters near semantically related existing characters when possible.
    hints = dict(zip("撳噚枱嬲鑊餸晏喼唞嗌閂褸攰慳跣氹掟粵", "按昨桌怒鍋菜晚箱休叫關衣累省滑哄扔廣"))
    model.resize_token_embeddings(len(vocab), mean_resizing=False)
    for config in (model.config, model.generation_config):
        config.pad_token_id = config.decoder_start_token_id = pad
        config.bad_words_ids = [[pad]]
    model.model.encoder.padding_idx = model.model.decoder.padding_idx = pad
    shared = model.model.shared
    shared.padding_idx = pad
    assert shared.weight.data_ptr() == model.lm_head.weight.data_ptr()
    with torch.no_grad():
        for c in added:
            init = shared.weight[vocab.get(hints.get(c), vocab["嘢"])]
            shared.weight[vocab[c]].copy_(init + torch.randn_like(init) * 0.008)
            model.final_logits_bias[0, vocab[c]] = -2
        shared.weight[pad].zero_()
        model.final_logits_bias[0, pad] = -1e4
    model.config.use_cache = False
    # Keep the English encoder's first four layers fixed. Train the tied output embedding.
    for layer in model.model.encoder.layers[:4]:
        layer.requires_grad_(False)
    print(f"Added {len(added)} model tokens, {len(chars - known)} target pieces", flush=True)
    return model, tokenizer, added


def encode(tokenizer, rows):
    batch = tokenizer([TAG + " " + en for en, _ in rows], text_target=[s for _, s in rows])
    pairs = list(zip(batch.input_ids, batch.labels))
    for (en, yue), (src, tgt) in zip(rows, pairs):
        if src[0] != tokenizer.encoder[TAG] or tokenizer.unk_token_id in tgt:
            raise ValueError(f"Tokenization failed: {en} / {yue}")
        pieces = tokenizer.convert_ids_to_tokens(tgt[:-1])
        decoded = tokenizer.spm_target.decode(pieces)
        if decoded != unicodedata.normalize("NFKC", yue):
            raise ValueError(f"Target changed: {yue} / {decoded}")
    return pairs


def batches(rows, pad, device):
    # Keep the padded logits tensor bounded even for longer sentences.
    start = 0
    while start < len(rows):
        end = start + 1
        longest = len(rows[start][1])
        while end < min(start + 12, len(rows)):
            longest = max(longest, len(rows[end][1]))
            if (end - start + 1) * longest > 160:
                break
            end += 1
        src, tgt = zip(*rows[start:end])
        def tensor(seqs, fill):
            length = max(map(len, seqs))
            return torch.tensor([s + [fill] * (length - len(s)) for s in seqs], device=device)
        ids = tensor(src, pad)
        yield dict(input_ids=ids, attention_mask=ids.ne(pad), labels=tensor(tgt, -100)), sum(map(len, tgt))
        start = end


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--epochs", type=int, default=3)
    parser.add_argument("--lr", type=float, default=3e-5)
    parser.add_argument("--repeats", type=int, default=8)
    parser.add_argument("--tatoeba", type=Path, help="Folder containing the three compressed Tatoeba exports")
    args = parser.parse_args()
    if min(args.epochs, args.lr, args.repeats) <= 0 or args.out.exists():
        parser.error("Choose positive settings and a new output folder.")
    rng = random.Random(SEED)
    torch.manual_seed(SEED)
    torch.set_float32_matmul_precision("high")
    base = Path(snapshot_download(BASE, revision=REVISION, local_dir=ROOT / "dist/nmt/yue/base",
                                   token=False, allow_patterns=["*.json", "*.spm", "*.md", "pytorch_model.bin"]))
    valid, train, extra, seen = examples(rng)
    external, credits = direct_pairs(args.tatoeba, seen) if args.tatoeba else ([], "")
    sources = [NOTES, *DIALOGUE, *PROMPTS]
    if args.tatoeba:
        sources += [args.tatoeba / (name + ".tsv.bz2") for name in (
            "yue-eng_links", "eng_sentences_detailed", "yue_sentences_detailed")]
    model, tok, added = adapt(base, args.out / "tokenizer", train + extra + external + valid)
    valid = encode(tok, valid)
    train = encode(tok, train + external) + encode(tok, extra) * args.repeats
    print(f"Round-tripped all targets. Train {len(train)} / validation {len(valid)}", flush=True)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    if device == "cuda":
        torch.cuda.set_per_process_memory_fraction(1376 * 1024**2 / torch.cuda.get_device_properties(0).total_memory)
    model.to(device)
    # The tied table has 65k rows. Keep optimizer state only for Cantonese target
    # pieces in training, leaving unrelated source words and the pad row intact.
    shared = model.model.shared.weight
    ids = torch.tensor(sorted({i for _, target in train for i in target if i > 1}), device=device)
    target_rows = torch.nn.Parameter(shared.detach().index_select(0, ids))
    parameters = [p for p in model.parameters() if p.requires_grad and p is not shared]
    optimizer = torch.optim.AdamW([{"params": parameters}, {"params": [target_rows]}],
                                  lr=args.lr, weight_decay=0.01, fused=device == "cuda")

    @torch.inference_mode()
    def evaluate():
        model.eval()
        loss, tokens = 0., 0
        for batch, count in batches(valid, tok.pad_token_id, device):
            loss += model(**batch).loss.item() * count
            tokens += count
        return loss / tokens

    losses = [evaluate()]
    print(f"Initial validation loss {losses[0]:.4f}", flush=True)
    for epoch in range(args.epochs):
        rng.shuffle(train)
        model.train()
        count, step = 0, 0
        for inputs, n in batches(train, tok.pad_token_id, device):
            loss = model(**inputs).loss
            (loss * n).backward()
            grad = shared.grad.index_select(0, ids)
            shared.grad = None
            if target_rows.grad is None:
                target_rows.grad = grad
            else:
                target_rows.grad.add_(grad)
            count += len(inputs["input_ids"])
            step += n
            if step < 300 and count < len(train):
                continue
            for p in [*parameters, target_rows]:
                if p.grad is not None:
                    p.grad.div_(step)
            step = 0
            progress = epoch + count / len(train)
            optimizer.param_groups[0]["lr"] = args.lr * min(1., progress * 15) * (
                .65 + .35 * math.cos(math.pi * progress / args.epochs))
            optimizer.param_groups[1]["lr"] = optimizer.param_groups[0]["lr"] * 2
            torch.nn.utils.clip_grad_norm_([*parameters, target_rows], 1., error_if_nonfinite=True)
            optimizer.step()
            with torch.no_grad():
                shared.index_copy_(0, ids, target_rows)
            optimizer.zero_grad(set_to_none=True)
            if count % 2500 < 23:
                print(f"Epoch {epoch + 1} examples {count} loss {loss.item():.3f}", flush=True)
        losses.append(evaluate())
        print(f"Epoch {epoch + 1} validation loss {losses[-1]:.4f}", flush=True)
        if losses[-1] < min(losses[:-1]):
            model.save_pretrained(args.out / "best")
            tok.save_pretrained(args.out / "best")
    metrics = dict(seed=SEED, revision=REVISION, train=len(train), validation=len(valid),
                   dialogue=len(extra), repeats=args.repeats, lr=args.lr, validation_loss=losses,
                   best_epoch=losses.index(min(losses)), added=added,
                   peak_reserved_mib=torch.cuda.max_memory_reserved() / 1024**2 if device == "cuda" else 0,
                   tatoeba=len(external), sha256={p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sources})
    (args.out / "training.json").write_text(json.dumps(metrics, indent=2, ensure_ascii=False), encoding="utf8")
    if not metrics["best_epoch"]:
        raise SystemExit("No improvement, stopping before export.")
    out = args.out / "model"
    TransformersConverter(str(args.out / "best"), copy_files=["source.spm", "target.spm"]).convert(
        str(out), quantization="int8")
    notice = NOTICE
    if external:
        (out / "Tatoeba.tsv").write_text(credits, encoding="utf8")
        notice += """
Additional sentence pairs from Tatoeba contributors, CC BY 2.0 FR
https://tatoeba.org/en/downloads
https://creativecommons.org/licenses/by/2.0/fr/
Credits and sentence IDs for each selected pair are listed in Tatoeba.tsv.
See https://tatoeba.org/en/sentences/show/ID for the corresponding original.
Filtered direct links for everyday Cantonese, normalized spacing and trained English to Cantonese.
"""
    (out / "NOTICE.txt").write_text(notice, encoding="utf8")
    write_metadata(args.out / "best", out, "yue", epoch=metrics["best_epoch"])


if __name__ == "__main__":
    main()
