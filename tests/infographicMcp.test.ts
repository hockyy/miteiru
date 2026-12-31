import assert from "node:assert/strict";
import {test, type TestContext} from "node:test";
import {setStoreFactory} from "../main/handler/common/storeHandlers";
import {createHeadlessToolCall} from "../main/headless/main";
import {registerInfographicHandlers} from "../main/infographic/handlers";
import {infographicSchema, MAX_CANDIDATE_LENGTH} from "../main/infographic/model";
import type {Draft, DraftChange} from "../main/infographic/store";
import {handleMcpBody, mcpDefinitions, ToolError, validateToolArguments} from "../main/mcp/protocol";
import {createMiteiruTools, type MiteiruToolDeps} from "../main/mcp/tools";
import {dispatchInvoke, ipcMain, setEventSink} from "../renderer/platform/backend/shims/desktop";

const answer = "answer_infographic_request";
const pending = "list_infographic_requests";
const dataTools = ["list_infographics", "get_infographic", pending, answer];
const valid = JSON.stringify({kind: "kanji", source: "猫", meaning: "cat"});
const unexpected = (): never => assert.fail("Draft tools should not read learner settings or load a language.");
const deps: MiteiruToolDeps = {
  version: "test", loadedLanguage: unexpected, rememberedLanguage: unexpected, loadLanguage: unexpected,
  analyze: unexpected, savedWords: unexpected, lastVideo: unexpected, ytDlpAvailable: unexpected,
  searchYoutube: unexpected, videoInfo: unexpected, captionText: unexpected, openInWindow: unexpected
};

function backend(t: TestContext) {
  let rows: unknown = [];
  const io = {fail: false, delay: Promise.resolve()};
  setStoreFactory(async () => ({
    get: () => rows,
    set: () => assert.fail("Writes must flush"),
    setAndFlush: async (_key, next) => {
      await io.delay;
      if (io.fail) throw new Error("Could not write C:/personal/settings.json");
      rows = structuredClone(next);
    }
  }));
  const events: unknown[][] = [];
  const languages: string[] = [];
  setEventSink((channel, args) => events.push([channel, ...args]));
  const infographics = registerInfographicHandlers({
    ensureLanguage: async code => { languages.push(code); },
    jmdict: () => null,
    kanjidic: () => null
  });
  t.after(() => {
    setEventSink(() => undefined);
    for (const name of ["list", "get", "create", "commit", "remove", "enrich", "matches"]) ipcMain.removeHandler("infographic:" + name);
  });
  const tools = createMiteiruTools({...deps, infographics});
  const call = async (name: string, args = {}) => {
    const body = JSON.stringify({jsonrpc: "2.0", id: 1, method: "tools/call", params: {name, arguments: args}});
    const {value} = await handleMcpBody(body, (tool, input) => tools[tool](input), "test");
    return (value as any).result;
  };
  const create = (source: string, shared: boolean) => dispatchInvoke("infographic:create", [{source, shared}]) as Promise<Draft>;
  const commit = ({id, revision}: Draft, change: DraftChange) => dispatchInvoke("infographic:commit", [id, revision, change]) as Promise<Draft>;
  return {call, create, commit, io, events, languages, infographics};
}

test("discovery publishes the content schema, safe repair operations and the window controls", async () => {
  const tools = createMiteiruTools({...deps, server: "headless"});
  const {schema, repair} = await tools.infographic_schema({}) as any;
  assert.deepEqual(schema, infographicSchema);
  assert.deepEqual(repair.operations, ["add", "replace", "remove"]);
  assert.match(repair.path, /JSON Pointer/);
  const definition = (name: string) => mcpDefinitions.tools.find(tool => tool.name === name)!;
  for (const name of ["infographic_schema", ...dataTools]) {
    assert.equal((definition(name).annotations as any).readOnlyHint, name !== answer);
  }
  assert.match(repair.instructions, /includeFixes/);
  for (const name of ["create", "open", "patch", "candidate", "request", "preview", "attach", "export", "fillDictionary", "useTree"]) {
    assert.ok(definition("app_action").description.includes("infographic." + name));
  }
  assert.deepEqual(validateToolArguments(pending, {}), {limit: 5});
  for (const [tool, args] of [
    ["infographic_schema", {id: "x"}], ["list_infographics", {shared: false}], ["get_infographic", {}],
    ["get_infographic", {id: "x", includePrivate: true}], [pending, {limit: 0}], [pending, {limit: 51}],
    [pending, {id: ""}], [answer, {id: "x", response: {}}], [answer, {id: "x", response: "x".repeat(MAX_CANDIDATE_LENGTH + 1)}]
  ] as const) assert.throws(() => validateToolArguments(tool, args), ToolError);
  for (const name of dataTools) await assert.rejects(tools[name]({}), /Open Miteiru/);
});

test("headless can describe the schema offline but only the app may access drafts and pending work", async () => {
  const tools = createMiteiruTools({...deps, server: "headless"});
  const disabled = createHeadlessToolCall(tools, null, "addon missing");
  const disconnected = createHeadlessToolCall(tools, {call: async () => ({answered: false, reason: "not-open"})}, null);
  const old = createHeadlessToolCall(tools, {call: async () => ({answered: false, reason: "unknown-tool"})}, null);
  const connected = createHeadlessToolCall(tools, {
    call: async (name, args) => ({answered: true, result: {name, args}})
  }, "addon missing");
  const schema = await tools.infographic_schema({});
  assert.deepEqual(await disabled("infographic_schema", {}), schema);
  assert.deepEqual(await connected("infographic_schema", {}), schema);
  for (const name of dataTools) {
    const args = name === answer ? {id: "request", response: "{"} : name === "get_infographic" ? {id: "draft"} : {};
    await assert.rejects(disabled(name, args), /--no-proxy/);
    await assert.rejects(disconnected(name, args), /Open Miteiru/);
    await assert.rejects(old(name, args), /update/);
    assert.deepEqual(await connected(name, args), {name, args});
  }
  const stale = createHeadlessToolCall(tools, {call: async () => ({answered: true, error: "no longer pending"})}, null);
  await assert.rejects(stale(answer, {id: "old", response: valid}), /no longer pending/);
});

test("MCP reveals only shared drafts, with dimensions but no image handles, prior versions or private IDs", async t => {
  const {call, create, commit, events, languages} = backend(t);
  const hidden = await create("秘密", false);
  const missing = await call("get_infographic", {id: "unknown"});
  assert.ok(missing.isError);
  assert.deepEqual(await call("get_infographic", {id: hidden.id}), missing);
  assert.deepEqual((await call("list_infographics")).structuredContent, {drafts: []});
  const shared = await create("猫", true);
  const good = await commit(shared, {op: "candidate", raw: valid});
  const image = {id: "ab".repeat(16), width: 640, height: 480};
  const attached = await commit(good, {op: "image", image});
  const candidate = {kind: "kanji", source: "猫", meaning: 42};
  const partial = await commit(attached, {op: "candidate", raw: JSON.stringify(candidate)});
  const {id, revision, source, kind, issues} = partial;
  const summary = {id, revision, source, kind, pending: false, issueCount: 1};
  assert.deepEqual((await call("list_infographics")).structuredContent, {drafts: [summary]});
  assert.deepEqual((await call("get_infographic", {id})).structuredContent,
    {...summary, candidate, issues, image: {width: 640, height: 480}});
  assert.deepEqual(await dispatchInvoke("infographic:list", []), [partial, hidden]);
  assert.deepEqual(await dispatchInvoke("infographic:get", [id]), partial);
  assert.deepEqual(await dispatchInvoke("infographic:enrich", ["猫"]), {});
  assert.deepEqual(languages, ["ja"]);
  assert.equal(await dispatchInvoke("infographic:remove", [id, revision]), true);
  assert.deepEqual(await call("get_infographic", {id}), missing);
  assert.deepEqual(events, Array(6).fill(["infographic:changed"]));
});

test("preview matches use only the current valid revision and never replace stored fields", async t => {
  const {create, commit, call} = backend(t);
  const row = await create("部屋", false);
  const candidate = {kind: "word", source: row.source, meaning: "room", comparisons: [
    {text: "部屋", meaning: "room", entries: [{language: "yue", text: "房", reading: "fong4"}]},
  ]};
  const before = await commit(row, {op: "candidate", raw: JSON.stringify(candidate)});
  await assert.rejects(dispatchInvoke("infographic:matches", [row.id, row.revision]), /current valid revision/);
  const matched = await dispatchInvoke("infographic:matches", [row.id, before.revision]) as any;
  assert.deepEqual(matched.omitted, ["/comparisons/0/entries/0/reading"]);
  assert.deepEqual(matched.content.comparisons[0].entries, [{language: "yue", text: "房"}]);
  assert.deepEqual(await dispatchInvoke("infographic:get", [row.id]), before);
  assert.ok((await call("get_infographic", {id: row.id})).isError);
  const invalid = await commit(before, {op: "candidate", raw: "{"});
  await assert.rejects(dispatchInvoke("infographic:matches", [row.id, invalid.revision]), /current valid revision/);
});

test("a malformed response consumes one request, preserves the exact text and gives a bounded repair summary", async t => {
  const {call, create, commit} = backend(t);
  const queued = await commit(await create("猫", true), {op: "request", instruction: "Use a memory cue."});
  const second = await commit(await create("月", false), {op: "request"});
  const {id, requestId, revision} = queued;
  const page = (await call(pending, {limit: 1})).structuredContent;
  assert.equal(page.total, 2);
  assert.deepEqual(page.requests.map(item => item.id), [requestId]);
  assert.match(page.requests[0].instructions, /Use a memory cue/);
  assert.equal((await call(pending, {id: second.requestId})).structuredContent.requests[0].draftId, second.id);
  assert.equal((await call("get_infographic", {id})).structuredContent.requestId, requestId);
  assert.ok((await call(answer, {id, response: valid})).isError);
  const raw = '  {"meaning":\n  } ';
  const result = (await call(answer, {id: requestId, response: raw})).structuredContent;
  const repair = (await call("get_infographic", {id})).structuredContent;
  assert.equal(repair.raw, raw);
  assert.deepEqual(repair.candidate, queued.candidate);
  assert.equal(repair.issues[0].code, "syntax");
  assert.equal(repair.pending, false);
  assert.deepEqual(result, {id: requestId, answered: true, draftId: id, revision: revision + 1, issueCount: 1, issues: repair.issues});
  assert.deepEqual((await call(pending, {id: requestId})).structuredContent, {total: 0, requests: []});
  assert.ok((await call(answer, {id: requestId, response: valid})).isError);
  const many = JSON.stringify({words: [{}, {}, {}]});
  const summary = (await call(answer, {id: second.requestId, response: many})).structuredContent;
  assert.ok(summary.issueCount > 5);
  assert.equal(summary.issues.length, 5);
  assert.equal((await call("get_infographic", {id: second.id})).structuredContent.issues.length, summary.issueCount);
});

test("queued IPC edits beat stale replies and prevent reads until withdrawal is durable", async t => {
  const {call, create, commit, io, events, infographics} = backend(t);
  const first = await commit(await create("猫", true), {op: "request"});
  const next = await commit(first, {op: "request"});
  assert.ok((await call(answer, {id: first.requestId, response: valid})).isError);
  const hold = Promise.withResolvers<void>();
  io.delay = hold.promise;
  const withdrawn = commit(next, {op: "share", shared: false});
  const late = call(answer, {id: next.requestId, response: valid});
  const list = call("list_infographics");
  const drain = infographics.list();
  await Promise.resolve();
  assert.equal(events.length, 3);
  hold.resolve();
  assert.deepEqual(await drain, [await withdrawn]);
  assert.ok((await late).isError);
  assert.deepEqual((await list).structuredContent, {drafts: []});
  assert.deepEqual((await call(pending, {id: next.requestId})).structuredContent, {total: 0, requests: []});
  assert.equal(events.length, 4);
});

test("failed saves reveal no profile path and two simultaneous retries only commit once", async t => {
  const {call, create, commit, io, events} = backend(t);
  const queued = await commit(await create("猫", true), {op: "request"});
  const submit = () => call(answer, {id: queued.requestId, response: valid});
  io.fail = true;
  const failed = await submit();
  assert.ok(failed.isError);
  assert.doesNotMatch(JSON.stringify(failed), /personal|settings/);
  assert.equal((await call(pending)).structuredContent.total, 1);
  io.fail = false;
  const results = await Promise.all([submit(), submit()]);
  assert.equal(results.filter(r => r.isError).length, 1);
  assert.equal(results.find(r => !r.isError).structuredContent.issueCount, 0);
  assert.equal(events.length, 3);
  assert.deepEqual((await call("get_infographic", {id: queued.id})).structuredContent.candidate, JSON.parse(valid));
});
