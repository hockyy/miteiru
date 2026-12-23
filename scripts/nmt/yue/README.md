# English to Hong Kong Cantonese preview

Choose **Cantonese → Study a text → Tools → Translate** on Windows x64 in Miteiru 8.10.0 or later. Download the translator if needed. The label **Offline · Preview** confirms the worker is available. Type English or press **Ctrl+Enter** to skip the typing delay. Use **Open in Read** to look up Cantonese words.

The [revision 1 pack](https://github.com/hockyy/miteiru/releases/tag/translation-en-yue-v1) uses `e3-e4a51aa8`. The [follow-up comparison](../../../docs/OFFLINE_TRANSLATION.md#first-cloud-correction-round) found more major errors with the newer candidate, so the download keeps the three-epoch model.

## What worked

The worker translated the following reserved prompts using four beams. These notes are an AI-assisted review. The reference set is small and has no independent native-speaker sign-off.

| English | Preview output | Review |
| --- | --- | --- |
| I just got off the minibus. | 我啱啱落咗小巴。 | Natural time and aspect markers. |
| Could you press the button for the fifth floor? | 可唔可以撳五樓個掣呀？ | A casual request with the previously missing character 撳. |
| Are you free for lunch tomorrow? | 你聽日得唔得閒食晏呀？ | 得唔得閒 and 食晏 fit casual conversation. |
| Can you remind me to take out the trash tomorrow? | 你可唔可以提醒我聽日倒垃圾呀？ | Preserves the request for a reminder. |
| Is there a table for three? | 有冇三張枱呀？ | Asks for three tables. For three people, try 三位有冇枱呀？ |
| Are we still meeting outside exit B? | 我哋仲喺B出口出面開會呀？ | 開會 implies a meeting. To meet up, try 我哋仲係約喺B出口出面等呀嘛？ |

The model can omit details, confuse a queue with a line or assume an ambiguous family relationship. Treat its output as a draft.

## Evaluation and resources

Both INT8 checkpoints used the same 384 validation sentences and the same decoding parameters. SacreBLEU 2.5.1 chrF2 increased from 9.65 to 31.51 after adaptation. The metric compares character sequences against one reference per sentence. It does not establish that an individual translation preserves meaning. Cross-entropy during training fell from 4.0695 to 1.4217 over three epochs. The validation set was used for checkpoint selection. The separate English prompts in [test.en.txt](test.en.txt) and [holdout.en.txt](../holdout.en.txt) were excluded from training and checked after choosing the model.

On an Intel Core Ultra 7 265K, the desktop preview measured **175 ms median** from clicking Translate offline to the first frame after displaying “See you tomorrow.” across 12 launches. That measurement includes CPU worker startup and model loading. The other 60 requests took a median of 58.5 ms. The highest of the 72 measurements was 448 ms. The timing excludes launching the app, and longer inputs can take longer. The standalone native worker peaked near 142 MiB of resident memory and used no GPU. Only training and evaluation scripts require Python.

## Model and training data

The base is [Helsinki-NLP/opus-mt-en-zh](https://huggingface.co/Helsinki-NLP/opus-mt-en-zh/tree/408d9bc410a388e1d9aef112a2daba955b945255), a Marian model with an Apache-2.0 license. The worker prepends the single `>>yue_Hant<<` token and uses separate SentencePiece files for input and output. The training script expanded the target tokenizer by 437 pieces and the model by 167 tokens for this run. It checks each Cantonese target for unknown tokens and normalization changes. It updates the tied vocabulary rows used for targets, the decoder and the final two encoder layers.

The selected run used 24,500 examples per epoch.

- 17,547 examples came from the project's [Cantonese notes](../../../main/dictionary/notes/yue.jsonl).
- 4,793 pairs came from directly linked [Tatoeba exports](https://tatoeba.org/en/downloads) dated December 19, 2026, under [CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/). Each source and target ID and its contributor are recorded in the exported model’s `Tatoeba.tsv`.
- 360 original dialogue pairs from [dialogue.tsv](dialogue.tsv) and [context.tsv](context.tsv) appeared six times each. The AI-assisted study examples and dialogue by Miteiru contributors are available under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

Keep the model notices, attribution file and runtime licenses together. Review the full redistribution terms and translation quality before considering a public pack.

## Reproduce locally

Use the Python environment and Windows build prerequisites in [Offline translation](../../../docs/OFFLINE_TRANSLATION.md#rebuild) and add protobuf and sacrebleu. Choose fresh output directories. Tatoeba updates the exports periodically. The training report records input hashes, seed, validation losses and memory use.

```powershell
$python = 'dist/nmt/training-env/Scripts/python.exe'
uv pip install --python $python protobuf==7.37.1 sacrebleu==2.5.1
$corpus = 'dist/nmt/yue/tatoeba'
New-Item -ItemType Directory -Force $corpus
foreach ($name in 'yue-eng_links','eng_sentences_detailed','yue_sentences_detailed') {
  $lang = $name.Substring(0,3)
  Invoke-WebRequest "https://downloads.tatoeba.org/exports/per_language/$lang/$name.tsv.bz2" -OutFile "$corpus/$name.tsv.bz2"
}
& $python scripts/nmt/yue/train.py --out dist/nmt/yue/trial --tatoeba $corpus --repeats 6
& (Join-Path (Split-Path $python) 'ct2-transformers-converter.exe') --model dist/nmt/yue/base --output_dir dist/nmt/yue/reference --copy_files source.spm target.spm --quantization int8
& $python scripts/nmt/yue/evaluate.py dist/nmt/yue/reference dist/nmt/yue/trial/model --output dist/nmt/yue/trial/validation.json
```

## Stage the two Chinese packs

The following steps use the existing Cantonese run and the original OPUS checkpoint in `dist/nmt/yue/base`. Staging and packaging use no training. Use `--lang zh-CN` or `--lang yue` to prepare just one seed. Keep the original Cantonese credits with the weights.

```powershell
cmake -S native/translation -B dist/nmt/native-static -DCMAKE_BUILD_TYPE=Release
cmake --build dist/nmt/native-static --config Release --target miteiru-translate --parallel 6
cmake --install dist/nmt/native-static --config Release --component translator --prefix dist/nmt/multilingual-worker
& $python -B -X utf8 scripts/nmt/prepare_chinese.py --cantonese dist/nmt/yue/trial
foreach ($lang in 'yue','zh-CN') {
  $seed = "dist/nmt/seeds/$lang"
  bun scripts/nmt/pack.ts "$seed/runtime" "$seed/pack" $lang
}
```

The Mandarin seed above is untuned. The [Mandarin pin](../zh-pack.json) includes a subsequent [correction round](../CONTINUAL.md). Compare the final `pack/translation-pack.json` for each language with its pin, including the [Cantonese pin](../yue-pack.json). A different build or training run can change the archive. Review the new weights, licenses and native executable before updating that target's pin and rebuilding Miteiru. Keep the Japanese release pin separate. The app rejects unrecognized archives.

In a portable Windows build, place the two `.mtrpack` files under `translation-packs/` beside `miteiru.exe`. The app verifies each archive before installation. The [desktop smoke test](../../../docs/OFFLINE_TRANSLATION.md#timing) covers installation, model versions, live typing and cache reuse. It checks both Mandarin scripts when the Mandarin pack is available.

To test the worker alone, run `miteiru-translate.exe --yue` in the Cantonese runtime folder. Use `--zh-CN` or `--zh-TW` in the Mandarin runtime folder. Send one UTF-8 JSON object per line, such as `{"text":"Have you eaten yet?"}`. The desktop app also normalizes Mandarin script with OpenCC.
