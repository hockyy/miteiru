import assert from "node:assert/strict";
import {createRequire} from "node:module";
import path from "node:path";
import {test} from "node:test";
import {buildSync} from "esbuild";
import {createCaptionStream, type CaptionInput} from "../main/helpers/captionStream";

test("local ASR uses the complete raw phrase, revises in place and closes even an unchanged draft", () => {
  const stream = createCaptionStream("session-a");
  const push = (text: string, final: boolean, now: number) => stream.push({text, final}, now);
  const [first] = push("さき", false, 10);
  const [draft] = stream.snapshot();
  assert.deepEqual(first, {type: "appear", sessionId: "session-a", atMs: 10, line: draft});
  assert.equal(draft.revision, 1);
  assert.deepEqual(push("さき", false, 15), []);
  const phrase = "今度は" + "𠵱".repeat(90) + "。";
  const [second] = push(phrase, false, 20);
  assert.equal(second.type, "revise");
  const [done] = push(phrase, true, 30);
  assert.equal(done.type, "final");
  assert.deepEqual(stream.snapshot(), [{
    utteranceId: draft.utteranceId, revision: 2, text: phrase, startedAtMs: 10, updatedAtMs: 30, final: true,
  }]);
  const next = push(phrase, true, 40);
  assert.deepEqual(next.map(event => event.type), ["remove", "final"]);
  assert.notEqual(stream.snapshot()[0].utteranceId, draft.utteranceId);
  assert.equal(stream.snapshot()[0].revision, 1);
  assert.equal(stream.snapshot()[0].startedAtMs, 40);
  assert.equal(stream.snapshot().length, 1);
});

test("a changed final increments revision; snapshots and events cannot mutate the reducer", () => {
  const stream = createCaptionStream("same-session");
  const [draft] = stream.push({text: "draft", final: false}, 3);
  if ("line" in draft) draft.line.text = "poison";
  stream.snapshot()[0].text = "poison";
  assert.equal(stream.snapshot()[0].text, "draft");
  const [final] = stream.push({text: "completely different", final: true}, 7);
  assert.ok(final.type === "final" && final.line.revision === 2 && final.line.startedAtMs === 3);
  const id = stream.snapshot()[0].utteranceId;
  assert.deepEqual(stream.reset(8), [{type: "reset", sessionId: "same-session", atMs: 8}]);
  assert.deepEqual(stream.snapshot(), []);
  stream.push({text: "completely different", final: false}, 9);
  assert.notEqual(stream.snapshot()[0].utteranceId, id);
  assert.equal(stream.nextExpiry(), 12009);
});

test("Windows wraps and shortens the overlay while the entire active sentence remains revisable", () => {
  const stream = createCaptionStream("windows");
  const sentence = "Please remember to bring your umbrella because the weather forecast predicts rain in the evening";
  const text = sentence.slice(-10);
  stream.push({text: "Please remember"}, 100);
  const [first] = stream.snapshot();
  const [extended] = stream.push({text, historyText: sentence}, 110);
  assert.ok(extended.type === "revise" && extended.line.text === sentence);
  assert.deepEqual(stream.push({text, historyText: sentence.replace("to bring", "to\r\n  bring")}, 111), []);
  const corrected = sentence.replace("umbrella", "coat");
  const [change] = stream.push({text, historyText: corrected}, 115);
  assert.ok(change.type === "revise" && change.line.text === corrected);
  const [final] = stream.push({text: "evening.", historyText: corrected + "."}, 120);
  assert.ok(final.type === "final" && final.line.text === corrected + ".");
  assert.equal(final.line.utteranceId, first.utteranceId);
  assert.equal(final.line.startedAtMs, 100);
  assert.equal(final.line.updatedAtMs, 120);
  assert.equal(final.line.revision, 4);
});

test("Windows reconstructs a rolling window across many skipped updates without splitting Unicode", () => {
  const stream = createCaptionStream("rolling");
  const sentence = Array.from({length: 480}, (_, i) => "𠵱有" + i + "個").join("") + "。";
  const points = Array.from(sentence);
  let id = "";
  for (let count = 40; count < points.length + 130; count += 130) {
    const end = Math.min(count, points.length);
    const historyText = points.slice(Math.max(0, end - 270), end).join("");
    const text = points.slice(end - 10, end).join("");
    stream.push({text, historyText}, count);
    const [line] = stream.snapshot();
    id ||= line.utteranceId;
    assert.equal(line.utteranceId, id);
    assert.equal(line.text, points.slice(0, end).join(""));
    if (end === points.length) break;
  }
  assert.equal(stream.snapshot()[0].final, true);
});

test("very long continuous speech stays bounded without losing any of the final text", () => {
  const stream = createCaptionStream("bounded");
  const words = Array.from({length: 1800}, (_, i) => "𠵱" + i + "個").join("") + "。";
  const chars = Array.from(words);
  const finals: string[] = [];
  for (let end = 160; end < chars.length + 160; end += 160) {
    const n = Math.min(end, chars.length);
    const events = stream.push({
      text: chars.slice(n - 10, n).join(""),
      historyText: chars.slice(Math.max(0, n - 300), n).join(""),
    }, end * 2);
    for (const event of events) {
      if (event.type === "final") finals.push(event.line.text);
      if ("line" in event) {
        assert.ok(event.line.text.length <= 4096);
        assert.doesNotMatch(event.line.text, /\p{Cs}/u);
      }
    }
    if (n === chars.length) break;
  }
  assert.ok(finals.length > 1);
  assert.equal(finals.join(""), words);
});

test("a roll can finish the last sentence outside the short overlay; hidden history is never replayed", () => {
  const stream = createCaptionStream("cut");
  stream.push({text: "We need a cap", historyText: "Private old words. We need a cap"}, 1);
  assert.deepEqual(stream.snapshot().map(line => line.text), ["We need a cap"]);
  const [first] = stream.snapshot();
  const batch = stream.push({text: "Go now", historyText: "Private old words. We need a cab. Go now"}, 2);
  assert.deepEqual(batch.map(event => event.type), ["final", "remove", "appear"]);
  assert.ok(batch[0].type === "final" && batch[0].line.text === "We need a cab.");
  assert.equal(batch[0].line.utteranceId, first.utteranceId);
  assert.doesNotMatch(JSON.stringify(batch), /Private old words/);
  assert.deepEqual(stream.snapshot().map(line => line.text), ["Go now"]);
});

test("a fourth Windows line retires the oldest first, and repeated utterances get separate IDs", () => {
  const stream = createCaptionStream("visible");
  stream.push({text: "はい。はい。はい。"}, 10);
  const lines = stream.snapshot();
  assert.equal(new Set(lines.map(line => line.utteranceId)).size, 3);
  const batch = stream.push({text: "はい。はい。はい。次"}, 20);
  assert.deepEqual(batch.map(event => event.type), ["remove", "appear"]);
  assert.ok(batch[0].type === "remove" && batch[0].utteranceId === lines[0].utteranceId);
  assert.deepEqual(stream.snapshot().slice(0, 2), lines.slice(1));
  assert.equal(stream.snapshot().length, 3);
  assert.deepEqual(stream.push({text: "はい。はい。次"}, 21), []);
});

test("a blank removes display without making a final; reset clears active state without recycling IDs", () => {
  const stream = createCaptionStream("blank");
  stream.push({text: "testing"}, 0);
  const [first] = stream.snapshot();
  assert.deepEqual(stream.push({text: "", historyText: "testing"}, 1),
    [{type: "remove", utteranceId: first.utteranceId, atMs: 1, sessionId: "blank"}]);
  assert.deepEqual(stream.push({text: ""}, 2), []);
  stream.push({text: "testing"}, 3);
  assert.notEqual(stream.snapshot()[0].utteranceId, first.utteranceId);
  assert.deepEqual(stream.reset(4), [{type: "reset", sessionId: "blank", atMs: 4}]);
  assert.deepEqual(stream.snapshot(), []);
  assert.equal(stream.nextExpiry(), undefined);
});

test("a one-shot expiry does not need polling or promote drafts to finals", () => {
  const stream = createCaptionStream("silent");
  assert.equal(stream.nextExpiry(), undefined);
  stream.push({text: "First."}, 0);
  stream.push({text: "First. Second"}, 9000);
  assert.equal(stream.nextExpiry(), 12000);
  assert.deepEqual(stream.expire(11999), []);
  assert.deepEqual(stream.expire(12000).map(e => e.type), ["remove"]);
  assert.equal(stream.nextExpiry(), 21000);
  stream.push({text: "First. Second word"}, 13000);
  assert.deepEqual(stream.snapshot().map(line => line.text), ["Second word"]);
  assert.deepEqual(stream.expire(25000).map(e => e.type), ["remove"]);
  assert.equal(stream.nextExpiry(), undefined);
  assert.deepEqual(stream.snapshot(), []);
});

test("expired lines stay gone when an older line was corrected more recently", () => {
  const stream = createCaptionStream("expiry-order");
  stream.push({text: "First. Second."}, 0);
  stream.push({text: "First! Second."}, 3000);
  const [first, second] = stream.snapshot();
  const [expired] = stream.expire(12000);
  assert.ok(expired.type === "remove" && expired.utteranceId === second.utteranceId);
  stream.push({text: "First! Second. Third"}, 13000);
  assert.deepEqual(stream.snapshot().map(line => line.text), ["First!", "Third"]);
  assert.equal(stream.snapshot()[0].utteranceId, first.utteranceId);
  assert.equal(stream.nextExpiry(), 15000);
});

test("full expiry forgets the transcript but a Windows append cannot replay it", () => {
  const stream = createCaptionStream("expired");
  stream.push({text: "First."}, 0);
  const [first] = stream.snapshot();
  assert.deepEqual(stream.expire(12000).map(e => e.type), ["remove"]);
  assert.deepEqual(stream.snapshot(), []);
  assert.equal(stream.nextExpiry(), undefined);
  assert.deepEqual(stream.push({text: "First."}, 13000), []);
  assert.equal(stream.nextExpiry(), undefined);
  const fresh = stream.push({text: "First. Second"}, 15000);
  assert.deepEqual(fresh.map(e => e.type), ["appear"]);
  assert.doesNotMatch(JSON.stringify(fresh), /First/);
  assert.deepEqual(stream.snapshot().map(line => line.text), ["Second"]);
  const [next] = stream.snapshot();
  assert.notEqual(first.utteranceId, next.utteranceId);
  assert.equal(next.startedAtMs, 15000);
  assert.equal(stream.nextExpiry(), 27000);
  const changed = stream.push({text: "First. Second."}, 16000);
  assert.deepEqual(changed.map(e => e.type), ["final"]);
  assert.equal(stream.snapshot()[0].utteranceId, next.utteranceId);
  assert.doesNotMatch(JSON.stringify(changed), /First/);
  const afterSleep = stream.push({text: "First. Second. Third."}, 32000);
  assert.deepEqual(afterSleep.map(e => e.type), ["remove", "final"]);
  assert.doesNotMatch(JSON.stringify(afterSleep), /First|Second/);
});

test("a rolling, wrapped or corrected Windows prefix does not revive expired speech", () => {
  const stream = createCaptionStream("rolling-expiry");
  stream.push({text: "A private sentence. Last words."}, 10);
  stream.expire(12010);
  assert.deepEqual(stream.push({text: "Last\r\nwords!"}, 14000), []);
  const next = stream.push({text: "Last words! Next one."}, 15000);
  assert.doesNotMatch(JSON.stringify(next), /Last|private/);
  assert.deepEqual(stream.snapshot().map(line => line.text), ["Next one."]);
  stream.expire(27000);
  const after = stream.push({text: "Something different."}, 28000);
  assert.ok(after.length === 1 && after[0].type === "final" && after[0].line.text === "Something different.");
});

test("an expired draft still inside a clipped Windows window is not sent with fresh speech", () => {
  const stream = createCaptionStream("clipped");
  stream.push({text: "Private unfinished sentence"}, 0);
  stream.expire(12000);
  const batch = stream.push({text: "unfinished sentence ends here. New words."}, 13000);
  assert.deepEqual(stream.snapshot().map(line => line.text), ["New words."]);
  assert.doesNotMatch(JSON.stringify(batch), /unfinished|sentence/);
});

test("an overlay expansion cannot bring back expired speech when the next draft is rewritten", () => {
  const stream = createCaptionStream("expand");
  stream.push({text: "Private."}, 0);
  stream.expire(12000);
  stream.push({text: "It", historyText: "Private. It"}, 13000);
  const events = stream.push({text: "Private. Completely different."}, 14000);
  assert.doesNotMatch(JSON.stringify(events), /Private/);
  assert.deepEqual(stream.snapshot().map(line => line.text), ["Completely different."]);
});

test("a repeated sentence is new after a second copy, a blank or an explicit reset", () => {
  const stream = createCaptionStream("repeat");
  const ids = new Set<string>();
  const remember = () => {
    const lines = stream.snapshot();
    assert.equal(lines.length, 1);
    assert.equal(lines[0].text, "はい。");
    ids.add(lines[0].utteranceId);
  };
  stream.push({text: "はい。"}, 0);
  remember();
  stream.expire(12000);
  stream.push({text: "はい。はい。"}, 12001);
  remember();
  assert.deepEqual(stream.push({text: "はい。"}, 12002), []);
  remember();
  stream.expire(24002);
  stream.push({text: ""}, 24003);
  stream.push({text: "はい。"}, 24004);
  remember();
  stream.expire(36004);
  stream.reset(36005);
  stream.push({text: "はい。"}, 36006);
  remember();
  assert.equal(ids.size, 4);
});

test("new complete lines between native polls are sent exactly once, pre-subscription rows stay private", () => {
  const stream = createCaptionStream("skipped");
  const initial = stream.push({text: "We should", historyText: "Earlier private words. We should"}, 1);
  assert.doesNotMatch(JSON.stringify(initial), /Earlier private/);
  const batch = stream.push({text: "Now", historyText: "Earlier private words. We should go. Hurry! Hurry! Now"}, 2);
  assert.doesNotMatch(JSON.stringify(batch), /Earlier private/);
  assert.deepEqual(batch.filter(e => e.type === "final").map(e => e.line.text), ["We should go.", "Hurry!", "Hurry!"]);
  assert.deepEqual(batch.map(e => e.type), ["final", "remove", "final", "remove", "final", "remove", "appear"]);
  assert.deepEqual(stream.snapshot().map(line => line.text), ["Now"]);
  assert.deepEqual(stream.push({text: "Now", historyText: "We should go. Hurry! Hurry! Now"}, 3), []);
  stream.reset(4);
  const refilled = stream.push({text: "Today", historyText: "Old words. More old words. Today"}, 5);
  assert.deepEqual(refilled.map(e => e.type), ["appear"]);
  assert.doesNotMatch(JSON.stringify(refilled), /old words/i);
});

test("an audience joining a running Windows capture starts with only its newest utterance", () => {
  const stream = createCaptionStream("joining");
  const preexisting = "Private one. Private two. ";
  const start = {text: preexisting + "I need", initial: true};
  const seed = stream.push(start, 100);
  assert.deepEqual(stream.snapshot().map(line => line.text), ["I need"]);
  const [first] = stream.snapshot();
  assert.deepEqual(stream.push({text: start.text}, 101), []);
  const continued = stream.push({text: start.text + " help. Can you"}, 200);
  assert.deepEqual(continued.map(event => event.type), ["final", "appear"]);
  assert.deepEqual(stream.snapshot().map(line => line.text), ["I need help.", "Can you"]);
  assert.equal(stream.snapshot()[0].utteranceId, first.utteranceId);
  const scrolled = stream.push({text: "Private two. I need help. Can you come? Soon!"}, 300);
  assert.deepEqual(scrolled.map(event => event.type), ["final", "final"]);
  assert.deepEqual(stream.snapshot().map(line => line.text), ["I need help.", "Can you come?", "Soon!"]);
  assert.doesNotMatch(JSON.stringify([seed, continued, scrolled]), /Private/);
});

// The real worker's handler, IPC table and process stream run against synthetic
// syscall responses only. No helper executable or native capture is launched.
const shim = (name: string) => path.resolve("renderer/platform/backend/shims", name + ".ts");
const code = buildSync({
  stdin: {resolveDir: process.cwd(), contents: [
    'export * from "./main/handler/common/liveCaptionsHandlers";',
    'export {dispatchInvoke} from "./renderer/platform/backend/shims/desktop";',
    'export {setSys} from "./renderer/platform/backend/sys";',
    'export {dispatchProcEvent} from "./renderer/platform/backend/shims/childProcess";',
  ].join("\n")},
  bundle: true, write: false, platform: "node", format: "cjs", define: {"process.platform": '"win32"'},
  alias: {"child_process": shim("childProcess"), "fs/promises": shim("fsPromises"), "#miteiru/opencc": shim("opencc"), path: "pathe"}
}).outputFiles[0].text;

function setupCapture() {
  let now = 100;
  const module = {exports: {}};
  class Clock extends Date { static now() { return now; } }
  new Function("require", "module", "exports", "Date", code)(createRequire(__filename), module, module.exports, Clock);
  const bridge = module.exports as typeof import("../main/handler/common/liveCaptionsHandlers")
    & typeof import("../renderer/platform/backend/sys")
    & typeof import("../renderer/platform/backend/shims/desktop")
    & typeof import("../renderer/platform/backend/shims/childProcess");
  let processId = 0;
  const calls: string[] = [];
  const conversions: Array<(result: string[]) => void> = [];
  bridge.setSys(async cmd => {
    calls.push(cmd);
    if (cmd === "fs_stat") return {isFile: true};
    if (cmd === "langpack_caption_dir") return "test-pack";
    if (cmd === "proc_spawn") return ++processId;
    if (cmd === "proc_end" || cmd === "proc_kill") return;
    if (cmd === "opencc_convert_batch") return new Promise(resolve => conversions.push(resolve));
    throw new Error("Unexpected syscall " + cmd);
  });
  bridge.registerLiveCaptionsHandlers(() => "cantonese");
  const invoke = (name: string, ...args: unknown[]) => bridge.dispatchInvoke("live-captions:" + name, args);
  const send = (message: object, id = processId) => bridge.dispatchProcEvent("data", {
    id, stream: "stdout", data: Buffer.from(JSON.stringify(message) + "\r\n").toString("base64"),
  });
  return {bridge, calls, conversions, invoke, send, advance: (ms: number) => { now += ms; }};
}

test("attaching only seeds the current fresh native buffer, and detaching never controls capture", async () => {
  const {bridge, calls, invoke, send, advance} = setupCapture();
  const live: boolean[] = [];
  const received: Array<CaptionInput | null> = [];
  const dispose = bridge.installCaptionSink(value => received.push(value), active => live.push(active));
  assert.deepEqual(calls, []);
  assert.deepEqual(live, [false]);
  await invoke("start");
  send({type: "state", message: "started"});
  assert.deepEqual(live, [false, true]);
  assert.ok(bridge.isCaptionCaptureActive());
  send({type: "caption", text: "prior words"});
  send({type: "caption", text: "current", historyText: "The current", secret: "never send this"});
  const count = calls.length;
  const current: unknown[] = [];
  const detach = bridge.installCaptionSink((value, atMs) => current.push({value, atMs}));
  dispose();
  assert.deepEqual(current, [{value: {text: "current", historyText: "The current", initial: true}, atMs: 100}]);
  send({type: "caption", text: "next"});
  assert.equal(current.length, 2);
  detach();
  send({type: "caption", text: "another"});
  assert.equal(current.length, 2);
  assert.equal(calls.length, count);
  advance(12000);
  const fresh: Array<CaptionInput | null> = [];
  bridge.installCaptionSink(value => fresh.push(value), active => live.push(active));
  assert.deepEqual(fresh, []);
  send({type: "caption", text: "new phrase"});
  await invoke("clear-history");
  assert.deepEqual(fresh, [{text: "new phrase", initial: true}, null]);
  send({type: "caption", text: "new session"});
  send({type: "state", message: "restarted"});
  assert.equal(fresh.at(-1), null);
  await invoke("stop");
  assert.equal(live.at(-1), false);
  assert.equal(bridge.isCaptionCaptureActive(), false);
  const length = fresh.length;
  send({type: "caption", text: "stale"});
  assert.equal(fresh.length, length);
  assert.equal(calls.filter(call => call === "proc_spawn").length, 1);
});

test("raw revisions arrive before conversion, and a failed subscriber cannot interrupt local display", async () => {
  const {bridge, invoke, send, conversions} = setupCapture();
  const received: Array<CaptionInput | null> = [];
  await invoke("start", {kind: "system", ids: []});
  send({type: "state", message: "started"});
  bridge.installCaptionSink(value => received.push(value));
  send({type: "caption", text: "去边", final: false});
  send({type: "caption", text: "你去边", final: true});
  assert.deepEqual(received, [{text: "去边", final: false}, {text: "你去边", final: true}]);
  assert.equal(conversions.length, 2);
  conversions[1](["你去邊"]);
  conversions[0](["去邊"]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await invoke("get-state") as {latestCaption: string}).latestCaption, "你去邊");
  assert.equal(received.length, 2);
  bridge.installCaptionSink(() => { throw new Error("reader failed"); });
  send({type: "caption", text: "来", final: true});
  conversions[2](["來"]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await invoke("get-state") as {latestCaption: string}).latestCaption, "你去邊 來");
  await invoke("stop");
});
