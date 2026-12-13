import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {test, type TestContext} from "node:test";
import {importDictionary, planDictionaryImport} from "../main/headless/dictionaryImport";

const term = {language: "ja", surface: "風呂キャン", reading: "ふろきゃん", meaning: "skipping a bath"};
const sample = (n: number) => ({...term, surface: "表現" + n, source: n % 2 ? "manual" : "ai", updatedAt: n});
const initial = {
  userDictionary: {
    enabled: false, extraPreference: 42,
    data: {revision: 7, entries: Array.from({length: 54}, (_, i) => sample(i)),
      suppressions: [{language: "ja", surface: "削除済み"}]}
  },
  levels: {ja: {"表現1": 4}}, language: "id", unrelated: ["kept"]
};
function fixture(t: TestContext) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "miteiru-import-"));
  t.after(() => fs.rmSync(folder, {recursive: true, force: true}));
  const file = path.join(folder, "config.json");
  const original = JSON.stringify(initial);
  fs.writeFileSync(file, original);
  return {folder, file, original, read: () => fs.readFileSync(file, "utf8")};
}

test("an offline import previews first, requires opt-in and never overwrites or restores a term", async t => {
  const {folder, read, original} = fixture(t);
  const input = [
    {...sample(0), meaning: "overwrite AI"}, {...sample(1), meaning: "overwrite manual"},
    {...term, surface: "削除済み", source: "manual"}, {...term, source: "manual"},
    {...term, surface: " 風呂キャン "}, {...term, language: "vi", surface: "tiếng", reading: ""},
    {...term, language: "vi", surface: "tiếng", reading: ""}
  ];
  await assert.rejects(importDictionary(folder, input, {write: true}), /--enable/);
  const preview = await importDictionary(folder, input, {enable: true});
  assert.deepEqual(preview, {added: 2, skipped: 5, revision: 8, enabled: true, written: false});
  assert.equal(read(), original);
  assert.deepEqual(await importDictionary(folder, input, {write: true, enable: true}), {...preview, written: true});
  const saved = read();
  const {userDictionary, ...other} = JSON.parse(saved);
  assert.deepEqual({...other, userDictionary: initial.userDictionary}, initial);
  assert.equal(userDictionary.enabled, true);
  assert.equal(userDictionary.extraPreference, 42);
  assert.deepEqual(userDictionary.data.entries.slice(0, 54), initial.userDictionary.data.entries);
  assert.deepEqual(userDictionary.data.suppressions, initial.userDictionary.data.suppressions);
  assert.deepEqual(userDictionary.data.entries.slice(54).map(e => [e.surface, e.source]), [["風呂キャン", "ai"], ["tiếng", "ai"]]);
  assert.equal((await importDictionary(folder, input, {write: true})).written, false);
  assert.equal(read(), saved);
  assert.deepEqual(fs.readdirSync(folder), ["config.json"]);
});

test("a later invalid batch or capacity failure never commits partial results", async t => {
  const {folder, read, original} = fixture(t);
  const many = Array.from({length: 2001}, (_, i) => sample(i + 200));
  for (const bad of [null, [], many, [null], [term, {...term, language: "es"}], [...many.slice(0, 150), {...term, meaning: ""}], many.slice(0, 2000)]) {
    await assert.rejects(importDictionary(folder, bad, {enable: true, write: true}));
    assert.equal(read(), original);
  }
  const good = await importDictionary(folder, many.slice(0, 101), {enable: true, write: true});
  assert.equal(good.added, 101);
  assert.equal(good.revision, 9);
  assert.equal(JSON.parse(read()).userDictionary.data.entries.length, 155);
});

test("a running app and an active import block writes but allow previews", async t => {
  const {folder, file, read, original} = fixture(t);
  const registration = path.join(folder, "analyzer-server.json");
  fs.writeFileSync(registration, JSON.stringify({host: "127.0.0.1", port: 12345, token: "test", pid: process.pid}));
  assert.equal((await importDictionary(folder, [term], {enable: true})).added, 1);
  await assert.rejects(importDictionary(folder, [term], {enable: true, write: true}), /Close Miteiru/);
  fs.unlinkSync(registration);
  const lock = file + ".dictionary-import.lock";
  fs.writeFileSync(lock, "held");
  await assert.rejects(importDictionary(folder, [term], {enable: true, write: true}), /EEXIST/);
  assert.equal(read(), original);
  assert.equal(fs.readFileSync(lock, "utf8"), "held");
});

test("invalid or unfamiliar existing settings are never repaired by dropping data", async t => {
  const {folder, file, read} = fixture(t);
  const data = initial.userDictionary.data;
  for (const raw of ["{", "[]", ...[null, [], {enabled: "true"}, {data: {...data, entries: [null]}},
    {data: {...data, extra: 1}}, {data: {...data, suppressions: [...data.suppressions, ...data.suppressions]}}]
    .map(userDictionary => JSON.stringify({userDictionary}))]) {
    fs.writeFileSync(file, raw);
    await assert.rejects(importDictionary(folder, [term], {enable: true, write: true}));
    assert.equal(read(), raw);
  }
  fs.unlinkSync(file);
  await assert.rejects(importDictionary(folder, [term], {enable: true, write: true}), /ENOENT/);
  assert.deepEqual(fs.readdirSync(folder), []);
});

test("a new dictionary in an initialized profile can hold the same surface in two languages", async () => {
  const {report} = await planDictionaryImport({}, [term, {...term, language: "yue"}], true);
  assert.equal(report.added, 2);
});
