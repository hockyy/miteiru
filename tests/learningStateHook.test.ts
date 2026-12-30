import assert from "node:assert/strict";
import {test, type TestContext} from "node:test";
import {DIFFICULTY_INTERVAL_MS, type Difficulty, type LastGrade, type SavedCard} from "../renderer/utils/flashcards";
import {announceLearningStateChanged} from "../renderer/utils/learningStateEvents";
import {deferred, flushPromises, HookHost, loadHooks} from "./helpers/reactHookHost";

const card = (level: number, updTime: number): SavedCard => ({level, updTime});
const gradedAt = Date.now();
const future = gradedAt + DIFFICULTY_INTERVAL_MS.banish;
const grade = (difficulty: Difficulty = "good", level = 1) => {
  const last: LastGrade = {word: "猫", difficulty, gradedAt, due: gradedAt + DIFFICULTY_INTERVAL_MS[difficulty]};
  return {status: "saved" as const, card: card(level, last.due), last};
};

function setup(t: TestContext) {
  const host = new HookHost();
  const {default: useLearningState} = loadHooks<typeof import("../renderer/hooks/useLearningState")>(
    "renderer/hooks/useLearningState.tsx", host);
  const globals = globalThis as Record<string, unknown>;
  const original = globals.window;
  const calls: unknown[][] = [];
  const replies: unknown[] = [];
  const writes: unknown[] = [];
  const unexpected: string[] = [];
  globals.window = Object.assign(new EventTarget(), {
    miteiruStore: {get: async (_key: string, fallback: unknown) => fallback},
    backend: {
      async invoke(channel: string, ...args: unknown[]) {
        calls.push([channel, ...args]);
        if (channel === "updateContent" && !writes.length) return true;
        const queue = channel === "updateContent" ? writes : replies;
        if (!queue.length) unexpected.push(channel);
        const reply = queue.shift();
        if (reply instanceof Error) throw reply;
        return reply;
      }
    }
  });
  t.after(() => {
    host.dispose();
    if (original === undefined) delete globals.window;
    else globals.window = original;
    assert.deepEqual(unexpected, []);
    assert.equal(replies.length + writes.length, 0, "unused IPC replies");
  });
  const read = (lang = "ja") => host.render(() => useLearningState(lang));
  async function load(stored: unknown, lang = "ja") {
    replies.push(stored);
    read(lang);
    await flushPromises();
    return read(lang);
  }
  const reload = (stored: unknown, lang = "ja") => {
    announceLearningStateChanged(lang);
    return load(stored, lang);
  };
  return {read, load, reload, calls, replies, writes};
}

test("a store reload replaces a prior local entry even when its due date moves backwards", async t => {
  const h = setup(t);
  const initial = await h.load({猫: card(1, 10)});
  initial.setLearningLevel("猫", 2);
  assert.equal(h.read().getLearningState("猫"), 2);
  assert.equal(h.read().savedWords, initial.savedWords);
  const updated = await h.reload({猫: card(1, 0)});
  assert.equal(updated.getLearningState("猫"), 1);
  assert.equal(updated.changeLearningState("猫"), 2, "the next click starts from the authoritative level");
});

test("a click made during a load survives a snapshot with a later due date", async t => {
  const h = setup(t);
  await h.load({猫: card(2, future)});
  const pending = deferred();
  const loading = await h.reload(pending.promise);
  loading.setLearningLevel("猫", 1);
  pending.resolve({猫: card(2, future)});
  await flushPromises();
  const updated = h.read();
  assert.equal(updated.getLearningState("猫"), 1);
  assert.equal(updated.savedWords.猫.level, 1);
  assert.equal(updated.changeLearningState("猫"), 2);
});

test("a subtitle frequency hint never becomes a saved level, while legacy cards survive loads and save conflicts", async t => {
  const h = setup(t);
  const initial = await h.load({猫: card(3, future)});
  initial.setFrequencyPrimary(new Map([["犬", 8]]));
  const shown = h.read();
  assert.equal(shown.getLearningState("犬"), 3);
  assert.equal(shown.getSavedLevel("犬"), undefined);
  assert.equal(shown.getSavedLevel("猫"), 3);
  h.replies.push({status: "unchanged", card: card(3, future)});
  assert.equal(await shown.saveWordIfNew("犬"), "unchanged");
  assert.equal(h.read().getSavedLevel("犬"), 3);
  const reset = await h.reload({犬: card(0, 1)});
  assert.equal(reset.getSavedLevel("犬"), 0);
  assert.equal(reset.getLearningState("犬"), 0);
});

test("saveWordIfNew waits for confirmation and remembers both a new card and a concurrent Known edit", async t => {
  const h = setup(t);
  const initial = await h.load({});
  const reply = deferred();
  const stored = {猫: card(1, 10), 犬: card(2, future)};
  h.replies.push(reply.promise, {status: "unchanged", card: stored.犬});
  const saving = initial.saveWordIfNew("猫");
  assert.equal(h.read().getLearningState("猫"), 0);
  assert.equal(h.read().refreshTrigger, initial.refreshTrigger);
  reply.resolve({status: "saved", card: stored.猫});
  assert.equal(await saving, "saved");
  assert.equal(h.read().getLearningState("猫"), 1);
  assert.equal(await initial.saveWordIfNew("犬"), "unchanged");
  const confirmed = h.read();
  assert.equal(confirmed.getLearningState("犬"), 2);
  assert.equal(confirmed.refreshTrigger, initial.refreshTrigger + 2);
  assert.equal(confirmed.savedWords, initial.savedWords, "local saves leave the current flashcard sitting intact");
  assert.equal(confirmed.saveWordIfNew, initial.saveWordIfNew);
  assert.deepEqual(h.calls, [["loadLearningState", "ja"], ["saveWordIfNew", "猫", "ja"], ["saveWordIfNew", "犬", "ja"]]);
  assert.deepEqual((await h.reload({})).savedWords, stored);
});

test("a failed conditional save rejects without the private word or a speculative edit", async t => {
  const h = setup(t);
  const report = t.mock.method(console, "error", () => {});
  const initial = await h.load({});
  const word = "private-test-word";
  h.replies.push(new Error("failed to write " + word), {status: "saved", card: card(1, 5)});
  await assert.rejects(initial.saveWordIfNew(word), {message: "Could not save the word."});
  assert.equal(report.mock.callCount(), 0);
  assert.equal(h.read().getLearningState(word), 0);
  assert.equal(h.read().refreshTrigger, initial.refreshTrigger);
  assert.equal(await initial.saveWordIfNew(word), "saved");
  assert.equal(h.read().getLearningState(word), 1);
});

test("a delayed conditional save cannot replace a later popup edit or cross language sessions", async t => {
  const h = setup(t);
  const initial = await h.load({});
  const first = deferred();
  const second = deferred();
  h.replies.push(first.promise, second.promise);
  const pending = initial.saveWordIfNew("猫");
  initial.setLearningLevel("猫", 2);
  first.resolve({status: "saved", card: card(1, 5)});
  await pending;
  assert.equal(h.read().getLearningState("猫"), 2);
  const next = initial.saveWordIfNew("犬");
  await h.load({}, "zh");
  await assert.rejects(initial.saveWordIfNew("猫"), {message: "Could not save the word."});
  await h.load({});
  second.resolve({status: "unchanged", card: card(2, future)});
  await next;
  assert.equal(h.read().getLearningState("犬"), 0);
});

test("an undo restores the backend record and a reload never revives the graded due date", async t => {
  const h = setup(t);
  const before = card(2, 0);
  const initial = await h.load({猫: before});
  const saved = grade("banish", 2);
  const undone = {status: "undone", card: before};
  h.replies.push(saved, saved.last, undone);
  assert.deepEqual(await initial.gradeCard("猫", "banish"), saved);
  assert.equal(h.read().savedWords, initial.savedWords);
  assert.deepEqual(await h.read().readLastGrade(), saved.last);
  assert.deepEqual(await h.read().undoGrade(saved.last), undone);
  assert.equal(h.read().savedWords, initial.savedWords);
  const refreshed = await h.reload({猫: before});
  assert.deepEqual(refreshed.savedWords.猫, before);
  assert.notEqual(refreshed.savedWords, initial.savedWords);
  for (const name of ["gradeCard", "undoGrade", "readLastGrade"] as const) {
    assert.equal(refreshed[name], initial[name]);
  }
  assert.deepEqual(h.calls, [
    ["loadLearningState", "ja"], ["gradeCard", "猫", "ja", "banish"], ["readLastGrade", "ja"],
    ["undoGrade", saved.last, "ja"], ["loadLearningState", "ja"]
  ]);
});

for (const difficulty of ["good", "banish"] as const) {
  test(`an assistant's earlier due date replaces a cached ${difficulty} grade`, async t => {
    const h = setup(t);
    const initial = await h.load({猫: card(1, 10)});
    // The backend may already have a different level when the grade reaches it.
    const saved = grade(difficulty, 2);
    h.replies.push(saved);
    await initial.gradeCard("猫", difficulty);
    assert.equal(h.read().getLearningState("猫"), 2);
    assert.equal(h.read().savedWords, initial.savedWords);
    const updated = await h.reload({猫: card(1, 5)});
    assert.deepEqual(updated.savedWords.猫, card(1, 5));
    assert.equal(updated.getLearningStateClass("猫"), "state1");
    assert.equal(updated.changeLearningState("猫"), 2);
  });
}

test("an undo during a load replaces the pending snapshot's future due date", async t => {
  const h = setup(t);
  const saved = grade("banish", 2);
  await h.load({猫: saved.card});
  const pending = deferred();
  const loading = await h.reload(pending.promise);
  const restored = card(2, 0);
  h.replies.push({status: "undone", card: restored});
  await loading.undoGrade(saved.last);
  pending.resolve({猫: saved.card});
  await flushPromises();
  assert.deepEqual(h.read().savedWords.猫, restored);
});

test("a superseded load cannot reinstate a grade after an undo and newer reload", async t => {
  const h = setup(t);
  const saved = grade("banish", 2);
  await h.load({猫: saved.card});
  const stale = deferred();
  const loading = await h.reload(stale.promise);
  const restored = card(2, 0);
  h.replies.push({status: "undone", card: restored});
  await loading.undoGrade(saved.last);
  const current = await h.reload({猫: restored});
  stale.resolve({猫: saved.card});
  await flushPromises();
  assert.equal(h.read().savedWords, current.savedWords);
  assert.deepEqual(h.read().savedWords.猫, restored);
});

test("a cached word absent from a reload is retained, including its exact review date", async t => {
  const h = setup(t);
  const initial = await h.load({猫: card(1, 0)});
  const saved = grade();
  h.replies.push(saved);
  await initial.gradeCard("猫", "good");
  const next = await h.reload({犬: card(2, 15)});
  assert.deepEqual(next.savedWords, {犬: card(2, 15), 猫: saved.card});
  assert.equal(next.getLearningState("猫"), 1);
});

test("changed grade and undo each reload and discard the stale word, even if missing", async t => {
  const h = setup(t);
  const initial = await h.load({猫: card(1, 20)});
  initial.setLearningLevel("猫", 2);
  initial.setLearningLevel("犬", 1);
  h.replies.push({status: "changed"});
  assert.deepEqual(await initial.gradeCard("猫", "easy"), {status: "changed"});
  const missing = await h.load({});
  assert.equal(missing.getLearningState("猫"), 0);
  assert.equal(Object.hasOwn(missing.savedWords, "猫"), false);
  assert.equal(missing.savedWords.犬.level, 1);
  const saved = grade();
  h.replies.push(saved, {status: "changed"});
  await missing.gradeCard("猫", "good");
  assert.deepEqual(await h.read().undoGrade(saved.last), {status: "changed"});
  const updated = await h.load({猫: card(2, 8)});
  assert.equal(updated.getLearningState("猫"), 2);
  assert.equal(h.calls.filter(([channel]) => channel === "loadLearningState").length, 3);
});

test("failed reviews propagate without advancing the cache and expired undo needs no reload", async t => {
  const h = setup(t);
  const initial = await h.load({猫: card(1, 10)});
  const saved = grade("hard", 2);
  const pending = deferred();
  h.replies.push(pending.promise, saved, new Error("undo failed"), {status: "expired"}, null);
  const attempt = initial.gradeCard("猫", "hard");
  assert.equal(h.read().refreshTrigger, initial.refreshTrigger);
  pending.reject(new Error("grade failed"));
  await assert.rejects(attempt, /grade failed/);
  assert.equal(h.read().refreshTrigger, initial.refreshTrigger);
  assert.equal(h.read().getLearningState("猫"), 1);
  await initial.gradeCard("猫", "hard");
  const after = h.read();
  assert.equal(after.refreshTrigger, initial.refreshTrigger + 1);
  assert.equal(after.getLearningState("猫"), 2);
  await assert.rejects(after.undoGrade(saved.last), /undo failed/);
  assert.deepEqual(await after.undoGrade(saved.last), {status: "expired"});
  assert.equal(h.read().refreshTrigger, after.refreshTrigger);
  assert.equal(h.read().savedWords, initial.savedWords);
  assert.equal(h.read().getLearningState("猫"), 2);
  assert.equal(await h.read().readLastGrade(), null);
  assert.equal(h.calls.filter(([channel]) => channel === "loadLearningState").length, 1);
});

test("popup writes queue before reading undo, and rapid clicks use each other's levels", async t => {
  const h = setup(t);
  const initial = await h.load({});
  const pending = deferred();
  h.writes.push(pending.promise);
  h.replies.push(null);
  initial.setLearningLevel("猫", 1);
  const last = initial.readLastGrade();
  assert.deepEqual(h.calls.map(([name]) => name), ["loadLearningState", "updateContent", "readLastGrade"]);
  assert.deepEqual(h.calls[1].slice(1, 3), ["猫", "ja"]);
  assert.equal(initial.changeLearningState("猫"), 2);
  assert.equal(initial.changeLearningState("猫"), 0);
  pending.resolve(false);
  assert.equal(await last, null);
  await flushPromises();
  assert.equal(h.read().getLearningState("猫"), 0, "an older failed write cannot roll back a newer click");
  assert.deepEqual(h.calls.filter(([name]) => name === "updateContent").map(call => (call[3] as SavedCard).level), [1, 2, 0]);
  assert.equal(h.read().savedWords, initial.savedWords);
});

test("a failed popup write reloads instead of keeping an unsaved local word", async t => {
  const h = setup(t);
  const initial = await h.load({});
  h.writes.push(false);
  initial.setLearningLevel("猫", 1);
  await flushPromises();
  const cleared = await h.load({});
  assert.equal(cleared.getLearningState("猫"), 0);
  assert.deepEqual(cleared.savedWords, {});
});

test("delayed grades cannot undo a later popup edit or an authoritative store reload", async t => {
  const h = setup(t);
  const initial = await h.load({猫: card(1, 0)});
  const first = deferred();
  const second = deferred();
  h.replies.push(first.promise, second.promise);
  const pending = initial.gradeCard("猫", "good");
  initial.setLearningLevel("猫", 2);
  first.resolve(grade());
  await pending;
  assert.equal(h.read().getLearningState("猫"), 2);
  const next = initial.gradeCard("猫", "good");
  await h.reload({猫: card(0, 0)});
  second.resolve(grade());
  await next;
  assert.equal(h.read().getLearningState("猫"), 0);
});

test("a language switch isolates rapid clicks and invalidates old loads and review replies", async t => {
  const h = setup(t);
  const initial = await h.load({猫: card(1, 0)});
  initial.setLearningLevel("猫", 2);
  announceLearningStateChanged("zh");
  assert.equal(h.read().savedWords, initial.savedWords);
  const oldLoad = deferred();
  const oldGrade = deferred();
  await h.reload(oldLoad.promise);
  h.replies.push(oldGrade.promise);
  const pending = initial.gradeCard("猫", "good");
  const other = await h.load({}, "zh");
  assert.equal(other.changeLearningState("猫"), 1);
  assert.equal(h.calls.at(-1)[2], "zh");
  const current = await h.load({猫: card(0, 0)});
  oldLoad.resolve({猫: card(2, future)});
  oldGrade.resolve(grade());
  await pending;
  await flushPromises();
  assert.equal(h.read().savedWords, current.savedWords);
  assert.equal(h.read().getLearningState("猫"), 0);
  assert.equal(h.read().changeLearningState("猫"), 1);
});

test("vocabulary matching inherited object keys is handled as ordinary words", async t => {
  const h = setup(t);
  const initial = await h.load({});
  assert.equal(initial.getLearningState("constructor"), 0);
  assert.equal(initial.changeLearningState("__proto__"), 1);
  const snapshot = await h.reload({});
  assert.equal(snapshot.savedWords["__proto__"].level, 1);
  assert.equal(Object.getPrototypeOf(snapshot.savedWords), Object.prototype);
});
