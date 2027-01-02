# Finding what Miteiru misreads

The dictionaries know which characters and words have more than one reading, so gaps can be found before a
learner meets them. This is the routine. [`languageGaps.ts`](../scripts/eval/languageGaps.ts) runs it on this
checkout's own build, without a profile, an installed pack or a running app.

```sh
bun scripts/miteiru-mcp.mjs --build                       # once: the addon and the language data
bun scripts/eval/languageGaps.ts sweep ja                 # dictionary words read differently on their own
bun scripts/eval/languageGaps.ts next yue --from 40       # the next characters or words to write sentences for
bun scripts/eval/languageGaps.ts edges yue --from 3000    # common words that lose a character to a neighbour
bun scripts/eval/languageGaps.ts read ja lines.txt        # how Miteiru cuts and reads a text, with first meanings
bun scripts/eval/languageGaps.ts scan vi lines.txt        # its words without a meaning, and its commonest first meanings
bun scripts/eval/languageGaps.ts check my-batch.txt       # every difference in a batch of sentences
bun scripts/eval/languageGaps.ts scores                   # Miteiru's own test sets
bun scripts/eval/languageGaps.ts see ja lines.txt --out new.json    # what a learner sees of each word
bun scripts/eval/languageGaps.ts compare old.json new.json hint     # what changed since an older build
```

- `sweep` and `next` go through the downloaded dictionaries, the most common words first. `next` lists the words with
  more than one reading, what each reading means and what Miteiru says of the word alone. Vietnamese has one reading
  per spelling, so there it lists words whose syllables are words too, where a cut can go wrong.
- `edges` puts each common word of Mandarin or Cantonese behind and before the short words its kind often meets, and
  prints the lines where a token runs over its edge: 好 before 感人 was cut 好感/人. Most of these pairs never meet in a
  sentence, so look for the ones people say.
- `read` and `scan` take any text, one line each, plain or `.gz`. Of a table they use the last column, and
  `--sample 20000` takes that many lines from all over it. Subtitles and [Tatoeba's sentences](https://tatoeba.org/downloads)
  show what people write. `scan` prints words and counts but no line of the text.

- `see` and `compare` show what a change did to plain text. Run `see` in this checkout and in one of `main` with its
  own build, on the same 15,000 lines or more, and compare `cut`, `reading`, `meaning` and `hint`. Look at the frequent
  changes first. Your own sentences can't show a rule that fires where it shouldn't: a lookup for オマエ once made
  every トム "to be rich in".

## A batch

A batch is a text file with one sentence per line. Words stand between spaces. Behind the bar come the
readings: a syllable for each Chinese character, or the kana of each Japanese word.

```
zh-Hans
他 转 了 三 圈 | ta1 zhuan4 le5 san1 quan1
谁 来 了 ？ | shei2/shui2 lai2 le5       # both are right
他 被 骂 了 | ta1 bei4 ma4 le5 | 被=passive   # what the first meaning of a word has to say
ja
一晩 で 乾いた | ひとばん で かわいた
vi
Hôm_nay tôi gặp Lan* .                    # _ is a space inside a word, * a name
```

`check` reports these differences: a wrong `reading`, a `boundary` where a token holds the end of one word and
the start of the next, a word without a `meaning`, a first meaning that lacks the `sense` behind the second
bar, and with `--all` a `light tone`. A finer or coarser cut is no mistake.

## The routine

1. **Find.** Take the next stretch from `next`, or lines a learner has met (`read` shows them as Miteiru does).
   Write one or two sentences for each use, in the way people write online, and mark the reading you expect. Look
   it up before you call Miteiru wrong: CC-CEDICT, CantoDict and JMdict are in the packs. Look at the first
   meaning as well, since a small popup may show no other.
2. **Fix the kind, not the sentence.** See the table below. A rule needs a second sentence where it must not
   fire.
3. **Keep the sentence.** Add it to [`tests/fixtures/language-gaps`](../tests/fixtures/language-gaps/), which
   [`languageGaps.test.ts`](../tests/languageGaps.test.ts) runs. Write your own sentences. Never copy a post, a
   subtitle or a chat line.
4. **Measure on a fresh batch.** A list you have fixed things for always looks good. Write 100 new sentences
   first, run them once, and count that run. A language is done when such a batch has at most two real mistakes
   and `scores` has not gone down.
5. **Compare the builds** before a change ships, as above.
6. **Never read the lines of a `*.test.jsonl` set.** `scores` prints totals for them. Tune on the dev halves.

| Language | What is wrong | Where it is fixed |
| --- | --- | --- |
| Mandarin | A word's own reading (局长, 洗发水) | [`buildMandarinWords.ts`](../scripts/data/buildMandarinWords.ts) makes the table from CC-CEDICT. Its `left` list holds the exceptions |
| Mandarin | One character, several readings (倒, 只, 教) | [`mandarinPolyphones.ts`](../main/language/mandarinPolyphones.ts), and [`mandarinUsage.ts`](../main/language/mandarinUsage.ts) where the meaning changes too |
| Mandarin | 得, 地, 着, 了, 过 | [`mandarinUsage.ts`](../main/language/mandarinUsage.ts) and [`mandarinParticles.ts`](../main/language/mandarinParticles.ts) |
| Mandarin | A word is cut apart, or two are glued together | [`mandarinWords.txt`](../scripts/data/mandarinWords.txt), see [the tokenizer](chinese-tokenizer.md#corrections-to-the-word-lists) |
| Cantonese | One character, several readings, and nouns with a changed tone (袋, 牌, 樣) | [`cantonesePolyphones.ts`](../main/language/cantonesePolyphones.ts), and [`cantoneseUsage.ts`](../main/language/cantoneseUsage.ts) where the meaning changes too |
| Cantonese | A word's own reading (表面, 咕嚕肉) | [`buildCantoneseWords.ts`](../scripts/data/buildCantoneseWords.ts). Its `spoken` list holds the words decided by hand |
| Cantonese | 到 after a verb: it works out, goes on until, or is so much that | [`cantoneseReach.ts`](../main/language/cantoneseReach.ts) |
| Cantonese | A word is cut apart, or two are glued together | [`cantoneseWords.txt`](../scripts/data/cantoneseWords.txt) and `buildCantoneseList.ts` |
| Cantonese | A rare word takes a character of a common one (買手/信) | The same file with a count, see [the tokenizer](chinese-tokenizer.md#corrections-to-the-word-lists) |
| Cantonese | Characters typed for their sound (左 for 咗, 翻 for 返), other forms (够, 猫) and misspelled words (傾計) | [`cantoneseSpelling.ts`](../main/language/cantoneseSpelling.ts). A line in simplified characters is read through its Hong Kong form, and [`cantoneseVariants.ts`](../main/language/cantoneseVariants.ts) pairs the two spellings Hong Kong uses (説, 說) |
| Cantonese | An ordinary word without a meaning (物種, 函數) | [`buildCantoneseMeanings.ts`](../scripts/data/buildCantoneseMeanings.ts), which takes it from CC-CEDICT |
| Japanese | One word, several readings (間, 止める, 描く) | [`ja-homographs.txt`](../native/rust/crates/miteiru-tokenizer/data/ja-homographs.txt), and `readings.rs` beside it for numbers, counters and what needs code |
| Japanese | A word the dictionary of 2007 lacks, or reads the old way (令和, 鶏肉) | [`japaneseWords.txt`](../scripts/data/japaneseWords.txt) and [`buildJapaneseWords.ts`](../scripts/data/buildJapaneseWords.ts) |
| Japanese | A rare entry wins over two ordinary words (行く方) | [`ja-costs.txt`](../native/rust/crates/miteiru-tokenizer/data/ja-costs.txt) |
| Japanese | The first meaning isn't the one the line has (はず, すごい, 着いたばかり) | [`japaneseUses.ts`](../main/language/japaneseUses.ts), for subtitles and for other programs |
| Japanese | A word in katakana for effect has no meaning (オマエ, サイフ) | [`katakanaWords.ts`](../main/language/katakanaWords.ts), one by one: most other katakana is a name |
| Chinese | The first meaning isn't the one the line has (被, 节食) | [`mandarinUsage.ts`](../main/language/mandarinUsage.ts) or [`cantoneseUsage.ts`](../main/language/cantoneseUsage.ts) with a hint for the use, and [`hintedSenses.ts`](../main/language/hintedSenses.ts) when the hint is worded unlike the dictionary |
| Vietnamese | A word without a meaning or with a rare one first (bia as tombstone), or a plain phrase taken for a word | [`vietnameseWords.txt`](../scripts/data/vietnameseWords.txt) and [`vietnamesePhrases.txt`](../scripts/data/vietnamesePhrases.txt), then [`buildVietnameseWords.ts`](../scripts/data/buildVietnameseWords.ts) |
| Chinese | An edge between two words in one exact spelling | `zhBoundaries.json` and `yueBoundaries.json` in [`main/dictionary/spoken`](../main/dictionary/spoken/) |
| All | Slang or a set phrase without a meaning | The [spoken dictionary](SPOKEN_DICTIONARY.md#adding-a-word) |
