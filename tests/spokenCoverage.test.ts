import "./helpers/loadSpoken";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {test} from "node:test";
import {classify, readTranslations, scan} from "../scripts/eval/spokenCoverage";

test("translation rows can be paired or separate, with a single nonempty text per language and id", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "miteiru-spoken-"));
  const file = path.join(dir, "sample.jsonl");
  const read = (...rows: object[]) => {
    fs.writeFileSync(file, "\uFEFF" + rows.map(row => JSON.stringify(row)).join("\r\n") + "\r\n");
    return readTranslations(file);
  };
  try {
    const ja = {id: "one", ja: "か\u3099ち"};
    const yue = {id: "one", yue: "大癲"};
    assert.deepEqual(read(ja, yue), read({...ja, ...yue, ja: "がち"}));
    const zh = {id: "one", zh: "这波稳了！"};
    assert.deepEqual(read(zh).zh, [{id: zh.id, text: zh.zh}]);
    assert.deepEqual(read(ja, yue, zh), read({...ja, ...yue, ...zh}));
    assert.throws(() => read(zh, zh), /:2: duplicate zh id/);
    assert.throws(() => read(ja, ja), /:2: duplicate ja id/);
    assert.throws(() => read({id: "two", yue: " "}), /:1: invalid yue text/);
    assert.throws(() => read({id: "two", ja: "\uD800"}), /:1: invalid ja text/);
    assert.throws(() => read({ja: "おい"}), /:1: expected a string id/);
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});

test("Mandarin replay requests Simplified and Traditional spellings without inheriting Cantonese hints", async () => {
  const requests: string[] = [];
  const lines = [{id: "a", text: "取件码"}, {id: "b", text: "取件碼"}];
  const summary = await scan("zh", lines, async origin => [{origin}],
    async () => "spoken", () => {}, async request => {
      requests.push(request.target);
      assert.equal(request.usage, undefined);
      return "pickup code";
    });
  assert.deepEqual(requests, ["取件码", "取件碼"]);
  assert.equal(summary.hints?.linesWithHint, 2);
  assert.equal(summary.totals.spoken, 2);
});

test("surface misses, inflections and out-of-scope tokens stay separate", async () => {
  const lookup = async (word: string) => word === "食べる" ? "base" as const : null;
  assert.equal(await classify("ja", {origin: "食べた", basicForm: "食べる"}, lookup), "inflection");
  assert.equal(await classify("ja", {origin: "盛れた", basicForm: "盛れる"}, lookup), "unresolvedForm");
  assert.equal(await classify("ja", {origin: "浦島", pos: "名詞-固有名詞-人名"}, lookup), "name");
  assert.equal(await classify("yue", {origin: "陳", part: "nr"}, lookup), "name");
  assert.equal(await classify("yue", {origin: "English"}, lookup), "foreign");
  assert.equal(await classify("yue", {origin: "42！"}, lookup), "nonword");
  assert.equal(await classify("ja", {origin: "スラング", basicForm: "*"}, lookup), "missing");
});

test("adjacent pieces can mask a new term or a known compound, with two independent contexts", async () => {
  const rows = [{id: "a", text: "大癲！大癲。大細。好好好"}, {id: "b", text: "大癲！大細"}];
  const emitted: string[] = [];
  const summary = await scan("yue", rows, async text => [...text].map(origin => ({origin})),
    async word => word === "癲" ? null : word.length === 1 || word === "大細" ? "base" : null, line => emitted.push(line));
  assert.equal(summary.missing[0].surface, "癲");
  assert.equal(summary.totals.missing, 3);
  assert.deepEqual(summary.bigrams.map(r => [r.surface, r.count]), [["大癲", 3]]);
  assert.deepEqual(summary.bigrams[0].samples.map(s => s.id), ["a", "b"]);
  assert.deepEqual(summary.compounds.map(r => r.surface), ["大細"]);
  assert.deepEqual(emitted.map(line => JSON.parse(line).id), ["a", "b"]);
});

test("split slang can be checked again after the dictionary and tokenizer change", async () => {
  const lines = [{id: "1", text: "風呂キャン"}, {id: "2", text: "風呂キャン"}];
  const before = await scan("ja", lines, async () => [{origin: "風呂"}, {origin: "キャン"}],
    async word => word === "風呂キャン" ? null : "base", () => {});
  const after = await scan("ja", lines, async text => [{origin: text}], async () => "spoken", () => {});
  assert.equal(before.bigrams[0].surface, "風呂キャン");
  assert.equal(after.bigrams.length, 0);
  assert.equal(after.spoken[0].count, 2);
  await assert.rejects(scan("ja", lines, async () => [], async () => null, () => {}), /reconstruct/);
});

test("the coverage report counts visible hints and separates short, long, skipped and missing uses", async () => {
  const lines = [{id: "a", text: "好正！好正"}, {id: "b", text: "正喺"}];
  const requests: string[] = [];
  const yue = await scan("yue", lines, async text => [...text].map(origin => ({origin})),
    async () => "base", () => {}, async ({target, usage}) => {
      if (target === "正") requests.push(usage!);
      return usage === "praise" ? "awesome" : usage === "ongoing" ? "currently" : "";
    });
  assert.deepEqual(requests, ["praise", "ongoing"]);
  assert.deepEqual(yue.hints, {budget: 7, words: 6, skipped: 0, blank: 3, tooLong: 1, fits: 2, shared: 2, displayed: 2, linesWithHint: 1});
  const ja = await scan("ja", [{id: "a", text: "レイドに"}],
    async () => [{origin: "レイド", basicForm: "レイド", pos: "名詞-一般"}, {origin: "に", basicForm: "に", pos: "助詞"}],
    async () => "base", () => {}, async () => "raid");
  assert.deepEqual(ja.hints, {budget: 7, words: 2, skipped: 1, blank: 0, tooLong: 0, fits: 1, shared: 0, displayed: 1, linesWithHint: 1});
});
