# Offline translation from English

## Japanese

Use Miteiru 8.9.0 or later on Windows x64. The optional [revision 1 pack](https://github.com/hockyy/miteiru/releases/tag/translation-en-ja-v1) is 50.7 MiB.

1. Open **Home → Downloads → Translation**. Choose **Download** beside **English → Japanese**. You can also install it directly in the left panel of **Study a text** when Japanese is selected.
2. For an offline computer, copy the [pack file](https://github.com/hockyy/miteiru/releases/download/translation-en-ja-v1/Miteiru-language-translation-en-ja-win-x64.mtrpack) onto it and use **Home → Downloads → Install from a file…**. The app verifies the file before installing it.
3. Type English in **Study a text** and press **Ctrl+Enter** or choose **Translate offline**. You can enter up to 500 characters. Separate sentences with newlines. Choose **Open in Read** to study the result. If the left panel is hidden, select **Tools → Translate**.
4. **Home → Downloads → Translation → Remove** frees the space. The Japanese dictionary and your practice inbox remain available.

The model runs on the CPU. Focusing the English field starts loading it without submitting a draft. The worker exits after 45 seconds of inactivity. Offline translation never falls back to a network service. OpenRouter, Google Translate and the [practice inbox](TRANSLATION_PRACTICE.md) are separate actions.

## Cantonese and Mandarin preview

The local Windows x64 preview supports two more optional packs. They have no public download. Keep the `translation-packs` folder beside the preview executable. Choose **Home → Downloads → Translation → Install**, or choose **Cantonese** or **Chinese** on Home and install the translator in **Study a text → Tools → Translate**. You can also import a matching archive with **Install from a file**. Each pack works independently.

| Target | Local pack | “Do you want to get coffee after work?” |
| --- | --- | --- |
| Hong Kong Cantonese | 68.4 MiB | 你放工想唔想飲咖啡呀？ |
| Mandarin, Simplified | 68.3 MiB | 下班后想喝咖啡吗？ |
| Mandarin, Traditional | Same Mandarin pack | 下班後想喝咖啡嗎？ |

In Mandarin, choose **Simplified 简体** or **Traditional 繁體** above the translation controls. Study starts from your subtitle preference and leaves it unchanged. The initial preview uses different OPUS language tokens for each script and normalizes the result with local OpenCC. [Cantonese](../scripts/nmt/yue/README.md) uses an adapted checkpoint. The initial Mandarin pack uses the [original OPUS-MT model](https://huggingface.co/Helsinki-NLP/opus-mt-en-zh/tree/408d9bc410a388e1d9aef112a2daba955b945255) converted to INT8. Both can lose meaning, especially quantities and context. Both interpreted “Is there a table for three?” as a request for three tables. Put separate sentences on separate lines.

Four launches of the Windows preview on an Intel Core Ultra 7 265K measured the time to the first rendered frame. The first click includes worker startup. Live edits include the 120 ms typing delay. All figures are medians for short English inputs with the app open and the pack installed.

| Target | First click | Next five clicks | Uncached live edit | Cached backspace |
| --- | ---: | ---: | ---: | ---: |
| Cantonese | 191 ms | 58 ms | 167 ms | 5 ms |
| Mandarin, Simplified | 184 ms | 55 ms | 156 ms | 3 ms |
| Mandarin, Traditional | 197 ms | 49 ms | 160 ms | 2 ms |

### First cloud correction round

The separate local test build uses Mandarin `r1-e4-10b53fc1` and Cantonese `e3-e4a51aa8`. The original preview and public downloads keep their existing versions. The [manual workflow](../scripts/nmt/CONTINUAL.md#optional-modal-gpu) ran four epochs per language on a Modal L4. Each model trained on reviewed mistakes plus earlier examples and replay data. The new tests stayed local. Independent AI reviewers compared shuffled, unlabeled translations. Ties below include unchanged outputs.

| Trial | Reviewed corrections | Wins / losses / ties on 40 unseen prompts | Major errors fixed / introduced on unseen prompts | Decision |
| --- | ---: | ---: | ---: | --- |
| Mandarin `r1-e4-10b53fc1` | 34 | 13 / 10 / 17 | 2 / 2 | Accepted for local testing |
| Cantonese `r1-e4-b1e9e245` | 41 | 9 / 6 / 25 | 1 / 2 | Rejected |

Mandarin now answers “Is there a table for three?” with 有三人桌吗？ It still makes mistakes, including adding 岛 to 九龙. The Cantonese trial introduced six serious errors while fixing five on the separate regression set. For example, it changed a movie starting in half an hour to one with half an hour left.

Mandarin correction rounds train on Simplified characters. The managed pack uses that trained decoder for both scripts, then OpenCC converts the text locally. With the separate Traditional token, a test about global warming and penguins lost the entire first clause. The corrected desktop path preserved it on all four test launches.

## Model versions

Find the version beside the translator in **Downloads** or on the **Translate as I type** row in Study. Hover over the Study version to see the full SHA-256 of the inference weights. The original Japanese pack is labeled `v1` by its verified archive digest.

New exports place a matching `weights.json` next to the training checkpoint and the native weights. For example, `r2-e4-bc431e0b` means correction round 2, epoch 4, with the first eight digits of the INT8 model hash. Initial fine-tunes omit the round and unmodified models start with `base-`. The file also records the target, upstream revision, parent checkpoint hash when applicable, full weight hashes, tokenizer, vocabulary and runtime configuration hashes. Changing the worker or repacking the same model leaves the weight version alone. The archive and executable have their own checksums.

[Manual correction rounds](../scripts/nmt/CONTINUAL.md) keep Japanese, Cantonese and Mandarin histories separate. Installing a pack or translating a draft never starts training. Reviewing a candidate and accepting it for future training does not update installed packs.

## Translate as I type (next update)

With the pack installed, **Translate as I type** is on by default. Turn it off for manual translation. The app remembers the setting. **Ctrl+Enter** and **Translate offline** skip the typing delay.

After 120 ms without another edit, Study sends the latest draft to the local worker. It waits for IME composition to finish. A running translation can finish, but its result only appears if the text still matches. If you type three more drafts while the worker is busy, only the newest one is eligible to run.

Study keeps up to 128 successful translations in memory for the current model. Going back to the same text can show a **Cached** result immediately. Closing Study or switching languages clears the cache. The time on an uncached result measures the request through the next rendered frame. It excludes the typing delay.

**Word by word · Offline** works independently of this download. It uses a reverse index of selected [JMdict](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project) glosses, common inflections and grammar hints. An article can have no Japanese equivalent and an unfamiliar word can have no match. Request a **word map** in **Practice** to ask an assistant which meaning fits a sentence. For feedback on mixed-language attempts, submit your sentence and draft for review.

## What to expect

This is a small conversational model. Check indirect requests, idioms, negation and omitted details. A fluent answer can still change the meaning. The following examples come from a manual review of the [20 held-out English prompts](../scripts/nmt/holdout.en.txt) with the revision 1 worker.

| English | Model output | Review |
| --- | --- | --- |
| Can I borrow your charger for a minute? | ちょっと充電器借りてもいい? | ちょっと sounds natural for a brief favor. |
| We should probably get going soon. | そろそろ行かないと。 | A natural suggestion to leave soon. |
| The line was so long that we gave up and went home. | 行列が長くて諦めて帰った。 | 行列 correctly identifies a queue. |
| We used to go there all the time. | 昔はずっとそこにいた。 | This says we were always there. For repeated visits, try 昔はよくそこに行ってた。 |
| Can you remind me to take out the trash tomorrow? | 明日はゴミ出しちゃっていい? | This asks for permission. A reminder request could be 明日、ゴミ出すの忘れないように声かけてくれる？ |

### Timing

On an Intel Core Ultra 7 265K running the Windows x64 desktop build, a fresh profile downloaded the public pack, translated six sentences and displayed all 13 dictionary rows for the final sentence. A separate fresh profile installed the file offline.

With the pack installed, 12 desktop launches measured the time from clicking **Translate offline** to the first animation frame after the result appeared. The test leaves the field unfocused so the first request includes worker startup and model loading.

| Sample | Median | Range |
| --- | ---: | ---: |
| First request, “See you tomorrow.”, 12 launches | 138 ms | 132–162 ms |
| Next five sentences per launch, 60 requests | 61 ms | 29–86 ms |

The standalone worker peaked at about 99 MiB of resident memory during the 32-prompt evaluation. It uses no GPU inference or Python runtime. These measurements exclude the initial download and time to open Miteiru. Longer input and different CPUs can take longer.

To reproduce the desktop check, run the built app with `MITEIRU_SMOKE_TRANSLATION=1`, an absolute JSON output path in `MITEIRU_SMOKE_TEST` and a fresh absolute profile directory in `MITEIRU_USER_DATA_DIR`. An empty profile exercises the Study download button. Set `MITEIRU_SMOKE_LANGUAGE_PACKS` to a directory containing the pack to exercise file installation instead. Repeat with the same profile for installed-pack timings. A suspended webview reports missing frame measurements as `null`.

## Model, training and redistribution

Miteiru contributors adapted [Satoshi Takahashi’s FuguMT English → Japanese](https://huggingface.co/staka/fugumt-en-ja/tree/fbb91252110cf97d90291eb808629ab0b10f7928) using [Japanese study examples](../main/dictionary/notes/ja.jsonl) and 215 original AI-assisted dialogue pairs in [context.tsv](../scripts/nmt/context.tsv) and [conversation.tsv](../scripts/nmt/conversation.tsv). The dialogue, [study examples](STUDY_PACKS.md), original model, shared tokenizer and adapted model are available under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The Miteiru helper follows the [project license](../LICENSE.md). The pack carries the model credits in `model/NOTICE.txt` and the runtime and dependency notices in `licenses/`.

The training script filters formal and abrasive phrasing, removes normalized duplicates, and excludes the English prompts from both evaluation files. It uses 15,688 study pairs plus the dialogue repeated eight times per epoch, with another 256 study pairs reserved for validation. Over two epochs, mean validation token cross-entropy fell from 2.0294 to 1.5170. This measures fit to the validation examples. The manual checks above assess meaning and register separately.

The [follow-up experiment](../scripts/nmt/repair/README.md) trains on 69 reviewed mistakes and 424 new variations. It includes separate tests for paraphrases and broader everyday speech. The results apply to a local preview. The revision 1 download above is unchanged.

### Rebuild

Training and export use Python. The tested environment used Python 3.13.2, PyTorch 2.10.0 with CUDA 13, Transformers 4.57.6, CTranslate2 4.9.4, SentencePiece 0.2.1, sacremoses 0.2.0, huggingface-hub 0.34.4 and NumPy 2.3.0. Choose a PyTorch wheel appropriate for your device. Training also supports CPU. For the Windows worker use CMake 3.24 or newer, Visual Studio C++ build tools for x64, and Bun.

```powershell
uv venv dist/nmt/training-env --python 3.13
$python = 'dist/nmt/training-env/Scripts/python.exe'
uv pip install --python $python torch==2.10.0 --index-url https://download.pytorch.org/whl/cu130
uv pip install --python $python transformers==4.57.6 ctranslate2==4.9.4 sentencepiece==0.2.1 sacremoses==0.2.0 huggingface-hub==0.34.4 numpy==2.3.0
& $python scripts/nmt/train.py --out dist/nmt/run
bun scripts/nmt/install.mjs --model dist/nmt/run/casual-int8 --dest dist/nmt/runtime-staging
bun scripts/nmt/pack.ts dist/nmt/runtime-staging dist/translation-packs
```

Use a new training output directory for each run. Inspect `training.json` for the validation curve, source hashes, seed and peak PyTorch allocation. Review outputs on [development prompts](../scripts/nmt/eval.en.txt) before checking the holdout set. The native worker reads one JSON object such as `{"text":"See you tomorrow."}` per line on stdin, with the staging directory as its working directory. It uses CPU INT8 decoding, up to six threads, four beams for ordinary sentences and greedy decoding above 128 input pieces.

The Windows worker statically links SentencePiece, CTranslate2 and Ruy. The packaged app verifies the archive and worker against [compiled metadata](../scripts/nmt/translation-pack.json). A rebuilt pack can have different bytes. For a new revision, review the contents, update the pinned metadata from the generated JSON, use a new release tag in [the pack manager](../src-tauri/src/sys/langpack.rs) and rebuild the app. Keep previously published files available for older builds. Only the `.mtrpack` is a release asset.

Other platforms can build the worker against an installed CTranslate2 development package with its CMake configuration. Running `bun scripts/nmt/install.mjs --model <export-directory>` without `--dest` puts this manual build under `~/.miteiru/translation/en-ja`. The app uses that location only on platforms without a managed pack.
