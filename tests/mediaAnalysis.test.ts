import assert from "node:assert/strict";
import {test, type TestContext} from "node:test";
import {deferred, flushPromises, HookHost, loadHooks} from "./helpers/reactHookHost";
import type {TrackSelection} from "../renderer/components/Utils/MediaTrackSelectionModal";

const both: TrackSelection = {
  primarySubtitleType: "embedded", primarySubtitleTrackIndex: 0,
  secondarySubtitleType: "embedded", secondarySubtitleTrackIndex: 1,
  preprocessOptions: {titleCaseAllCaps: false}
};

async function openVideo(t: TestContext, primaryCodec = "mov_text") {
  const host = new HookHost();
  const {default: useMediaAnalysis} = loadHooks<typeof import("../renderer/hooks/useMediaAnalysis")>(
    "renderer/hooks/useMediaAnalysis.tsx", host);
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  const primary = deferred<string>();
  const secondary = deferred<string>();
  const removed: string[] = [];
  const calls: unknown[][] = [];
  const miteiru = {
    analyzeMediaFile: async () => ({
      duration: 10, audioTracks: [], videoTracks: [],
      subtitleTracks: [{index: 3, codec: primaryCodec}, {index: 5, codec: "ass"}]
    }),
    extractEmbeddedSubtitle: (path: string, index: number, format: string) => {
      calls.push([path, index, format]);
      return index === 3 ? primary.promise : secondary.promise;
    },
    cleanupTempSubtitle: async (path: string) => { removed.push(path); }
  };
  Object.defineProperty(globalThis, "window", {configurable: true, value: {miteiru}});
  t.after(() => {
    host.dispose();
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  });
  const source = {};
  const render = (opened = source) => host.render(() => useMediaAnalysis("/test/movie.mp4", opened));
  render();
  await flushPromises();
  return {select: render().handleTrackSelection, primary, secondary, calls, removed,
    reopen: () => render({}), close: () => host.dispose()};
}

test("SSA and ASS keep their formatting through extraction and each receives its own style choice", async (t) => {
  const {select, primary, secondary, calls} = await openVideo(t, "SSA");
  const loaded: unknown[][] = [];
  const pending = select({...both, preprocessOptions: {titleCaseAllCaps: true}, originalAss: {primary: true}},
    (...args) => { loaded.push(args); });
  assert.deepEqual(calls, [["/test/movie.mp4", 3, "ass"], ["/test/movie.mp4", 5, "ass"]]);
  primary.resolve("main.ass");
  secondary.resolve("translation.ass");
  await pending;
  assert.deepEqual(loaded, [
    ["main.ass", "primary", {titleCaseAllCaps: true, originalAss: true}],
    ["translation.ass", "secondary", {titleCaseAllCaps: true}]
  ]);
});

test("a usable subtitle loads without waiting for the other track and survives its failure", async (t) => {
  const {select, primary, secondary, calls, removed, close} = await openVideo(t);
  const loaded: unknown[][] = [];
  const pending = select(both, (...args) => { loaded.push(args); });
  assert.deepEqual(calls, [["/test/movie.mp4", 3, "srt"], ["/test/movie.mp4", 5, "ass"]]);
  primary.resolve("main.srt");
  await flushPromises();
  assert.deepEqual(loaded, [["main.srt", "primary", both.preprocessOptions]]);
  secondary.reject(new Error("FFmpeg not found"));
  await assert.rejects(pending, /Translation.*FFmpeg not found/);
  assert.deepEqual(removed, []);
  close();
  assert.deepEqual(removed, ["main.srt"]);
});

test("a failed main track still allows a later translation and cleans only the failed load", async (t) => {
  const {select, primary, secondary, removed, close} = await openVideo(t);
  const loaded: string[] = [];
  const pending = select(both, async (path, type) => {
    if (type === "primary") throw new Error("Cannot read text");
    loaded.push(path);
  });
  primary.resolve("damaged.srt");
  await flushPromises();
  assert.deepEqual(removed, ["damaged.srt"]);
  secondary.resolve("translation.ass");
  await assert.rejects(pending, /Main subtitles.*Cannot read text/);
  assert.deepEqual(loaded, ["translation.ass"]);
  close();
  assert.deepEqual(removed, ["damaged.srt", "translation.ass"]);
});

test("reopening the same path discards late successes and errors from the previous video", async (t) => {
  const {select, primary, secondary, removed, reopen} = await openVideo(t);
  const loaded: string[] = [];
  const pending = select(both, (path) => { loaded.push(path); });
  reopen();
  primary.resolve("old.srt");
  secondary.reject(new Error("old error"));
  assert.deepEqual(await pending, {extractedSubtitles: []});
  assert.deepEqual(loaded, []);
  assert.deepEqual(removed, ["old.srt"]);
});

test("closing during an asynchronous load cleans both paths exactly once", async (t) => {
  const {select, primary, secondary, removed, close} = await openVideo(t);
  const loading = deferred<void>();
  const pending = select(both, () => loading.promise);
  primary.resolve("in-use.srt");
  await flushPromises();
  close();
  assert.deepEqual(removed, ["in-use.srt"]);
  loading.reject(new Error("reader closed"));
  secondary.resolve("late.ass");
  assert.deepEqual(await pending, {extractedSubtitles: []});
  assert.deepEqual(removed, ["in-use.srt", "late.ass"]);
});
