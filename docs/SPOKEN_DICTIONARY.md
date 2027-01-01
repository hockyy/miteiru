# Spoken Japanese, Cantonese and Mandarin

The player and headless language tools supplement the ordinary dictionaries
with casual speech, internet slang, games and livestreams. The app includes
an offline `spoken` pack built from [these sources](../main/dictionary/spoken/).
It can be updated independently of the app. The optional [study notes](STUDY_PACKS.md)
provide longer explanations, grammar and translated examples.

## How a phrase gets a definition

The native tokenizer receives reviewed vocabulary, including Japanese
inflection tags, when the language loads. After analysis Miteiru can
correct reviewed Chinese boundaries and take the longest eligible spelling
starting at each token boundary, so 風呂キャンセル界隈 stays together even though
風呂キャン also has an entry. A match cannot split a longer token, span a space
or punctuation mark, or consume a learner's custom token. That also means a
phrase can be missed when the tokenizer groups its last character with the next word.
Matching uses the written form. Selected aliases cover spelling differences
such as Tシャツ and Ｔシャツ, and capitalization in mixed Hong Kong loans
such as cap圖 and CAP圖. The original subtitle text stays intact.

For Japanese, the optional `spellings` array on a word or phrase lists
reviewed alternatives that share its reading and lesson. For example,
強ぇー and つえぇ both open つえー. Search and Shift-click try the exact
spelling first. Keep separate entries for forms with a different reading
or meaning. The pack check tokenizes each alternative alone and in the
entry's example, then checks the reading, hint and lookup target.

The supplement normally supplies a definition when the word index lacks
the exact spelling. A reviewed Chinese entry can also supply a missing
everyday sense of an existing reading, or an additional Cantonese reading.
The regular entries remain available. Character information, such as
strokes for 畀, stays available separately.
The word popup shows a reading, definition and example. Subtitles use a compact
English hint. The language tools label these results `Miteiru`.

## Words the packs already contain

[`jaPhrases.json`](../main/dictionary/spoken/jaPhrases.json) and
[`yuePhrases.json`](../main/dictionary/spoken/yuePhrases.json), along with
[`zhPhrases.json`](../main/dictionary/spoken/zhPhrases.json), give existing
headwords a conversational example, an English translation and a short hint.
JMdict, CantoDict and CC-CEDICT keep their definitions and original IDs.

- A lexical compound such as コメント欄 or 唔好意思 can be opened with one click
  even when the native tokenizer returns several words.
- A productive expression such as 気にしないで or 睇下 has a `parts` array. Its
  words stay selectable. When meanings are on, one English hint can span
  those words in Learn, the primary subtitles and scrolling lyrics. Click
  “don't worry about it” to look up 気にしないで, or click 気 for the word.
  Each word keeps its reading and right-click action. The original tokens
  also stay separate for frequency counts and exports.
- The shared hint needs an analyzed line and must fit the learner's length
  setting. Personal definitions, contextual hints and AI token edits take
  priority. The player falls back to individual hints when needed.
- Click 気 or 睇 and look under **In conversation** in the popup.
  Expressions in the line appear in text order, followed by related terms.
  Nested matches prefer the longer expression. Separate occurrences of
  唔得 and 得唔得 can both appear. The examples are written for the dictionary.
  Phrase matching stays local and never copies the subtitle into an example.
- The matcher respects personal entries and counters. There is a separate
  correction for the native token 嘅嘢. With the reading ge3 je5 after a
  possessor or verb, as in 我買嘅嘢, the learner can select 嘅 and 嘢 separately.
  The dictionary also lists a distinct expression read ge2 je5.

## Readings and hints

The Japanese suffix matcher can recover a dictionary verb from a derived
IPADIC form when the pack confirms the verb class. For example, 勝てない
opens 勝つ. A verb already listed in the pack, such as 切れる, keeps its own
entry. The subtitle hint can show ability, negation or desire. 読まなかった
gets “didn't read”, 読めなかった gets “couldn't read” and 読みたい gets
“want to read”. Ambiguous forms can retain the base sense with a negative
marker. Short lexical kana such as ゲーム are eligible for hints. Particles
and clipped syllables are filtered separately.

For katakana adjectives, the parser checks the whole spelling and its adjective
tag before choosing word boundaries. ラグいって言った keeps the quotation
particle って, and ヤバい人 reads 人 as ひと. A small set of adjective hints
also follows inflection. 悪くない shows “not bad” and ラグくなかった shows
“wasn't laggy”. The headwords remain 悪い and ラグい.

Mixed Japanese numerals retain their original spelling and can have a
composed reading and numeric value. For example, 100万 is read ひゃくまん
and means 1,000,000. A following counter can also change the reading.

Mandarin supports Simplified and Traditional spellings. 点 can mean
“order” in 点了两杯咖啡, “some” in 喝点咖啡 or “tap” in 点播放.
吃鸡 can refer to a battle royale game, while 吃鸡肉 refers to food.
The matcher uses nearby words and keeps the spelling used in the line.
Pronunciation also depends on context. In 这次得抓住机会,
得 is děi (“must”). In 得了冠军 it is dé (“win”).
The [Mandarin usage rules](../main/language/mandarinColloquial.ts)
distinguish these cases. Ambiguous uses can still need a manual lookup.

The native Cantonese tokenizer checks the next word before choosing a compound.
你好 stays together in a greeting, while 你好叻 becomes 你 / 好 / 叻. 會試
can mean an imperial examination, but 我會試下 becomes 我 / 會 / 試 / 下.
The spoken matcher also leaves 唔 / 係 / 喎 separate so that 係喎 “oh, right!”
doesn't turn a correction into agreement.

Neighbouring tokens help distinguish 正 in 好正 (zeng3, “awesome”) and
正喺度 (zing3, “now”). In 呢條片, 片 is a video (pin2). 畀 can mean
“give” in 畀我啲時間, “let” in 畀我試 or mark a passive in 我畀隻蚊咬咗.
Each usage has its own cache key. Manual definitions still take priority.
In 仲爭少少 (“still a bit short”), 爭 has the spoken reading zaang1.
In 競爭, the same character keeps the reading zang1. The hints for 殘局
distinguish a chess endgame, the last fight in a round and the aftermath
in 執殘局.

The subtitle hints for 十蚊 and 隻蚊 distinguish money and an insect.
The dictionary panel keeps the full senses, including “mosquito”. It
can put a matching definition first when all occurrences of the word
in the line agree. If the same line contains both uses, the panel keeps
the pack order. The language tools can still rank each occurrence separately.

CantoDict marks some changed tones with an asterisk. The player and language
tools read `dou3*2` as `dou2`. They treat a semicolon between full readings
as a separator between alternatives, as in 返嚟. For 即時重播 the pack lists `cung5` for 重,
while [Words.hk](https://words.hk/zidin/重播), the
[Rime Cantonese word list](https://github.com/rime/rime-cantonese/blob/259f0e48bba840c3a2e0d117539e96937f3d89bc/jyut6ping3.words.dict.yaml)
and the reading engine support `cung4`. The popup labels both readings while
the pack matches the recorded `packReading`. The language tools report the
disagreement through `reading_check`.

## Adding a word

1. Check the core dictionary and spoken pack, including kana or alternative Chinese
   spellings. Check the expression in context. A name, an inflection or an odd
   translation can look like a missing word.
2. For a missing word, add a unique `surface`, `reading`, `meaning`, `hint`
   and original `example` containing the spelling. Keep the hint within both
   24 characters and seven characters per written character. Explain register,
   including whether a term is vulgar or insulting. For an inflecting Japanese
   verb or adjective, add only the base form with IPADIC `pos` and JMdict
   `partOfSpeech`. Use `misc: []` for a neutral register. See 呼び続ける and
   メロい for examples. These tags load from the spoken pack at runtime.
   A change to the Rust algorithm requires a new native build.
   For a pack phrase use the phrase file instead, with a `translation` of
   the example and, where needed, `parts` that concatenate to the surface.
   The popup uses each actual token's spelling and dictionary form, so clicking
   しないで can open する and still suggest 気にしないで. Partial words do not match.
3. Use hiragana for Japanese, retaining ー. Use one lowercase numbered
   Jyutping syllable per character for Cantonese, allowing a Latin run
   to stand for a single syllable in mixed spellings like cap圖.
   For Mandarin, use numbered Pinyin, with 5 for neutral tone. Add
   `traditional` and `traditionalExample` when appropriate. Single characters keep the
   tokenizer reading by default. List other accepted pronunciations in
   `otherReadings`. Only set `preferReading` if the default reading does not fit
   the standalone word, as with the greeting 嗨.
4. Review [the builder input](../scripts/data/spokenSource.ts) for optional
   spelling, reading and boundary tables. A proposed split should preserve
   the original text, survive both scripts and leave personal entries intact.
   Add a test for a similar sentence where the split would be wrong.
5. Run the checks below. The native check needs the Rust addon and staged
   Japanese, Cantonese and Mandarin assets. Run `bun run build:headless`
   once to stage downloaded assets. If a core dictionary gains the same
   headword, review the new entry and retire the duplicate. Follow the
   [revision process](STUDY_PACKS.md#prepare-a-data-only-update) before distribution.

```sh
bun test tests/spokenTokens.test.ts tests/spokenLookup.test.ts tests/spokenCoverage.test.ts tests/learnerPhrases.test.ts tests/learningGlosses.test.ts
cargo test --release --manifest-path native/rust/Cargo.toml -p miteiru-tokenizer -p miteiru-langdata
cargo build --release --manifest-path native/rust/Cargo.toml -p miteiru-node
bun scripts/eval/spokenCoverage.ts --examples
bun run build:study-packs
bun run check:study-packs dist/study-packs
```

To look for gaps instead of waiting for one, see [Finding what Miteiru misreads](LANGUAGE_GAPS.md).

The native check verifies text reconstruction, token boundaries, readings and
top popup results against the staged packs. For single units it also checks the
renderer lookup and hint length. For split expressions it checks the sequence
of parts, shared hint and whole phrase's dictionary entry.

## Reviewing translated dialogue

Put one UTF-8 JSON object per line in a local file. Each row needs a string
`id` and at least one of `ja`, `yue` or `zh`. Use the same IDs and translations
for every run. For example, a row might look like this.

```json
{"id":"demo","ja":"今のジャスガ、見た？","yue":"頭先嗰下完美防禦，你睇唔睇到？","zh":"刚才那个完美防御，你看见没？"}
```

```sh
bun scripts/eval/spokenCoverage.ts dist/translations.jsonl dist/coverage
```

Set `MITEIRU_SPOKEN_PACK` to the built spoken file to test the packed bytes.
By default this scanner uses the authoring data. The headless app uses its
own seed and the newest verified compatible revision in the selected profile.

The scanner uses the app's analyzer and exact lookups with a read-only pack
and an empty profile. Each language gets a token file keyed by ID and a
summary with example contexts. Inspect `missing` for individual words and
`bigrams` for possible split expressions. `compounds` includes known words the
tokenizer split. Inspect `unresolvedForms` for an apparent inflection whose
lemma has no entry. Keep the input and reports local because both can contain dialogue.

The `hints` summary counts tokens containing Han, hiragana or katakana.
`skipped` means the renderer requests no hint, `blank` means a lookup yielded
no hint, and `tooLong` means a result exceeds the default learning-mode limit.
`fits` counts the remaining individual word hints before grouping.
`shared` counts the phrase hints that span several buttons. `displayed`
counts those once each plus the individual hints outside them. A shared
hint can appear even when none of the component words has a hint. Use
`linesWithHint` for a comparison that keeps its denominator when token
boundaries change.

Counts measure dictionary matches. They do not establish translation quality,
native usage frequency or a correct sense in every context. Very common particles
such as 啊 can dominate the totals. Review multi-character hits separately.

## Usage references

Translated dialogue suggests candidates. Check their usage independently
and write new definitions and examples. Useful references include
[Rakuten on X replies](https://network.mobile.rakuten.co.jp/sumakatsu/contents/articles/2024/00112/),
[Japanese student slang surveys](https://www.koukouseishinbun.jp/articles/-/16724),
[streaming terminology](https://vtuberquest.com/8726),
[Words.hk on 世一](https://words.hk/zidin/世一) and
[CanCLID's Cantonese pronunciation data](https://github.com/CanCLID/rime-cantonese).
Public X posts indexed by Yahoo Japan provide examples of current spellings such
as [空リプ](https://search.yahoo.co.jp/realtime/search?p=空リプ),
[ドパガキ](https://search.yahoo.co.jp/realtime/search?p=ドパガキ),
[乜水](https://search.yahoo.co.jp/realtime/search?p=乜水) and
[唔係掛](https://search.yahoo.co.jp/realtime/search?p=唔係掛).
Search results change with time.
