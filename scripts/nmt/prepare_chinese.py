"""Stage existing Cantonese weights and an untuned Mandarin checkpoint for local use."""
import argparse
import json
from pathlib import Path
import shutil
import tempfile

from weights import OPUS, sha256, write_metadata

NMT = Path(__file__).resolve().parents[2] / "dist/nmt"


def mandarin(source, checkpoint, model):
    from ctranslate2.converters import TransformersConverter
    from transformers import MarianMTModel, MarianTokenizer

    if sha256(source / "pytorch_model.bin") != "69a1d6ec829cee349360b3b677ac0aa99a7d88822d1a6578370029efffdca3f5":
        raise ValueError(f"Expected {OPUS[0]} at {OPUS[1]}")
    MarianMTModel.from_pretrained(source, local_files_only=True).save_pretrained(checkpoint)
    MarianTokenizer.from_pretrained(source, local_files_only=True).save_pretrained(checkpoint)
    TransformersConverter(str(checkpoint), copy_files=["source.spm", "target.spm"]).convert(
        str(model), quantization="int8")
    (model / "NOTICE.txt").write_text(f"""Miteiru English to Mandarin translator
Helsinki-NLP OPUS-MT English to Chinese, Apache License 2.0
https://huggingface.co/{OPUS[0]}/tree/{OPUS[1]}
https://www.apache.org/licenses/LICENSE-2.0
Miteiru contributors converted the original model to CTranslate2 INT8.
This baseline uses the original vocabulary and has no additional fine-tuning.
""", encoding="utf8")


def prepare(args, lang):
    dest = args.out / lang
    if dest.exists():
        raise FileExistsError(f"Choose a new output directory. Preserving {dest}")
    dest.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dest.parent) as work:
        stage = Path(work) / "seed"
        stage.mkdir()
        checkpoint, model = stage / "checkpoint", stage / "model"
        epoch = 0
        if lang == "yue":
            metrics = json.loads((args.cantonese / "training.json").read_text("utf-8"))
            if metrics["revision"] != OPUS[1] or not metrics["best_epoch"]:
                raise ValueError("Expected the selected OPUS Cantonese checkpoint")
            epoch = metrics["best_epoch"]
            shutil.copytree(args.cantonese / "best", checkpoint)
            shutil.copytree(args.cantonese / "model", model)
        else:
            mandarin(args.base, checkpoint, model)
        info = write_metadata(checkpoint, model, lang, epoch=epoch)
        runtime = stage / "runtime"
        shutil.copytree(args.worker, runtime)
        worker_sha = sha256(runtime / "miteiru-translate.exe")
        (runtime / "worker.sha256").write_text(worker_sha + "\n", "ascii")
        shutil.copytree(model, runtime / "model")
        stage.rename(dest)
        print(lang, info["version"], dest)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", type=Path, default=NMT / "yue/base")
    parser.add_argument("--cantonese", type=Path, default=NMT / "yue/run5")
    parser.add_argument("--worker", type=Path, default=NMT / "multilingual-worker")
    parser.add_argument("--out", type=Path, default=NMT / "seeds")
    parser.add_argument("--lang", choices=["yue", "zh-CN"])
    options = parser.parse_args()
    for language in ([options.lang] if options.lang else ["yue", "zh-CN"]):
        prepare(options, language)
