"""Adapt FuguMT to casual English-to-Japanese dialogue. See docs/OFFLINE_TRANSLATION.md."""
import argparse
import hashlib
import json
import math
import os
import random
import re
from pathlib import Path

os.environ["USE_TF"] = "0"
import torch
from ctranslate2.converters import TransformersConverter
from huggingface_hub import snapshot_download
from transformers import MarianMTModel, MarianTokenizer
from weights import FUGU, write_metadata

ROOT = Path(__file__).resolve().parents[2]
NOTES = ROOT / "main/dictionary/notes/ja.jsonl"
PROMPTS = [Path(__file__).with_name(name) for name in ("eval.en.txt", "holdout.en.txt")]
DIALOGUE = [Path(__file__).with_name(name) for name in ("context.tsv", "conversation.tsv")]
REVISION = FUGU[1]
SEED = 433
NOTICE = f"""Miteiru casual English to Japanese translation model

Miteiru contributors adapted FuguMT by Satoshi Takahashi (staka).
The original model and tokenizer files are available under CC BY-SA 4.0.
https://huggingface.co/staka/fugumt-en-ja/tree/{REVISION}
Upstream project and corpus credits
https://github.com/s-taka/fugumt

Miteiru contributors filtered English and Japanese example pairs from their
AI-assisted study notes and added original AI-assisted dialogue. These
training materials are available under CC BY-SA 4.0.
https://github.com/hockyy/miteiru/blob/0ac57fa62f13e4c88167f3a5038565cd3655fd8f/main/dictionary/notes/ja.jsonl
Additional dialogue in the Miteiru source tree
scripts/nmt/context.tsv and scripts/nmt/conversation.tsv

Miteiru contributors fine-tuned the encoder and decoder for casual speech
and converted the model to CTranslate2 int8. The SentencePiece tokenizer
files are unchanged.

This adapted model is licensed under Creative Commons Attribution-ShareAlike
4.0 International (CC BY-SA 4.0). Credit the creators, link to the license,
indicate changes and share adaptations under the same or a compatible license.
https://creativecommons.org/licenses/by-sa/4.0/

The translation software and its dependencies have separate terms in licenses/.
"""


def normalize(text):
    return re.sub(r"[^a-z0-9]+", "", text.lower())


def pairs(seen):
    formal_or_abrasive = re.compile("です|ます|ました|ません|でしょう|ください|下さい|ござい|おります|申し上げ|お願いしま|お前|てめえ|貴様|だぜ|だぞ")
    for line in NOTES.read_text(encoding="utf-8").splitlines():
        for example in json.loads(line)["examples"]:
            en, ja = example["meaning"].strip(), example["sentence"].strip()
            key = normalize(en)
            if not key or key in seen or re.search("[ぁ-ヿ一-鿿]", en) or formal_or_abrasive.search(ja):
                continue
            if 3 <= len(en.split()) <= 25 and 3 <= len(ja) <= 75:
                seen.add(key)
                yield en, ja


def training_data(rng, repeats):
    seen = {normalize(s) for path in PROMPTS for s in path.read_text(encoding="utf-8").splitlines()}
    extra = []
    for path in DIALOGUE:
        for line in path.read_text(encoding="utf-8").splitlines():
            en, ja = line.split("\t")
            key = normalize(en)
            if not key or not ja.strip() or key in seen:
                raise ValueError(f"Duplicate, empty or held-out example: {line}")
            seen.add(key)
            extra.append((en, ja))
    data = list(pairs(seen))
    rng.shuffle(data)
    # Only the training side gets the extra dialogue. Keep validation unweighted.
    return data[:256], data[256:] + extra * repeats, len(extra)


def convert(folder, output):
    converter = TransformersConverter(str(folder), copy_files=["source.spm", "target.spm"])
    converter.convert(str(output), quantization="int8")
    (output / "NOTICE.txt").write_text(NOTICE, encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ROOT / "dist/nmt")
    parser.add_argument("--epochs", type=int, default=2)
    parser.add_argument("--batch", type=int, default=12)
    parser.add_argument("--lr", type=float, default=1.6e-5)
    parser.add_argument("--repeats", type=int, default=8, help="Weight of the short original dialogue supplement")
    args = parser.parse_args()
    if args.epochs < 1 or args.batch < 1 or args.lr <= 0 or args.repeats < 1:
        parser.error("Use positive epochs, batch size, repeats and learning rate.")
    if (args.out / "casual-int8").exists():
        parser.error("Use a new output folder to keep the previous model.")
    args.out.mkdir(parents=True, exist_ok=True)
    torch.manual_seed(SEED)
    rng = random.Random(SEED)
    valid, train, extra = training_data(rng, args.repeats)
    source = snapshot_download(FUGU[0], revision=REVISION, token=False,
                               local_dir=ROOT / "dist/nmt/fugumt-en-ja")
    # Training is separate from translation, which always runs on the CPU.
    if torch.cuda.is_available():
        torch.cuda.set_per_process_memory_fraction(1200 * 1024**2 / torch.cuda.get_device_properties(0).total_memory)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    tokenizer = MarianTokenizer.from_pretrained(source)
    model = MarianMTModel.from_pretrained(source).to(device)
    model.model.shared.requires_grad_(False)
    model.config.use_cache = False
    # FuguMT's real logits can all be negative. Transformers adds a zero-weight pad row as
    # the initial decoder input. Suppress it as an output, just as the Marian exporter does.
    assert tokenizer.pad_token_id == model.config.vocab_size - 1
    model.final_logits_bias[0, tokenizer.pad_token_id] = -1e4
    torch.set_float32_matmul_precision("high")
    optimizer = torch.optim.AdamW((p for p in model.parameters() if p.requires_grad), lr=args.lr,
                                  fused=device == "cuda", weight_decay=0.01)
    print(f"Using {device} with {len(train)} training pairs and {len(valid)} validation pairs", flush=True)

    def batches(rows):
        for i in range(0, len(rows), args.batch):
            en, ja = zip(*rows[i:i + args.batch])
            batch = tokenizer(list(en), text_target=list(ja), padding=True, return_tensors="pt")
            batch.labels[batch.labels == tokenizer.pad_token_id] = -100
            yield batch.to(device)

    @torch.inference_mode()
    def evaluate():
        model.eval()
        total, count = 0., 0
        for batch in batches(valid):
            n = int((batch.labels != -100).sum())
            total += float(model(**batch).loss) * n
            count += n
        return total / count

    losses = [evaluate()]
    print("Initial validation loss", losses[0], flush=True)
    if not math.isfinite(losses[0]) or losses[0] >= 10:
        raise RuntimeError("Unexpected baseline cross-entropy. Check vocabulary and padding.")
    total_steps = math.ceil(len(train) / (args.batch * 2)) * args.epochs
    step = 0
    for epoch in range(args.epochs):
        rng.shuffle(train)
        model.train()
        for i, batch in enumerate(batches(train)):
            loss = model(**batch).loss
            (loss / 2).backward()
            if i % 2 == 0 and (i + 1) * args.batch < len(train):
                continue
            step += 1
            factor = min(1., step / 60) * (0.55 + 0.45 * math.cos(math.pi * step / total_steps))
            optimizer.param_groups[0]["lr"] = args.lr * factor
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1., error_if_nonfinite=True)
            optimizer.step()
            optimizer.zero_grad(set_to_none=True)
            if step % 100 == 1:
                print(f"Step {step}/{total_steps} loss {loss.item():.3f}", flush=True)
        losses.append(evaluate())
        print(f"Epoch {epoch+1} validation loss {losses[-1]:.4f}", flush=True)
        if losses[-1] < min(losses[:-1]):
            model.save_pretrained(args.out / "best")
            tokenizer.save_pretrained(args.out / "best")

    metrics = {"seed": SEED, "lr": args.lr, "batch": args.batch, "accumulation": 2,
               "train": len(train), "valid": len(valid), "validation_loss": losses,
               "best_epoch": losses.index(min(losses)), "revision": REVISION,
               "dialogue": extra, "repeats": args.repeats,
               "data_sha256": {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in [NOTES, *DIALOGUE, *PROMPTS]},
               "peak_reserved_mib": torch.cuda.max_memory_reserved() / 1024**2 if device == "cuda" else 0}
    (args.out / "training.json").write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    print(metrics, flush=True)
    if not metrics["best_epoch"]:
        raise SystemExit("Validation did not improve. No model exported.")
    convert(args.out / "best", args.out / "casual-int8")
    write_metadata(args.out / "best", args.out / "casual-int8", "ja", epoch=metrics["best_epoch"])
    if not (args.out / "base-int8").exists():
        TransformersConverter(source, copy_files=["source.spm", "target.spm"]).convert(
            str(args.out / "base-int8"), quantization="int8")


if __name__ == "__main__":
    main()
