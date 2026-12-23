import assert from "node:assert/strict";
import {test, type TestContext} from "node:test";
import {parseAssEntries, parseAssScript} from "../main/helpers/assSubtitles";
import {SubtitleContainer} from "../renderer/components/Subtitle/DataStructures";
import {buildLastVideo} from "../renderer/utils/continueWatching";
import {loadMediaPaths} from "../renderer/utils/mediaUtils";
import {flushPromises, HookHost, loadHooks} from "./helpers/reactHookHost";

const dialogue = "Dialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,{\\an8}HELLO";

function loader(t: TestContext) {
  t.mock.timers.enable({apis: ["setTimeout"]});
  const host = new HookHost();
  const {default: useLoadFiles} = loadHooks<typeof import("../renderer/hooks/useLoadFiles")>(
    "renderer/hooks/useLoadFiles.tsx", host);
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  const capitalized: string[] = [];
  const parsed: [string, boolean][] = [];
  const miteiru = {
    findPositionDeltaInFolder: async () => "/ep02.mkv",
    checkSubtitleFile: async (video: string) => [".ja.ass", ".en.ass"].map(suffix => video.replace(".mkv", suffix)),
    preprocessSubtitleCapitalization: async (path: string) => {
      capitalized.push(path);
      return path + ".srt";
    },
    parseSubtitle: async (path: string, originalAss: boolean) => {
      parsed.push([path, originalAss]);
      if (path.endsWith(".srt")) return {type: "srt", content: {entries: [{from: 1000, to: 2000, text: "Hello"}]}};
      return {type: "ass", content: originalAss ? {script: parseAssScript(dialogue)} : {entries: parseAssEntries(dialogue)}};
    }
  };
  Object.defineProperty(globalThis, "window", {configurable: true, value: {miteiru}});
  t.after(() => {
    host.dispose();
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  });
  const slots = {primary: new SubtitleContainer(), secondary: new SubtitleContainer()};
  const noop = () => {};
  const tokenize = async (origin: string) => [{origin, basicForm: "*"}];
  const read = () => host.render(() => useLoadFiles(noop,
    slots.primary, sub => { slots.primary = sub; }, slots.secondary, sub => { slots.secondary = sub; },
    {}, tokenize, noop, noop, null, "ja", noop, ""));
  const open = async (...paths: string[]) => {
    const loads: Promise<unknown>[] = [];
    await loadMediaPaths(paths, files => loads.push(read().onLoadFiles(files)), "ja");
    await Promise.all(loads);
  };
  return {read, open, slots, capitalized, parsed};
}

test("manual ASS files each ask before parsing, including English translations", async t => {
  const {read, open, slots, capitalized, parsed} = loader(t);
  await open("/show.ASS", "/show.en.ass");
  assert.equal(read().pendingSubtitlePath, "/show.ASS");
  assert.deepEqual(parsed, []);
  const original = () => read().setSubtitlePreprocessOptions({...read().subtitlePreprocessOptions, originalAss: true});
  original();
  await read().handleSelectPrimary();
  assert.equal(read().pendingSubtitlePath, "/show.en.ass");
  assert.ok(!read().subtitlePreprocessOptions.originalAss);
  original();
  await read().handleSelectSecondary();
  t.mock.timers.tick(0); // The tokenizer yields to playback before its first chunk.
  await flushPromises();
  assert.equal(read().showSubtitleModal, false);
  assert.deepEqual(capitalized, []);
  assert.deepEqual(parsed, [["/show.ASS", true], ["/show.en.ass", true]]);
  assert.equal(slots.primary.ass.events[0].alignment, 8);
  assert.deepEqual(slots.primary.lines[0].content, [{origin: "HELLO", basicForm: "*"}]);
  assert.equal(slots.secondary.ass.events[0].alignment, 8);
  assert.equal(slots.secondary.lines[0].content, "HELLO");

  await read().setOriginalAss("secondary", false);
  assert.deepEqual(capitalized, ["/show.en.ass"]);
  assert.deepEqual(parsed.at(-1), ["/show.en.ass.srt", false]);
  assert.equal(slots.secondary.path, "/show.en.ass");
  assert.equal(slots.secondary.ass, undefined);
  assert.equal(slots.secondary.lines[0].text, "Hello");
  assert.ok(slots.primary.ass);
});

test("paired subtitles load without prompting and keep independent styles on reload, stepping and resume", async t => {
  const {read, open, slots, parsed} = loader(t);
  await open("/ep01.mkv");
  assert.equal(read().showSubtitleModal, false);
  assert.deepEqual(parsed, [["/ep01.ja.ass.srt", false], ["/ep01.en.ass.srt", false]]);
  await read().setOriginalAss("primary", true);
  const saved = buildLastVideo({path: "/ep01.mkv", position: 30, primarySubtitle: slots.primary.path,
    secondarySubtitle: slots.secondary.path, primaryOriginalAss: Boolean(slots.primary.ass)});
  read().reloadLastPrimarySubtitle();
  await flushPromises();
  assert.deepEqual(parsed.slice(-2), [["/ep01.ja.ass", true], ["/ep01.ja.ass", true]]);
  assert.equal(await read().onVideoChangeHandler(), true);
  assert.deepEqual(parsed.slice(-2), [["/ep02.ja.ass", true], ["/ep02.en.ass.srt", false]]);
  await read().setOriginalAss("primary", false);
  await read().setOriginalAss("secondary", true);
  await read().continueVideo(saved);
  assert.equal(read().showSubtitleModal, false);
  assert.deepEqual(parsed.slice(-2), [["/ep01.ja.ass", true], ["/ep01.en.ass.srt", false]]);
});
