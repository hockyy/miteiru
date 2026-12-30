import assert from "node:assert/strict";
import {createRequire} from "node:module";
import path from "node:path";
import {test} from "node:test";
import {buildSync} from "esbuild";
import {convertOpencc} from "../main/headless/opencc";
import {LIVE_CAPTIONS_INVOKE_CHANNELS} from "../renderer/platform/platformApiChannels";
import {CAPTIONS_PACK_ID} from "../renderer/utils/languagePacks";
import type {LiveCaptionEntry, LiveCaptionOptions, LiveCaptionsApiState} from "../renderer/types/liveCaptions";

// Use the worker's real process stream, event sink and invoke registry. Only the
// syscalls are simulated, so no native helper or Windows caption session starts.
const shim = (name: string) => path.resolve("renderer/platform/backend/shims", name + ".ts");
const code = buildSync({
  stdin: {resolveDir: process.cwd(), contents: `
    export {registerLiveCaptionsHandlers, notifyLiveCaptionsLanguageChange} from "./main/handler/common/liveCaptionsHandlers";
    export {setSys} from "./renderer/platform/backend/sys";
    export {dispatchInvoke, setEventSink} from "./renderer/platform/backend/shims/desktop";
    export {dispatchProcEvent} from "./renderer/platform/backend/shims/childProcess";
  `},
  bundle: true, write: false, platform: "node", format: "cjs", define: {"process.platform": '"win32"'},
  alias: {"child_process": shim("childProcess"), "fs/promises": shim("fsPromises"), "#miteiru/opencc": shim("opencc"), path: "pathe"}
}).outputFiles[0].text;

function setupBridge(tokenizer = "", modelReady = true) {
  const module = {exports: {}};
  new Function("require", "module", "exports", code)(createRequire(__filename), module, module.exports);
  const bridge = module.exports as typeof import("../main/handler/common/liveCaptionsHandlers")
    & typeof import("../renderer/platform/backend/sys")
    & typeof import("../renderer/platform/backend/shims/desktop")
    & typeof import("../renderer/platform/backend/shims/childProcess");
  let id = 0;
  const launches: string[][] = [];
  const environments: unknown[] = [];
  const levels: unknown[] = [];
  const conversions: string[] = [];
  const captions: string[] = [];
  const mock = {
    listError: 0,
    verifyPack: async (id: string) => modelReady && id === CAPTIONS_PACK_ID ? "C:/語言 packs/live-captions" : null,
    convert: async (lines: string[]) => convertOpencc("s2hk", lines),
  };
  bridge.setSys(async (cmd, params) => {
    if (cmd === "opencc_convert_batch") {
      assert.equal(params?.mode, "s2hk");
      const lines = params?.lines as string[];
      conversions.push(...lines);
      return mock.convert(lines);
    }
    if (cmd === "langpack_status") return {packs: [{id: CAPTIONS_PACK_ID, state: modelReady ? "installed" : "missing"}]};
    if (cmd === "langpack_caption_dir") return mock.verifyPack(params?.id as string);
    if (cmd === "fs_stat") return {isFile: true};
    if (cmd === "proc_spawn") {
      environments.push(params?.env);
      launches.push(params?.args as string[]);
      if (launches.at(-1)?.[0] === "--list-sources") queueMicrotask(() => {
        if (mock.listError) return close(mock.listError);
        send({apps: [{id: "42:900", name: "Player"}], microphones: [{id: "mic-1", name: "Desk"}]});
        close(0);
      });
      return ++id;
    }
    if (cmd === "proc_end" || cmd === "proc_kill") return;
    throw new Error("Unexpected syscall " + cmd);
  });
  const states: LiveCaptionsApiState[] = [];
  const errors: unknown[] = [];
  bridge.setEventSink((channel, [payload]) => {
    if (channel === "live-captions:level") levels.push(payload);
    if (channel === "live-captions:caption") captions.push(payload as string);
    if (channel === "live-captions:state") states.push(payload as LiveCaptionsApiState);
    if (channel === "live-captions:error") errors.push(payload);
  });
  bridge.registerLiveCaptionsHandlers(() => tokenizer);
  const invoke = (method: keyof typeof LIVE_CAPTIONS_INVOKE_CHANNELS, source?: LiveCaptionOptions) =>
    bridge.dispatchInvoke(LIVE_CAPTIONS_INVOKE_CHANNELS[method], source ? [source] : []);
  const send = (message: object) => bridge.dispatchProcEvent("data", {
    id, stream: "stdout", data: Buffer.from(JSON.stringify(message) + "\r\n").toString("base64")
  });
  const stderr = (text: string) => bridge.dispatchProcEvent("data", {
    id, stream: "stderr", data: Buffer.from(text).toString("base64")
  });
  const close = (code: number) => bridge.dispatchProcEvent("exit", {id, code, signal: null});
  const language = (next: string) => {
    tokenizer = next;
    bridge.notifyLiveCaptionsLanguageChange();
  };
  return {states, errors, invoke, send, close, launches, environments, levels, conversions, captions, mock, stderr, language};
}

test("only a live local source sends bounded levels, without changing captions or history", async () => {
  const {invoke, send, levels, states, environments} = setupBridge("kuromoji");
  const voice = {type: "level", level: 0.6, speech: true};
  await invoke("start");
  send({type: "state", message: "started"});
  send(voice);
  await invoke("stop");
  await invoke("start", {kind: "system", ids: []});
  send(voice);
  assert.equal(environments[0], undefined);
  assert.equal((environments[1] as NodeJS.ProcessEnv).MITEIRU_CAPTION_PACK, "C:/語言 packs/live-captions");
  send({type: "state", message: "started"});
  const count = states.length;
  send({...voice, level: "1"});
  send({...voice, level: null});
  send({...voice, level: -0.2, speech: 1});
  send(voice);
  send({...voice, level: 2});
  assert.equal(states.length, count);
  assert.deepEqual(await invoke("getHistory"), []);
  await invoke("stop");
  send(voice);
  assert.deepEqual(levels, [{level: 0, speech: false}, {level: 0.6, speech: true}, {level: 1, speech: true}]);
});

test("an invalid pack cannot start capture and is never needed for discovery or Windows captions", async () => {
  const {invoke, launches, mock, environments, states} = setupBridge("jieba", false);
  mock.verifyPack = async () => { throw new Error("Bad hash"); };
  assert.equal((await invoke("listSources") as {modelReady: boolean}).modelReady, false);
  await invoke("start", {kind: "mic", ids: ["desk"]});
  assert.match(states.at(-1)!.latestError, /failed verification/);
  await invoke("start");
  await invoke("stop");
  assert.deepEqual(launches, [["--list-sources"], []]);
  assert.deepEqual(environments, [undefined, undefined]);
});

test("each optional model runs alone and can only be used with its intended language", async () => {
  for (const [tokenizer, language] of [["cantonese", "yue"], ["jieba", "zh"], ["kuromoji", "ja"]]) {
    const {invoke, launches, environments, states, mock} = setupBridge(tokenizer, false);
    const packId = `captions-sensevoice-${language}-win-x64`;
    const devices = await invoke("listSources") as {alternativePackId: string};
    assert.equal(devices.alternativePackId, packId);
    mock.verifyPack = async id => id === packId ? "C:/packs/" + id : null;
    for (const invalid of ["other", language === "ja" ? "captions-sensevoice-zh-win-x64" : "captions-sensevoice-ja-win-x64"]) {
      await invoke("start", {kind: "system", ids: [], packId: invalid});
      assert.match(states.at(-1)!.latestError, /current language/);
    }
    await invoke("start", {kind: "system", ids: [], packId});
    assert.deepEqual(launches, [["--list-sources"], ["--local", language, "system"]]);
    assert.equal((environments[1] as NodeJS.ProcessEnv).MITEIRU_CAPTION_PACK, "C:/packs/" + packId);
    await invoke("stop");
  }
});

test("SenseVoice Cantonese uses Hong Kong characters for both live text and history, preserving spoken words", async () => {
  const {invoke, send, captions, conversions} = setupBridge("cantonese");
  await invoke("start", {kind: "system", ids: []});
  send({type: "state", message: "started"});
  const raw = "呢几个字都表达唔到，我想讲嘅意思。";
  const expected = "呢幾個字都表達唔到，我想講嘅意思。";
  send({type: "caption", text: raw, final: true});
  const rows = await invoke("getHistory") as LiveCaptionEntry[];
  assert.deepEqual(rows.map(row => row.text), [expected]);
  assert.equal(captions.at(-1), expected);
  assert.equal((await invoke("getState") as LiveCaptionsApiState).latestCaption, expected);
  await invoke("stop");
  await invoke("start");
  send({type: "caption", text: raw});
  assert.equal(captions.at(-1), raw, "Windows captions retain their original script");
  await invoke("stop");
  assert.deepEqual(conversions, [raw]);
  for (const tokenizer of ["kuromoji", "jieba"]) {
    const other = setupBridge(tokenizer);
    await other.invoke("start", {kind: "system", ids: []});
    other.send({type: "caption", text: raw, final: true});
    await other.invoke("stop");
    assert.deepEqual(other.conversions, []);
  }
});

test("late Hong Kong conversions never overwrite a newer revision or reopen stopped or cleared captions", async () => {
  const {invoke, send, captions, mock} = setupBridge("cantonese");
  const pending: Array<(result: string[]) => void> = [];
  mock.convert = () => new Promise(resolve => pending.push(resolve));
  const lines = async () => (await invoke("getHistory") as LiveCaptionEntry[]).map(entry => entry.text);
  await invoke("start", {kind: "system", ids: []});
  send({type: "state", message: "started"});
  send({type: "caption", text: "去边", final: false});
  send({type: "caption", text: "你去边？", final: true});
  pending[1](["你去邊？"]);
  assert.deepEqual(await lines(), ["你去邊？"]);
  pending[0](["去邊"]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(captions.at(-1), "你去邊？");
  send({type: "caption", text: "饭", final: false});
  const duringClear = lines();
  await invoke("clearHistory");
  pending[2](["飯"]);
  assert.deepEqual(await duringClear, []);
  assert.equal(captions.at(-1), "你去邊？");
  send({type: "caption", text: "食饭", final: true});
  pending[3](["食飯"]);
  assert.deepEqual(await lines(), []);
  send({type: "caption", text: "仲有边个", final: false});
  await invoke("stop");
  pending[4](["仲有邊個"]);
  assert.deepEqual(await lines(), ["仲有邊個"]);
  assert.equal(captions.at(-1), "");
  assert.equal((await invoke("getState") as LiveCaptionsApiState).state, "stopped");
});

test("short pauses keep context on screen while only the latest draft changes", async () => {
  const {invoke, send, captions} = setupBridge("kuromoji");
  await invoke("start", {kind: "apps", ids: ["42:900"]});
  const say = (text: string, final = false) => send({type: "caption", text, final});
  say("今日は", true);
  say("駅で");
  assert.equal(captions.at(-1), "今日は 駅で");
  say("駅の前で");
  say("駅の前で待ってる。", true);
  say("うん", true);
  say("うん", true);
  say("今");
  assert.equal(captions.at(-1), "今日は 駅の前で待ってる。 うん うん 今");
  assert.equal((await invoke("getState") as LiveCaptionsApiState).latestCaption, captions.at(-1));
  assert.deepEqual((await invoke("getHistory") as LiveCaptionEntry[]).map(row => row.text),
    ["今日は", "駅の前で待ってる。", "うん", "うん", "今"]);
  await invoke("stop");
  await invoke("start", {kind: "mic", ids: ["desk"]});
  say("次の話", true);
  assert.equal(captions.at(-1), "次の話");
  await invoke("stop");
});

test("unpunctuated local speech rolls at a phrase boundary and retains the newest words", async () => {
  const {invoke, send, captions} = setupBridge("jieba");
  await invoke("start", {kind: "system", ids: []});
  const first = "一".repeat(15);
  const second = "二".repeat(32);
  const third = "三".repeat(21);
  for (const text of [first, second, third]) send({type: "caption", text, final: true});
  assert.equal(captions.at(-1), [first, second, third].join(" "));
  send({type: "caption", text: "现在", final: false});
  assert.equal(captions.at(-1), [second, third, "现在"].join(" "));
  const long = "𠵱".repeat(84) + "最后";
  send({type: "caption", text: long, final: true});
  assert.equal(captions.at(-1), "𠵱".repeat(68) + "最后");
  assert.equal((await invoke("getHistory") as LiveCaptionEntry[]).at(-1)!.text, long);
  await invoke("stop");
});

test("a Japanese sentence boundary counts the following space before dropping context", async () => {
  const {invoke, send, captions} = setupBridge("kuromoji");
  await invoke("start", {kind: "system", ids: []});
  const first = "東京".repeat(10) + "。";
  const draft = "か\u3099".repeat(49); // Each kana plus combining dakuten is one grapheme.
  send({type: "caption", text: first, final: true});
  send({type: "caption", text: draft, final: false});
  assert.equal(captions.at(-1), first.slice(1) + " " + draft);
  send({type: "caption", text: draft + "駅", final: true});
  assert.equal(captions.at(-1), draft + "駅");
  await invoke("stop");
});

test("out-of-order Cantonese conversions preserve completed context and discard stale drafts", async () => {
  const {invoke, send, captions, mock} = setupBridge("cantonese");
  const pending: Array<(result: string[]) => void> = [];
  mock.convert = () => new Promise(resolve => pending.push(resolve));
  await invoke("start", {kind: "system", ids: []});
  send({type: "caption", text: "你去边", final: true});
  send({type: "caption", text: "唔", final: false});
  send({type: "caption", text: "唔识路", final: false});
  pending[2](["唔識路"]);
  pending[0](["你去邊"]);
  pending[1](["唔"]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(captions.at(-1), "你去邊 唔識路");
  await invoke("clearHistory");
  send({type: "caption", text: "唔识路呀", final: true});
  pending[3](["唔識路呀"]);
  send({type: "caption", text: "呢边", final: true});
  pending[4](["呢邊"]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(captions.at(-1), "呢邊");
  assert.deepEqual((await invoke("getHistory") as LiveCaptionEntry[]).map(row => row.text), ["呢邊"]);
  await invoke("stop");
});

test("a failed script conversion falls back to the recognized text", async () => {
  const {invoke, send, captions, mock} = setupBridge("cantonese");
  mock.convert = async () => { throw new Error("Unavailable"); };
  await invoke("start", {kind: "system", ids: []});
  send({type: "caption", text: "我唔识", final: true});
  assert.equal((await invoke("getHistory") as LiveCaptionEntry[])[0].text, "我唔识");
  assert.equal(captions.at(-1), "我唔识");
  await invoke("stop");
});

test("changing language during a pending start launches only the new language and keeps the same source", async () => {
  const {invoke, launches, language} = setupBridge("jieba");
  const starting = invoke("start", {kind: "mic", ids: ["desk"]});
  language("cantonese");
  await starting;
  await new Promise(resolve => setImmediate(resolve));
  language("cantonese");
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(launches, [["--local", "yue", "mic", "desk"]]);
  await invoke("stop");
});

test("missing runtime is actionable on enumeration and startup, including signed .NET exit codes", async () => {
  const {invoke, states, close, stderr, mock} = setupBridge();
  const message = /Install the x64 \.NET Desktop Runtime \(8 or later\)/;
  mock.listError = 0x80008096 | 0;
  await assert.rejects(invoke("listSources"), message);
  await invoke("start");
  close(0x80008083);
  assert.match(states.at(-1)!.latestError, message);
  await invoke("start");
  stderr("You must install or update .NET to run this application.");
  close(1);
  assert.match(states.at(-1)!.latestError, message);
});

test("device discovery does not start capture and the selected microphone is passed as a single argument", async () => {
  const {invoke, states, launches} = setupBridge("jieba");
  assert.deepEqual(await invoke("listSources"), {
    apps: [{id: "42:900", name: "Player"}], microphones: [{id: "mic-1", name: "Desk"}], modelReady: true,
    alternativePackId: "captions-sensevoice-zh-win-x64", installedPackIds: [CAPTIONS_PACK_ID],
  });
  assert.deepEqual(launches, [["--list-sources"]]);
  assert.deepEqual(states, []);
  await invoke("start", {kind: "mic", ids: ["mic-1"]});
  assert.deepEqual(launches[1], ["--local", "zh", "mic", "mic-1"]);
  await invoke("stop");
});

test("leaving Study and Video cancels pending and active local audio, preserving history", async () => {
  const {invoke, launches, send, states} = setupBridge("kuromoji");
  const mic = {kind: "mic" as const, ids: ["usb"]};
  const pending = invoke("start", mic);
  await invoke("leave");
  await pending;
  assert.deepEqual(launches, []);
  await invoke("start", mic);
  send({type: "state", message: "started"});
  send({type: "caption", text: "声", final: false});
  await invoke("leave");
  assert.equal(states.at(-1)?.running, false);
  assert.equal(states.at(-1)?.latestCaption, "");
  assert.equal((await invoke("getHistory") as LiveCaptionEntry[])[0].text, "声");
});

test("a disappearing app clears the overlay without deleting its last words", async () => {
  const {invoke, send, close, states} = setupBridge("kuromoji");
  await invoke("start", {kind: "apps", ids: ["100:200"]});
  send({type: "state", message: "started"});
  send({type: "caption", text: "終わり", final: false});
  send({type: "error", message: "App closed."});
  close(1);
  assert.equal(states.at(-1)?.running, false);
  assert.equal(states.at(-1)?.latestCaption, "");
  assert.equal((await invoke("getHistory") as LiveCaptionEntry[])[0].text, "終わり");
});

test("local caption revisions replace the current row and repeated utterances are retained", async () => {
  const {invoke, launches, send, states} = setupBridge("cantonese");
  const source = {kind: "apps" as const, ids: ["200:300", "400:500"]};
  await invoke("start", source);
  assert.deepEqual(launches, [["--local", "yue", "apps", ...source.ids]]);
  assert.deepEqual(states.at(-1)?.source, source);
  send({type: "state", message: "started"});
  send({type: "caption", text: "去邊", final: false});
  send({type: "caption", text: "你去邊呀？", final: true});
  send({type: "caption", text: "你去邊呀？", final: true});
  send({type: "caption", text: "未完", final: false});
  await invoke("stop");
  assert.deepEqual((await invoke("getHistory") as LiveCaptionEntry[]).map(r => r.text), ["你去邊呀？", "你去邊呀？", "未完"]);
  await invoke("start");
  assert.deepEqual(launches[1], []);
  await invoke("stop");
});

test("bad device selections, unsupported languages and missing models never fall back to desktop audio", async () => {
  const bridge = setupBridge("kuromoji");
  for (const kind of ["apps", "mic"] as const) await bridge.invoke("start", {kind, ids: []});
  await bridge.invoke("start", {kind: "apps", ids: ["invalid"]});
  await bridge.invoke("start", {kind: "mic", ids: ["a", "b"]});
  assert.deepEqual(bridge.launches, []);
  const missing = setupBridge("jieba", false);
  await missing.invoke("start", {kind: "system", ids: []});
  assert.deepEqual(missing.launches, []);
  assert.match(missing.states.at(-1)!.latestError, /Download the selected model/);
  const other = setupBridge("vietnamese");
  await other.invoke("start", {kind: "mic", ids: ["my-device"]});
  assert.deepEqual(other.launches, []);
});

test("a failed Live Captions helper leaves the player ready to retry with its original error", async () => {
  const {states, errors, invoke, send, close} = setupBridge();
  await invoke("start");
  const message = "Windows Live Captions setup is incomplete.";
  send({type: "error", message});
  close(1);
  assert.equal(states.at(-1)?.state, "error");
  assert.equal(states.at(-1)?.running, false);
  assert.equal(states.at(-1)?.latestError, message);
  assert.deepEqual(errors, [message]);

  await invoke("start");
  send({type: "state", message: "started"});
  assert.equal(states.at(-1)?.state, "running");
  assert.equal(states.at(-1)?.latestError, "");
});

test("history follows the longer Windows buffer while the player shows just its latest words", async () => {
  const {states, invoke, send} = setupBridge();
  const lines = async () => (await invoke("getHistory") as LiveCaptionEntry[]).map(entry => entry.text);
  await invoke("start");
  send({type: "state", message: "started"});
  const first = "Hello! This is the first sentence. Here is another one.";
  const caption = (text: string, historyText?: string) => send({type: "caption", text, historyText});
  caption(first);
  const next = first + " Here is a third one.";
  caption("third one.", next);
  assert.equal((await invoke("getState") as LiveCaptionsApiState).latestCaption, "third one.");
  assert.deepEqual(await lines(), ["Hello!", "This is the first sentence.", "Here is another one.", "Here is a third one."]);
  const before = states.length;
  caption("third one.", next.replace("another", "a newer"));
  assert.equal(states.length, before + 1, "a history-only revision refreshes the open panel");
  assert.deepEqual(await lines(), ["Hello!", "This is the first sentence.", "Here is a newer one.", "Here is a third one."]);
  await invoke("stop");
  assert.equal(states.at(-1)?.hasHistory, true);
  assert.equal((await lines()).at(-1), "Here is a third one.");
  await invoke("clearHistory");
  assert.deepEqual(await lines(), []);
  assert.equal(states.at(-1)?.hasHistory, false);
});
