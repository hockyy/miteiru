import assert from "node:assert/strict";
import {test} from "node:test";
import {chineseImport} from "../main/dictionary/chineseDictionaryDb";
import {jmdictImport, type JmdictWord} from "../main/dictionary/jmdictDb";
import {kanjidicImport} from "../main/dictionary/kanjidicDb";
import {matchInfographic} from "../main/infographic/matches";
import {validateInfographic, type InfographicContent} from "../main/infographic/model";
import {memoryDictionary} from "./helpers/memoryDictionary";

const missing = {
  ensureLanguage: async () => { throw new Error("No pack"); },
  jmdict: () => null, kanjidic: () => null
};
const room: InfographicContent = {
  kind: "sentence", source: "部屋が散らかっている。", meaning: "The room is messy.",
  comparisons: [
    {text: "部屋", meaning: "room", reading: "へや", entries: [
      {language: "zh-Hans", text: "房间", reading: "fa\u0301ngjiān"},
      {language: "zh-Hant", text: "房間", reading: "fang2 jian1"},
      {language: "yue", text: "房間", reading: "fong4 gaan1"},
      {language: "yue", text: "房", reading: "fong4", explanation: "One spoken word."},
      {language: "vi", text: "căn phòng"},
      {language: "zh-Hant", text: "部屋", reading: "bù wū"},
      {language: "zh-Hans", text: "房間", reading: "fang2 jian1"},
    ]},
    {text: "が", meaning: "marks the subject", entries: [{language: "zh-Hans", text: "是"}]},
    {text: "散らかっている", meaning: "is messy", entries: [
      {language: "yue", text: "好亂", reading: "hou2 lyun6"}, {language: "vi", text: "lộn xộn"},
    ]},
  ],
};

test("the complete expression, script, language and sense matter independently of the reading", async () => {
  const before = structuredClone(room);
  assert.deepEqual(validateInfographic(room), []);
  const {content, omitted} = await matchInfographic(room, missing);
  assert.deepEqual(room, before);
  assert.deepEqual(omitted, ["/comparisons/0/entries/3/reading", "/comparisons/0/entries/5",
    "/comparisons/0/entries/6", "/comparisons/1"]);
  const [noun, state] = content.comparisons;
  assert.equal(content.comparisons.length, 2);
  assert.deepEqual(noun.entries.slice(0, 3), room.comparisons[0].entries.slice(0, 3));
  assert.deepEqual(noun.entries.slice(3), [
    {language: "yue", text: "房", explanation: "One spoken word."}, {language: "vi", text: "căn phòng"}
  ]);
  assert.deepEqual(state, room.comparisons[2]);
  assert.deepEqual(validateInfographic(content), []);
});

test("a mixed-script kana reading and a break inside a pinyin syllable are not verified spellings", async () => {
  const changed = structuredClone(room);
  changed.comparisons = [{text: "部屋", reading: "へya", meaning: "room", entries: [
    {language: "zh-Hans", text: "房间", reading: "fán gjiān"},
    {language: "zh-Hant", text: "房間", reading: "fáng jiān"},
  ]}];
  assert.deepEqual(validateInfographic(changed), []);
  const {content, omitted} = await matchInfographic(changed, missing);
  assert.deepEqual(omitted, ["/comparisons/0/reading", "/comparisons/0/entries/0/reading"]);
  assert.deepEqual(content.comparisons[0].entries, [
    {language: "zh-Hans", text: "房间"}, {language: "zh-Hant", text: "房間", reading: "fáng jiān"},
  ]);
});

test("a stale sense or unsupported translation never leaves a bare group or loses the Japanese sheet", async () => {
  const changed = structuredClone(room);
  changed.comparisons[0].meaning = "shop";
  changed.comparisons[2].entries = [{language: "vi", text: "lon xon"}];
  const {content} = await matchInfographic(changed, missing);
  assert.deepEqual(content, {...room, comparisons: []});
});

const word = (id: string, text: string, reading: string, meaning: string): JmdictWord => ({
  id, kanji: [{text, common: true, tags: []}], kana: [{text: reading, common: true, tags: [], appliesToKanji: [text]}],
  sense: [{partOfSpeech: ["n"], appliesToKanji: [text], appliesToKana: [reading], related: [], antonym: [],
    field: [], dialect: [], misc: [], info: [], languageSource: [], gloss: [{lang: "eng", text: meaning, type: null}]}],
});

test("local dictionaries verify other proposals without aliasing false friends, scripts, different senses or restricted forms", async () => {
  const excluded = word("3", "猫", "ねこ", "kitten");
  excluded.sense[0].appliesToKana = ["べつ"];
  const japanese = await memoryDictionary(jmdictImport, {version: "1", dictDate: "test", dictRevisions: [], tags: {},
    words: [word("1", "猫", "ねこ", "cat"), word("2", "手紙", "てがみ", "letter"), excluded]});
  const mandarin = await memoryDictionary(chineseImport, {version: "1", characters: [], words: [
    {id: "1", content: "貓", simplified: "猫", pinyin: ["mao1"], meaning: ["cat"]},
    {id: "2", content: "手紙", simplified: "手纸", pinyin: ["shou3 zhi3"], meaning: ["toilet paper"]},
  ]});
  const cantonese = await memoryDictionary(chineseImport, {version: "1", characters: [], words: [
    {id: "1", content: "貓", jyutping: "maau1", pinyin: ["mao1"], meaning: [["cat"]]},
  ]});
  const proposal: InfographicContent = {kind: "sentence", source: "猫と手紙", meaning: "A cat and a letter", comparisons: [
    {text: "猫", meaning: "cat", reading: "いぬ", entries: [
      {language: "zh-Hans", text: "猫", reading: "māo"}, {language: "zh-Hant", text: "貓", reading: "mao1"},
      {language: "yue", text: "貓", reading: "maau1"}, {language: "vi", text: "mèo"},
      {language: "yue", text: "貓", reading: "mao1"}, {language: "zh-Hans", text: "貓"},
    ]},
    {text: "手紙", meaning: "letter", entries: [{language: "zh-Hant", text: "手紙"}, {language: "zh-Hans", text: "手纸"}]},
    {text: "猫", meaning: "kitten", entries: [{language: "vi", text: "mèo con"}]},
  ]};
  const loads: string[] = [];
  const {content} = await matchInfographic(proposal, {
    ensureLanguage: async code => { loads.push(code); }, jmdict: () => japanese, kanjidic: () => null,
    chineseDictionary: code => code === "yue" ? cantonese : mandarin,
    vietnameseDictionary: () => new Map([["mèo", "cat"], ["mèo con", "kitten"]]),
  });
  assert.deepEqual(loads, ["ja", "zh-Hans", "yue", "vi"]);
  assert.deepEqual(content.comparisons, [{text: "猫", meaning: "cat", entries: [
    ...proposal.comparisons[0].entries.slice(0, 4), {language: "yue", text: "貓"},
  ]}]);
});

test("character readings stay with their language and sense, even with spelling-correct alternatives", async () => {
  const kanji = await memoryDictionary(kanjidicImport, {version: "1", dictDate: "test", characters: [
    {literal: "散", readingMeaning: {groups: [{readings: [{type: "ja_on", value: "サン"}, {type: "ja_kun", value: "ち.る"}],
      meanings: [{lang: "en", value: "scatter"}]}]}},
    {literal: "屋", readingMeaning: {groups: [{meanings: [{lang: "en", value: "house"}, {lang: "en", value: "shop"}]}]}},
  ]});
  const proposal: InfographicContent = {...room, comparisons: [], characters: [
    {text: "散", meaning: "scatter", on: ["サン", "ブ"], kun: ["や", "ち.る"], mandarin: ["sǎn", "san4"], jyutping: ["saan2", "saan3"]},
    {text: "屋", meaning: "house, shop", mandarin: ["wū"], jyutping: ["uk1"]},
    {text: "屋", meaning: "shop", mandarin: ["wū"], jyutping: ["uk1"]},
    {text: "部", meaning: "section", mandarin: ["bù"], on: ["ブ"]},
  ]};
  const {content, characterSenses} = await matchInfographic(proposal, {...missing, kanjidic: () => kanji});
  assert.deepEqual(content.characters, [
    {text: "散", meaning: "scatter", on: ["サン"], kun: ["ち.る"], mandarin: ["san4"], jyutping: ["saan3"]},
    proposal.characters[1], {text: "屋", meaning: "shop"}, {text: "部", meaning: "section"},
  ]);
  assert.deepEqual(characterSenses, {1: "house"});
});
