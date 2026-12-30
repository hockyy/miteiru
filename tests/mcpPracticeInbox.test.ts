import assert from "node:assert/strict";
import {test} from "node:test";
import {setStoreFactory} from "../main/handler/common/storeHandlers";
import {registerAssistantHandlers} from "../main/mcp/handlers";
import {createPracticeInbox, type PracticeItem, type PracticeSubmission} from "../main/mcp/practiceInbox";
import {handleMcpBody, ToolError, validateToolArguments} from "../main/mcp/protocol";
import {createMiteiruTools, type MiteiruToolDeps} from "../main/mcp/tools";
import {dispatchInvoke, ipcMain, setEventSink} from "../renderer/platform/backend/shims/desktop";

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
    for (const channel of ["practice:list", "practice:enqueue", "practice:remove", "assistant:connect-info",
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
  await dispatchInvoke("practice:remove", [item.id]);
  assert.deepEqual(await reopened.list(), [items[0]]);
  assert.deepEqual(events, Array(5).fill("practice:changed"));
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
