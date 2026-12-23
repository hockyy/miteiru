"""Continue a local Marian checkpoint on reviewed mistakes. Never overwrite the input run."""
import argparse
import copy
import hashlib
import json
import math
import os
import random
import re
import shutil
import subprocess
import tempfile
import unicodedata
from pathlib import Path

import train as base
from profiles import PROFILES, SCRIPTS
from train import MarianMTModel, MarianTokenizer, torch
from weights import verify_metadata, write_metadata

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


def chinese_datasets(profile, tokenizer):
    """Use the correct target tokenizer and keep the seed's validation split out of replay."""
    excluded = {base.normalize(line.split("\t")[0]) for line in profile.regression() + profile.anchors()}
    inputs = [profile.notes, profile.sentence_map, *base.PROMPTS]
    rng = random.Random(base.SEED)
    if profile.lang == "yue":
        from yue.train import DIALOGUE, PROMPTS, examples
        valid, pool, dialogue, _ = examples(rng)
        pool += dialogue
        inputs += [*DIALOGUE, PROMPTS[0]]
    else:
        inputs.append(SCRIPTS / "zh-CN/anchors.tsv")
        seen = excluded | {base.normalize(s) for p in base.PROMPTS for s in p.read_text("utf-8").splitlines()}
        pool = []
        for line in profile.notes.read_text("utf-8").splitlines():
            for example in json.loads(line)["examples"]:
                en, target = example["meaning"].strip(), example["sentence"].strip()
                key = base.normalize(en)
                if key and key not in seen and 2 <= len(en.split()) <= 25 and not re.search("[ぁ-ヿ㐀-鿿𠀀-𯿿]", en):
                    seen.add(key)
                    pool.append((en, target))
        rng.shuffle(pool)
        valid, pool = pool[:384], pool[384:]

    def usable(en, target):
        src = tokenizer.spm_source.encode(en, out_type=str)
        tgt = tokenizer.spm_target.encode(target, out_type=str)
        return (base.normalize(en) not in excluded and 1 <= len(src) <= 40 and 1 <= len(tgt) <= 40
                and all(piece in tokenizer.encoder for piece in src + tgt)
                and tokenizer.spm_target.decode(tgt) == unicodedata.normalize("NFKC", target))

    general, dev, replay = [[row for row in group if usable(*row)]
                            for group in (valid[:320], valid[320:], pool)]
    if not general or not dev or not replay:
        raise ValueError("Empty validation or replay data")
    return general, dev, replay, inputs


def chinese_notice(profile, output):
    seed = profile.seed / "model"
    notice = (seed / "NOTICE.txt").read_text("utf-8")
    if profile.lang == "yue":
        if "Tatoeba.tsv" in notice or (seed / "Tatoeba.tsv").exists():
            shutil.copyfile(seed / "Tatoeba.tsv", output / "Tatoeba.tsv")
    else:
        notice = notice.replace("This baseline uses the original vocabulary and has no additional fine-tuning.",
                                "This adaptation retains the original vocabulary.")
    notice += f"""
Miteiru contributors adapted this model through additional training on
reviewed English to {profile.name} corrections, with guidance from the
seed checkpoint. AI-assisted study examples and dialogue by Miteiru
contributors are included in main/dictionary/notes/{profile.notes.name}
and scripts/nmt/{profile.lang}/. The additions and adapted weights use CC BY-SA 4.0.
https://creativecommons.org/licenses/by-sa/4.0/
"""
    (output / "NOTICE.txt").write_text(notice, encoding="utf-8")


def export(model, tokenizer, directory, profile, continual=False):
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
    if profile.tag:
        base.TransformersConverter(str(directory / "checkpoint"), copy_files=["source.spm", "target.spm"]).convert(
            str(output), quantization="int8")
        chinese_notice(profile, output)
        return
    base.convert(directory / "checkpoint", output)
    notice = base.NOTICE + """
Miteiru contributors continued training on reviewed corrections and original
AI-assisted dialogue from scripts/nmt/repair/ (corrections.tsv, everyday.tsv,
intent.tsv, idioms.tsv and requests.tsv) and a sample of the previous
training set with guidance from the previous checkpoint. The decoder
suppresses unknown output pieces. The added examples and adapted weights
use CC BY-SA 4.0. The original vocabulary and tokenizer are unchanged.
"""
    if continual:
        notice += """
Additional adaptation by Miteiru contributors used original AI-assisted
English prompts and reviewed Japanese corrections, with replay of older
examples and guidance from the previous checkpoint. These additional
examples and adapted weights are also available under CC BY-SA 4.0.
"""
    (output / "NOTICE.txt").write_text(notice, encoding="utf-8")


def tokenize_batch(rows, profile, tokenizer):
    en, target = zip(*rows)
    source = [f"{profile.tag} {s}" for s in en] if profile.tag else list(en)
    batch = tokenizer(source, text_target=list(target), padding=True, return_tensors="pt")
    if profile.tag and (not batch.input_ids[:, 0].eq(tokenizer.encoder[profile.tag]).all()
                        or batch.labels.eq(tokenizer.unk_token_id).any()):
        raise ValueError(f"Invalid {profile.name} tag or unrepresentable target")
    batch.labels[batch.labels == tokenizer.pad_token_id] = -100
    return batch


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--lang", choices=PROFILES, default="ja")
    parser.add_argument("--checkpoint", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--epochs", type=int, default=6)
    parser.add_argument("--lr", type=float, default=1.6e-5)
    parser.add_argument("--round-data", type=Path, help="Verified fixes and previous corrections from continual.py")
    parser.add_argument("--teacher", type=Path, help="Stable reference for the original training distribution")
    parser.add_argument("--modal", action="store_true", help="Explicitly opt into a single remote GPU run")
    args = parser.parse_args()
    profile = PROFILES[args.lang]
    if args.modal and (not args.round_data or not args.teacher or args.epochs != 4):
        parser.error("Use continual.py train <round> --modal for one reviewed four-epoch run.")
    if profile.tag and (not args.round_data or not args.teacher):
        parser.error("For Chinese targets, use a reviewed round from continual.py.")
    if args.epochs < 1 or not 0 < args.lr < 1 or args.out.exists():
        parser.error("Use a new output folder, positive epochs and a learning rate in (0,1).")
    if args.round_data:
        state = json.loads((args.round_data / "state.json").read_text("utf-8"))
        if state.get("lang", "ja") != profile.lang or state["stage"] != "review":
            parser.error("Expected a reviewed round for the selected language.")
        if profile.tag:
            verify_metadata(args.checkpoint, args.checkpoint.parent / "model", profile.lang)
            if args.teacher.resolve() != (profile.seed / "checkpoint").resolve():
                parser.error("Expected the frozen teacher for the selected language.")
    device = "cpu" if args.modal else ("cuda" if torch.cuda.is_available() else "cpu")
    tokenizer = MarianTokenizer.from_pretrained(args.checkpoint, local_files_only=True)
    if profile.tag:
        general, dev, pool, sources = chinese_datasets(profile, tokenizer)
    else:
        general, dev, focus, pool = datasets(tokenizer)
        sources = [*base.DIALOGUE, *base.PROMPTS, base.NOTES,
                   *(DATA / f"{name}.tsv" for name in [*SOURCES, "dev", *TESTS])]
    files = []
    if args.round_data:
        files = [args.round_data / f for f in ("fixes.tsv", "prior.tsv")]
        fixes, prior = [[tuple(line.split("\t")) for line in f.read_text("utf-8").splitlines()] for f in files]
        if not fixes or not prior:
            parser.error("A continual round needs corrections and a replay set.")
        exclude = args.round_data / "exclude.txt"
        files.append(exclude)
        held = set(exclude.read_text("utf-8").splitlines())

        def reserved(en):
            return base.normalize(unicodedata.normalize("NFKC", en).casefold()) in held

        if any(reserved(en) for en, _ in fixes + prior):
            parser.error("Held-out prompt in corrections")
        general = [(en, target) for en, target in general if not reserved(en)]
        dev = [(en, target) for en, target in dev if not reserved(en)]
        pool = [(en, target) for en, target in pool if not reserved(en)]
        # Rehearse earlier corrections while focusing on this batch's actual failures.
        focus = fixes * 8 + prior
        if not args.modal and device != "cuda":
            parser.error("No CUDA device available for this training round.")
    args.out.mkdir(parents=True)
    inputs = [args.checkpoint / "model.safetensors", *sources, *files]
    # Bound the logits and teacher tensors for the larger OPUS vocabulary.
    log = dict(lang=profile.lang, seed=SEED, batch=3 if profile.tag else 8, lr=args.lr, epochs=args.epochs,
               focus=len(focus), replay=len(focus), validation=len(general), dev=len(dev), losses=[],
               sha256={p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in inputs})
    if args.teacher:
        log["teacher_sha256"] = hashlib.sha256((args.teacher / "model.safetensors").read_bytes()).hexdigest()

    def save(epoch, model):
        folder = args.out / f"epoch-{epoch}"
        export(model, tokenizer, folder, profile, continual=bool(args.round_data))
        number = int(args.round_data.name.split("-")[-1]) if args.round_data else 0
        write_metadata(folder / "checkpoint", folder / "model", profile.lang, epoch=epoch,
                       round_number=number, parent=args.checkpoint)

    if args.modal:
        return cloud_fit(args, profile, tokenizer, general, dev, focus, pool, log, save)
    if device == "cuda":
        torch.cuda.set_per_process_memory_fraction(1450 * 1024**2 / torch.cuda.get_device_properties(0).total_memory)
    optimize(args, profile, tokenizer, general, dev, focus, pool, log, device, save)


def trainable_model(args, profile, tokenizer, device):
    model = MarianMTModel.from_pretrained(args.checkpoint, local_files_only=True).to(device)
    if tokenizer.pad_token_id != model.config.vocab_size - 1:
        raise ValueError("Expected a Marian model with the final padding row")
    model.model.shared.requires_grad_(False)
    if profile.tag:
        for layer in model.model.encoder.layers[:4]:
            layer.requires_grad_(False)
    model.config.use_cache = False
    model.final_logits_bias[0, tokenizer.pad_token_id] = -1e4
    model.final_logits_bias[0, tokenizer.unk_token_id] = 0
    return model


def optimize(args, profile, tokenizer, general, dev, focus, pool, log, device, save):
    rng = random.Random(SEED)
    torch.manual_seed(SEED)
    torch.set_float32_matmul_precision("high")
    model = trainable_model(args, profile, tokenizer, device)
    # Using a fixed teacher across rounds limits accumulated drift on ordinary examples.
    teacher = (MarianMTModel.from_pretrained(args.teacher, local_files_only=True).to(device)
               if args.teacher else copy.deepcopy(model)).eval().requires_grad_(False)
    teacher.config.use_cache = False
    teacher.final_logits_bias.copy_(model.final_logits_bias)
    params = [p for p in model.parameters() if p.requires_grad]
    optimizer = torch.optim.AdamW(params, lr=args.lr, fused=device == "cuda", weight_decay=0.01)
    batch_size = log["batch"]

    def batches(rows):
        for i in range(0, len(rows), batch_size):
            yield tokenize_batch(rows[i:i + batch_size], profile, tokenizer).to(device)

    @torch.inference_mode()
    def evaluate(rows, network=model):
        network.eval()
        total, count = 0., 0
        for batch in batches(rows):
            n = int((batch.labels != -100).sum())
            total += float(network(**batch).loss) * n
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
    if profile.tag:
        log["seed_loss"] = dict(general=evaluate(general, teacher), dev=evaluate(dev, teacher))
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
            save(epoch, model)


def cloud_fit(args, profile, tokenizer, general, dev, focus, pool, log, save):
    """Keep the round directory and tests local. Only the optimizer inputs go to Modal."""
    from safetensors.torch import load_file

    payload = json.dumps(dict(general=general, dev=dev, focus=focus, pool=pool, log=log),
                         ensure_ascii=False, separators=(",", ":")).encode()
    # Reuse a completed job if local conversion or testing was interrupted.
    key = hashlib.sha256(payload)
    for module in ("repair", "modal_repair", "profiles", "train", "weights"):
        key.update((SCRIPTS / f"{module}.py").read_bytes())
    cache = args.round_data / "modal" / key.hexdigest()
    if not (cache / "training.json").is_file():
        modal = shutil.which("modal")
        if not modal:
            raise RuntimeError("Install the Modal CLI and authenticate before requesting --modal")
        cache.parent.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=cache.parent) as tmp:
            request = Path(tmp) / "request.json"
            request.write_bytes(payload)
            result = Path(tmp) / "result"
            subprocess.run([modal, "run", str(SCRIPTS / "modal_repair.py"), "--request", str(request),
                            "--checkpoint", str(args.checkpoint), "--teacher", str(args.teacher),
                            "--output", str(result)], check=True, env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"})
            result.rename(cache)
    report = json.loads((cache / "training.json").read_text("utf-8"))
    if (report.get("provider") != "modal" or report["lang"] != profile.lang
            or any(report.get(k) != v for k, v in log.items() if k != "losses")
            or [row["epoch"] for row in report["losses"]] != list(range(5))):
        raise ValueError("Remote training report does not match the reviewed round")
    scores = report["losses"] + ([report["seed_loss"]] if profile.tag else [])
    if not all(math.isfinite(row[k]) and 0 <= row[k] < 10 for row in scores for k in ("general", "dev")):
        raise ValueError("Invalid remote validation losses")
    model = trainable_model(args, profile, tokenizer, "cpu")
    params = {name: p for name, p in model.named_parameters() if p.requires_grad}
    for epoch in (2, 4):
        file = cache / f"epoch-{epoch}.safetensors"
        if hashlib.sha256(file.read_bytes()).hexdigest() != report["updates"][str(epoch)]:
            raise ValueError("Remote update hash mismatch")
        updates = load_file(file)
        if params.keys() != updates.keys():
            raise ValueError("Remote update has unexpected parameter names")
        with torch.no_grad():
            for name, param in params.items():
                value = updates[name]
                if value.shape != param.shape or value.dtype != param.dtype or not torch.isfinite(value).all():
                    raise ValueError(f"Invalid update for {name}")
                param.copy_(value)
        save(epoch, model)
    shutil.copyfile(cache / "training.json", args.out / "training.json")


if __name__ == "__main__":
    main()
