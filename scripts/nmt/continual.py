"""Manually triggered, resumable translation improvement rounds. See CONTINUAL.md."""
import argparse
import bz2
from collections import Counter
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import random
import re
import shutil
import subprocess
import sys
import tempfile
import unicodedata

import compare
from profiles import PROFILES, ROOT, SCRIPTS

# Each CLI invocation selects one target. Japanese keeps its existing paths and history.
PROFILE = PROFILES["ja"]
DONE = {"accepted", "rejected", "skipped"}


def read(path):
    return json.loads(path.read_text("utf-8"))


def save(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", "utf-8")
    os.replace(tmp, path)


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def key(text):
    return re.sub("[^a-z0-9]", "", unicodedata.normalize("NFKC", text).casefold())


def lines(path):
    return path.read_text("utf-8-sig").splitlines()


def write_rows(path, rows):
    path.write_text("".join("\t".join(map(str, row)) + "\n" for row in rows), "utf-8")


@contextmanager
def exclusive():
    """Share one GPU lock across target languages. Interrupted runs release it."""
    PROFILE.home.mkdir(parents=True, exist_ok=True)
    with (PROFILE.nmt / "continuous/lock").open("a+b") as f:
        f.seek(0)
        if os.name == "nt":
            import msvcrt
            msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield


def history():
    rounds = [(p.parent, read(p)) for p in sorted(PROFILE.home.glob("round-*/state.json"))]
    if any(state.get("lang", "ja") != PROFILE.lang for _, state in rounds):
        raise ValueError("Round history belongs to another language")
    return rounds


def parent(rounds):
    return next((p / "candidate" for p, s in reversed(rounds) if s["stage"] == "accepted"), PROFILE.seed)


def verify_weights(root):
    # Earlier Japanese checkpoints predate the version file.
    if PROFILE.lang != "ja" or (root / "model/weights.json").exists():
        from weights import verify_metadata
        return verify_metadata(root / "checkpoint", root / "model", PROFILE.lang)


def verified_worker():
    expected = (read(SCRIPTS / "translation-pack.json")["workerSha256"] if PROFILE.lang == "ja"
                else (PROFILE.runtime / "worker.sha256").read_text("utf-8").strip())
    if digest(PROFILE.worker) != expected:
        raise ValueError("Use the pinned Windows worker")


def verify_parent(rounds):
    verify_weights(PROFILE.seed)
    if not rounds:
        return
    first = rounds[0][1]
    if (digest(PROFILE.seed / "checkpoint/model.safetensors") != first["parent_sha"]
            or digest(PROFILE.seed / "model/model.bin") != first["model_sha"]):
        raise ValueError("Seed model differs from the first round")
    for path, state in reversed(rounds):
        if state["stage"] == "accepted":
            version = verify_weights(path / "candidate")
            if "candidate_version" in state and (not version or version["version"] != state["candidate_version"]
                    or version["parentCheckpointSha256"] != state["parent_sha"]):
                raise ValueError("Accepted weight version or parent changed")
            if (digest(path / "candidate/checkpoint/model.safetensors") != state["checkpoint_sha"]
                    or digest(path / "candidate/model/model.bin") != state["candidate_sha"]):
                raise ValueError("Selected model differs from the accepted checkpoint")
            return


def credited_prompts():
    # Only IDs from the selected seed's credit file were used in training.
    model = PROFILE.seed / "model"
    credits = model / "Tatoeba.tsv"
    if not credits.exists() and "Tatoeba.tsv" not in (model / "NOTICE.txt").read_text("utf-8"):
        return
    ids = {line.split("\t")[0] for line in lines(credits)[1:]}
    source = PROFILE.nmt / "yue/tatoeba/eng_sentences_detailed.tsv.bz2"
    with bz2.open(source, "rt", encoding="utf-8") as stream:
        for line in stream:
            sid, _, sentence, *_ = line.split("\t")
            if sid in ids:
                ids.remove(sid)
                yield key(sentence)
                if not ids:
                    break
    if ids:
        raise ValueError("Cannot recover the Cantonese seed's English prompts from the Tatoeba export")


def reserved(rounds):
    # Block normalized copies of earlier test items even when a later run rephrases punctuation.
    data = compare.DATA if PROFILE.lang == "ja" else SCRIPTS / PROFILE.lang
    keys = {key(s) for folder in (SCRIPTS, data) for f in folder.glob("*.en.txt") for s in lines(f)}
    folders = (SCRIPTS, data) if PROFILE.lang == "ja" else (data,)
    for f in (path for folder in folders for path in folder.glob("*.tsv")):
        keys.update(key(s.split("\t")[0]) for s in lines(f))
    for f in (ROOT / "scripts/eval/sentence-map").glob("*.tsv"):
        keys.update(key(s.split("\t")[1]) for s in lines(f))
    for line in lines(PROFILE.notes):
        keys.update(key(e["meaning"]) for e in json.loads(line)["examples"])
    if PROFILE.lang == "yue":
        keys.update(credited_prompts())
    for _, state in rounds:
        keys.update(state["reserved"])
    return keys


def target_matches(target):
    if PROFILE.lang == "ja":
        return bool(re.search("[ぁ-ヿ一-鿿]", target))
    if not re.search("[㐀-鿿𠀀-𯿿]", target) or re.search("[ぁ-ヿ]", target):
        return False
    # Catch obvious script mix-ups. Shared Han characters still require review.
    wrong = "们吗这说个过还让听见车钱饭" if PROFILE.lang == "yue" else "們嗎這說個過還讓聽見車錢飯唔喺佢哋咗嘅冇"
    return not any(c in wrong for c in target)


def check_pairs(rows, seen, checkpoint):
    import sentencepiece as spm
    src, tgt = [spm.SentencePieceProcessor(model_file=str(checkpoint / f"{side}.spm"))
                for side in ("source", "target")]
    vocab = read(checkpoint / "vocab.json")
    if PROFILE.tag and PROFILE.tag not in vocab:
        raise ValueError(f"Missing translation tag {PROFILE.tag}")
    for en, target in rows:
        k = key(en)
        if not k or k in seen:
            raise ValueError(f"Duplicate or reserved English: {en}")
        if re.search("[ぁ-ヿ㐀-鿿𠀀-𯿿]", en) or not target_matches(target):
            raise ValueError(f"Expected English and {PROFILE.name}: {en}")
        for text, tok in ((en, src), (target, tgt)):
            pieces = tok.encode(text, out_type=str)
            if (text != text.strip() or len(text) > 240 or not 1 <= len(pieces) <= 40
                    or re.search(r"[\x00-\x1f<>⁇�]", text) or any(p not in vocab for p in pieces)
                    or (PROFILE.tag and tok is tgt and tok.decode(pieces) != unicodedata.normalize("NFKC", text))):
                raise ValueError(f"Check length, spacing or unknown tokens: {text}")
        seen.add(k)


def probe(rounds, inputs, fresh):
    base = parent(rounds)
    sample, test = [lines(file) for file in (inputs, fresh)]
    if not 24 <= len(sample) <= 120 or not 20 <= len(test) <= 60:
        raise ValueError("Supply 24–120 probes and 20–60 fresh tests")
    rows = [line.split("\t") for line in sample + test]
    check_pairs(rows, reserved(rounds), base / "checkpoint")
    outputs = compare.run(PROFILE.worker, base, {"probes": sample}, PROFILE)["probes"]
    path = PROFILE.home / f"round-{len(rounds)+1:06d}"
    with tempfile.TemporaryDirectory(dir=PROFILE.home) as tmp:
        work = Path(tmp)
        write_rows(work / "review.tsv", ((i, r["text"], r["output"], r["reference"])
                                         for i, r in enumerate(outputs, 1)))
        write_rows(work / "fresh.tsv", rows[len(sample):])
        state = dict(stage="review", lang=PROFILE.lang, worker_sha=digest(PROFILE.worker),
                     base=base.name if base == PROFILE.seed else base.parent.name,
                     parent_sha=digest(base / "checkpoint/model.safetensors"),
                     model_sha=digest(base / "model/model.bin"), reserved=[key(en) for en, _ in rows],
                     inputs={f: digest(work / f) for f in ("review.tsv", "fresh.tsv")})
        save(work / "state.json", state)
        work.rename(path)
    print("Review", path / "review.tsv")


def numbered(path, count):
    rows = [line.split("\t") for line in lines(path)]
    if [r[0] for r in rows] != [str(i) for i in range(1, count + 1)]:
        raise ValueError(f"Expected ordered IDs 1 through {count} in {path}")
    return [r[1:] for r in rows]


def corrections(path, verdicts):
    review = lines(path / "review.tsv")
    fixes = []
    for row, verdict in zip(review, numbered(verdicts, len(review)), strict=True):
        i, en, output, reference = row.split("\t")
        if verdict in (["ok"], ["skip"]):
            continue
        if verdict[:1] != ["fix"] or len(verdict) > 2:
            raise ValueError(f"Expected ok, skip or fix and optional corrected {PROFILE.name} on line {i}")
        target = verdict[1] if len(verdict) == 2 else reference
        if unicodedata.normalize("NFKC", output) == unicodedata.normalize("NFKC", target):
            raise ValueError(f"Unchanged answer marked wrong on line {i}")
        fixes.append((en, target))
    return fixes


def rehearse(rounds):
    # Revisit established fixes, emphasizing the original 18 regression checks.
    replay = PROFILE.anchors() * 4
    if PROFILE.lang == "ja":
        replay = lines(compare.DATA / "corrections.tsv") * 2 + replay
    previous = []
    pending = []
    for old, meta in rounds:
        if not meta.get("fixes"):
            continue
        file = old / "fixes.tsv"
        if digest(file) != meta["inputs"]["fixes.tsv"]:
            raise ValueError(f"Historical corrections changed: {file}")
        rows = lines(file)
        previous.extend(rows)
        # Carry over the reviewed training corrections from unsuccessful attempts.
        if meta["stage"] == "accepted":
            pending.clear()
        else:
            pending.extend(rows)
    rng = random.Random(len(rounds))
    replay += rng.sample(previous, min(len(previous), 160))
    replay += rng.sample(pending, min(len(pending), 80)) * 4
    return replay


def fit(path, state, base, rounds, verdicts, *, modal=False):
    fixes = corrections(path, verdicts)
    if not fixes:
        state.update(stage="skipped", fixes=0)
        save(path / "state.json", state)
        return
    check_pairs(fixes, reserved(rounds[:-1]), base / "checkpoint")
    if shutil.disk_usage(PROFILE.home).free < 3 * 1024**3:
        raise RuntimeError("Less than 3 GiB free for training")
    write_rows(path / "fixes.tsv", fixes)
    replay = rehearse(rounds[:-1])
    write_rows(path / "prior.tsv", (row.split("\t") for row in replay))
    # A future dictionary update could introduce an old benchmark sentence.
    held = {key(row.split("\t")[0]) for row in PROFILE.regression()}
    for old, meta in rounds:
        if digest(old / "fresh.tsv") != meta["inputs"]["fresh.tsv"]:
            raise ValueError(f"Archived fresh tests changed: {old}")
        held.update(key(s.split("\t")[0]) for s in lines(old / "fresh.tsv"))
    write_rows(path / "exclude.txt", ((k,) for k in sorted(held)))
    with tempfile.TemporaryDirectory(dir=path) as tmp:
        run = Path(tmp) / "training"
        subprocess.run([sys.executable, "-B", "-u", str(Path(__file__).with_name("repair.py")),
                        "--lang", PROFILE.lang,
                        "--checkpoint", str(base / "checkpoint"), "--round-data", str(path),
                        "--out", str(run), "--epochs", "4", "--lr", "0.000012",
                        "--teacher", str(PROFILE.seed / "checkpoint"), *(["--modal"] if modal else [])],
                       env={**os.environ, "HF_HUB_OFFLINE": "1"}, check=True, timeout=1800 if modal else 900)
        training = read(run / "training.json")
        save(path / "training.json", training)
        # Choose by fit on known corrections and validation only. Open the new tests later.
        choices = []
        for epoch in (2, 4):
            candidate = run / f"epoch-{epoch}"
            samples = compare.run(PROFILE.worker, candidate, {"fixes": lines(path / "fixes.tsv"),
                                  "anchors": PROFILE.anchors()}, PROFILE)
            loss = training["losses"][epoch]
            score = (compare.chrf(samples["fixes"]) + compare.chrf(samples["anchors"])
                     - 150 * loss["general"] - 50 * loss["dev"])
            choices.append((score, epoch))
        epoch = max(choices)[1]
        candidate = run / f"epoch-{epoch}"
        version = verify_weights(candidate)
        if not version or version["parentCheckpointSha256"] != state["parent_sha"]:
            raise ValueError("Exported candidate is missing its parent version")
        # A retry after interruption can only replace this unfinished round's output.
        if (path / "candidate").exists():
            (path / "candidate").rename(Path(tmp) / "abandoned")
        candidate.rename(path / "candidate")
        state.update(stage="test", fixes=len(fixes), epoch=epoch, candidate_version=version["version"],
                     candidate_sha=digest(path / "candidate/model/model.bin"),
                     checkpoint_sha=digest(path / "candidate/checkpoint/model.safetensors"))
        state["inputs"].update({name: digest(path / name) for name in
                                ("fixes.tsv", "prior.tsv", "training.json", "candidate/model/weights.json")})
        save(path / "state.json", state)


def validate(path, state, base):
    if "worker_sha" in state and state["worker_sha"] != digest(PROFILE.worker):
        raise ValueError("Worker changed during the round")
    for name, expected in state["inputs"].items():
        if digest(path / name) != expected:
            raise ValueError(f"Changed round input: {name}")
    if (digest(base / "checkpoint/model.safetensors") != state["parent_sha"]
            or digest(base / "model/model.bin") != state["model_sha"]):
        raise ValueError("The evaluated baseline changed")
    if state["stage"] in ("test", "judge"):
        verify_weights(path / "candidate")
        if (digest(path / "candidate/model/model.bin") != state["candidate_sha"]
                or digest(path / "candidate/checkpoint/model.safetensors") != state["checkpoint_sha"]):
            raise ValueError("The candidate changed")


def evaluate(path, state, base):
    groups = {"fresh": lines(path / "fresh.tsv"), "anchors": PROFILE.anchors(),
              "regression": PROFILE.regression(),
              "fixes": lines(path / "fixes.tsv")}
    a = compare.run(PROFILE.worker, base, groups, PROFILE)
    b = compare.run(PROFILE.worker, path / "candidate", groups, PROFILE)
    quality = {}
    changes = []
    rng = random.SystemRandom()
    for name in groups:
        quality[name] = {"count": len(a[name]), "before": compare.chrf(a[name]), "after": compare.chrf(b[name])}
        for x, y in zip(a[name], b[name], strict=True):
            if x["output"] != y["output"]:
                changes.append((name, x["text"], x["output"], y["output"], rng.choice("AB")))
    rng.shuffle(changes)
    write_rows(path / "blind.tsv", ((i, en, new, old) if side == "A" else (i, en, old, new)
                                    for i, (_, en, old, new, side) in enumerate(changes, 1)))
    save(path / "results.json", {"before": a, "after": b, "key": [[g, side] for g, *_, side in changes]})
    rows = [row for group in b.values() for row in group]
    state.update(stage="judge", quality=quality, changed=len(changes), max_ms=max(r["ms"] for r in rows),
                 broken=sum(any(c in r["output"] for c in ("⁇", "�", "<unk>")) for r in rows))
    state["inputs"].update({name: digest(path / name) for name in ("blind.tsv", "results.json")})
    save(path / "state.json", state)
    print(len(changes), "changed translations for blind review in", path / "blind.tsv")


def tally(results, votes):
    stats = {group: Counter(unchanged=len(rows)) for group, rows in results["before"].items()}
    for i, ((group, side), (winner, major)) in enumerate(zip(results["key"], votes, strict=True), 1):
        if (winner not in ("A", "B", "tie") or major not in ("A", "B", "none", "both")
                or (major in ("A", "B") and winner in (major, "tie"))):
            raise ValueError(f"Inconsistent preference and major error on line {i}")
        stats[group]["unchanged"] -= 1
        stats[group]["tie" if winner == "tie" else "wins" if winner == side else "losses"] += 1
        if major == "both":
            stats[group]["both_wrong"] += 1
        elif major != "none":
            stats[group]["new_errors" if major == side else "repaired"] += 1
    return stats


def gates(stats, state, losses, seed_loss=None):
    # chrF measures wording. The decision also needs semantic judgments on unseen inputs.
    reasons = []
    for group in ("fixes", "fresh", "regression", "anchors"):
        s = stats[group]
        if s["new_errors"] > s["repaired"]:
            reasons.append(f"{group}: more major errors")
        if group == "anchors" and s["new_errors"]:
            reasons.append("lost a previously repaired meaning")
        if group in ("fresh", "fixes") and s["wins"] <= s["losses"]:
            reasons.append(f"{group}: no net preference for candidate")
        if group == "regression" and s["wins"] < s["losses"]:
            reasons.append("regression: preferred the baseline")
    before, after = losses[0], losses[state["epoch"]]
    # Do not apply the Japanese model's absolute cross-entropy to unrelated vocabularies.
    general_cap, dev_cap = (1.60, 1.47) if PROFILE.lang == "ja" else (
        seed_loss["general"] + 0.08, seed_loss["dev"] + 0.12)
    if (after["general"] > min(general_cap, before["general"] + 0.04)
            or after["dev"] > min(dev_cap, before["dev"] + 0.06)):
        reasons.append("validation loss exceeded the drift budget")
    if state["broken"] or state["max_ms"] >= 880:
        reasons.append("broken output or insufficient time left for the typing delay")
    return reasons


def package(path):
    with tempfile.TemporaryDirectory(dir=path) as tmp:
        stage = Path(tmp)
        shutil.copytree(PROFILE.runtime / "licenses", stage / "licenses")
        shutil.copy2(PROFILE.worker, stage)
        shutil.copytree(path / "candidate/model", stage / "model")
        subprocess.run(["bun", str(SCRIPTS / "pack.ts"), str(stage), str(path / "pack"), PROFILE.lang],
                       check=True, timeout=120)
    info = read(path / "pack/translation-pack.json")
    version = path / "candidate/model/weights.json"
    if (info["id"] != PROFILE.pack_id or info["workerSha256"] != digest(PROFILE.worker)
            or (version.exists() and (info.get("version") != read(version)["version"]
                                      or info.get("modelSha256") != digest(path / "candidate/model/model.bin")))
            or info["sha256"] != digest(path / "pack" / info["file"])):
        raise RuntimeError("Staged translation pack failed verification")
    return info["sha256"]


def decide(path, state, votes):
    results = read(path / "results.json")
    rows = numbered(votes, state["changed"])
    stats = tally(results, rows)
    log = read(path / "training.json")
    reasons = gates(stats, state, log["losses"], log.get("seed_loss"))
    if not reasons:
        state["pack_sha"] = package(path)
    # Keep unresolved meanings for generating new variants. Never train directly on test rows.
    errors = []
    for line, (group, side), (_, major) in zip(lines(path / "blind.tsv"), results["key"], rows, strict=True):
        _, en, a, b = line.split("\t")
        active = ("B" if side == "A" else "A") if reasons else side
        if major in ("both", active):
            errors.append((group, en, a if active == "A" else b))
    for old, new in zip(results["before"]["fixes"], results["after"]["fixes"], strict=True):
        if reasons or old["output"] == new["output"]:
            errors.append(("fixes", old["text"], old["output"]))
    write_rows(path / "misses.tsv", dict.fromkeys(errors))
    write_rows(path / "judgments.tsv", ((i, *row) for i, row in enumerate(rows, 1)))
    state.update(stage="rejected" if reasons else "accepted", reasons=reasons, stats=stats)
    save(path / "state.json", state)


def prune(rounds):
    # Keep both the current and previous accepted checkpoints plus the latest trial.
    keep = {p for p, s in rounds if s["stage"] == "accepted"}
    keep = set(sorted(keep)[-2:]) | {rounds[-1][0]}
    for path, state in rounds:
        if path in keep or state["stage"] not in DONE:
            continue
        artifacts = {"candidate/checkpoint/model.safetensors": state.get("checkpoint_sha"),
                     "candidate/model/model.bin": state.get("candidate_sha"),
                     f"pack/Miteiru-language-{PROFILE.pack_id}.mtrpack": state.get("pack_sha")}
        # Expire downloaded updates with the corresponding trial. Keep its audit report.
        report = state.get("inputs", {}).get("training.json")
        if report:
            for log in (path / "modal").glob("*/training.json"):
                key = log.parent.name
                if re.fullmatch("[a-f0-9]{64}", key) and digest(log) == report:
                    updates = read(log)["updates"]
                    for epoch in ("2", "4"):
                        artifacts[f"modal/{key}/epoch-{epoch}.safetensors"] = updates[epoch]
        for name, expected in artifacts.items():
            file = path / name
            if (expected and file.is_file() and file.resolve() == PROFILE.home.resolve() / path.name / name
                    and digest(file) == expected):
                file.unlink()


def status(rounds):
    base = parent(rounds)
    result = {"lang": PROFILE.lang, "base": str(base), "next": "probe"}
    if (base / "model/weights.json").is_file():
        result["version"] = verify_weights(base)["version"]
    if rounds:
        path, state = rounds[-1]
        if state["stage"] not in DONE:
            result["next"] = "train" if state["stage"] == "review" else state["stage"]
        result.update(round=str(path), **{k: state[k] for k in
                      ("stage", "fixes", "changed", "stats", "reasons", "pack_sha", "candidate_version") if k in state})
    print(json.dumps(result, indent=2))


def main():
    global PROFILE
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--lang", choices=PROFILES, default="ja")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("status")
    new = commands.add_parser("probe")
    new.add_argument("probes", type=Path)
    new.add_argument("fresh", type=Path)
    train = commands.add_parser("train")
    train.add_argument("round", type=Path)
    train.add_argument("--modal", action="store_true", help="Run only this round's optimization on a Modal L4")
    for name in ("test", "judge", "discard"):
        commands.add_parser(name).add_argument("round", type=Path)
    args = parser.parse_args()
    PROFILE = PROFILES[args.lang]
    with exclusive():
        rounds = history()
        if args.command == "status":
            return status(rounds)
        if args.command == "discard":
            if not rounds or args.round.resolve() != rounds[-1][0].resolve() or rounds[-1][1]["stage"] in DONE:
                parser.error("Only the unfinished round can be discarded")
            path, state = rounds[-1]
            state.update(stage="rejected", fixes=0, reasons=["discarded unfinished round"])
            save(path / "state.json", state)
            return status(rounds)
        verified_worker()
        verify_parent(rounds)
        active = rounds and rounds[-1][1]["stage"] not in DONE
        if args.command == "probe":
            if active:
                parser.error("Resume the unfinished round first")
            return probe(rounds, args.probes, args.fresh)
        if not active or args.round.resolve() != rounds[-1][0].resolve():
            parser.error("Expected the currently unfinished round directory")
        path, state = rounds[-1]
        base = parent(rounds)
        validate(path, state, base)
        if args.command == "train" and state["stage"] == "review":
            fit(path, state, base, rounds, path / "decisions.tsv", modal=args.modal)
            if state["stage"] == "test":
                evaluate(path, state, base)
        elif args.command == "test" and state["stage"] == "test":
            evaluate(path, state, base)
        elif args.command == "judge" and state["stage"] == "judge":
            decide(path, state, path / "votes.tsv")
            prune(rounds)
        else:
            parser.error(f"Cannot {args.command} at stage {state['stage']}")
        status(rounds)


if __name__ == "__main__":
    main()
