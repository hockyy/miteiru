"""Ephemeral GPU worker for a single, explicitly requested correction round."""
from pathlib import Path

import modal

HERE = Path(__file__).resolve().parent
app = modal.App("miteiru-translation-repair", include_source=False)
image = (modal.Image.debian_slim(python_version="3.13")
         .uv_pip_install("torch==2.10.0", index_url="https://download.pytorch.org/whl/cu128",
                         extra_index_url="https://pypi.org/simple")
         .uv_pip_install("transformers==4.57.6", "huggingface-hub==0.34.4", "numpy==2.3.0",
                         "sacremoses==0.1.1", "sentencepiece==0.2.1", "ctranslate2==4.6.0")
         .env({"HF_HUB_OFFLINE": "1", "USE_TF": "0", "TOKENIZERS_PARALLELISM": "false"}))

# Mount selected source files only. Never mount the repository, user profile or round directory.
for module in ("repair.py", "profiles.py", "weights.py", "train.py"):
    image = image.add_local_file(HERE / module, "/opt/nmt/" + module)


# Modal uses its blob store for large function arguments and results. The trainer
# loads checkpoints with local_files_only and receives no credentials.
@app.function(image=image, gpu="L4", cpu=2, memory=8192, max_containers=1, timeout=600,
              retries=0, scaledown_window=2, serialized=True)
def train_remote(request, checkpoint, teacher):
    import hashlib
    import json
    import sys
    from pathlib import Path
    from types import SimpleNamespace
    from tempfile import TemporaryDirectory
    from safetensors.torch import save

    sys.path.insert(0, "/opt/nmt")
    from repair import MarianTokenizer, PROFILES, optimize, torch

    data = json.loads(request)
    log = data["log"]
    if log["epochs"] != 4 or not torch.cuda.is_available():
        raise RuntimeError("Expected one four-epoch CUDA run")
    profile = PROFILES[log["lang"]]
    log.update(provider="modal", gpu=torch.cuda.get_device_name(0), torch=str(torch.__version__), updates={})
    result = {}

    def stage(folder, files, expected):
        if hashlib.sha256(files["model.safetensors"]).hexdigest() != expected:
            raise ValueError("Unexpected training checkpoint")
        folder.mkdir()
        for name, content in files.items():
            if Path(name).name != name:
                raise ValueError("Unexpected checkpoint path")
            (folder / name).write_bytes(content)
        return folder

    def collect(epoch, model):
        tensors = {k: p.detach().cpu().contiguous() for k, p in model.named_parameters() if p.requires_grad}
        result[epoch] = save(tensors)
        log["updates"][str(epoch)] = hashlib.sha256(result[epoch]).hexdigest()

    with TemporaryDirectory() as temp:
        root = Path(temp)
        base = stage(root / "checkpoint", checkpoint, log["sha256"]["model.safetensors"])
        frozen = stage(root / "teacher", teacher, log["teacher_sha256"]) if teacher else base
        if not teacher and log["teacher_sha256"] != log["sha256"]["model.safetensors"]:
            raise ValueError("Missing frozen checkpoint")
        args = SimpleNamespace(checkpoint=base, teacher=frozen, lr=log["lr"], epochs=4, out=root)
        tokenizer = MarianTokenizer.from_pretrained(base, local_files_only=True)
        optimize(args, profile, tokenizer, data["general"], data["dev"], data["focus"], data["pool"],
                 log, "cuda", collect)
    return log, result


def model_files(folder):
    return {name: (folder / name).read_bytes() for name in (
        "model.safetensors", "config.json", "generation_config.json", "source.spm", "target.spm",
        "special_tokens_map.json", "tokenizer_config.json", "vocab.json")}


@app.local_entrypoint()
def run(request: str, checkpoint: str, teacher: str, output: str):
    import json
    base, frozen = Path(checkpoint).resolve(), Path(teacher).resolve()
    log, results = train_remote.remote(Path(request).read_bytes(), model_files(base),
                                       model_files(frozen) if frozen != base else None)
    log["app_id"] = app.app_id
    folder = Path(output)
    folder.mkdir()
    for epoch in (2, 4):
        (folder / f"epoch-{epoch}.safetensors").write_bytes(results[epoch])
    (folder / "training.json").write_text(json.dumps(log, indent=2) + "\n", "utf-8")
