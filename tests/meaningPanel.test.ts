import assert from "node:assert/strict";
import {test} from "node:test";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {MeaningContent} from "../renderer/components/Meaning/MeaningBox/components/entries/MeaningContent";
import {getMeaningEntries} from "../renderer/components/Meaning/meaningEntries";
import type {MeaningContentState} from "../renderer/components/Meaning/MeaningBox/types";
import {videoConstants} from "../renderer/utils/constants";
import {entryHasReading, normalizeChineseEntry} from "../main/language/chineseEntries";
import {lineUsage} from "../main/language/cantoneseUsage";

const renderMeaning = (meaningContent: MeaningContentState, lang: string) => renderToStaticMarkup(
  React.createElement(MeaningContent, {meaningContent, lang, tags: {}})
);

test("a Cantonese word without a dictionary entry says so instead of rendering empty fields", async () => {
  (globalThis as Record<string, unknown>).window = {backend: {invoke: async () => []}};
  const [entry] = await getMeaningEntries("咁樣", videoConstants.cantoneseLang);

  const html = renderMeaning(entry, videoConstants.cantoneseLang);

  assert.match(html, /No dictionary entry for 咁樣\./);
  assert.doesNotMatch(html, /Jyutping/);
  assert.doesNotMatch(html, />1\.</);
});

test("a Mandarin entry with blank jyutping renders no Jyutping pill", () => {
  const html = renderMeaning({
    id: "1",
    sense: [],
    single: [{key: 0, text: "百分"}],
    content: "百分",
    simplified: "百分",
    jyutping: [""],
    meaning: ["percent"],
  }, videoConstants.chineseLang);

  assert.doesNotMatch(html, /Jyutping/);
  assert.match(html, /percent/);
});

test("a Cantonese entry still shows its jyutping and gloss", () => {
  const html = renderMeaning({
    id: "0",
    sense: [],
    single: [{key: 0, text: "屈機"}],
    content: "屈機",
    simplified: "",
    jyutping: "wat1 gei1",
    meaning: ["to achieve overwhelming victory"],
  }, videoConstants.cantoneseLang);

  assert.match(html, /Jyutping:<\/strong> wat1 gei1/);
  assert.match(html, /to achieve overwhelming victory/);
});

test("CantoDict changed tones are read as spoken without joining alternative pronunciations", () => {
  const entry = {id: "1", content: "聽到", simplified: "", single: [], sense: [],
    jyutping: ["teng1", "dou3*2"], meaning: ["hear"]};
  const view = normalizeChineseEntry(entry)!;
  assert.deepEqual(view.jyutping, ["teng1 dou2"]);
  assert.equal(entryHasReading(view, "teng1 dou2", true), true);
  assert.equal(entryHasReading(view, "teng1 dou3*2", true), true);
  assert.equal(entryHasReading(view, "teng1 dou6", true), false);
  assert.match(renderMeaning(entry, "yue"), /Jyutping:<\/strong> teng1 dou2/);
  assert.match(renderMeaning({...entry, content: "啊", jyutping: ["aa1", "aa2"]}, "yue"), /aa1, aa2/);
  assert.deepEqual(entry.jyutping, ["teng1", "dou3*2"]);
  const back = normalizeChineseEntry({...entry, content: "返嚟", jyutping: ["faan1", "lai4", ";", "faan1", "lei4"]})!;
  assert.deepEqual(back.jyutping, ["faan1 lai4", "faan1 lei4"]);
  const done = normalizeChineseEntry({...entry, content: "做到", jyutping: ["zou6", "dou3/3*2"]})!;
  assert.deepEqual(done.jyutping, ["zou6 dou3", "zou6 dou2"]);
});

test("a Cantonese lookup promotes the matching sense only for unambiguous subtitle context", async () => {
  const globals = globalThis as Record<string, unknown>;
  const old = globals.window;
  const entries = [
    {content: "蚊", id: "a", meaning: [["mosquito"]]},
    {content: "蚊", id: "b", meaning: [["dollar", " used with a numeric value"]]}
  ];
  const at = (...words: string[]) => lineUsage(words.map(origin => ({origin})), "蚊");
  globals.window = {backend: {invoke: async () => structuredClone(entries)}};
  try {
    assert.equal(at("三十幾", "蚊"), "money");
    assert.equal(at("隻", "蚊"), "insect");
    assert.equal(at("十", "蚊", "一", "隻", "蚊"), undefined);
    assert.equal(at("一", "蚊", "，", "蚊"), undefined);
    assert.equal(lineUsage([{origin: "十"}, {origin: "蚊", userDictionaryId: "mine"}], "蚊"), undefined);
    assert.deepEqual((await getMeaningEntries("蚊", "yue", at("十", "蚊"))).map(e => e.id), ["b", "a"]);
    assert.equal((await getMeaningEntries("蚊", "yue", at("隻", "蚊")))[0].id, "a");
    assert.equal((await getMeaningEntries("蚊", "zh-CN", "money"))[0].id, "a");
    globals.window = {backend: {invoke: async () => [{content: "蚊", id: "mine", userDictionary: {}}, ...entries]}};
    assert.equal((await getMeaningEntries("蚊", "yue", "money"))[0].id, "mine");
  } finally {
    if (old === undefined) delete globals.window;
    else globals.window = old;
  }
});

test("a verified pronunciation note only applies to the conflicting Cantonese pack reading", () => {
  const entry = {id: "2", content: "即時重播", simplified: "", single: [], sense: [],
    jyutping: ["zik1", "si4", "cung5", "bo3"], meaning: ["instant replay"]};
  const html = renderMeaning(entry, "yue");
  assert.match(html, /Jyutping:<\/strong> zik1 si4 cung4 bo3/);
  assert.match(html, /CantoDict:<\/strong> zik1 si4 cung5 bo3/);
  assert.doesNotMatch(renderMeaning({...entry, jyutping: "zik1 si4 cung4 bo3"}, "yue"), /CantoDict/);
  assert.doesNotMatch(renderMeaning(entry, "zh-CN"), /CantoDict|cung4/);
});
