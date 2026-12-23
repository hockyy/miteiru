"""Version a checkpoint and its native export together without changing the tensor bytes."""
import hashlib
import json
import os
from pathlib import Path
import re
import tempfile

FUGU = ("staka/fugumt-en-ja", "fbb91252110cf97d90291eb808629ab0b10f7928")
OPUS = ("Helsinki-NLP/opus-mt-en-zh", "408d9bc410a388e1d9aef112a2daba955b945255")
UPSTREAM = {"ja": FUGU, "yue": OPUS, "zh-CN": OPUS}
RUNTIME = ("model.bin", "config.json", "shared_vocabulary.json", "source.spm")


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def _metadata(checkpoint, model, lang, epoch, round_number, parent_sha):
    if lang not in UPSTREAM or any(type(n) is not int or n < 0 for n in (epoch, round_number)):
        raise ValueError("Invalid translation target, epoch or round")
    if round_number and (not epoch or not parent_sha):
        raise ValueError("A correction round requires an epoch and parent checkpoint")
    if parent_sha is not None and not re.fullmatch("[0-9a-f]{64}", parent_sha):
        raise ValueError("Invalid parent checkpoint digest")
    repo, revision = UPSTREAM[lang]
    files = {name: sha256(model / name) for name in RUNTIME}
    if lang != "ja":
        files["target.spm"] = sha256(model / "target.spm")
    for name in ("source.spm", "target.spm"):
        if sha256(checkpoint / name) != files.get(name, files["source.spm"]):
            raise ValueError(f"Checkpoint and runtime tokenizers differ: {name}")
    # Hash is independent of worker rebuilds, packaging, file names and timestamps.
    step = f"e{epoch}" if epoch else "base"
    if round_number:
        step = f"r{round_number}-{step}"
    return dict(schemaVersion=1, source="en", target=lang,
                version=f"{step}-{files['model.bin'][:8]}", upstream=dict(repo=repo, revision=revision),
                epoch=epoch, round=round_number, parentCheckpointSha256=parent_sha,
                checkpointSha256=sha256(checkpoint / "model.safetensors"),
                format="CTranslate2", quantization="int8", modelSha256=files["model.bin"], files=files)


def write_metadata(checkpoint: Path, model: Path, lang: str, *, epoch=0, round_number=0, parent=None):
    """Use an identical, portable sidecar for the training and inference representations."""
    parent_sha = sha256(parent / "model.safetensors") if parent else None
    info = _metadata(checkpoint, model, lang, epoch, round_number, parent_sha)
    data = (json.dumps(info, indent=2) + "\n").encode()
    for folder in (checkpoint, model):
        with tempfile.NamedTemporaryFile(dir=folder, delete=False) as temp:
            temp.write(data)
        os.replace(temp.name, folder / "weights.json")
    return info


def verify_metadata(checkpoint: Path, model: Path, lang: str):
    info = json.loads((model / "weights.json").read_text("utf-8"))
    if (info != json.loads((checkpoint / "weights.json").read_text("utf-8"))
            or info != _metadata(checkpoint, model, lang, info["epoch"], info["round"], info["parentCheckpointSha256"])):
        raise ValueError("Weight version, language or file digest mismatch")
    return info
