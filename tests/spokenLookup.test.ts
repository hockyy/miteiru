import assert from "node:assert/strict";
import {test} from "node:test";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {chineseImport} from "../main/dictionary/chineseDictionaryDb";
import {jmdictImport} from "../main/dictionary/jmdictDb";
import {cantoneseSpoken, japaneseSpoken} from "../main/dictionary/spoken";
import {
  CHINESE_HINT_LENGTH, chineseHint, chineseLearningGloss, exactChineseEntries, exactChineseViews, exactJapaneseMatches,
  japaneseLearningGloss, queryChineseDictionary, searchJapanese
} from "../main/handler/languages/learningGlosses";
import {hasExactJapaneseDefault} from "../main/helpers/japaneseDictionaryPriority";
import {joinCantoneseSpoken} from "../main/helpers/spokenTokens";
import {createLanguageTools} from "../main/mcp/languageTools";
import {getSubtitleLanguageSupport} from "../renderer/components/Subtitle/subtitleLanguageSupport";
import {MeaningContent} from "../renderer/components/Meaning/MeaningBox/components/entries/MeaningContent";
import {ChineseEntry} from "../renderer/components/Meaning/MeaningBox/components/entries/ChineseEntry";
import {memoryDictionary} from "./helpers/memoryDictionary";

const empty = () => memoryDictionary(chineseImport, {version: "test", words: [], characters: []});

test("Japanese spoken spellings give full popup definitions and short subtitle hints", async () => {
  const db = await empty();
  for (const {surface, meaning, reading, example, hint} of japaneseSpoken.values()) {
    const matches = await searchJapanese(db, surface, 5);
    assert.equal(matches.length, 1, surface);
    assert.equal(matches[0].kana[0].text, reading);
    assert.equal(matches[0].sense[0].gloss[0].text, meaning);
    assert.deepEqual(matches[0].sense[0].info, [example]);
    assert.ok(await hasExactJapaneseDefault(db, surface), surface);
    const gloss = await japaneseLearningGloss(db, {target: surface, reading, pos: "名詞-一般"});
    assert.ok(gloss, surface);
    if (hint) assert.equal(gloss, hint, surface);
  }
  assert.deepEqual(await exactJapaneseMatches(db, "からりぷ"), []);
  assert.deepEqual(await searchJapanese(db, "空リ", 5), []);
});

test("Cantonese exact lookup, popup and short subtitle hints are isolated from Mandarin", async () => {
  const db = await empty();
  for (const {surface, meaning, reading, otherReadings, example, hint} of cantoneseSpoken.values()) {
    const matches = await queryChineseDictionary(db, surface, 5, "yue");
    assert.equal(matches.length, 1, surface);
    assert.equal(matches[0].comments, example);
    const [view] = await exactChineseViews(db, surface, "yue");
    assert.deepEqual(view.jyutping, [reading, ...otherReadings ?? []]);
    assert.deepEqual(view.senses, [meaning]);
    assert.deepEqual(view.notes, [example]);
    assert.equal(await chineseLearningGloss(db, {target: surface}, "yue"), hint ?? chineseHint(view), surface);
    if (hint) assert.ok(hint.length <= CHINESE_HINT_LENGTH, surface);
    assert.deepEqual(await queryChineseDictionary(db, surface, 5), []);
    assert.deepEqual(await exactChineseEntries(db, surface), []);
    assert.equal(await chineseLearningGloss(db, {target: surface}, "zh-CN"), "");
  }
  assert.deepEqual(await queryChineseDictionary(db, "世", 5, "yue"), []);
});

test("an upstream dictionary adding a matching spelling takes precedence", async () => {
  const [word] = await exactJapaneseMatches(await empty(), "空リプ");
  const jm = await memoryDictionary(jmdictImport, {
    version: "test", dictDate: "2026-01-01", dictRevisions: [], tags: {}, words: [{...word, id: "1"}]
  });
  const hk = await memoryDictionary(chineseImport, {
    version: "test", words: [{id: "2", content: "世一", meaning: ["world's best"]}], characters: []
  });
  assert.deepEqual((await searchJapanese(jm, "空リプ")).map((entry) => entry.id), ["1"]);
  assert.deepEqual((await exactJapaneseMatches(jm, "空リプ")).map((entry) => entry.id), ["1"]);
  assert.deepEqual((await queryChineseDictionary(hk, "世一", 5, "yue")).map((entry) => entry.id), ["2"]);
  assert.equal(await chineseLearningGloss(hk, {target: "世一"}, "yue"), "world's best");
});

test("Cantonese reactions, final particles and modifiers use only the immediate context", async () => {
  const db = await memoryDictionary(chineseImport, {version: "test", characters: [],
    words: ["嘅", "啦", "呢", "甲", "爆", "拾", "喎", "要", "好"].map((content, i) => ({id: String(i), content, meaning: ["other"]}))});
  const support = getSubtitleLanguageSupport("yue");
  const check = async (parts: string[], i: number, expected: string, reading?: string) => {
    const tokens = joinCantoneseSpoken(parts.map(origin => ({origin, jyutping: "aa3", separation: []})));
    const request = support.lookup(tokens[i], tokens, i)!;
    assert.equal(await chineseLearningGloss(db, request, "yue"), expected, parts.join(""));
    if (reading) assert.equal(tokens[i].jyutping, reading);
  };
  await check(["啊", "？"], 0, "huh?", "aa2");
  await check(["啊", "！", "係"], 0, "ah!", "aa1");
  await check(["係", "啊", "？"], 1, "softens", "aa3");
  await check(["我", "呢", "，"], 1, "as for…");
  await check(["你", "呢", "？"], 1, "and…?");
  await check(["我", "嘅", "嘢"], 1, "’s");
  await check(["講", "嘅", "嘢"], 1, "that");
  await check(["一齊", "走", "啦"], 2, "let’s");
  await check(["快", "啲", "啦"], 2, "urging");
  await check(["爆", "甲"], 0, "break");
  await check(["爆", "甲"], 1, "armour");
  await check(["甲", "乙"], 0, "other");
  await check(["貳", "拾"], 1, "ten");
  await check(["拾", "起"], 0, "other");
  await check(["唔", "係", "喎"], 2, "though");
  await check(["要", "點", "做"], 0, "should");
  const words = [{origin: "你"}, {origin: "好"}, {origin: "可愛", part: "a"}];
  assert.equal(await chineseLearningGloss(db, support.lookup(words[1], words, 1)!, "yue"), "very");
});

test("the Japanese popup displays the example only for spoken entries", async () => {
  const [word] = await searchJapanese(await empty(), "空リプ");
  const render = (id: string) => renderToStaticMarkup(React.createElement(MeaningContent, {
    lang: "ja", tags: {}, meaningContent: {id, sense: word.sense, content: "空リプ", simplified: "", single: []}
  }));
  assert.ok(render(word.id).includes(word.sense[0].info[0]));
  assert.match(render(word.id), /Colloquial/);
  assert.ok(!render("101").includes(word.sense[0].info[0]));
});

test("a spoken verb keeps one inflecting base entry and its ordinary register", async () => {
  const db = await empty();
  const target = "呼び続ける";
  const [word] = await exactJapaneseMatches(db, target);
  assert.deepEqual(word.sense[0].partOfSpeech, ["v1", "vt"]);
  assert.deepEqual(await exactJapaneseMatches(db, "呼び続けてる"), []);
  const gloss = (reading: string) => japaneseLearningGloss(db, {target, reading, pos: "動詞-自立"});
  assert.equal(await gloss("よびつづけてる"), "to keep calling");
  assert.equal(await gloss("よびつづけない"), "don't keep calling");
  assert.equal(await gloss("よびつづけなかった"), "didn't keep calling");
  const output = renderToStaticMarkup(React.createElement(MeaningContent, {
    lang: "ja", tags: {v1: "Ichidan verb"}, meaningContent: {
      id: word.id, sense: word.sense, content: target, simplified: "", single: []
    }
  }));
  assert.match(output, /Ichidan verb/);
  assert.doesNotMatch(output, /Colloquial/);
  assert.ok(output.includes(word.sense[0].info[0]));
});

test("the Cantonese popup renders the example once, separate from the reading", () => {
  const output = renderToStaticMarkup(React.createElement(ChineseEntry, {meaningContent: {
    id: "miteiru:yue:世一", single: [], sense: [], content: "世一", simplified: "", jyutping: "sai3 jat1",
    meaning: ["the best"], comments: "呢間舖嘅蛋撻真係世一！"
  }}));
  assert.ok(output.includes('lang="yue"'));
  assert.equal(output.match(/蛋撻/g)?.length, 1);
  assert.ok(output.indexOf("the best") < output.indexOf("蛋撻"));
});

test("MCP attributes spoken entries, readings and token glosses to Miteiru", async () => {
  const db = await empty();
  const tools = createLanguageTools({
    defaultLanguage: async () => "ja", ensureLanguage: async () => undefined,
    jmdict: () => db, jmdictTags: () => ({}), chineseDictionary: () => db, kanjidic: () => null,
    vietnameseDictionary: () => null, strokeSvg: async () => "", savedWords: async () => ({}),
    saveWordLevels: async () => undefined, userWords: async () => [], pitchAccents: async () => null,
    hskWords: async () => null, japaneseLevels: async () => null,
    analyze: async (language, origin) => language === "ja"
      ? [{origin, basicForm: origin, hiragana: "いんぷれぞんび", pos: "名詞-一般"}]
      : [{origin, jyutping: "sai3 jat1", separation: [{main: "世", jyutping: "sai3"}, {main: "一", jyutping: "jat1"}]}]
  });
  for (const [language, word, reading] of [["ja", "インプレゾンビ", "いんぷれぞんび"], ["yue", "世一", "sai3 jat1"]]) {
    const {entries} = await tools.lookup_word({language, word, reading, limit: 5});
    assert.equal(entries.length, 1);
    assert.equal(entries[0].source, "Miteiru");
    const result = await tools.readings({language, word});
    assert.equal(result.source, "Miteiru");
    assert.equal(result.readings.length, 1);
    assert.deepEqual(result.readings[0].entry_ids, [entries[0].entry_id]);
    const analysis = await tools.analyze({language, text: word, detail: "full"}, "number");
    assert.ok("tokens" in analysis);
    const token = analysis.tokens[0] as {gloss: {source: string}; reading_check: string};
    assert.equal(token.gloss.source, "Miteiru");
    assert.equal(token.reading_check, "dictionary");
  }
  assert.equal((await tools.lookup_word({language: "zh-Hant", word: "世一", limit: 5})).total, 0);
});
