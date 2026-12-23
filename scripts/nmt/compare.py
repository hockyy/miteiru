"""Compare exported models with the same native worker. Keep the final test separate."""
import argparse
import collections
from contextlib import contextmanager
import json
from pathlib import Path
import statistics
import subprocess
import threading
import time
import unicodedata

from profiles import PROFILES, REPAIR as DATA


def prompts(final, profile=PROFILES["ja"]):
    if profile.lang != "ja":
        return {"regression": profile.regression()} if final else {"anchors": profile.anchors()}
    if final:
        rows = (DATA / "unseen.tsv").read_text("utf-8").splitlines()
        paraphrases = (DATA / "paraphrases.tsv").read_text("utf-8").splitlines()
        return {"challenge": rows[:40], "control": rows[40:], "paraphrases": paraphrases}
    return {name: (DATA / f"{name}.tsv").read_text("utf-8").splitlines()
            for name in ("dev", "corrections")}


def chrf(rows):
    """Corpus chrF2 on characters, orders 1–6, NFKC without spaces."""
    def grams(text, n):
        text = "".join(unicodedata.normalize("NFKC", text).split())
        return collections.Counter(text[i:i+n] for i in range(len(text)-n+1))

    precision, recall = [], []
    for n in range(1, 7):
        hits = predicted = expected = 0
        for row in rows:
            hyp, ref = grams(row["output"], n), grams(row["reference"], n)
            hits += (hyp & ref).total()
            predicted += hyp.total()
            expected += ref.total()
        if predicted and expected:
            precision.append(hits / predicted)
            recall.append(hits / expected)
    p, r = statistics.mean(precision), statistics.mean(recall)
    return round(500 * p * r / (4 * p + r), 2) if p and r else 0


@contextmanager
def worker_process(worker, root, profile):
    with subprocess.Popen([worker.resolve(), *profile.worker_args], cwd=root,
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE) as proc:
        # A blocked readline must not leave an evaluation hanging.
        timeout = threading.Timer(180, proc.kill)
        timeout.start()
        try:
            yield proc
        finally:
            timeout.cancel()
            if proc.poll() is None:
                proc.kill()


def run(worker, root, groups, profile=PROFILES["ja"]):
    results = {}
    start = time.perf_counter()
    with worker_process(worker, root, profile) as proc:
        for name, lines in groups.items():
            rows = []
            for line in lines:
                text, reference = line.split("\t")
                # Include process creation and model loading in the first measurement.
                if rows or results:
                    start = time.perf_counter()
                proc.stdin.write((json.dumps({"text": text}) + "\n").encode())
                proc.stdin.flush()
                reply = json.loads(proc.stdout.readline())
                if not reply.get("translation", "").strip():
                    raise RuntimeError(f"Worker failed for {text}: {reply}")
                rows.append(dict(text=text, reference=reference, output=reply["translation"],
                                 ms=round(1000 * (time.perf_counter() - start), 2)))
            results[name] = rows
            print(root.name, name, len(rows), "chrF2", chrf(rows),
                  "unknown", sum(any(c in row["output"] for c in ("⁇", "�", "<unk>")) for row in rows),
                  flush=True)
        proc.stdin.close()
        if proc.wait(timeout=10):
            raise RuntimeError("Worker exited with an error")
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--lang", choices=PROFILES, default="ja")
    parser.add_argument("--worker", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--final", action="store_true", help="Use only after choosing one candidate")
    parser.add_argument("roots", nargs="+", type=Path, help="Each directory contains model/")
    args = parser.parse_args()
    if args.final and len(args.roots) != 2:
        parser.error("Supply the baseline and one selected candidate")
    if len({root.name for root in args.roots}) != len(args.roots):
        parser.error("Choose distinct model directory names")
    profile = PROFILES[args.lang]
    results = {root.name: run(args.worker, root, prompts(args.final, profile), profile) for root in args.roots}
    args.out.write_text(json.dumps(results, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
