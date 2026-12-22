# Miteiru character study data

The character explorer uses four local JSON files in
[miteiru-radicals](../renderer/public/study-data/miteiru-radicals/). The
common tier includes 33,965 characters, all 214 Kangxi radical heads, all
2,136 Jōyō kanji and the Hong Kong characters with a Unihan regional source.
The rare tier adds 69,033 records on demand. Together the two tiers cover
the 102,998 entries of the Unicode 17.0 radical and stroke index.

## A short study session

Open **Tools → Characters** in Study or select a character from a word in
the dictionary. The tree keeps the spelling you chose. Switching between
Mandarin, Traditional Chinese, Cantonese and Japanese changes which
readings and regional shapes you see first. Use **Related forms** to
change the spelling explicitly, especially for one-to-many conversions.

1. In **Tree**, open 清. Follow 氵 to 水 and then use **Back**. Select 青
   and look for other characters with the same sound clue.
2. In **Compare**, enter 清情. The sound clue stays the same and the
   meaning clue changes. In 情 both dots and the vertical stroke on
   the left belong to 忄. Select that group to open 心. Compare
   qīng and qíng, or cing1 and cing4.
   Try 陽都 next. Left 阝 stands for 阜 and right 阝 for 邑.
3. Use **Find** to look for a character by its visible parts. Choose
   **Practice** to answer questions about components and see the
   explanation after each answer.
4. Open **Historical account and sources** to see the earlier spelling
   and quoted analysis when available. The data and study modes work
   offline. Following a source link opens the original site.

### From a character to a word

Under **Words with 清**, choose a word to see its definition, an example
with the word highlighted and a translation when available. Select
**Look up ↗** to continue to the dictionary when its language matches
the tree. Try switching to Traditional Chinese, Cantonese or Japanese
to explore different words that use the same character.

The tree can show up to three words. The [opening pair](../renderer/utils/radicals/guideWords.ts)
has a short example for each reading profile. For 情, compare Mandarin
[心情](https://dict.revised.moe.edu.tw/dictView.jsp?ID=108828) (xīnqíng),
Cantonese [心情](https://words.hk/zidin/心情) (sam1 cing4) and Japanese
[感情](https://www.kanjipedia.jp/kanji/0003510400) (かんじょう).
Other examples come from the bundled spoken dictionary and
[optional study notes](STUDY_PACKS.md). When no source has a suitable
example the section stays hidden.

The [local index](../src-tauri/src/sys/langpack/study/examples.rs)
maps each character to short headwords in the selected region. It reads
the active pack's spellings on first use and loads individual example
sentences on demand. The pack checksum identifies the index, so updates
and rollbacks select the corresponding examples. Exact entries take
priority over converted variants. The index excludes personal notes.

### Looking up a part by ear

**Find → 214 radicals** accepts common names such as 三点水, 三點水 or
さんずい. Try typing `san dian shui`, `saam1 dim2 seoi2` or `sanzui`.
In **Combine parts**, enter `さんずい 青` to find 清. The name refers to
the left-hand component 氵. Entering 水 searches for the full visible
shape. A name can have multiple matches, including 木字旁 and 目字旁
for `mu zi pang`. Raw 阝 works on either side, while こざとへん and
おおざと specify left and right respectively.

The [component names](../renderer/utils/radicals/partNames.ts) cover
61 common forms and positions. They describe the modern shape and the
words people use to discuss it. Local names vary. The example beside
each name is checked against all four regional diagrams. On a character
page a name is shown only for the corresponding radical and position.
The radical's own page also shows the names of its positional forms.
When the active dictionary language matches, select the name to look
it up. In a dictionary entry choose **See in** to return to a worked
example. For a Japanese homophone the link can use an explicit written
form such as 木偏 to distinguish it from other words pronounced きへん.

These are original study labels. Common terminology and readings were
cross-checked against the installed JMdict, CC-CEDICT and CantoDict
headwords where available, with additional descriptive names for
parts the dictionaries omit. The Pinyin, Jyutping and kana describe
the **name of the part**, distinct from any reading of the character
that contains it. The notes do not assign historical meanings to
characters on the basis of these names.

The [Kangxi guide](../renderer/utils/radicals/kangxi.ts) covers all 214
entries with 95 variant listings and 678 distinct examples. Examples
include documented alternate assignments in Unihan. The
[character notes](../renderer/utils/radicals/insights.ts) add 82
individually sourced lessons on history, shape and pronunciation, with
links to CUHK's Multi-function Chinese Character Database, Unihan or
Shuowen.org. A suggestion can lead to further study even when a lesson
doesn't mention that pair. Compare uses a note for a pair only when its
text discusses both characters.

## How to read an analysis

For 清 the dictionary index is 85, 水. The visible left part is 氵. Andrew
West's regional glyph data supplies the diagram ⿰氵青. The received text of
the [Shuowen entry for 清](https://www.shuowen.org/view/7165) says
「从水青聲。」, identifying water as the meaning component and 青 as the
sound component. Modern readings can differ by language and by word.

The [entry for 情](https://www.shuowen.org/view/6672) says 「从心青聲。」.
In the modern spelling 忄 is the left form of 心, radical 61, and 青
is the sound component. In Compare, each 木 in 林 has its own button.
Hovering over a component highlights its counterpart on the other
card only if the match is unambiguous. The dictionary filing key
does not change a sound link. In 靖 the sound clue opens 青, even
though the canonical radical head is 靑.

Regional diagrams sometimes use another character to represent an
outline. In the Traditional Chinese, Hong Kong and Japanese layouts
for 空, 宂 represents the top shape of 穴. Its button opens 穴. The
independent character 宂 has its own entry. The modern meaning label
requires the source, the position and the radical assignment to agree.

These distinct fields allow a shape to remain useful when an older analysis
would be misleading. The Japanese form 読 visibly contains 売. The cited
entry for 讀 refers to 賣. Only the historical field retains that old sound
analysis. The earlier character 听 and the simplified spelling of 聽 have
different histories, so the merged spelling gets a diagram and a modern
recognition tip without a historical sound label.

### What the sources support

| Information | Source and treatment |
| --- | --- |
| Index and strokes | [Unihan 17.0](https://www.unicode.org/Public/17.0.0/ucd/Unihan.zip) supplies the first and alternate numeric assignments in `kRSUnicode` and the default `kTotalStrokes`. [CJKRadicals](https://www.unicode.org/Public/17.0.0/ucd/CJKRadicals.txt) maps each number to the canonical unified form. Regional suffixes share the same Kangxi number. Local dictionary conventions and handwriting counts can differ. |
| Readings and glosses | `kMandarin`, `kCantonese`, `kJapanese` and `kDefinition` give representative readings and a short English gloss when available. [CanCLID](https://github.com/rime/rime-cantonese/blob/259f0e48bba840c3a2e0d117539e96937f3d89bc/jyut6ping3.chars.dict.yaml) adds single-character readings from its principal and 5% groups. A small reviewed list puts spoken Cantonese readings such as 諗 nam2 first. The order serves study, and a particular sentence may need a different reading. |
| Variants | Direct Unihan simplified, traditional, Z-variant, name and Jōyō links plus [OpenCC](https://github.com/BYVoid/OpenCC/tree/907bfcbbd3aae86ff04bc8eaca67c8af03108ddf/data/dictionary) Japanese, Taiwan and Hong Kong variant dictionaries. Compatibility code points lead to the unified form. Related spellings can represent different senses. The builder avoids transitive merging. |
| Layout | [BabelStone IDS for Unicode 16.0](https://www.babelstone.co.uk/CJK/IDS_16.TXT), dated 2024-09-08, provides primary diagrams for 95,878 characters. The builder chooses the mainland glyph when present and otherwise the first official source. Explicit Hong Kong, Taiwan and Japanese differences override it. Section 6 supplies replacements for selected numbered pieces. Some shapes are schematic, and the local font can differ. |
| Historical text | [Shuowen.org](https://github.com/shuowenjiezi/shuowen/tree/6553a350763ce4feca2c5d1cc2cad7e594dc2975) supplies 12,579 historical links to 9,510 distinct entries. Each quote preserves a short clause from the headword or an explicitly named variant. This records an early dictionary's account. Modern paleography can disagree. The builder excludes later commentaries, ambiguous duplicate headwords and malformed clauses. |
| Sound and meaning | 6,949 paired labels. For the automated set, an explicit `从X Y聲` clause must align with two visible parts. Positional forms such as 氵 are matched locally, with special handling for 阝 and 月. The sound component must itself be visible. The 23 additional pairs in [reviewed.json](../scripts/data/radicals/reviewed.json) are modern learner cues, including spoken Cantonese 嘢 and 嚟. They create no historical quotations. |
| Recognition tips | 80 short original notes in [reviewed.json](../scripts/data/radicals/reviewed.json) show differences in stroke position, familiar examples and script changes. These are learning aids. |

The study lists support ordering related examples. Japanese uses direct 2010
Jōyō entries, excluding redirects. Cantonese uses the 2,632 Hong Kong
`kGradeLevel` entries in ascending order. Mandarin uses the 5,089
`kFrequency` entries in [Unihan 15.1](https://www.unicode.org/Public/15.1.0/ucd/Unihan.zip).
Unicode later removed that provisional property. It is only a ranking aid,
with no claim about current spoken usage or proficiency.

## Data contract

Both tiers use version 1. Keys are individual Unicode code points, including
characters beyond the Basic Multilingual Plane such as 𠺝. Iterate strings by
code point. Missing strings are empty or omitted at the end of a tuple.

| File | Field | Meaning |
| --- | --- | --- |
| index.json | radicals | A Kangxi number maps to the canonical unified form. |
| index.json | characters | Each tuple holds the primary radical number, strokes, variant characters, Mandarin, Cantonese, English, and Japanese kana. Readings are space separated. |
| index.json | alternateRadicals | Additional distinct numeric assignments by character. |
| index.json | scripts | The strings traditionalOnly, simplifiedOnly and japaneseForms support display preferences. Chinese direction uses a single non-self mapping with no competing direction. Japanese forms come from unambiguous OpenCC pairs. Shared spellings can appear in both a Chinese list and Japanese. |
| index.json | familiar | Common tier only. The zh, yue and ja strings support ranking. |
| structures.json | characters | Each tuple holds the prefix IDS, visible meaning part, visible sound part, formation category and optional recognition tip. |
| structures.json | overrides | The ja, yue and zhHant maps override the base diagram. An explicit empty string suppresses an unavailable regional diagram. |
| structures.json | historical | Each tuple holds the cited headword, Shuowen.org entry number, quote, historical meaning part and historical sound part. The cited headword can differ from the selected spelling. |

The rare files have the same layout and the prefix `rare-`. The common
tier includes the closure of its diagram components, variants and referenced
historical components. Unsupported diagrams stay empty. In particular,
subtraction, unencoded pieces, approximate variation markers and self
references never become live component links.

## Rebuild and verify

Use Python 3.10 or newer and Bun from the repository root.

```sh
python scripts/data/radicals/build.py
python scripts/data/radicals/build.py --offline --check
bun test tests/radicalData.test.ts tests/radicalExplorer.test.ts tests/radicalInsights.test.ts tests/kangxiRadicals.test.ts
```

The [builder](../scripts/data/radicals/build.py) uses the Python standard
library. Its first run downloads SHA-256-pinned inputs to
`dist/radical-work/data`. Set `--cache` for another location. A changed
source fails verification. Review upstream changes, terms and generated
coverage before updating a pin. The packaged app reads local files and
does no source downloading.

The four JSON files ship with [source credits and licence texts](../renderer/public/study-data/miteiru-radicals/NOTICE.txt).
Keep them together when redistributing the assets.

### Checking the tree and Compare

```sh
bun test tests/radicalInk.test.ts tests/radicalExplorer.test.ts
bun scripts/eval/radicalExplorer.ts
```

The evaluator loads the packaged common and rare tiers. For each reading
profile it checks tree expansion, component destinations, repeated and
nested parts, sound and meaning labels, bundled word examples, and
comparisons with linked spellings, components and representative relatives.
It checks that a pronunciation tip refers to readings visible on both
cards. These checks can catch inconsistent links and labels. They cannot
establish the historical accuracy of a source.

The [drawing code](../renderer/components/Radicals/CharacterInk.tsx)
renders the local glyph at several weights. It keeps connected strokes
together and compares candidate groups with the shapes of the components
in the same font stack. It checks separate marks such as both sides of
忄, the two strokes of 刂, and the four dots under 魚. A closed 囗 must
surround all the interior ink. Side-by-side and stacked groups must keep
their order throughout the glyph. Color, hover and click use the same
map, with a small allowance around the ink.

Some fonts join strokes, some layouts overlap, and some characters have
no verified diagram. Uncertain splits stay monochrome. The labeled
buttons still work wherever the diagram supplies a destination. The
desktop smoke test checks the installed fonts in all four profiles on
情, 利, 林, 芯, 喜, 杉, 空, 亘 and 國. Its `languages.value.colored`
field lists the characters that the local webview could split.
