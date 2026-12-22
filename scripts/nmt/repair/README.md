# Learning from English → Japanese mistakes

For ongoing rounds, see [the local correction workflow](../CONTINUAL.md). It starts from the preview described here and keeps an independent history of later candidates.

This experiment continues the [casual FuguMT checkpoint](../../../docs/OFFLINE_TRANSLATION.md) for an optional local Windows preview. The public pack still has its original weights. These original AI-assisted examples and the adapted weights are available under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The runtime has separate licensing.

## What changed

The first 18 lines of [corrections.tsv](corrections.tsv) repair 13 material errors and five partial translations from a review of every fifth row starting at row 1 of [conversation](../../eval/sentence-map/ja-conversation.tsv) and [tricky constructions](../../eval/sentence-map/ja-tricky.tsv). Another 51 lines address issues found in the rest of those files. All 69 are now training examples. Do not report results on these prompts as held-out scores.

[Everyday speech](everyday.tsv), [intent](intent.tsv), [idioms](idioms.tsv) and [requests](requests.tsv) add 424 original variations and contrasting meanings. For example, saving a seat for someone calls for 席を取っておく, while giving up a seat calls for 席を譲る. The targets use kana for words the shared vocabulary cannot represent in kanji. One English input contains a thumbs-up emoji outside that vocabulary. It remains in the prompt and the target captures the acknowledgment in words.

Each epoch uses six copies of the corrections and two copies of the variations, paired with 1,262 sampled examples from the original training split. A frozen copy of the starting checkpoint supplies soft targets on that sample to limit changes to ordinary translations. The original validation split stays separate. The export suppresses the unknown output token. This prevents the visible ⁇ marker but can still yield an incorrect substitute.

## What worked

These examples use new wording from [the 30 paraphrases](paraphrases.tsv). All comparisons ran the same Windows CPU worker with INT8 weights and default decoding.

| English | Published | Preview |
| --- | --- | --- |
| This soup tastes sweet at first, but the heat kicks in a few seconds later. | このスープ、最初は甘いけど、数秒で熱が落ちるんだよね。 | このスープ、最初は甘いけど、数秒後には辛さがくるね。 |
| If you like, I can give you a ride home after practice. | よかったら、練習のあと車で帰れるよ。 | よかったら、練習のあと車で家まで送るよ。 |
| Can we drop our bags at the front desk before we check in? | チェックイン前に荷物をフロントに落としていい? | チェックイン前にフロントに荷物を預けられる? |

Two AI reviewers from the same model family rated independently randomized, unlabeled pairs for meaning and naturalness. They saw the English prompt and two outputs, without the references. The table gives their separate counts. Either version could win a preference even if both translations had errors.

| Test | Major errors, published → preview | Preview preferred | Published preferred | Ties |
| --- | --- | --- | --- | --- |
| 30 paraphrases, reviewer 1 | 15 → 7 | 23 | 4 | 3 |
| 30 paraphrases, reviewer 2 | 15 → 7 | 24 | 3 | 3 |
| 60 broader examples, reviewer 1 | 16 → 14 | 19 | 11 | 30 |
| 60 broader examples, reviewer 2 | 16 → 12 | 18 | 13 | 29 |

Both reviewers rated 15 of the 30 paraphrases and 27 of the 60 broader examples fully good in the preview. The [broader set](unseen.tsv) contains 40 challenges followed by 20 controls. On challenges alone, fully good answers fell from 11 to 10. On controls they rose from 13 to 17. The preview loses the condition about leaving in “I can't leave without thanking her.” Both versions take “cold feet” literally. Requests to remind someone and distinguishing who is doing a favor need more work.

The fourth checkpoint preserved the intended meaning in the 18 original repairs on reinspection. At epoch four, mean token cross-entropy on [development examples](dev.tsv) fell from 1.5032 to 1.3749 while general validation loss rose from 1.5181 to 1.5416. Epoch six matched more training text but scored worse on development. The 30 paraphrases were written after checkpoint selection. Their first 18 rows align with the first 18 corrections. Keep these and the broader set separate from future training or replace them with fresh tests before drawing conclusions.

## Reproduce

Use the training environment from the [rebuild guide](../../../docs/OFFLINE_TRANSLATION.md#rebuild) and the full-precision revision 1 checkpoint. For a new run, adjust the paths below. The baseline runtime directory contains the published worker and its model subdirectory.

```powershell
$python = 'dist/nmt/.train/Scripts/python.exe'
$worker = 'dist/nmt/public-runtime/miteiru-translate.exe'
$run = 'dist/nmt/new-repair'
& $python -B scripts/nmt/repair.py --checkpoint dist/nmt/second/best --out $run
& $python -B scripts/nmt/compare.py --worker $worker --out "$run/dev.json" dist/nmt/public-runtime "$run/epoch-2" "$run/epoch-4" "$run/epoch-6"
# Select using dev, validation and the corrections before opening the test results.
& $python -B scripts/nmt/compare.py --final --worker $worker --out "$run/heldout.json" dist/nmt/public-runtime "$run/epoch-4"
```

Use the default six epochs to reproduce the learning-rate schedule. The trainer records metrics and hashes in the new directory. The comparison reports corpus chrF2 on normalized Japanese characters. This measures wording overlap and can miss errors in meaning. For manual review, randomize the order of the two outputs per prompt and withhold the model labels and reference from reviewers.

For a local pack, copy the published runtime to a fresh staging directory. Replace only the five files already in its model directory with the same names from the selected epoch’s model directory. Keep the worker, licenses and updated model notice. Run `bun scripts/nmt/pack.ts <staging-directory> <new-pack-directory>`. A desktop build must pin that new pack’s metadata to accept it. The stock app continues to verify the published revision.
