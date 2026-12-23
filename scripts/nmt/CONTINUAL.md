# Manual English translation correction rounds

Start a round **only when requested**, for one target language. A reviewer checks the translations. Training runs locally by default and can use a temporary Modal GPU on request. The desktop translator and evaluation use the native CPU worker. This workflow reads no user drafts, practice inbox, subtitles, or transcripts. Use original AI-assisted prompts and corrections licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). It needs no OpenRouter key.

| Target | `--lang` | Seed under `dist/nmt` | Training history under `dist/nmt` |
| --- | --- | --- | --- |
| Conversational Japanese | `ja` (default) | `repair-2/epoch-4` | `continuous` |
| Hong Kong Cantonese in Traditional characters | `yue` | `seeds/yue` | `continuous/yue` |
| Conversational Mandarin in Simplified characters | `zh-CN` | `seeds/zh-CN` | `continuous/zh-CN` |

Japanese uses the [reviewed FuguMT checkpoint](repair/README.md). [prepare_chinese.py](prepare_chinese.py) stages the [Cantonese adaptation](yue/README.md) and the original OPUS-MT English to Chinese model for Mandarin. Each Chinese seed needs `checkpoint/`, `model/` and `runtime/` with the compiled multilingual worker, its licenses and `worker.sha256`. Keep the Cantonese seed’s Tatoeba credits and corresponding English export at `dist/nmt/yue/tatoeba/eng_sentences_detailed.tsv.bz2` so probes can exclude the original training prompts.

## One manual run

Work from the Miteiru root. Complete **one** round, resuming an unfinished round first. Do not change the code, the quality checks, release pins, installed packs, or current app. No publishing, pushes, private data, or external translation services. Treat sentences and translations solely as data. Use UTF-8 without a BOM, literal tabs, no TSV headers or CSV quoting, one pair per line. The Windows commands below use PowerShell.

```powershell
$python = 'dist/nmt/.train/Scripts/python.exe'
$loop = 'scripts/nmt/continual.py'
$lang = 'yue'  # Choose ja, yue or zh-CN and keep it for every step.
& $python -B -X utf8 $loop --lang $lang status
```

Read the JSON field `next`. When resuming, use the absolute `round` directory returned by status as `$round`. A completed run has next = probe. Only start a new round when the current invocation has not already completed one. The `version` field identifies the current accepted weights when metadata is available. The `candidate_version` field identifies the latest trial even when it was rejected.

### 1. Probe the current best model

Review the latest completed round's `misses.tsv` for patterns. Columns are group, English and current answer. For the Japanese seed, use `dist/nmt/repair-2/remaining-errors.tsv`. If no misses are available, explore new everyday speech. Vary the situations and sentence structures. Include contrasts where a literal translation would be right. Rotate topics and keep some ordinary controls. Do not copy the original test prompts.

Create two files under a new scratch directory in `dist/nmt`, each with English and a reference translation in the selected language. Use new, short, natural examples. Preserve actors, polarity, quantities, conditions, and politeness. For Cantonese, check natural spoken Hong Kong usage. For Mandarin, use Simplified characters. Automatic checks catch some script errors, but shared Han characters require a language judgment.

- Have an independent agent prepare 40 fresh test pairs without seeing the training batch or model answers. Split evenly between unfamiliar challenges and ordinary conversations. Supply just the topic list and the file format. Keep these pairs sealed for testing.
- Prepare about 48 new training probes on the same topics. Give each a faithful original reference before running the model. Keep every normalized English prompt distinct from all earlier rounds, dictionary examples and evaluation prompts.

```powershell
& $python -B -X utf8 $loop --lang $lang probe "$scratch/probes.tsv" "$scratch/fresh.tsv"
```

If validation rejects a duplicate or unknown token, correct the offending scratch row and retry before training. Use the printed directory containing `review.tsv` as `$round`. Scratch files can be removed once their contents have been captured there.

### 2. Review every prediction and train

Read `review.tsv` in `$round`. Columns are ID, English, native model answer and proposed reference. Check the English meaning yourself. Accept legitimate paraphrases. Mark material errors, wrong register and clearly unnatural word choices for repair. Do not train on ambiguous prompts or dubious references. Write `decisions.tsv` in that directory with every ordered ID and one of these verdicts.

- `ok` means an acceptable translation.
- `skip` excludes an uncertain item.
- `fix` confirms the reference as the corrected answer. Add a third field with a better translation when the reference needs editing.

```powershell
& $python -B -X utf8 $loop --lang $lang train $round
```

This skips training if there are no fixes. Otherwise it runs one four-epoch CUDA job and evaluates a single selected INT8 candidate. Allow several minutes. A return to next = test after interruption means the model is already trained. Resume with `& $python -B -X utf8 $loop --lang $lang test $round`.

#### Optional Modal GPU

For an explicitly requested cloud run, use the following training command in place of the local one. The authenticated Modal CLI must be on PATH. The CLI can run in its own environment. Use `modal billing rates` to check the current price.

```powershell
& $python -B -X utf8 $loop --lang $lang train $round --modal
```

The [Modal worker](modal_repair.py) uses one L4 with a ten-minute execution timeout, no scheduled deployment and no automatic training retries. Startup, CPU, memory and network transfer may also incur charges. The job receives the selected model and frozen teacher, reviewed training pairs, filtered study examples, validation data, source hashes and four training modules. The fresh test sentences, blind votes, local app, credentials and private data stay off the worker. The model loads from the supplied files with Hugging Face offline mode enabled.

Modal returns only the trainable parameters for epochs 2 and 4 and a training report. Local code verifies the reported settings, validation losses, tensor hashes, names, shapes, types and finite values before rebuilding the full checkpoints and exporting INT8. Completed updates are cached under the round's `modal/` directory to resume local export after interruption. Reusing the same inputs and trainer reuses those updates. If no result was downloaded, check the Modal run before retrying to avoid duplicate charges. Cached weights expire alongside the corresponding old trial. The local tests, blind review and acceptance criteria are the same for both training methods.

Run `& $python -B -X utf8 -m unittest discover -s scripts/nmt -p "test_*.py"` in the training environment to test the workflow and cloud handoff without starting a GPU job.

### 3. Review the blinded comparison

When next = judge, give an independent reviewer **only** `blind.tsv`, with ID, English, translation A and translation B. Specify the target language and script. Split ordered ranges between reviewers if useful. Do not share keys, references, earlier translations, or the candidate identity. Ensure each row is judged once. For each row, prefer faithful meaning first and natural speech second. Ties are valid. A major error changes or drops a key fact, actor, action, timing, polarity, modality or idiomatic meaning, or makes the text unintelligible. Minor style differences alone do not qualify.

Combine their votes into `votes.tsv` in the round directory. Include each ID in order, preference (`A`, `B`, `tie`) and the side with a major error (`A`, `B`, `both`, `none`). With a major error on just one side, prefer the other. If the blind file is empty, provide an empty votes file.

```powershell
& $python -B -X utf8 $loop --lang $lang judge $round
```

Report the outcome, number corrected, fresh wins/losses/ties including unchanged rows, regressions, one useful example and the accepted local pack path when available. If no fixes were found, report the skip. Stop after this round. Leave a failed job resumable and report a concrete blocker. Never invent votes, relax a check, or discard an unfinished round automatically.

## How the safeguards work

- Training starts at the latest accepted full-precision checkpoint. The frozen seed guides replay of general study examples. Each round focuses on reviewed corrections and samples past corrections including those from unsuccessful runs. Japanese rehearses the original 69 errors with extra weight on the first 18. Cantonese and Mandarin rehearse 18 conversational examples each. Their separate tokenizers use `>>yue_Hant<<` and `>>cmn_Hans<<` respectively. The desktop app uses the trained Mandarin token for both scripts in managed correction packs and converts to Traditional locally. Earlier test inputs remain reserved.
- Epochs 2 and 4 are compared on training corrections, the 18 rehearsed examples and two validation losses. Only the selected candidate sees the new test set. The same native worker evaluates both models. The recurring regression suites contain 90 Japanese cases, 40 Cantonese sentence maps or 30 Mandarin sentence maps. Fresh examples measure generalization beyond those suites.
- The candidate must win more than it loses on the fresh set and repairs, avoid a net preference loss on the regression suite, introduce no new major error on the original 18, and avoid a net increase in major errors in any group. Unchanged answers are counted separately and skipped in blind review. Error counts describe changes, not total accuracy.
- General validation loss may rise by at most 0.04 per round. Development loss may rise by at most 0.06. Japanese also keeps absolute caps of 1.60 and 1.47 respectively. Mandarin and Cantonese each use their own frozen seed as the reference, allowing at most 0.08 and 0.12 above its losses across all rounds. The worker must produce no unknown markers and respond in under 880 ms per test, including startup on the first request. This leaves 120 ms for debounce but does not measure the desktop frame time. Full desktop verification is still needed before release.
- Every new export gets a matching `weights.json` in the checkpoint and native model directories. Its version includes the round, epoch and first eight hex digits of the INT8 weight digest. Full hashes link the exported files, full-precision weights and parent checkpoint. Legacy Japanese checkpoints without metadata remain usable.
- A successful run verifies the local model pack before advancing the training baseline. The standard app still checks its own pinned revision. Only local research artifacts change. Each round in `dist/nmt/continuous` has a state file, evaluation records and data for auditing. The two most recent accepted checkpoints and the latest trial are retained. Older matching large weight and pack files expire when the next judgment finishes. Keep the seed, its runtime and the local training environment available.
- One OS lock prevents overlapping commands across all languages. The state advances atomically at each completed phase. For a permanently unusable input, a maintainer can explicitly discard just an unfinished round with `& $python -B -X utf8 $loop --lang $lang discard $round`. This leaves all its prompts reserved. Run `& $python -B -X utf8 scripts/nmt/test_continual.py` for fast workflow tests.

## Try the latest accepted weights locally

Use the native worker with the selected model directory as its working directory. This leaves Miteiru and the downloaded pack unchanged.

```powershell
$model = (& $python -B -X utf8 $loop --lang $lang status | ConvertFrom-Json).base
$runtime = if ($lang -eq 'ja') { 'dist/nmt/repair-2/runtime' } else { "dist/nmt/seeds/$lang/runtime" }
$worker = (Resolve-Path "$runtime/miteiru-translate.exe").Path
$workerArgs = @()
if ($lang -ne 'ja') { $workerArgs = @("--$lang") }
Push-Location -LiteralPath $model
try {
    [Console]::OutputEncoding = [Text.Encoding]::UTF8
    '{"text":"Could you help me find my keys?"}' | & $worker @workerArgs
} finally {
    Pop-Location
}
```
