import assert from "node:assert/strict";
import {test} from "node:test";
import {setStoreFactory} from "../main/handler/common/storeHandlers";
import {registerAssistantHandlers} from "../main/mcp/handlers";
import {createPracticeInbox, type PracticeItem, type PracticeSubmission} from "../main/mcp/practiceInbox";
import {handleMcpBody, ToolError, validateToolArguments} from "../main/mcp/protocol";
import {createMiteiruTools, type MiteiruToolDeps} from "../main/mcp/tools";
import {dispatchInvoke, ipcMain, setEventSink} from "../renderer/platform/backend/shims/desktop";
import {Store} from "../renderer/platform/backend/shims/store";
import {createFakeFs} from "./helpers/fakeSys";
import {parsePracticeFeedback} from "../renderer/utils/translationPractice";

const submission: PracticeSubmission = {
  type: "check", lang: "ja", toEnglish: false, level: "Beginner",
  sentence: "Penguins swim.", attempt: "penguinsは泳ぐ。"
};
const reply = JSON.stringify({
  correct: false, translation: "ペンギンは泳ぐ。", explanation: "The verb fits. Write penguin in katakana.",
  changes: [{source: "Penguins", original: "penguins", replacement: "ペンギン", kind: "vocabulary", explanation: "Use ペンギン."}],
  words: [{source: "swim", replacement: "泳ぐ", reading: "およぐ", gloss: "to swim"}]
});
const unexpected = (): never => { throw new Error("Practice should be independent of the language engines and video tools."); };
const deps: MiteiruToolDeps = {
  version: "test", loadedLanguage: unexpected, rememberedLanguage: unexpected, loadLanguage: unexpected,
  analyze: unexpected, savedWords: unexpected, lastVideo: unexpected, ytDlpAvailable: unexpected,
  searchYoutube: unexpected, videoInfo: unexpected, captionText: unexpected, openInWindow: unexpected
};
const memoryStore = () => {
  const values = new Map<string, unknown>();
  return {
    get: (key: string, fallback?: unknown) => values.get(key) ?? fallback,
    set: () => { throw new Error("Explicit saves must flush."); },
    setAndFlush: async (key: string, value: unknown) => {
      await Promise.resolve();
      values.set(key, structuredClone(value));
    }
  };
};

test("practice crosses the real IPC and MCP routes, survives reopening and only exposes pending submissions", async t => {
  const store = memoryStore();
  setStoreFactory(async () => store);
  const events: string[] = [];
  setEventSink(channel => events.push(channel));
  const practice = registerAssistantHandlers();
  t.after(() => {
    setEventSink(() => undefined);
    for (const channel of ["practice:list", "practice:enqueue", "practice:try", "practice:remove", "assistant:connect-info",
      "assistant:pending-video", "assistant:take-open-request", "assistant:decline-open-request"]) ipcMain.removeHandler(channel);
  });
  const tools = createMiteiruTools({...deps, practice});
  const call = async (name: string, args = {}) => {
    const body = JSON.stringify({jsonrpc: "2.0", method: "tools/call", id: 1, params: {name, arguments: args}});
    const answer = await handleMcpBody(body, (tool, input) => tools[tool](input), "test");
    assert.equal(answer.status, 200);
    return (answer.value as any).result;
  };
  const list = async () => (await call("list_practice_requests")).structuredContent;
  const item = await dispatchInvoke("practice:enqueue", [submission]) as PracticeItem;
  const another = await dispatchInvoke("practice:enqueue", [{...submission, type: "generate", lang: "yue", toEnglish: true}]) as PracticeItem;
  assert.equal(another.sentence, "");
  assert.equal(another.attempt, "");
  const {requests, total} = await list();
  assert.equal(total, 2);
  assert.deepEqual(requests.map(request => request.id), [item.id, another.id]);
  assert.equal(requests[0].attempt, submission.attempt);
  assert.match(requests[0].instructions, /Japanese/);
  assert.match(requests[0].instructions, /"words"/);
  assert.equal(requests[1].source, "Cantonese");
  assert.equal(requests[1].target, "English");
  assert.equal(requests[1].level, "Beginner");
  assert.doesNotMatch(JSON.stringify(requests[1]), /penguins/i);
  assert.equal((await call("list_practice_requests", {limit: 1})).structuredContent.requests.length, 1);
  assert.deepEqual((await call("list_practice_requests", {id: another.id})).structuredContent, {total: 1, requests: [requests[1]]});

  const answer = (id: string, response: string) => call("answer_practice_request", {id, response});
  assert.ok((await answer(item.id, "{}")).isError);
  assert.ok((await answer(another.id, reply)).isError);
  assert.equal((await list()).total, 2);
  assert.deepEqual((await answer(item.id, reply)).structuredContent, {id: item.id, answered: true});
  assert.ok((await answer(item.id, reply)).isError);
  assert.doesNotMatch(JSON.stringify(await list()), /penguins/i);
  await answer(another.id, JSON.stringify({sentence: "你食咗飯未呀？"}));
  assert.deepEqual(await list(), {total: 0, requests: []});
  const items = await dispatchInvoke("practice:list", []) as PracticeItem[];
  assert.equal(items[0].generated, "你食咗飯未呀？");
  assert.equal(items[1].feedback.attempt, submission.attempt);
  assert.deepEqual(items[1].feedback.changes[0].original, [{start: 0, end: 8}]);
  assert.equal(items[1].feedback.words[0].reading, "およぐ");
  const reopened = createPracticeInbox(() => undefined, async () => store);
  assert.deepEqual(await reopened.list(), items);
  const retry = await dispatchInvoke("practice:try", [item.id, item.id, {attempt: "泳ぎます", spoken: true}]) as PracticeItem;
  assert.equal(retry.id, item.id);
  assert.ok(retry.requestId && retry.requestId !== item.id);
  assert.deepEqual((await call("list_practice_requests", {id: item.id})).structuredContent, {total: 0, requests: []});
  const single = (await call("list_practice_requests", {id: retry.requestId})).structuredContent;
  assert.equal(single.total, 1);
  assert.equal(single.requests[0].spoken, true);
  assert.equal(single.requests[0].attempt, "泳ぎます");
  assert.equal("feedback" in single.requests[0], false);
  assert.doesNotMatch(JSON.stringify(single), /penguinsは|The verb fits|earlier|katakana/);
  assert.ok((await answer(item.id, reply)).isError);
  assert.ok((await answer(retry.requestId, reply)).structuredContent.answered);
  await dispatchInvoke("practice:remove", [item.id]);
  assert.deepEqual(await reopened.list(), [items[0]]);
  assert.deepEqual(events, Array(7).fill("practice:changed"));
});

test("legacy review and two retries share a row, preserve all feedback and move to the front", async () => {
  const store = memoryStore();
  const inbox = createPracticeInbox(() => undefined, async () => store);
  const first = await inbox.enqueue(submission);
  assert.equal(first.requestId, undefined);
  assert.equal(first.earlier, undefined);
  await inbox.answer(first.id, reply);
  const [legacy] = await inbox.list();
  const another = await inbox.enqueue({...submission, type: "generate"});
  await assert.rejects(inbox.retry(another.id, another.id, submission), /changed/);
  const second = await inbox.retry(first.id, first.id, {attempt: " 泳げる ", spoken: true});
  assert.equal(second.attempt, "泳げる");
  assert.equal(second.feedback, undefined);
  assert.deepEqual((await inbox.pending(5)).requests.map(task => task.id), [another.id, second.requestId]);
  const secondReply = JSON.stringify({correct: true, explanation: "A private second note."});
  await inbox.answer(second.requestId, secondReply);
  const [review] = await inbox.list();
  const third = await inbox.retry(first.id, second.requestId, {attempt: "泳ぎます", spoken: false});
  assert.equal(new Set([first.id, second.requestId, third.requestId]).size, 3);
  assert.deepEqual(third.earlier, [
    {id: first.id, createdAt: first.createdAt, attempt: first.attempt, feedback: legacy.feedback},
    {id: second.requestId, createdAt: second.createdAt, attempt: second.attempt, spoken: true, feedback: review.feedback}
  ]);
  const page = await inbox.pending(1, third.requestId);
  assert.equal(page.requests[0].id, third.requestId);
  assert.doesNotMatch(JSON.stringify(page), /泳げる|private second note|katakana|earlier|mishearing|pronunciation/);
  await inbox.answer(third.requestId, reply);
  const reopened = createPracticeInbox(() => undefined, async () => store);
  const rows = await reopened.list();
  assert.equal(rows.length, 2);
  assert.equal(rows[0].id, first.id);
  assert.deepEqual(rows[0].earlier, third.earlier);
  assert.equal(rows[0].feedback.attempt, third.attempt);
  assert.deepEqual(rows[1], another);
});

test("racing retries, replacements and replies cannot overwrite a newer request or lose a review", async () => {
  const store = memoryStore();
  const inbox = createPracticeInbox(() => undefined, async () => store);
  const {id} = await inbox.enqueue(submission);
  const [replacement] = await Promise.all([
    inbox.retry(id, id, {attempt: "replacement"}),
    assert.rejects(inbox.retry(id, id, {attempt: "overlap"}), /changed/),
    assert.rejects(inbox.answer(id, reply), /no longer pending/)
  ]);
  assert.deepEqual(replacement.earlier, []);
  assert.deepEqual(await inbox.pending(5, id), {total: 0, requests: []});
  const [, next] = await Promise.all([
    inbox.answer(replacement.requestId, reply),
    inbox.retry(id, replacement.requestId, {attempt: "third"})
  ]);
  assert.equal(next.earlier.length, 1);
  assert.equal(next.earlier[0].feedback.attempt, "replacement");
  await assert.rejects(inbox.retry(id, replacement.requestId, submission), /changed/);
  await assert.rejects(inbox.retry(id, next.requestId, {attempt: "  "}), /translation/);
  await assert.rejects(inbox.retry(id, next.requestId, {attempt: "𠮷".repeat(5001)}), /5,000/);
  await assert.rejects(inbox.retry(id, next.requestId, {attempt: "test", spoken: "yes" as any}), /spoken/);
  assert.deepEqual(await inbox.list(), [next]);
  await inbox.remove(id);
  await assert.rejects(inbox.answer(next.requestId, reply), /no longer pending/);
  await assert.rejects(inbox.retry(id, next.requestId, submission), /removed/);
});

test("history never fills the pending queue and a retry cannot exceed the pending limit", async () => {
  const store = memoryStore();
  const inbox = createPracticeInbox(() => {}, async () => store);
  const {id} = await inbox.enqueue(submission);
  await inbox.answer(id, reply);
  const completed = structuredClone((await inbox.list())[0]);
  const queued = await Promise.all(Array.from({length: 50}, () => inbox.enqueue(submission)));
  assert.equal((await inbox.list()).length, 51);
  await assert.rejects(inbox.enqueue(submission), /full/);
  await assert.rejects(inbox.retry(id, id, {attempt: "new"}), /full/);
  await inbox.retry(queued[0].id, queued[0].id, {attempt: "replace one"});
  assert.equal((await inbox.pending(1)).total, 50);
  assert.deepEqual((await inbox.list()).find(item => item.id === id), completed);
  await inbox.answer(queued[1].id, reply);
  const next = await inbox.retry(id, id, {attempt: "another"});
  assert.deepEqual(next.earlier[0].feedback, completed.feedback);
  assert.equal((await inbox.pending(1)).total, 50);
});

test("a failed retry flush and the ten-review cap both preserve every saved field", async () => {
  const store = memoryStore();
  let fail = false;
  let changes = 0;
  const inbox = createPracticeInbox(() => changes++, async () => ({
    ...store, setAndFlush: async (key, value) => {
      if (fail) throw new Error("Disk full");
      await store.setAndFlush(key, value);
    }
  }));
  const {id} = await inbox.enqueue(submission);
  await inbox.answer(id, reply);
  const initial = structuredClone(await inbox.list());
  fail = true;
  await assert.rejects(inbox.retry(id, id, {attempt: "two"}), /Disk full/);
  assert.deepEqual(await inbox.list(), initial);
  assert.equal(changes, 2);
  fail = false;
  let current = id;
  for (let i = 2; i <= 10; i++) {
    current = (await inbox.retry(id, current, {attempt: String(i)})).requestId;
    await inbox.answer(current, reply);
  }
  const full = structuredClone(await inbox.list());
  assert.equal(full[0].earlier.length, 9);
  assert.equal(full[0].earlier[0].attempt, submission.attempt);
  assert.equal(full[0].feedback.attempt, "10");
  await assert.rejects(inbox.retry(id, current, {attempt: "eleven"}), /10 reviews/);
  assert.deepEqual(await inbox.list(), full);
  assert.equal(changes, 20);
});

test("reopening a profile preserves legacy metadata, linked reviews and retired attempts until explicit removal", async () => {
  const disk = createFakeFs();
  const file = "isolated/config.json";
  const legacy = {
    ...submission, id: "original", createdAt: 42,
    feedback: parsePracticeFeedback(reply, submission.sentence, submission.attempt)
  };
  const unrelated = {...submission, id: "keep", createdAt: 22, attempt: "other request"};
  const initial = JSON.stringify({practice: {inbox: [legacy, unrelated]}, theme: "test"});
  disk.files.set(file, initial);
  const open = async () => {
    const store = await Store.open(file);
    return createPracticeInbox(() => undefined, async () => store);
  };
  const first = await open();
  assert.deepEqual(await first.list(), [legacy, unrelated]);
  assert.equal(disk.files.get(file), initial);
  const second = await first.retry(legacy.id, legacy.id, {attempt: "private transcript", spoken: true});
  const next = await open();
  assert.deepEqual(await next.list(), [second, unrelated]);
  const third = await next.retry(legacy.id, second.requestId, {attempt: "replacement"});
  assert.equal(third.spoken, undefined);
  assert.deepEqual(third.superseded, [{id: second.requestId, createdAt: second.createdAt, attempt: second.attempt, spoken: true}]);
  const remaining = await open();
  assert.deepEqual(await remaining.pending(5, second.requestId), {total: 0, requests: []});
  assert.doesNotMatch(JSON.stringify(await remaining.pending(5)), /private transcript|katakana|superseded|earlier/);
  await assert.rejects(remaining.answer(second.requestId, reply), /no longer pending/);
  await remaining.answer(third.requestId, reply);
  const fourth = await remaining.retry(legacy.id, third.requestId, {attempt: "one more"});
  await remaining.answer(fourth.requestId, reply);
  const reopened = await open();
  const [row, other] = await reopened.list();
  assert.deepEqual(other, unrelated);
  assert.equal(row.sentence, legacy.sentence);
  assert.deepEqual(row.earlier[0], {
    id: legacy.id, createdAt: legacy.createdAt, attempt: legacy.attempt, feedback: legacy.feedback
  });
  assert.deepEqual(row.earlier[1].feedback, parsePracticeFeedback(reply, legacy.sentence, third.attempt));
  assert.deepEqual(row.feedback, parsePracticeFeedback(reply, legacy.sentence, fourth.attempt));
  assert.deepEqual(row.superseded, third.superseded);
  assert.equal(disk.files.has(file + ".tmp"), false);
  await reopened.remove(legacy.id);
  assert.deepEqual(await (await open()).list(), [unrelated]);
  assert.deepEqual(JSON.parse(disk.files.get(file)), {practice: {inbox: [unrelated]}, theme: "test"});
});

test("replaced pending answers have an independent cap, with no eviction or charge against reviewed tries", async () => {
  const store = memoryStore();
  const inbox = createPracticeInbox(() => undefined, async () => store);
  const {id} = await inbox.enqueue(submission);
  let current = id;
  for (let index = 1; index <= 10; index++) {
    current = (await inbox.retry(id, current, {attempt: String(index), spoken: true})).requestId;
  }
  const before = structuredClone(await inbox.list());
  assert.equal(before[0].superseded.length, 10);
  assert.equal(before[0].superseded[0].attempt, submission.attempt);
  assert.equal(before[0].earlier.length, 0);
  await assert.rejects(inbox.retry(id, current, submission), /10 replaced answers/);
  assert.deepEqual(await inbox.list(), before);
  await inbox.answer(current, reply);
  const another = await inbox.retry(id, current, {attempt: "after a review"});
  assert.deepEqual(another.superseded, before[0].superseded);
  assert.equal(another.earlier.length, 1);
});

test("a word map shares only the sentence in either direction and saves the word links without a grade", async () => {
  const store = memoryStore();
  const inbox = createPracticeInbox(() => undefined, async () => store);
  await assert.rejects(inbox.enqueue({...submission, type: "map", sentence: " "}), /Enter a sentence/);
  for (const toEnglish of [false, true]) {
    const [source, replacement] = toEnglish ? ["ペンギン", "Penguins"] : ["Penguins", "ペンギン"];
    const item = await inbox.enqueue({...submission, type: "map", toEnglish, sentence: source, attempt: "private draft"});
    assert.equal(item.attempt, "");
    const {requests: [task]} = await inbox.pending(1);
    assert.equal(task.type, "map");
    assert.equal(task.source, toEnglish ? "Japanese" : "English");
    assert.equal(task.target, toEnglish ? "English" : "Japanese");
    assert.ok("sentence" in task && task.sentence === source);
    assert.equal("attempt" in task, false);
    assert.doesNotMatch(JSON.stringify(task), /private draft/);
    assert.match(task.instructions, /"words"/);
    await assert.rejects(inbox.answer(item.id, "{}"), /word mappings/);
    await inbox.answer(item.id, JSON.stringify({
      translation: replacement, explanation: "The noun can be plural in English.",
      words: [{source, replacement, gloss: "penguin"}]
    }));
    const [{feedback}] = await inbox.list();
    assert.equal(feedback.attempt, "");
    assert.equal(feedback.translation, replacement);
    assert.deepEqual(feedback.changes, []);
    assert.deepEqual(feedback.words[0].source, [{start: 0, end: source.length}]);
    assert.equal((await inbox.pending(1)).total, 0);
  }
});

test("practice serializes concurrent submissions, removes and replies, and recovers from a failed disk flush", async () => {
  const store = memoryStore();
  let fail = true;
  let notifications = 0;
  const inbox = createPracticeInbox(() => notifications++, async () => ({
    ...store, setAndFlush: async (key, value) => {
      if (fail) throw new Error("Disk full");
      await store.setAndFlush(key, value);
    }
  }));
  await assert.rejects(inbox.enqueue(submission), /Disk full/);
  assert.equal(notifications, 0);
  fail = false;
  const [a, b] = await Promise.all([inbox.enqueue(submission), inbox.enqueue(submission)]);
  assert.deepEqual(await inbox.list(), [b, a]);
  await Promise.all([
    inbox.remove(a.id), assert.rejects(inbox.answer(a.id, reply), /no longer pending/),
    inbox.answer(b.id, reply), assert.rejects(inbox.answer(b.id, reply), /no longer pending/)
  ]);
  assert.equal((await inbox.list()).length, 1);
  assert.equal(notifications, 4);
});

test("the practice inbox validates inputs, bounds saves, and refuses headless access without the app", async () => {
  const store = memoryStore();
  const inbox = createPracticeInbox(() => undefined, async () => store);
  for (const invalid of [{lang: "en"}, {level: "unknown"}, {type: "send"}, {sentence: " "}, {attempt: "a".repeat(5001)}]) {
    await assert.rejects(inbox.enqueue({...submission, ...invalid} as PracticeSubmission));
  }
  assert.throws(() => validateToolArguments("list_practice_requests", {limit: 51}), ToolError);
  assert.throws(() => validateToolArguments("list_practice_requests", {id: ""}), ToolError);
  assert.throws(() => validateToolArguments("list_practice_requests", {id: "x".repeat(65)}), ToolError);
  assert.throws(() => validateToolArguments("answer_practice_request", {id: "id"}), ToolError);
  assert.throws(() => validateToolArguments("answer_practice_request", {id: "id", response: "x".repeat(32001)}), ToolError);
  const headless = createMiteiruTools({...deps, server: "headless"});
  await assert.rejects(headless.list_practice_requests({}), /Open Miteiru/);
  await assert.rejects(headless.answer_practice_request({}), /Open Miteiru/);
  const items = await Promise.all(Array.from({length: 50}, () => inbox.enqueue(submission)));
  await assert.rejects(inbox.enqueue(submission), /full/);
  assert.equal((await inbox.pending(1)).requests[0].id, items[0].id);
  await inbox.remove(items[0].id);
  await inbox.enqueue(submission);
  assert.equal((await inbox.list()).length, 50);
});
