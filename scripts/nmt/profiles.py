"""Shared settings for the native evaluator and local training commands."""
from dataclasses import dataclass
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent
ROOT = SCRIPTS.parents[1]
REPAIR = SCRIPTS / "repair"


@dataclass(frozen=True)
class Profile:
    lang: str
    name: str
    tag: str
    nmt: Path = ROOT / "dist/nmt"

    @property
    def home(self):
        root = self.nmt / "continuous"
        return root if self.lang == "ja" else root / self.lang

    @property
    def seed(self):
        return self.nmt / "repair-2/epoch-4" if self.lang == "ja" else self.nmt / "seeds" / self.lang

    @property
    def runtime(self):
        return (self.seed.parent if self.lang == "ja" else self.seed) / "runtime"

    @property
    def worker(self):
        return self.runtime / "miteiru-translate.exe"

    @property
    def worker_args(self):
        return [] if self.lang == "ja" else ["--" + self.lang]

    @property
    def code(self):
        return "zh" if self.lang == "zh-CN" else self.lang

    @property
    def notes(self):
        return ROOT / "main/dictionary/notes" / f"{self.code}.jsonl"

    @property
    def pack_id(self):
        return f"translation-en-{self.code}-win-x64"

    @property
    def sentence_map(self):
        return ROOT / "scripts/eval/sentence-map" / f"{self.lang}.tsv"

    def anchors(self):
        if self.lang == "ja":
            return (REPAIR / "corrections.tsv").read_text("utf-8").splitlines()[:18]
        if self.lang == "yue":
            dialogue = [row for name in ("dialogue", "context")
                        for row in (SCRIPTS / "yue" / f"{name}.tsv").read_text("utf-8").splitlines()]
            return dialogue[::20][:18]
        return (SCRIPTS / self.lang / "anchors.tsv").read_text("utf-8").splitlines()

    def regression(self):
        if self.lang == "ja":
            return [row for name in ("unseen", "paraphrases")
                    for row in (REPAIR / f"{name}.tsv").read_text("utf-8").splitlines()]
        # Sentence maps start with the original sentence, then the English gloss.
        return [f"{en}\t{target}" for target, en, *_ in
                (line.split("\t") for line in self.sentence_map.read_text("utf-8").splitlines())]


PROFILES = {
    "ja": Profile("ja", "Japanese", ""),
    "yue": Profile("yue", "Hong Kong Cantonese", ">>yue_Hant<<"),
    "zh-CN": Profile("zh-CN", "Mandarin (Simplified)", ">>cmn_Hans<<"),
}
