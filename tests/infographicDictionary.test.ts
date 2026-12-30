import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import path from "node:path";
import {test} from "node:test";
import {jmdictImport, type JmdictWord} from "../main/dictionary/jmdictDb";
import {kanjidicImport} from "../main/dictionary/kanjidicDb";
import {enrichInfographic, INFOGRAPHIC_DICTIONARY_CREDIT, INFOGRAPHIC_DICTIONARY_SOURCES,
  type InfographicDictionaryDeps} from "../main/infographic/dictionary";
import {validateInfographic} from "../main/infographic/model";
import type {Structures} from "../renderer/utils/radicals/data";
import {memoryDictionary} from "./helpers/memoryDictionary";

// Small selected and adapted JMdict/KANJIDIC2 records © EDRDG, CC BY-SA 4.0.
// See INFOGRAPHIC_DICTIONARY_SOURCES for source and licence links.
const structures: Structures = JSON.parse(readFileSync(
  path.resolve(__dirname, "../renderer/public/study-data/miteiru-radicals/structures.json"), "utf8"));
const sentence = "部屋が散らかっている。";
const token = (origin: string, hiragana: string, pos = "名詞-一般", basicForm = origin) =>
  ({origin, hiragana, pos, basicForm});
const tokens = [token("部屋", "へや"), token("が", "が", "助詞-格助詞-一般"),
  token("散らかっている", "ちらかっている", "動詞-自立", "散らかる")];

function word(id: string, text: string, reading: string, pos: string, meaning: string): JmdictWord {
  return {id, kanji: text ? [{text, common: true, tags: []}] : [],
    kana: [{text: reading, common: true, tags: [], appliesToKanji: ["*"]}],
    sense: [{partOfSpeech: [pos], appliesToKanji: ["*"], appliesToKana: ["*"], related: [], antonym: [],
      field: [], dialect: [], misc: [], info: [], languageSource: [], gloss: [{lang: "eng", text: meaning, type: null}]}]};
}

const words = memoryDictionary(jmdictImport, {version: "1", dictDate: "test", dictRevisions: [], tags: {}, words: [
  word("1499320", "部屋", "へや", "n", "room"),
  word("1197760", "蛾", "が", "n", "moth"),
  word("2028930", "", "が", "prt", "indicates sentence subject"),
  word("1303430", "散らかる", "ちらかる", "v5r", "to be in disorder")
]});

const character = (literal: string, value: number, meaning: string, readings: [string, string][] = []) => ({
  literal, radicals: [{type: "nelson_c", value: 1}, {type: "classical", value}],
  readingMeaning: {groups: [{readings: readings.map(([type, value]) => ({type, value})),
    meanings: [{lang: "fr", value: "ignored"}, {lang: "en", value: meaning}]}]}
});
const kanji = memoryDictionary(kanjidicImport, {version: "1", dictDate: "test", characters: [
  character("部", 163, "section"),
  character("屋", 44, "roof", [["ja_on", "オク"], ["ja_kun", "や"], ["pinyin", "wu1"]]),
  character("散", 66, "scatter", [["ja_kun", "ち.らかる"], ["pinyin", "san4"], ["pinyin", "san3"]]),
  character("今", 9, "now", [["pinyin", "jin"], ["pinyin", "jin9"], ["ja_on", "?"], ["ja_kun", ""]]),
  character("日", 72, "day"),
  character("女", 38, "woman", [["pinyin", "nu:3 ru3 nu:3"], ["pinyin", "nu"], ["pinyin", "nu9"]])
]});

async function fixture(): Promise<InfographicDictionaryDeps> {
  const [jmdict, kanjidic] = await Promise.all([words, kanji]);
  return {
    ensureLanguage: async language => { assert.equal(language, "ja"); },
    jmdict: () => jmdict, kanjidic: () => kanjidic, structures: async () => structures,
    tokenizeJapanese: async () => tokens,
    jyutping: async glyphs => glyphs.map(glyph => [[glyph, glyph === "屋" ? "uk1" : null]])
  };
}

test("source order, contextual ruby, case particle and inflected verb without a fabricated translation", async () => {
  const deps = await fixture();
  const result = await enrichInfographic(sentence, deps);
  assert.deepEqual(await enrichInfographic(sentence, deps), result);
  assert.equal(result.reading, "へやがちらかっている。");
  assert.deepEqual(result.words, [
    {text: "部屋", meaning: "room", reading: "へや", role: "noun"},
    {text: "が", meaning: "indicates sentence subject", role: "particle"},
    {text: "散らかっている", meaning: "to be in disorder", reading: "ちらかっている", role: "verb"}
  ]);
  assert.deepEqual(result.characters.map(row => [row.text, row.reading]), [["部", undefined], ["屋", undefined], ["散", "ち"]]);
  assert.equal(result.characters[0].radical, "邑");
  assert.deepEqual(result.characters[0].components, ["咅", "阝"]);
  assert.deepEqual(result.characters[2].mandarin, ["sàn", "sǎn"]);
  assert.deepEqual(result.characters[2].kun, ["ち.らかる"]);
  assert.deepEqual(validateInfographic({...result, kind: "sentence", source: sentence}).map(issue => issue.path), ["/meaning"]);
  assert.equal(result.grammar, undefined);
  assert.equal(result.memory, undefined);
});

test("屋 uses its classical radical, independent IDS layout and separately sourced tones without tokenizing", async () => {
  const deps = await fixture();
  let tokenized = false;
  const result = await enrichInfographic("屋", {...deps, tokenizeJapanese: async () => { tokenized = true; return []; }});
  assert.equal(tokenized, false);
  assert.deepEqual(result, {meaning: "roof", characters: [
    {text: "屋", meaning: "roof", radical: "尸", components: ["尸", "至"],
      kun: ["や"], on: ["オク"], mandarin: ["wū"], jyutping: ["uk1"]}
  ]});
  assert.deepEqual(validateInfographic({...result, kind: "kanji", source: "屋"}), []);
  const compact = await enrichInfographic("部屋", {...deps, tokenizeJapanese: async () => [tokens[0]]});
  assert.equal(compact.meaning, "room");
  assert.equal(compact.reading, "へや");
  assert.equal(compact.words, undefined);
});

test("missing or contradictory readings stay absent, and repeated characters do not take a single arbitrary reading", async () => {
  const deps = await fixture();
  const result = await enrichInfographic("今？日と日", {
    ...deps, tokenizeJapanese: async () => [token("日", "ひ"), token("と", "と"), token("日", "にち")],
    jyutping: async () => [[["今", "gam"]], [["今", "gam1"]]]
  });
  assert.equal(result.reading, undefined);
  assert.deepEqual(result.characters[0], {text: "今", meaning: "now", radical: "人",
    components: ["𠆢", "一", "乛"]}); // Japanese layout override.
  assert.equal(result.characters[1].reading, undefined);
  assert.equal(result.characters[1].jyutping, undefined);
  const damaged = async (): Promise<never> => { throw new Error("unavailable"); };
  const isolated = await enrichInfographic("屋", {...deps, structures: damaged, jyutping: damaged});
  assert.equal(isolated.characters[0].radical, "尸");
  assert.equal(isolated.characters[0].components, undefined);
  assert.equal(isolated.characters[0].jyutping, undefined);
  assert.deepEqual(await enrichInfographic(sentence, {...deps, ensureLanguage: damaged}), {});
  assert.equal((await enrichInfographic(sentence, {...deps, tokenizeJapanese: damaged})).characters.length, 3);
});

test("tone-bearing alternatives survive KANJIDIC2 u-colon notation without supplying a missing tone", async () => {
  const result = await enrichInfographic("女", await fixture());
  assert.deepEqual(result.characters[0].mandarin, ["nǚ", "rǔ"]);
  assert.deepEqual(validateInfographic({kind: "kanji", source: "女", ...result}), []);
});

test("rejects non-JMdict entries and forms or senses that explicitly exclude the spelling", async () => {
  const excluded = word("11", "部屋", "へや", "n", "excluded form");
  excluded.kana[0].appliesToKanji = ["別"];
  const mismatch = word("12", "部屋", "へや", "n", "excluded sense");
  mismatch.sense[0].appliesToKana = ["べつ"];
  const db = await memoryDictionary(jmdictImport, {version: "1", dictDate: "test", dictRevisions: [], tags: {}, words: [
    excluded, mismatch, word("miteiru:ja:部屋", "部屋", "へや", "n", "supplement")
  ]});
  const result = await enrichInfographic("部屋", {...await fixture(), tokenizeJapanese: async () => [tokens[0]], jmdict: () => db});
  assert.equal(result.meaning, undefined);
  assert.equal(result.words, undefined);
});

test("uses bounded inputs and preserves the dictionary attribution outside editable content", async () => {
  const deps = await fixture();
  let loads = 0;
  for (const source of ["", "…", "ASCII", "部".repeat(81), "部\n屋", "部屋 https://example.org", "部\u202e屋"]) {
    assert.deepEqual(await enrichInfographic(source, {...deps, ensureLanguage: async () => { loads++; }}), {});
  }
  assert.equal(loads, 0);
  const source = "部屋".repeat(15);
  const bounded = await enrichInfographic(source, {...deps, tokenizeJapanese: async () => Array(15).fill(tokens[0])});
  assert.equal(bounded.words.length, 12);
  assert.equal(bounded.characters.length, 2);
  assert.match(INFOGRAPHIC_DICTIONARY_CREDIT, /JMdict.*KANJIDIC2.*EDRDG.*adapted.*CC BY-SA 4\.0/);
  assert.ok(INFOGRAPHIC_DICTIONARY_SOURCES.some(source => source.name === "BabelStone IDS 16.0"));
  assert.ok(INFOGRAPHIC_DICTIONARY_SOURCES.some(source => source.name.startsWith("to-jyutping") && source.license === "BSD-2-Clause"));
  assert.doesNotMatch(JSON.stringify(bounded), /https?:|grammar|examples|userDictionary/);
});
