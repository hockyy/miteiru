import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {DatabaseSync} from "node:sqlite";
import {afterEach, beforeEach, test} from "node:test";
import Learning from "../main/handler/learning";
import {KvStore} from "../main/headless/kvStore";
import {createHeadlessToolCall} from "../main/headless/main";
import {createMiteiruToolDeps} from "../main/mcp/deps";
import {createLanguageDeps} from "../main/mcp/languageDeps";
import {validateToolArguments, type ToolCall} from "../main/mcp/protocol";
import {createMiteiruTools} from "../main/mcp/tools";
import {SYS_KV_BATCH} from "../renderer/platform/backend/protocol";
import {setSys} from "../renderer/platform/backend/sys";
import {DIFFICULTY_INTERVAL_MS, type Difficulty, type LastGrade} from "../renderer/utils/flashcards";
import {learningStore} from "./helpers/learningStore";

let profile: string;
let location: string;
let fixture: ReturnType<typeof learningStore>;
let db: typeof Learning.db;

beforeEach(async () => {
  profile = await fs.mkdtemp(path.join(os.tmpdir(), "miteiru-grade-test-"));
  location = path.join(profile, "learningStateDB");
  fixture = learningStore(location);
  db = fixture.db;
  Learning.db = db;
});
afterEach(async () => {
  await fixture.close();
  await fs.rm(profile, {recursive: true, force: true, maxRetries: 5, retryDelay: 50});
});

const load = () => Learning.loadState("ja");
const readLast = (lang = "ja") => Learning.readLastGrade(lang);
const undo = (last: LastGrade, lang = "ja") => Learning.undoGrade(last, lang);
const grade = async (word: string, difficulty: Difficulty, lang = "ja") => {
  const result = await Learning.gradeCard(word, lang, difficulty);
  assert.equal(result.status, "saved");
  assert.equal(result.last.due, result.last.gradedAt + DIFFICULTY_INTERVAL_MS[difficulty]);
  assert.equal(result.card.updTime, result.last.due);
  return result;
};

function assistant(server: "app" | "headless", events: string[]) {
  const language = createLanguageDeps({
    appDataDirectory: profile, learnerLanguage: async () => "ja",
    onSavedWordsChanged: server === "app" ? code => events.push(code) : undefined,
  });
  language.ensureLanguage = async () => {};
  const base = createMiteiruToolDeps({
    appDataDirectory: profile, version: "test", getTokenizer: () => "kuromoji",
    setTokenizer: () => {}, getToneType: async () => "num",
  });
  const tools = createMiteiruTools({...base, language, server});
  const call: ToolCall = server === "headless" ? createHeadlessToolCall(tools, null, null)
    : (name, args) => tools[name](args);
  return {
    set: (words: {word: string; level: string}[]) =>
      call("set_word_levels", validateToolArguments("set_word_levels", {language: "ja", words})),
    known: () => call("known_words", validateToolArguments("known_words", {language: "ja"})),
  };
}

for (const server of ["app", "headless"] as const) {
  test(`${server} set_word_levels overrides Good and Banish dates, counts only changes and leaves repeats alone`, async () => {
    const events: string[] = [];
    const mcp = assistant(server, events);
    const start = Date.now();
    for (const [word, wait] of [["猫", "good"], ["犬", "banish"]] as const) {
      await db.put("ja/" + word, JSON.stringify({level: 1, updTime: start + DIFFICULTY_INTERVAL_MS[wait]}));
    }
    await db.put("ja/鳥", "2");
    const words = ["猫", "犬", "鳥"].map(word => ({word, level: "known"}));
    const answer = await mcp.set(words);
    const state = await load();
    assert.equal(state.猫.level, 2);
    assert.ok(state.猫.updTime >= start && state.猫.updTime <= Date.now());
    assert.deepEqual(state.犬, state.猫);
    assert.equal(await db.get("ja/鳥"), "2");
    assert.deepEqual(answer, {
      language: {code: "ja", name: "Japanese"}, updated: 2, words: [
        {word: "猫", level: "known", previous: "learning"},
        {word: "犬", level: "known", previous: "learning"},
        {word: "鳥", level: "known", previous: "known"},
      ],
    });
    const repeated = await mcp.set(words) as {updated: number};
    assert.equal(repeated.updated, 0);
    assert.deepEqual(await Learning.loadState("ja"), state);
    assert.deepEqual(events, server === "app" ? ["ja"] : []);
  });
}

test("reopen and undo restore the exact original value, including a bare numeric level", async () => {
  for (const before of ["2", '{ "updTime": 42, "level": 1, "extra": "keep me" }']) {
    await db.put("ja/猫", before);
    const original = Learning.parseEntry(before);
    const {last, card} = await grade("猫", "good");
    assert.equal(card.level, original.level);
    assert.deepEqual(await load(), {猫: card}, "the progress export only contains the word");
    await db.close();
    await db.open();
    assert.deepEqual(await readLast(), last);
    const known = await assistant("headless", []).known() as {words: {word: string; updated_ms: number}[]};
    assert.deepEqual(known.words.map(entry => [entry.word, entry.updated_ms]), [["猫", last.due]]);
    assert.deepEqual(await undo(last), {status: "undone", card: original});
    await db.close();
    await db.open();
    assert.equal(await db.get("ja/猫"), before);
    assert.equal(await readLast(), null);
    assert.deepEqual(await load(), {猫: original});
    assert.deepEqual(await undo(last), {status: "expired"});
  }
});

test("words matching inherited properties survive a level change, a reload and undo", async () => {
  const mcp = assistant("app", []);
  const words = ["constructor", "__proto__"].map(word => ({word, level: "learning"}));
  await mcp.set(words);
  const state = await load();
  assert.deepEqual(Object.keys(state).sort(), ["__proto__", "constructor"]);
  assert.equal(Object.getPrototypeOf(state), Object.prototype);
  const {last} = await grade("__proto__", "good");
  assert.deepEqual(await undo(last), {status: "undone", card: state["__proto__"]});
});

test("only the last successful grade in each language can be undone", async () => {
  await db.put("ja/猫", "2");
  await db.put("ja/犬", "0");
  await db.put("zh-CN/猫", "1");
  const older = await grade("猫", "hard");
  const latest = await grade("猫", "easy");
  const other = await grade("猫", "banish", "zh-CN");
  assert.deepEqual(await undo(older.last), {status: "expired"});
  assert.deepEqual(await undo({...latest.last, due: latest.last.due + 1}), {status: "expired"});
  for (const word of ["犬", "鳥"]) {
    assert.deepEqual(await Learning.gradeCard(word, "ja", "good"), {status: "changed"});
  }
  assert.equal(await db.get("ja/犬"), "0");
  assert.equal(await db.get("ja/鳥"), undefined);
  await assert.rejects(Learning.gradeCard("猫", "ja", "constructor" as Difficulty), /Invalid flashcard grade/);
  assert.deepEqual(await readLast(), latest.last);
  assert.deepEqual(await undo(latest.last), {status: "undone", card: older.card});
  assert.deepEqual(await readLast("zh-CN"), other.last);
  assert.equal(await readLast(), null);
});

test("undo expires exactly 24 hours after grading, independently of the scheduled date", async () => {
  await db.put("ja/猫", "1");
  const {last} = await grade("猫", "banish");
  const now = Date.now;
  try {
    const cutoff = last.gradedAt + 24 * 60 * 60 * 1000;
    Date.now = () => cutoff - 1;
    assert.deepEqual(await readLast(), last);
    Date.now = () => cutoff;
    assert.equal(await readLast(), null);
    assert.deepEqual(await undo(last), {status: "expired"});
  } finally {
    Date.now = now;
  }
  assert.equal((await load()).猫.updTime, last.due);
  assert.equal(await readLast(), null);
});

test("a stale import and a repeated level leave a banished card and its undo intact", async () => {
  await db.put("ja/猫", "1");
  const {last} = await grade("猫", "banish");
  const raw = await db.get("ja/猫");
  const events: string[] = [];
  const mcp = assistant("app", events);
  const sql = new DatabaseSync(location + ".sqlite3");
  try {
    sql.exec("CREATE TRIGGER no_writes BEFORE INSERT ON kv BEGIN SELECT RAISE(ABORT, 'unexpected save'); END;");
    for (const updTime of [last.gradedAt, last.due]) {
      await Learning.updateContentBatch({猫: {level: 2, updTime}}, "ja");
    }
    const answer = await mcp.set([{word: "猫", level: "known"}, {word: " 猫 ", level: "learning"}]) as {updated: number};
    assert.equal(answer.updated, 0);
    sql.exec("DROP TRIGGER no_writes");
  } finally {
    sql.close();
  }
  assert.deepEqual(events, []);
  assert.equal(await db.get("ja/猫"), raw);
  assert.deepEqual(await readLast(), last);
  assert.deepEqual(await undo(last), {status: "undone", card: {level: 1, updTime: 0}});
});

test("a broken journal cannot overwrite the graded word", async () => {
  await db.put("ja/猫", "2");
  const {last, card} = await grade("猫", "good");
  for (const raw of ["{", JSON.stringify({last, before: "broken", after: JSON.stringify(card)})]) {
    await db.put("lastGrade:ja", raw);
    assert.equal(await readLast(), null);
    assert.deepEqual(await undo(last), {status: "expired"});
    assert.deepEqual(await load(), {猫: card});
  }
});

test("failed reads do not pass as an empty export, a missing word or a successful edit", async () => {
  await db.put("ja/猫", "1");
  const events: string[] = [];
  const mcp = assistant("app", events);
  await db.close();
  await assert.rejects(load(), /not open/);
  await assert.rejects(grade("猫", "good"), /not open/);
  await assert.rejects(Learning.updateContentBatch({猫: {level: 2, updTime: 10}}, "ja"), /not open/);
  await assert.rejects(mcp.set([{word: "猫", level: "known"}]), /not open/);
  assert.deepEqual(events, []);
  await db.open();
  assert.deepEqual(await load(), {猫: {level: 1, updTime: 0}});
});

for (const writer of ["popup", "right click", "newer import", "app", "headless", "same fields", "deletion"] as const) {
  test(`undo leaves a later change alone and retires the journal: ${writer}`, async () => {
    await db.put("ja/猫", "1");
    const {last, card} = await grade("猫", writer === "headless" ? "banish" : "good");
    const graded = await db.get("ja/猫");
    if (writer === "app" || writer === "headless") {
      await assistant(writer, []).set([{word: "猫", level: "known"}]);
    } else if (writer === "newer import") {
      await Learning.updateContentBatch({猫: {level: 2, updTime: last.due + 1}}, "ja");
    } else if (writer === "same fields") {
      await db.put("ja/猫", JSON.stringify({updTime: card.updTime, level: card.level}));
    } else if (writer === "deletion") {
      await db.del("ja/猫");
    } else {
      const edit = {level: writer === "right click" ? 0 : 2, updTime: Date.now()};
      await Learning.updateContent("猫", "ja", edit);
    }
    const changed = await db.get("ja/猫");
    assert.notEqual(changed, graded);
    assert.equal(await readLast(), null);
    assert.deepEqual(await undo(last), {status: "changed"});
    assert.equal(await db.get("ja/猫"), changed);
    await db.put("ja/猫", graded);
    assert.equal(await readLast(), null, "the old undo must not reappear");
  });
}

test("loads, edits, grades, imports and undo observe request order even when issued together", async () => {
  await db.put("ja/猫", "1");
  const edit = {level: 2, updTime: 10};
  const [, graded, snapshot, , first, repeated, final] = await Promise.all([
    Learning.updateContent("猫", "ja", edit),
    grade("猫", "good"),
    load(),
    Learning.updateContentBatch({猫: {level: 0, updTime: 100}}, "ja"),
    Learning.setWordLevels({猫: {level: 1, updTime: 20}}, "ja"),
    Learning.setWordLevels({猫: {level: 1, updTime: 30}}, "ja"),
    load(),
  ]);
  assert.equal(graded.card.level, 2);
  assert.deepEqual(snapshot, {猫: graded.card});
  assert.equal(first.previous.get("猫"), 2);
  assert.equal(first.updated, 1);
  assert.equal(repeated.previous.get("猫"), 1);
  assert.equal(repeated.updated, 0);
  assert.deepEqual(final, {猫: {level: 1, updTime: 20}});
  const next = await grade("猫", "easy");
  const [result, afterUndo] = await Promise.all([undo(next.last), load()]);
  assert.deepEqual(result, {status: "undone", card: final.猫});
  assert.deepEqual(afterUndo, final);
});

test("SQLite rolls back both writes on a journal failure, and the queue and undo remain usable", async () => {
  await db.put("ja/猫", "2");
  const {last, card} = await grade("猫", "easy");
  const sql = new DatabaseSync(location + ".sqlite3");
  try {
    sql.exec(`CREATE TRIGGER fail_save BEFORE INSERT ON kv WHEN NEW.key != 'ja/猫'
      BEGIN SELECT RAISE(ABORT, 'journal write failed'); END;`);
    await assert.rejects(grade("猫", "banish"), /journal write failed/);
    assert.deepEqual(await load(), {猫: card});
    assert.deepEqual(await readLast(), last);
    sql.exec(`CREATE TRIGGER fail_undo BEFORE DELETE ON kv
      BEGIN SELECT RAISE(ABORT, 'journal delete failed'); END;`);
    await assert.rejects(undo(last), /journal delete failed/);
    assert.deepEqual(await load(), {猫: card});
    assert.deepEqual(await readLast(), last);
    sql.exec("DROP TRIGGER fail_undo");
    assert.deepEqual(await undo(last), {status: "undone", card: {level: 2, updTime: 0}});
    assert.equal(await db.get("ja/猫"), "2");
  } finally {
    sql.close();
  }
});

// Pause at the real bridge after the read and before SQLite takes the write lock. Another
// connection to the same file commits first, just as a --no-proxy process can.
async function withOtherWriter<T>(run: () => Promise<T>, write: (put: (key: string, value: string) => void, attempt: number) => void) {
  const {bridge} = fixture;
  const other = new KvStore(file => new DatabaseSync(file));
  const handle = other.open(location);
  let attempt = 0;
  setSys(async (cmd, args) => {
    if (cmd === SYS_KV_BATCH || cmd === "kv_del") write((key, value) => other.put(handle, key, value), ++attempt);
    return bridge(cmd, args);
  });
  try {
    return await run();
  } finally {
    setSys(bridge);
    other.closeAll();
  }
}

const saveIfNew = (word: string) => Learning.saveWordIfNew(word, "ja");

test("concurrent saves add a missing or explicitly New word just once, due now, without retiring undo", async () => {
  await db.put("ja/猫", "1");
  const {last, card} = await grade("猫", "banish");
  const journal = await db.get("lastGrade:ja");
  await db.put("ja/犬", "0");
  await db.put("ja/鳥", '{ "updTime": 12, "level": 0 }');
  for (const word of ["魚", "犬", "鳥"]) {
    const start = Date.now();
    let writes = 0;
    const [first, again, state] = await withOtherWriter(
      () => Promise.all([saveIfNew(word), saveIfNew(word), load()]), () => writes++);
    assert.equal(writes, 1);
    assert.equal(first.status, "saved");
    assert.equal(first.card.level, 1);
    assert.ok(first.card.updTime >= start && first.card.updTime <= Date.now());
    assert.deepEqual(again, {status: "unchanged", card: first.card});
    assert.deepEqual(state[word], first.card);
  }
  assert.deepEqual(await saveIfNew("猫"), {status: "unchanged", card});
  assert.equal(await db.get("lastGrade:ja"), journal);
  assert.deepEqual(await readLast(), last);
  assert.deepEqual(await undo(last), {status: "undone", card: {level: 1, updTime: 0}});
  assert.equal((await load()).魚.level, 1);
});

test("existing positive levels and schedules are returned without writing or exposing extra fields", async () => {
  const entries = ["1", "2", "3", '{ "level": 2, "updTime": 42, "extra": "private" }'];
  for (const raw of entries) {
    await db.put("ja/猫", raw);
    const result = await withOtherWriter(() => saveIfNew("猫"), () => assert.fail("unexpected write"));
    assert.deepEqual(result, {status: "unchanged", card: Learning.parseEntry(raw)});
    assert.equal(await db.get("ja/猫"), raw);
  }
});

test("malformed entries and failed reads or writes never become new words or leak their text", async t => {
  const report = t.mock.method(console, "error", () => {});
  const word = "private-test-word";
  const key = "ja/" + word;
  const failure = {message: "Could not save the word."};
  for (const raw of ["", word, "0junk", "null", "{}", "[]", '"0"', "-1", "0.5",
    '{"level":"0","updTime":1}', '{"level":0}', '{"level":0,"updTime":null}', '{"level":0,"updTime":-1}']) {
    await db.put(key, raw);
    await assert.rejects(saveIfNew(word), failure);
    assert.equal(await db.get(key), raw);
  }
  await db.del(key);
  await assert.rejects(saveIfNew("  "), failure);
  await assert.rejects(Learning.saveWordIfNew(word, ""), failure);
  for (const fail of ["kv_get", SYS_KV_BATCH]) {
    setSys(async (cmd, args) => {
      if (cmd === fail) throw new Error("storage error for " + key);
      return fixture.bridge(cmd, args);
    });
    try {
      await assert.rejects(saveIfNew(word), failure);
    } finally {
      setSys(fixture.bridge);
    }
    assert.equal(await db.get(key), undefined);
  }
  assert.deepEqual(await load(), {});
  assert.equal(report.mock.callCount(), 0);
  assert.equal((await saveIfNew(word)).status, "saved");
});

test("a word made Known after the read stays Known, whether absent or explicitly New", async () => {
  const key = "ja/猫";
  const known = '{ "level": 2, "updTime": 1234 }';
  for (const raw of [undefined, "0", '{"level":0,"updTime":12}']) {
    if (raw !== undefined) await db.put(key, raw);
    const result = await withOtherWriter(() => saveIfNew("猫"), put => put(key, known));
    assert.deepEqual(result, {status: "unchanged", card: {level: 2, updTime: 1234}});
    assert.equal(await db.get(key), known);
  }
});

test("an intervening corrupt insert and repeated conflicts both fail safely and leave the queue usable", async () => {
  const failure = {message: "Could not save the word."};
  await assert.rejects(withOtherWriter(() => saveIfNew("猫"), put => put("ja/猫", "")), failure);
  assert.equal(await db.get("ja/猫"), "");
  let attempts = 0;
  await assert.rejects(withOtherWriter(() => saveIfNew("犬"), (put, attempt) => {
    attempts = attempt;
    put("ja/犬", JSON.stringify({level: 0, updTime: attempt}));
  }), failure);
  assert.equal(attempts, 3);
  assert.equal(await db.get("ja/犬"), '{"level":0,"updTime":3}');
  assert.equal((await saveIfNew("犬")).status, "saved");
});

test("a grade keeps an overlapping level edit and undo restores that exact edit", async () => {
  await db.put("ja/猫", "1");
  const edit = '{ "level": 2, "updTime": 123 }';
  const {last, card} = await withOtherWriter(() => grade("猫", "good"), (put, attempt) => {
    if (attempt === 1) put("ja/猫", edit);
  });
  assert.equal(card.level, 2);
  assert.deepEqual(await load(), {猫: card});
  assert.deepEqual(await undo(last), {status: "undone", card: {level: 2, updTime: 123}});
  assert.equal(await db.get("ja/猫"), edit);
});

test("a grade cannot turn an overlapping reset to New back into a card", async () => {
  await db.put("ja/猫", "1");
  const result = await withOtherWriter(() => Learning.gradeCard("猫", "ja", "hard"), put => put("ja/猫", "0"));
  assert.deepEqual(result, {status: "changed"});
  assert.equal(await db.get("ja/猫"), "0");
  assert.equal(await readLast(), null);
});

test("a grade stops after three conflicts without overwriting another writer or blocking later grades", async () => {
  await db.put("ja/猫", "1");
  let attempts = 0;
  await assert.rejects(withOtherWriter(() => grade("猫", "good"), (put, attempt) => {
    attempts = attempt;
    put("ja/猫", JSON.stringify({level: 2, updTime: attempt}));
  }), error => error === "KV_CONFLICT");
  assert.equal(attempts, 3);
  assert.deepEqual(await load(), {猫: {level: 2, updTime: 3}});
  assert.equal(await readLast(), null);
  assert.equal((await grade("猫", "hard")).card.level, 2);
});

test("undo refuses an edit committed after its read and leaves the edited word intact", async () => {
  await db.put("ja/猫", "1");
  const {last} = await grade("猫", "good");
  const result = await withOtherWriter(() => undo(last), (put, attempt) => {
    if (attempt === 1) put("ja/猫", "2");
  });
  assert.deepEqual(result, {status: "changed"});
  assert.equal(await db.get("ja/猫"), "2");
  assert.equal(await db.get("lastGrade:ja"), undefined);
});

for (const state of ["valid", "changed", "expired"]) {
  test(`undo never removes a replacement journal, even when the original grade is ${state}`, async () => {
    await db.put("ja/猫", "1");
    await db.put("ja/犬", "2");
    const replacement = await grade("犬", "easy");
    const journal = await db.get("lastGrade:ja");
    const now = Date.now;
    let original: LastGrade;
    try {
      if (state === "expired") Date.now = () => now() - 25 * 60 * 60 * 1000;
      original = (await grade("猫", "hard")).last;
    } finally {
      Date.now = now;
    }
    if (state === "changed") await db.put("ja/猫", "0");
    const current = await db.get("ja/猫");
    const result = await withOtherWriter(() => undo(original), (put, attempt) => {
      if (attempt === 1) put("lastGrade:ja", journal);
    });
    assert.deepEqual(result, {status: "expired"});
    assert.equal(await db.get("ja/猫"), current);
    assert.deepEqual(await readLast(), replacement.last);
  });
}
