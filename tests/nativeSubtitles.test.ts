import assert from "node:assert/strict";
import {afterEach, test} from "node:test";
import {MediaAnalyzer, setNativeSubtitleReader, type NativeSubtitleReader} from "../main/helpers/mediaAnalyzer";

const track = (index: number, codec: string) => ({index, type: "subtitle" as const, codec});
const mkvInfo = {
  duration: 60,
  audioTracks: [],
  videoTracks: [],
  subtitleTracks: [track(2, "subrip"), track(3, "hdmv_pgs_subtitle"), track(4, "ass")]
};
const mp4Info = {...mkvInfo, subtitleTracks: [track(2, "mov_text")]};
const nativeInfo = (path: string) => path.endsWith(".mkv") ? mkvInfo : path.endsWith(".mp4") ? mp4Info : null;

const reader = (overrides: Partial<NativeSubtitleReader> = {}) => {
  const calls: string[] = [];
  const fake: NativeSubtitleReader = {
    tracks: async (path) => {
      calls.push(`tracks ${path}`);
      return nativeInfo(path);
    },
    extract: async (path, index) => {
      calls.push(`extract ${path} ${index}`);
      const selected = nativeInfo(path)?.subtitleTracks.find((entry) => entry.index === index);
      if (!selected || selected.codec === "hdmv_pgs_subtitle") return null;
      return `/tmp/miteiru_subtitle_1_${index}.srt`;
    },
    ...overrides
  };
  setNativeSubtitleReader(fake);
  return calls;
};

afterEach(() => setNativeSubtitleReader(null));

test("analyzeFile uses the native tracks for a Matroska file, without looking for ffprobe", async () => {
  const calls = reader();
  assert.deepEqual(await MediaAnalyzer.analyzeFile("/v/ep01.mkv"), mkvInfo);
  assert.deepEqual(calls, ["tracks /v/ep01.mkv"]);
});

test("analyzeFile falls back to ffprobe for other files and for native errors", async () => {
  // No system bridge in the test environment, so reaching it is the ffprobe error.
  reader();
  await assert.rejects(MediaAnalyzer.analyzeFile("/v/ep01.avi"), /ffprobe/i);
  reader({tracks: async () => { throw new Error("corrupt file"); }});
  await assert.rejects(MediaAnalyzer.analyzeFile("/v/ep01.mkv"), /ffprobe/i);
});

test("a text track is extracted in one native call without a second listing", async () => {
  const calls = reader();
  assert.equal(await MediaAnalyzer.extractSubtitleNatively("/v/ep01.mkv", 4), "/tmp/miteiru_subtitle_1_4.srt");
  assert.deepEqual(calls, ["extract /v/ep01.mkv 4"]);
});

test("the MP4 reader returns the original stream index and a temporary SRT", async () => {
  const calls = reader();
  assert.deepEqual(await MediaAnalyzer.analyzeFile("/v/ep.mp4"), mp4Info);
  assert.equal(await MediaAnalyzer.extractSubtitleNatively("/v/ep.mp4", 2), "/tmp/miteiru_subtitle_1_2.srt");
  assert.deepEqual(calls, ["tracks /v/ep.mp4", "extract /v/ep.mp4 2"]);
});

test("picture tracks, unknown tracks and other containers are left to FFmpeg", async () => {
  const calls = reader();
  assert.equal(await MediaAnalyzer.extractSubtitleNatively("/v/ep01.mkv", 3), null);
  assert.equal(await MediaAnalyzer.extractSubtitleNatively("/v/ep01.mkv", 9), null);
  assert.equal(await MediaAnalyzer.extractSubtitleNatively("/v/ep01.avi", 2), null);
  assert.equal(calls.some((call) => call.startsWith("tracks")), false);
});

test("extraction is independent of the listing and preserves its own errors", async () => {
  reader({tracks: async () => { throw new Error("corrupt file"); }});
  assert.equal(await MediaAnalyzer.extractSubtitleNatively("/v/ep01.mkv", 2), "/tmp/miteiru_subtitle_1_2.srt");
  reader({extract: async () => { throw new Error("the file is truncated"); }});
  await assert.rejects(MediaAnalyzer.extractSubtitleNatively("/v/ep01.mkv", 2), /truncated/);
});

test("without a reader everything is FFmpeg's", async () => {
  assert.equal(await MediaAnalyzer.extractSubtitleNatively("/v/ep01.mkv", 2), null);
});
