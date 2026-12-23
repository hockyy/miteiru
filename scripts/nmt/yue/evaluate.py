"""Compare CPU INT8 checkpoints on the same unweighted validation examples."""
import argparse
import json
import random
import unicodedata
from pathlib import Path

import ctranslate2 as ct2
import sentencepiece as sp
from sacrebleu.metrics import CHRF
from train import SEED, TAG, examples


def translate(folder, inputs):
    source, target = [sp.SentencePieceProcessor(model_file=str(folder / f"{side}.spm"))
                      for side in ("source", "target")]
    model = ct2.Translator(str(folder), device="cpu", compute_type="int8", intra_threads=6)
    batch = [[TAG, *source.encode(line, out_type=str), "</s>"] for line in inputs]
    outputs = model.translate_batch(batch, max_batch_size=8, beam_size=4, max_decoding_length=256,
                                    no_repeat_ngram_size=8, return_end_token=True)
    text = []
    for result in outputs:
        pieces = result.hypotheses[0]
        if not pieces or pieces[-1] != "</s>":
            raise ValueError("Incomplete translation")
        text.append(target.decode(pieces[:-1]))
    return text


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("models", nargs="+", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    validation, *_ = examples(random.Random(SEED))
    queries, refs = zip(*validation)
    metric = CHRF()
    reference = [unicodedata.normalize("NFKC", y) for y in refs]
    report = {"validation": len(validation), "models": {}}
    for model in args.models:
        predictions = translate(model, queries)
        predicted = [unicodedata.normalize("NFKC", y) for y in predictions]
        score = metric.corpus_score(predicted, [reference])
        print(model, score, metric.get_signature(), flush=True)
        report["models"][str(model)] = {"chrf": score.score, "signature": str(metric.get_signature()),
                                        "predictions": predictions}
    args.output.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf8")


if __name__ == "__main__":
    main()
