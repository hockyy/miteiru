"""Continue the casual FuguMT checkpoint on reviewed mistakes. Never overwrite the input run."""
import argparse
import copy
import hashlib
import json
import math
import random
from pathlib import Path

import train as base
from train import MarianMTModel, MarianTokenizer, torch

DATA = Path(__file__).with_name("repair")
SOURCES = ["corrections", "everyday", "intent", "idioms", "requests"]
TESTS = ["unseen", "paraphrases"]
SEED = 434


def read_pairs(name):
    for line in (DATA / f"{name}.tsv").read_text("utf-8").splitlines():
        en, ja = line.split("\t")
        if not base.normalize(en) or not ja.strip() or en != en.strip() or ja != ja.strip():
            raise ValueError(f"Malformed pair in {name}: {line}")
        yield en, ja


def datasets(tokenizer):
    # Reconstruct the original split before excluding anything. Filtering first
    # could move part of the previous validation set into the replay sample.
    valid, pool, _ = base.training_data(random.Random(base.SEED), repeats=1)
    seen = {base.normalize(en) for en, _ in valid + pool}
    seen.update(base.normalize(line) for p in base.PROMPTS for line in p.read_text("utf-8").splitlines())
    groups = {}
    for name in [*TESTS, "dev", *SOURCES]:
        pairs = list(read_pairs(name))
        for en, ja in pairs:
            key = base.normalize(en)
            if key in seen:
                raise ValueError(f"Duplicate or reserved prompt in {name}: {en}")
            seen.add(key)
            # Only inspect the English keys of the blind test here.
            if name not in TESTS and tokenizer.unk_token_id in tokenizer(text_target=ja).input_ids:
                raise ValueError(f"Unrepresentable target in {name}: {ja}")
        groups[name] = pairs
    focus = groups["corrections"] * 6
    for name in SOURCES[1:]:
        focus.extend(groups[name] * 2)
    # Do not reinforce broken words from the original data.
    replay = [(en, ja) for en, ja in pool if tokenizer.spm_target.unk_id() not in tokenizer.spm_target.encode(ja)]
    return valid, groups["dev"], focus, replay


def export(model, tokenizer, directory):
    # Unknown source pieces still have their usual embedding. Suppress only
    # decoder output of the unknown token, which SentencePiece renders as ⁇.
    with torch.no_grad():
        bias = model.final_logits_bias[0]
        old = bias[tokenizer.unk_token_id].clone()
        bias[tokenizer.unk_token_id] = -1e4
        model.save_pretrained(directory / "checkpoint")
        bias[tokenizer.unk_token_id] = old
    tokenizer.save_pretrained(directory / "checkpoint")
    output = directory / "model"
    base.convert(directory / "checkpoint", output)
    notice = base.NOTICE + """
Miteiru contributors continued training on reviewed corrections and original
AI-assisted dialogue from scripts/nmt/repair/ (corrections.tsv, everyday.tsv,
intent.tsv, idioms.tsv and requests.tsv) and a sample of the previous
training set with guidance from the previous checkpoint. The decoder
suppresses unknown output pieces. The added examples and adapted weights
use CC BY-SA 4.0. The original vocabulary and tokenizer are unchanged.
"""
    (output / "NOTICE.txt").write_text(notice, encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checkpoint", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--epochs", type=int, default=6)
    parser.add_argument("--lr", type=float, default=1.6e-5)
    args = parser.parse_args()
    if args.epochs < 1 or not 0 < args.lr < 1 or args.out.exists():
        parser.error("Use a new output folder, positive epochs and a learning rate in (0,1).")
    rng = random.Random(SEED)
    torch.manual_seed(SEED)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    if device == "cuda":
        torch.cuda.set_per_process_memory_fraction(1450 * 1024**2 / torch.cuda.get_device_properties(0).total_memory)
    torch.set_float32_matmul_precision("high")
    tokenizer = MarianTokenizer.from_pretrained(args.checkpoint, local_files_only=True)
    general, dev, focus, pool = datasets(tokenizer)
    model = MarianMTModel.from_pretrained(args.checkpoint, local_files_only=True).to(device)
    if tokenizer.pad_token_id != model.config.vocab_size - 1:
        raise ValueError("Expected FuguMT with the final padding row")
    model.model.shared.requires_grad_(False)
    model.config.use_cache = False
    model.final_logits_bias[0, tokenizer.pad_token_id] = -1e4
    model.final_logits_bias[0, tokenizer.unk_token_id] = 0
    teacher = copy.deepcopy(model).eval().requires_grad_(False)
    params = [p for p in model.parameters() if p.requires_grad]
    optimizer = torch.optim.AdamW(params, lr=args.lr, fused=device == "cuda", weight_decay=0.01)
    batch_size = 8
    args.out.mkdir(parents=True)
    inputs = [args.checkpoint / "model.safetensors", *base.DIALOGUE, *base.PROMPTS, base.NOTES,
              *(DATA / f"{name}.tsv" for name in [*SOURCES, "dev", *TESTS])]
    log = dict(seed=SEED, batch=batch_size, lr=args.lr, epochs=args.epochs, focus=len(focus),
               replay=len(focus), validation=len(general), dev=len(dev), losses=[],
               sha256={p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in inputs})

    def batches(rows):
        for i in range(0, len(rows), batch_size):
            en, ja = zip(*rows[i:i + batch_size])
            batch = tokenizer(list(en), text_target=list(ja), padding=True, return_tensors="pt")
            batch.labels[batch.labels == tokenizer.pad_token_id] = -100
            yield batch.to(device)

    @torch.inference_mode()
    def evaluate(rows):
        model.eval()
        total, count = 0., 0
        for batch in batches(rows):
            n = int((batch.labels != -100).sum())
            total += float(model(**batch).loss) * n
            count += n
        return total / count

    def record(epoch):
        result = dict(epoch=epoch, general=evaluate(general), dev=evaluate(dev))
        if not all(math.isfinite(x) and x < 10 for x in (result["general"], result["dev"])):
            raise RuntimeError(f"Unexpected validation losses: {result}")
        print(result, flush=True)
        log["losses"].append(result)
        log["peak_reserved_mib"] = torch.cuda.max_memory_reserved() / 1024**2 if device == "cuda" else 0
        (args.out / "training.json").write_text(json.dumps(log, indent=2) + "\n", "utf-8")

    print(device, "weighted repairs and replay per epoch:", len(focus), "each", flush=True)
    record(0)
    steps = args.epochs * math.ceil(len(focus) / batch_size)
    step = 0
    for epoch in range(1, args.epochs + 1):
        rng.shuffle(focus)
        replay = rng.sample(pool, len(focus))
        for batch, old in zip(batches(focus), batches(replay), strict=True):
            step += 1
            model.train()
            model(**batch).loss.backward()
            # Keep the old distribution on ordinary sentences. Disable dropout
            # for both sides of this comparison, and mask out target padding.
            model.eval()
            mask = old.labels != -100
            with torch.no_grad():
                soft = teacher(**old).logits[mask].softmax(dim=-1)
            result = model(**old)
            match = torch.nn.functional.cross_entropy(result.logits[mask], soft)
            (1.5 * match + 0.15 * result.loss).backward()
            del result, match, soft
            factor = min(1., step / 40) * (0.6 + 0.4 * math.cos(math.pi * step / steps))
            optimizer.param_groups[0]["lr"] = args.lr * factor
            torch.nn.utils.clip_grad_norm_(params, 1., error_if_nonfinite=True)
            optimizer.step()
            optimizer.zero_grad(set_to_none=True)
        record(epoch)
        if epoch % 2 == 0 or epoch == args.epochs:
            export(model, tokenizer, args.out / f"epoch-{epoch}")


if __name__ == "__main__":
    main()
