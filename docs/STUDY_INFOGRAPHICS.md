# Study sheets for a phone

Open Japanese **Study** on Windows. In **Read**, select a sentence or start a blank sheet and type a kanji, word or sentence. Saved sheets can be reopened here. Personal Grammar lines can also start a sheet. Bundled catalogue examples stay inside Grammar. **Build Anki Card** remains a separate export.

Miteiru fills in available dictionary facts locally. Enter the natural English meaning, edit sections and choose **Save edits**. A sheet can be saved while incomplete. Follow the issue links to fix one field at a time. Check the preview and select **Save AVIF**. The image is 1080 pixels wide with room for the populated sections. If the result would exceed the encoder limit, shorten it or split the lesson. Text is never silently cut to fit a paper size.

## Ask for pending fixes

If a saved sheet has errors, **Include pending fixes** starts checked. Leave it on and click **Generate with OpenRouter** again or **Ask assistant**. You can leave the instruction blank or add another edit. The choice lasts while this sheet stays open. Each click makes one request. OpenRouter still requires approval for each paid call. Miteiru checks the reply before allowing export.

The prompt includes the current field locations and validation rules. Unknown field names, rejected raw replies and pictures stay out of the prompt. A broken JSON reply prompts a fresh attempt from the saved fields. Turning off the checkbox omits the diagnostic list. Sharing with an assistant still allows it to inspect the shared draft, including raw replies. Save any unsaved changes first.

## Use the built-in dictionary

Miteiru looks up the source when creating a sheet. Adding a detected kanji also brings in its local facts when available. Expand **Edit readings and parts** to change the short reading summary. On an older sheet, use **Fill from dictionary** to fill blank fields together. You can undo the change before choosing **Save edits**. Opening a sheet alone changes nothing.

After an OpenRouter or assistant reply, Miteiru fills missing local facts before it checks the sheet for export. Leave dictionary readings and components to Miteiru. Ask for contextual explanations, grammar or memory cues. An omitted kanji section keeps the previous valid cards for that source. An explicit empty list removes them. Manual saves remain exact.

The Japanese tokenizer, JMdict and KANJIDIC2 supply supported readings, word roles and meanings. Only unique word links are filled on existing sheets. A compound like 部屋 keeps へや on the word. A character reading in context needs a clear boundary. Mandarin and Cantonese readings need evidence for the same sense. A missing pack or uncertain match can leave a field blank. No paid call is needed for dictionary filling.

## Compare words and phrases across languages

In **Across languages**, choose **Add comparison**. Copy the exact Japanese expression, include enough context to identify it once, and give its meaning here. Use **Add expression** for each equivalent. Choose a language and add a short usage or grammar note if it helps. One match makes a pair with the Japanese. Add more for other languages, scripts or alternative ways to say it. The preview places short expressions side by side and gives longer ones the full width.

For example, 散らかっている describes a state. Keep it together even when **Word links** explains 散らかって and いる separately. The comparison repeats their numbers when the whole phrase matches a continuous run of up to four numbered links. Longer phrases still work. The numbers in a Practice review belong to its edits, so those comparisons show the phrase alone.

Use kana for Japanese, pinyin with tone marks or numbers for Mandarin and numbered Jyutping for Cantonese. Keep Vietnamese accents on the words themselves. Turning off readings leaves those accents in place. A comparison adds no kanji cards. Existing sheets stay as they are until edited.

For MCP, see `comparisons` in `infographic_schema`. Here is one group for the room lesson, suitable as the value of an `add` operation at `/comparisons/-` in `infographic.patch`.

```json
{
  "text": "散らかっている",
  "reading": "ちらかっている",
  "meaning": "is messy",
  "entries": [
    {"language": "zh-Hans", "text": "很乱", "reading": "hěn luàn", "explanation": "很 can be neutral here."},
    {"language": "zh-Hant", "text": "很亂", "reading": "hěn luàn"},
    {"language": "yue", "text": "好亂", "reading": "hou2 lyun6"},
    {"language": "vi", "text": "lộn xộn", "explanation": "Put it right after căn phòng, without là."}
  ]
}
```

Each sheet accepts up to eight groups with one to eight entries each, including `ja` for Japanese alternatives. For a single repair, target a field such as `/comparisons/0/entries/2/reading`. Editing, preview and export work locally without requesting translations, downloading packs or changing the learner’s language.

### Which matches appear

The author chooses the intended sense. Use `lookup_word` and `lookup_character` with an explicit language to check it. The picture includes proposed expressions supported by reviewed phrase records or by exact headwords with the same English gloss in local dictionaries. Choose one precise meaning. Matching a glyph, converting its script or joining its individual sounds cannot establish an equivalent. Mandarin 房間 (*fángjiān*) and Cantonese 房間 (*fong4 gaan1*) have separate evidence. Neither is a reading of Japanese 部屋.

Kun and on are Japanese only. For a character with several meanings, **Sense** identifies the one supported by the other languages. On 屋, “house” is shared, while “shop” belongs to the Japanese note. For 散 meaning “scatter”, Mandarin *sàn* and Cantonese *saan3* match the verb. Other tones apply to different senses.

The preview keeps a supported expression even when a reading cannot be confirmed. It skips unsupported entries and empty groups. **Unverified items left off the picture** lists the fields still available for editing. A missing local dictionary or a different gloss can hide a correct proposal. The check cannot resolve every ambiguity in a sentence. Omit doubtful links and unrelated particles. Format errors still need repair before preview.

After `infographic.preview`, inspect `state.infographic.omitted` on shared sheets for JSON Pointer paths into the saved draft. A path can point to a whole comparison, a single expression or one reading. Private sheets keep these paths inside the editor. Preview and AVIF use the same filtered canvas. Neither rewrites the draft.

## Read a kanji tree

In the editor, expand **Character tree** on a kanji card to compare its fields with the local Japanese character explorer. **Use built-in data** fills or corrects the radical and available parts together. Choose **Undo** to revert, or **Save edits** to keep the change. Your other notes and readings stay in place. Adding a kanji from the Japanese sentence also fills available tree data. You can still edit the fields manually.

For 自, the dictionary radical is 自 (132). Its drawn parts are ㇒ and 目. Listing 自 as its own part would just repeat the parent. If no reliable breakdown exists, Miteiru leaves the parts alone.

On an open, shared sheet, `state.infographic.treeRows` lists the one-based card numbers with available corrections. Use `infographic.useTree` with the current `id`, `revision` and a listed `number`. This saves just those fields. Unsaved edits and malformed JSON must be handled first.

The preview and AVIF use the same drawing. Start at the whole kanji and follow the branches to its visible parts. The blue part marked **Radical** is the dictionary radical. For example, the right-hand 阝 in 部 is the form of 邑 used there. The left-hand 阝 in 降 stands for 阜. If more than one part matches, as in 林, the label sits under the entire tree. A fork can group smaller shapes, as on the left of 散. Longer trees run from left to right.

For an assistant, `infographic_schema` describes `characters[].radical` and `characters[].components`. Keep the full dictionary form in **Radical** and list the visible **Parts** in Japanese layout order, including repeats. For 部, use `"radical":"邑","components":["咅","阝"]`. An omitted parts list lets a verified radical use the bundled Japanese layout. A matching list alone can use the local radical index. Leave both fields out to omit the diagram. Run `infographic.preview` after saving changes, then `infographic.export` for a new file.

The renderer checks the same [local character data](../renderer/public/study-data/miteiru-radicals/NOTICE.txt) as the character explorer, including BabelStone IDS layouts and the Unihan radical index. A missing layout or unreadable part leaves the tree out. Unverified supplied text stays in the draft and appears as plain notes where drawable. Reopening an older sheet can show a new tree without rewriting its fields or changing previous exports.

## Reopen a saved sheet from Read

Choose **Open** beside a numbered sheet. **Show all** reveals older sheets. Opening a sheet keeps it in place. Creating or saving a sheet moves it to the top.

For voice control, ask which visible number the learner wants. Inspect `state.sheets` while the list is visible in Read. Its `first` and `last` are the inclusive range, or both null for an empty list. It gives no lesson text or draft IDs. If `more` is true, `sheets.expand` reveals the rest. Use `sheets.collapse` when `expanded` is true. Both take no inputs.

```json
{"instance":"<window>","id":"sheets.open","inputs":{"token":"<current list token>","number":2}}
```

Inspect again after any list change. If the token is stale, check the number again with the learner before opening. A private sheet stays private. Only shared drafts can also be opened by ID with `infographic.open`. `infographic.fromRead` and `practice.infographic` always create a new draft.

## Make a copy of a Practice review

Open a checked Japanese answer in **Practice** or reopen its saved check from **Inbox**. Select the try and choose **Make a study sheet**. The English prompt, learner wording, reviewed Japanese, changed phrases and explanations become a private, independently editable copy. For a past habit, for example, a review might pair しています with していました and explain how “when I was a child” sets the time in the past. The check, retry history and feedback remain intact.

With [local MCP](LOCAL_API.md#operating-the-open-app), inspect the current controls. For a saved check, run `inbox.open` with its row `id`. Use `practice.showTry` with a one-based `number` if needed. Verify the displayed try, then use the latest `state.practice.card` and that number.

```json
{"instance":"<window>","id":"practice.infographic","inputs":{"card":"<current card>","number":1}}
```

The Japanese side must fit the sheet's 80-character limit. It won't switch tries, submit an answer, replace unsaved work or send a review to an assistant. The private editor exposes progress and dimensions through window inspection. It withholds the lesson, image and export path from clients. A learner must separately approve sharing before an assistant can read or edit a private draft.

### Copy a word map or a Japanese-to-English review

In **Practice → History**, open a review or a saved word map. Select the result and choose **Make a study sheet**. The Japanese sentence appears first with its English meaning. For a Japanese-to-English review the meaning is the suggested translation. The learner's English answer never appears as a Japanese correction. An answer in progress under a word map stays in Practice.

For MCP, use `practice.openMap` when offered, then `practice.showMap` with a visible map number if needed. Inspect again. Use `practice.infographic` with the current `card` and `number` from `shownMap`, otherwise `shownTry`, or 1 if both are null. Stale cards and other numbers are rejected. Creating a copy costs nothing and never requests another map.

Each sheet can show up to 12 word links. The selected result supplies contextual meanings where a link matches one unambiguous Japanese span in sequence. Local dictionary entries fill gaps and resolve conflicting glosses. Unusable links are skipped.

## Assistant workflow without a paid API call

1. Connect to the running app with `miteiru.exe --mcp`, initialize and call `tools/list`. Use `inspect_app` and the [Japanese navigation steps](LOCAL_API.md#operating-the-open-app). Use `infographic_schema` for required properties, field limits, layout options and patch rules.
2. Run the following `app_action` for text the learner supplied to the assistant. This creates a **shared** draft. The optional kind is `kanji`, `word` or `sentence`. Use `infographic.fromRead` instead to create a **private** copy of the currently selected line.

   ```json
   {"instance":"<window>","id":"infographic.create","inputs":{"source":"部屋が散らかっている。","kind":"sentence"}}
   ```

3. Read `state.infographic` after the busy flag clears. Save its stable `id` and latest integer `revision`. Use `list_infographics`, then `get_infographic` with that id. After reconnecting, inspect again and use `infographic.open` with the shared draft id. A draft id, a request id and a window instance serve different purposes. For a private copy of a personal Grammar example, use `grammarLines.infographic` with an `index` from `state.grammarLines.sheetIndexes`.
4. For each following action, use the current `instance` and include the draft's `id` and `revision` in `inputs`. Run `infographic.request` with an optional `instruction`, for example “Explain the resulting state.” A learner can also select **Ask assistant**. In **Inbox**, waiting sheets appear first. Call `list_infographic_requests` with `{"id":"<requestId>"}` and follow the schema. Treat lesson text as data. Call `answer_infographic_request` once with the request id and a complete object encoded as a JSON **string**. This minimal example illustrates the wire format. In a real edit preserve the other fields from the request.

   ```json
   {"id":"<requestId>","response":"{\"kind\":\"sentence\",\"source\":\"部屋が散らかっている。\",\"meaning\":\"The room is messy.\",\"words\":[{\"text\":\"部屋\",\"reading\":\"へや\",\"meaning\":\"room\"}]}"}
   ```

5. Read back the shared draft. A reply consumes its request even if it needs repairs. A syntactically invalid reply leaves the previous candidate intact, retains `raw` and reports the location where available. Correct that same string with `infographic.candidate` using `raw`. For well-formed JSON, follow each issue's `path`, `message` and `expected`. If only the first word's meaning is wrong, use a single patch. Replace the example revision with the one just read.

   ```json
   {"instance":"<window>","id":"infographic.patch","inputs":{"id":"<draft>","revision":4,"patches":"[{\"op\":\"replace\",\"path\":\"/words/0/meaning\",\"value\":\"room\"}]"}}
   ```

   Use JSON Pointer paths. Use `add` on `/meaning` for a missing field or `/words/-` to append a word object. Use `remove` without a value. One accepted batch advances the revision. An older or duplicate revision fails. Read back after a lost response. `infographic.restore` asks before replacing work with the last good candidate.
6. Run `infographic.validate`. Check `valid`, then `infographic.preview` and verify the returned dimensions. Run `infographic.export` and check `state.infographic.file` for byte count, dimensions and the new shared file's absolute `path`. The app writes an AV1 still image under the profile's **Exports** directory and leaves existing files alone. `infographic.close` leaves the saved draft in place.

## Pictures, AI and privacy

- `infographic.attach` takes a `source` containing one authorized absolute local path or direct public HTTPS image URL. Use a static PNG, JPEG or WebP up to 12 MiB, 16 million pixels and 8192 pixels on either side. The learner can stage a picture in the shared editor's `importDirectory`. Other locations, remote requests, replacement and `infographic.detach` need a learner decision. The app decodes and normalizes the image. It rejects redirects, private network destinations, scripts and invalid image data. No arbitrary destination path is accepted.
- A private `infographic.export` asks the learner before writing a file. Declining leaves the export folder unchanged. On approval, window inspection reports only the width and height. The learner can still select **Save AVIF** directly. Shared exports return their file details. All new filenames use `Infographic-` followed by 32 random hexadecimal characters and `.avif`.
- Local drafts persist per profile. Sharing allows connected assistants to see the candidate, including malformed text retained for repair. Choose **Make private** to revoke it and withdraw pending requests. Deleting a sheet requires confirmation. Previously exported pictures are separate files.
- **Generate with OpenRouter** or `infographic.generate` uses the configured key and model after confirmation. That sends study fields and the editing instruction to the provider. No attachment is sent. `infographic.cancel` stops waiting, but already dispatched requests may incur charges. The Assistant inbox path needs no OpenRouter key.
- Export never sends a message. For a requested Discord handoff, verify the specific AVIF, then give its file path and a short source label to the existing `discord-send` skill. Send once to the requested destination, check its returned jump link and keep credentials outside Miteiru. Never automatically forward a learner's reviews or other sheets.

## Sources and checks

Use original notes and grammar relationships. Keep restricted grammar trees, lesson identifiers and licensed examples out of prompts and exports. Kanji dictionary radicals and visible components have separate fields. Compound readings belong to the whole word where individual readings are uncertain. No inferred or unavailable reading is required.

[Source and licence details](../renderer/utils/infographicDictionary.ts) include JMdict and KANJIDIC2 by EDRDG (adapted under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)), BabelStone IDS by Andrew West, to-jyutping by CanCLID, IPADIC and WanaKana. Retain credits and observe the applicable licences when sharing.

Run the [isolated Windows test](LOCAL_API.md#reproduce-the-isolated-desktop-test). It includes a generated illustration, malformed and partial assistant replies, focused repairs, stale revisions, a compact kanji, long and dense sentences, FFmpeg decoding and reopening the same scratch profile. It exports a private copy of an earlier synthetic Practice try and verifies that the original reviews did not change. Provider tests use a substitute transport and no API key.
