import assert from "node:assert/strict";
import path from "node:path";
import {describe, it} from "node:test";
import {deferred, flushPromises, HookHost, loadHooks} from "./helpers/reactHookHost";
import {
  getLiveCaptionsBridgeCandidates,
  getLiveCaptionsBridgeExecutableName,
  getLiveCaptionsAppleLocale,
  isLiveCaptionsSupported
} from "../main/helpers/liveCaptionsSupport";

it("shows first words immediately and throttles only live caption revisions", async (t) => {
  const globals = globalThis as Record<string, any>;
  const savedWindow = globals.window;
  const host = new HookHost();
  const {default: useLiveCaptions} = loadHooks<typeof import("../renderer/hooks/useLiveCaptions")>(
    "renderer/hooks/useLiveCaptions.tsx", host);
  let caption!: (text: string) => void;
  let state!: (value: typeof running) => void;
  const running = {supported: true, running: true, state: "running", latestCaption: "", latestError: ""};
  const noop = () => () => {};
  globals.window = {miteiruStore: {get: async (_: string, value: unknown) => value}, miteiru: {liveCaptions: {
    getState: async () => running,
    onCaption: (listener: typeof caption) => { caption = listener; return () => {}; },
    onState: (listener: typeof state) => { state = listener; return () => {}; },
    onError: noop, onDebug: noop
  }}};
  t.mock.timers.enable({apis: ["Date", "setTimeout"], now: 1000});
  try {
    const read = () => host.render(useLiveCaptions);
    read();
    await flushPromises();
    const interval = read().refreshIntervalMs;
    state(running);
    caption("冇");
    assert.equal(read().caption, "冇");
    caption("冇事");
    t.mock.timers.tick(interval - 1);
    assert.equal(read().caption, "冇");
    caption("冇事，唔緊要");
    t.mock.timers.tick(1);
    assert.equal(read().caption, "冇事，唔緊要");
    caption("retracted");
    caption("冇事，唔緊要");
    t.mock.timers.tick(interval);
    caption("下一句");
    assert.equal(read().caption, "下一句");
    caption("");
    assert.equal(read().caption, "");
    caption("係");
    assert.equal(read().caption, "係");
  } finally {
    host.dispose();
    if (savedWindow === undefined) delete globals.window;
    else globals.window = savedWindow;
  }
});

it("fetches history on demand after stop and ignores late replies after a clear", async t => {
  const globals = globalThis as Record<string, any>;
  const savedWindow = globals.window;
  const host = new HookHost();
  t.after(() => {
    host.dispose();
    if (savedWindow === undefined) delete globals.window;
    else globals.window = savedWindow;
  });
  const {default: useLiveCaptions} = loadHooks<typeof import("../renderer/hooks/useLiveCaptions")>(
    "renderer/hooks/useLiveCaptions.tsx", host);
  const stopped = {supported: true, running: false, state: "stopped", latestCaption: "", latestError: "", hasHistory: true};
  const old = [{id: 1, time: 100, text: "下一句。"}];
  const late = deferred();
  let requests = 0;
  let clears = 0;
  let onState!: (state: typeof stopped) => void;
  const noop = () => () => {};
  globals.window = {miteiruStore: {get: async (_: string, value: unknown) => value}, miteiru: {liveCaptions: {
    getState: async () => stopped,
    getHistory: async () => ++requests === 1 ? old : late.promise,
    clearHistory: async () => { clears++; },
    onState: (cb: typeof onState) => { onState = cb; return () => {}; },
    onCaption: noop, onError: noop, onDebug: noop,
  }}};
  const read = () => host.render(useLiveCaptions).history;
  read();
  await flushPromises();
  assert.equal(read().available, true);
  assert.equal(requests, 0);
  read().setOpen(true);
  read();
  await flushPromises();
  assert.deepEqual(read().entries, old);
  onState({...stopped});
  await read().clear();
  assert.equal(requests, 2);
  assert.equal(clears, 1);
  late.resolve(old);
  await flushPromises();
  assert.deepEqual(read().entries, []);
  read().setOpen(false);
  onState({...stopped, hasHistory: false});
  assert.equal(read().available, false);
  assert.equal(requests, 2);
});

it("selecting a local source lists devices but requires Start and rejects stale selections", async t => {
  const globals = globalThis as Record<string, any>;
  const savedWindow = globals.window;
  const host = new HookHost();
  t.after(() => {
    host.dispose();
    if (savedWindow === undefined) delete globals.window;
    else globals.window = savedWindow;
  });
  const {default: useLiveCaptions} = loadHooks<typeof import("../renderer/hooks/useLiveCaptions")>(
    "renderer/hooks/useLiveCaptions.tsx", host);
  const stopped = {supported: true, running: false, state: "stopped", latestCaption: "", latestError: ""};
  const started: unknown[] = [];
  let listings = 0;
  const noop = () => () => {};
  globals.window = {miteiruStore: {get: async (_: string, value: unknown) => value}, miteiru: {platform: "win32", liveCaptions: {
    getState: async () => stopped,
    onCaption: noop, onState: noop, onError: noop, onDebug: noop,
    listSources: async () => ({
      apps: listings++ === 0 ? [{id: "1:100", name: "Player"}] : [], microphones: [], modelReady: true,
    }),
    start: async (source: unknown) => {
      started.push(source);
      return {...stopped, source, state: "running", running: true};
    },
  }}};
  const read = () => host.render(useLiveCaptions);
  read();
  await flushPromises();
  assert.equal(read().source?.options.kind, "windows");
  assert.equal(listings, 0);
  read().source!.setOptions({kind: "apps", ids: []});
  assert.equal(read().source!.canStart, false);
  await flushPromises();
  read().source!.setOptions({kind: "apps", ids: ["1:100"]});
  assert.equal(read().source!.canStart, true);
  read().source!.refresh();
  read();
  await flushPromises();
  assert.equal(read().source!.canStart, false);
  await read().toggle();
  assert.deepEqual(started, []);
  read().source!.setOptions({kind: "system", ids: []});
  read();
  await flushPromises();
  assert.deepEqual(started, []);
  await read().toggle();
  assert.deepEqual(started, [{kind: "system", ids: []}]);
  assert.equal(read().running, true);
});

describe("isLiveCaptionsSupported", () => {
  it("is true on Windows", () => {
    assert.equal(isLiveCaptionsSupported({
      platform: "win32",
      arch: "x64",
      release: "10.0.22631"
    }), true);
  });

  it("is true on Apple Silicon macOS 26 (Darwin 25+)", () => {
    assert.equal(isLiveCaptionsSupported({
      platform: "darwin",
      arch: "arm64",
      release: "25.5.0"
    }), true);
  });

  it("is false on Intel Macs", () => {
    assert.equal(isLiveCaptionsSupported({
      platform: "darwin",
      arch: "x64",
      release: "25.5.0"
    }), false);
  });

  it("is false on macOS before Tahoe", () => {
    assert.equal(isLiveCaptionsSupported({
      platform: "darwin",
      arch: "arm64",
      release: "24.6.0"
    }), false);
  });

  it("is false on Linux", () => {
    assert.equal(isLiveCaptionsSupported({
      platform: "linux",
      arch: "x64",
      release: "6.8.0"
    }), false);
  });
});

describe("getLiveCaptionsBridgeCandidates", () => {
  it("looks in extraResources for a packaged Mac app", () => {
    const candidates = getLiveCaptionsBridgeCandidates({
      platform: "darwin",
      resourcesPath: "/App/Miteiru.app/Contents/Resources",
      cwd: "/tmp",
      appPath: "/App/Miteiru.app/Contents/Resources/app.asar"
    });

    assert.equal(getLiveCaptionsBridgeExecutableName("darwin"), "MiteiruLiveCaptionsBridge");
    assert.ok(candidates.includes(path.normalize(
      "/App/Miteiru.app/Contents/Resources/live-captions/MiteiruLiveCaptionsBridge"
    )));
  });

  it("looks in the repo resources folder for bun run dev", () => {
    const candidates = getLiveCaptionsBridgeCandidates({
      platform: "darwin",
      resourcesPath: "/Electron.app/Contents/Resources",
      cwd: "/Users/me/miteiru",
      appPath: "/Users/me/miteiru/app"
    });

    assert.ok(candidates.includes(path.normalize(
      "/Users/me/miteiru/resources/live-captions/MiteiruLiveCaptionsBridge"
    )));
    assert.ok(candidates.includes(path.normalize(
      "/Users/me/miteiru/native/live-captions/mac/MiteiruLiveCaptionsBridge"
    )));
  });
});

describe("getLiveCaptionsAppleLocale", () => {
  it("maps Japanese tokenizers to ja_JP", () => {
    assert.deepEqual(getLiveCaptionsAppleLocale("kuromoji"), {locale: "ja_JP", languageCode: "ja"});
  });

  it("maps Mandarin and Cantonese", () => {
    assert.deepEqual(getLiveCaptionsAppleLocale("jieba"), {locale: "zh_CN", languageCode: "zh-CN"});
    assert.deepEqual(getLiveCaptionsAppleLocale("cantonese"), {locale: "yue_CN", languageCode: "yue"});
  });

  it("rejects Vietnamese and an unloaded tokenizer", () => {
    assert.equal(getLiveCaptionsAppleLocale("vietnamese").locale, undefined);
    assert.match(getLiveCaptionsAppleLocale("vietnamese").error ?? "", /does not support/);
    assert.match(getLiveCaptionsAppleLocale("").error ?? "", /home screen/);
  });
});
