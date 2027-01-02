# Offline study packs

## Try a lesson

1. Download your usual dictionary in **Home → Downloads → Dictionaries**.
2. Under **Optional study notes**, choose **Download** beside Japanese,
   Mandarin or Cantonese. Pick just the languages you study. Mandarin includes
   Simplified and Traditional spellings in one download.
3. Click a word in a subtitle or in Learn. Try あるある, 有一说一 or 放題.
   Open **My Notes** and look for the **Study pack** badge. Select a related
   word to look it up. Some links lead to regular dictionary entries.
4. Choose **Edit a copy** and **Save** to personalize the lesson or include it
   in your Anki export. A saved note takes priority. **View pack** and
   **My copy** let you compare the two. **Delete my note** removes the saved
   copy after confirmation and reveals the pack lesson if one is available.

Mandarin lessons with two forms have **Simplified** and **Traditional**
buttons. Try 学习 and 學習. The buttons switch the headword, examples and
related terms together. Exact spellings get first priority where two words
could otherwise be confused. Some entries apply only to Traditional text.

The [spoken dictionary](SPOKEN_DICTIONARY.md) comes with the app. It adds
colloquial definitions, readings and phrase hints to the core dictionaries.
The optional notes add longer explanations, grammar and translated examples.
Neither feature needs an API key. The examples are AI-assisted and may contain
errors, especially where a word has several senses or regional uses.

### More ways to study

- In **Study a text → Tools → Characters**, try 清. Explore the parts, compare 情,
  and choose a word under **Words with 清**. Installing notes expands the
  pool of examples. See [Character study](RADICAL_DATA.md).
- In Japanese, open **Study a text → Tools → Grammar** to search by Japanese, romaji or
  English. Filter by JLPT level and try **Practice examples**. All 831
  points have a pattern, a tip and a translated example with a practice gap.
  For 377 points, **Grammar in this line** can also highlight a match in
  a subtitle or a passage you are reading.
  **Save line** keeps the example with the point. Use **Saved** and
  **Practice lines** to revisit your own sentences. Matching is conservative,
  so search is useful even if a pattern was missed.
- Saved grammar lines are stored separately from generated examples. Optional
  generation uses OpenRouter and can send existing generated examples when
  you ask for more. The grammar prompts omit your saved lines.

## Updates and offline installation

In **Home → Downloads**, choose **Check for pack updates** to ask GitHub about
new study revisions. Choose **Update** on the packs you want. Each one is
a complete replacement for that pack. For example, updating Mandarin notes
leaves Japanese notes and the Mandarin core dictionary in place. Follow
**Reload now** after a spoken dictionary change so the page and the
tokenizer use the same revision.

For a machine without internet access, open the app release’s
`language-packs.json`. If a pack lists a `releaseTag`, get the file from
that earlier release. Otherwise use the current release. Copy the matching
`Miteiru-language-<id>.mtrpack` files to the offline computer and choose
**Install from a file…** for each one. The file must match a checksum the
app recognizes. A standalone revision published after the app requires an
online update check to learn its checksum in that session.

**Restore previous** appears when a previous verified revision is available
locally. It discards the active downloaded revision. The app retains its
original spoken dictionary as a fallback. **Remove** on an optional notes
pack removes its downloaded revisions. Updates, restoration and removal
leave your saved notes and personal dictionary alone.

## English subtitle lookups

Choose **English dictionary and notes** in **Home → Downloads → Study notes**,
or click a word in an English translation track to download the pack in the player.
Click a form like *written* to find *write* and explore its other tenses. Choose
*happy* to see words built with prefixes and suffixes. Names, recent slang and
specialized words may have no entry. Personal notes stay on your device if you
remove the dictionary.

The optional `notes-en` pack has a separate dictionary format. It updates
through the desktop manifest. The four revisioned study packs below continue
to support independent updates.

## What ships where

The notes packs are those of 8.11.2. Adding [category metadata](DATA_FORMAT.md#schema-compatibility)
changed their file hashes, so they advanced from r2 to r3. The public 8.11.1 files remain usable as schema v1.

| ID | Revision | Contents | Compressed bytes |
| --- | ---: | --- | ---: |
| `spoken` | 3 | 5,421 definitions and phrases across three languages, and 3,900 words for Cantonese and Vietnamese | 535,150 |
| `notes-ja` | 3 | 6,115 lessons and 18,346 translated examples | 1,447,741 |
| `notes-yue` | 3 | 6,120 lessons and 18,364 translated examples | 1,430,343 |
| `notes-zh` | 3 | 6,187 lessons and 18,573 translated examples | 1,832,466 |

Revision 3 of `spoken` comes with 8.13.1. It adds corrections to all three languages, 1,600 Cantonese words that
CantoDict lacks and a Vietnamese part: 2,300 words, and how common words are, which the tokenizer uses. Older apps
ignore what they don't know.

The three notes packs total 4,710,550 bytes for 18,422 lessons and
55,283 translated examples. The Mandarin count includes 6,176 lessons with
parallel Traditional data and 11 Traditional-specific entries. A parallel
spelling counts once.
Revision 2 improves the first example shown for selected headwords in
the character tree. It also corrects Traditional spellings such as 髮型
and distinguishes locative 裡 from 里 in distance expressions.
Each notes pack must have at least 6,000 headwords. The builder caps each
of the four compressed packs at 10,000,000 bytes.

The app supplies the tokenizer algorithms, matching rules, grammar study
code and character diagrams. The spoken pack supplies vocabulary and
reviewed data such as readings, phrase parts and word boundaries that the
installed algorithms understand. New code or a new incompatible format
requires an app release. A compatible vocabulary or lesson correction
only needs a new revision of the affected pack.

## Edit, build and verify

The [notes directory](../main/dictionary/notes/) contains UTF-8 JSON Lines.
One line holds one lesson. Its `term` becomes the table key. The other fields
include `definition`, `usageNote`, `grammar`, `examples` with `sentence` and
`meaning`, and up to two distinct `relatedTerms`. For new lessons write at
least three different short examples, include the exact spelling in one,
and check the headword and links in the app. Aim for a practical contrast,
register cue or useful collocation in each lesson.

For paired Mandarin entries keep the `traditional` term, sentences and links
aligned. Supply overrides for meanings or explanations where spelling
alone would change the sense. Use `"script":"Hant"` for an independent
Traditional entry. See [the schema](../main/dictionary/studyPacks.ts)
and [the native reader](../src-tauri/src/sys/langpack/study.rs).

From the repository root with the language assets downloaded, run

```sh
bun run build:headless
bun run build:study-packs
bun run check:study-packs dist/study-packs dist/study-review
bun test tests/studyPacks.test.ts tests/studyUpdates.test.ts
cargo test --manifest-path src-tauri/Cargo.toml --lib langpack
```

The check compares every packed value with its source, resolves headwords
and links against the app dictionaries, and reconstructs the sentences
with the native tokenizer. It checks both Mandarin scripts, spoken examples,
component name links and grammar examples. Each lesson needs at least one
highlighted example. Review the optional `*.review.jsonl` output for other
forms and partial matches. A substring inside an unrelated word should
remain unmarked.

To exercise installation and lookup with these exact files in a temporary
profile, run the following in PowerShell. For each installed notes pack
the test opens every character in the native example index, including
both Mandarin scripts. It checks each card against its lesson, including
the definition and the translation for that sentence.

```powershell
$env:MITEIRU_STUDY_PACKS = (Resolve-Path dist/study-packs).Path
cargo test --manifest-path src-tauri/Cargo.toml --lib real_study_packs_install_and_load_offline -- --ignored --nocapture
```

### Prepare a data-only update

1. Keep the most recent published manifest as a baseline. Use either the
   full release's `language-packs.json` or a complete `study-packs.json`
   that includes any subsequent standalone revisions.
2. Increment each changed ID in
   [studyRevisions.json](../main/dictionary/studyRevisions.json). Build
   and verify all four packs. The `--spoken-only` development option
   writes a reduced manifest and is insufficient for staging updates.
3. Run `bun run stage:study-updates <previous-manifest> <empty-folder> [current-manifest]`.
   The default current manifest is `dist/study-packs/study-packs.json`.
   The [stager](../scripts/data/stageStudyUpdates.ts) checks headers,
   sizes, SHA-256 and revision consistency. It writes only changed revisions
   to the empty folder. It never uploads files.
4. For a standalone publication, attach the staged files with their exact
   names to the official GitHub release tagged `study-packs-v1`. For example,
   `Miteiru-language-notes-zh-v1-r2.mtrpack` is revision 2 of Mandarin
   notes. Keep each revision immutable. Retain the new complete manifest
   for the next update. Regular app releases build the four packs with
   `bun run build:language-packs` and use the unversioned filenames.

The [update reader](../src-tauri/src/sys/langpack/study/catalog.rs) accepts
uploaded assets for supported IDs on the designated public release. It
requires the GitHub SHA-256 digest and chooses the highest compatible
revision per ID. A missing release leaves the app manifest in effect.
Conflicting bytes for the same revision are rejected. SHA-256 checks the
download against the expected bytes. Windows publisher signing applies
separately to the application. See [Data format](DATA_FORMAT.md#language-packs)
for storage and verification.

## Selection, evaluation and credits

Miteiru contributors wrote AI-assisted teaching notes and examples for
these packs. The notes are available under
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
The spoken supplement is available under
[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/), except for two lists. Its
`yue.words` are entries of [CC-CEDICT](https://cc-cedict.org/), shortened, and its `vi.words` are entries of [Wiktionary](https://en.wiktionary.org/wiki/Category:Vietnamese_lemmas), extracted by
[kaikki.org](https://kaikki.org/dictionary/Vietnamese/) and shortened. Both stay under
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
Credit Miteiru contributors, link the applicable licence and identify
changes when adapting the material. The core dictionaries, grammar catalogue
and [character study sources](RADICAL_DATA.md) retain their own terms.

Word selection combined everyday situations, character families, learner
levels and word counts. Test inputs included privately translated gameplay
dialogue and samples of the following resources.

- [Tatoeba](https://tatoeba.org/en/downloads), sentences by contributors
  in Japanese, Mandarin and Cantonese.
- The [Hong Kong Cantonese Corpus](https://github.com/fcbond/hkcancor)
  by K. K. Luke and M. L. Wong, accessed with
  [PyCantonese](https://github.com/jacksonllee/pycantonese) by Jackson L. Lee and contributors.
- [OpenSubtitles](https://www.opensubtitles.org/) through
  [OPUS OpenSubtitles](https://opus.nlpl.eu/legacy/OpenSubtitles.php),
  using v2024 monolingual samples for Japanese and Mandarin.
  See Pierre Lison and Jörg Tiedemann,
  [OpenSubtitles2016](https://aclanthology.org/L16-1147/).
- Miteiru's installed dictionaries, Japanese level and frequency data,
  and Mandarin HSK list, credited in the [README](../README.md).

The packs contain teaching material. Source transcripts, corpus archives
and evaluation reports stay outside the packs. A match rate depends on the
topic, script, tokenization, repetition and how names are counted. A
dictionary hit, a matching study note and a correct explanation in context
are different checks. A word count alone cannot guarantee coverage of
everyday conversation.
