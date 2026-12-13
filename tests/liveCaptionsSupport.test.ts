import assert from "node:assert/strict";
import path from "node:path";
import {describe, it} from "node:test";
import {flushPromises, HookHost, loadHooks} from "./helpers/reactHookHost";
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
  globals.window = {miteiru: {liveCaptions: {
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

  it("looks in the repo resources folder for npm run dev", () => {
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
