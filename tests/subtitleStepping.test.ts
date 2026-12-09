import assert from "node:assert/strict";
import {describe, it} from "node:test";
import {matchingSubtitleForVideo, samePathKey, subtitleSuffixAfterVideo} from "../renderer/utils/mediaUtils";
import {routeSubtitlesBesideVideo} from "../renderer/utils/subtitleTags";

describe("samePathKey", () => {
  it("treats a dropped Windows path and a forward-slash lookup path as the same file", () => {
    assert.equal(samePathKey("C:\\v\\Show.ja.srt"), samePathKey("C:/v/show.ja.srt"));
  });

  it("keeps the case of POSIX paths", () => {
    assert.notEqual(samePathKey("/v/Show.srt"), samePathKey("/v/show.srt"));
    assert.equal(samePathKey("/v/Show.srt"), "/v/Show.srt");
  });
});

describe("subtitleSuffixAfterVideo", () => {
  it("is the part after the video's name", () => {
    assert.equal(subtitleSuffixAfterVideo("/v/ep01.mkv", "/v/ep01.ja.srt"), ".ja.srt");
    assert.equal(subtitleSuffixAfterVideo("/v/ep01.mkv", "/v/ep01.srt"), ".srt");
  });

  it("ignores stem case on both Windows and POSIX paths, matching sidecar discovery", () => {
    assert.equal(subtitleSuffixAfterVideo("C:\\v\\EP01.mkv", "C:/v/ep01.ja.srt"), ".ja.srt");
    assert.equal(subtitleSuffixAfterVideo("/v/Show 01.mkv", "/v/show 01.ja.srt"), ".ja.srt");
    assert.equal(subtitleSuffixAfterVideo("/v/Show 01.mkv", "/v/show 01.EN.srt"), ".EN.srt");
  });

  it("is null for a subtitle not named after its video", () => {
    assert.equal(subtitleSuffixAfterVideo("/v/Show - 01.mkv", "/v/[Group] Show 01.ja.ass"), null);
    // ep010 is another episode, not ep01 with a suffix.
    assert.equal(subtitleSuffixAfterVideo("/v/ep01.mkv", "/v/ep010.srt"), null);
  });
});

describe("matchingSubtitleForVideo", () => {
  const beside = ["/v/ep02.en.srt", "/v/ep02.ja.srt"];

  it("finds the next video's subtitle with the same suffix", () => {
    assert.equal(matchingSubtitleForVideo("/v/ep01.mkv", "/v/ep01.ja.srt", "/v/ep02.mkv", beside), "/v/ep02.ja.srt");
    assert.equal(matchingSubtitleForVideo("/v/ep01.mkv", "/v/ep01.en.srt", "/v/ep02.mkv", beside), "/v/ep02.en.srt");
  });

  it("keeps case-mismatched POSIX sidecars in their slots when stepping to the next episode", () => {
    const ep1 = "/Users/me/Shows/Show 01.mkv";
    const ep2 = "/Users/me/Shows/Show 02.mkv";
    const ep1Subs = ["/Users/me/Shows/show 01.en.srt", "/Users/me/Shows/show 01.ja.srt"];
    const ep2Subs = ["/Users/me/Shows/show 02.en.srt", "/Users/me/Shows/show 02.ja.srt"];
    const routed = routeSubtitlesBesideVideo(ep1, ep1Subs, "ja");
    assert.deepEqual(routed, [
      {path: "/Users/me/Shows/show 01.ja.srt", target: "primary"},
      {path: "/Users/me/Shows/show 01.en.srt", target: "secondary"}
    ]);
    assert.equal(matchingSubtitleForVideo(ep1, routed[0].path, ep2, ep2Subs), "/Users/me/Shows/show 02.ja.srt");
    assert.equal(matchingSubtitleForVideo(ep1, routed[1].path, ep2, ep2Subs), "/Users/me/Shows/show 02.en.srt");
  });

  it("matches across suffix and stem case differences on POSIX and Windows paths", () => {
    assert.equal(
      matchingSubtitleForVideo("/v/Show 01.mkv", "/v/show 01.JA.SRT", "/v/Show 02.mkv", ["/v/show 02.en.srt", "/v/Show 02.ja.srt"]),
      "/v/Show 02.ja.srt"
    );
    assert.equal(
      matchingSubtitleForVideo("C:\\v\\ep01.mkv", "C:/v/EP01.JA.srt", "C:\\v\\ep02.mkv", ["C:/v/ep02.ja.srt"]),
      "C:/v/ep02.ja.srt"
    );
  });

  it("prefers an exact-case match when multiple case variants exist", () => {
    assert.equal(
      matchingSubtitleForVideo("/v/Show 01.mkv", "/v/Show 01.ja.srt", "/v/Show 02.mkv", [
        "/v/show 02.JA.srt",
        "/v/show 02.ja.srt",
        "/v/Show 02.ja.srt"
      ]),
      "/v/Show 02.ja.srt"
    );
    assert.equal(
      matchingSubtitleForVideo("/v/Show 01.mkv", "/v/show 01.JA.srt", "/v/Show 02.mkv", [
        "/v/Show 02.ja.srt",
        "/v/show 02.JA.srt"
      ]),
      "/v/show 02.JA.srt"
    );
  });

  it("is empty when the next video has no such subtitle", () => {
    assert.equal(matchingSubtitleForVideo("/v/ep01.mkv", "/v/ep01.ja.srt", "/v/ep02.mkv", ["/v/ep02.en.srt"]), "");
  });

  it("is empty for a subtitle not named after its video", () => {
    assert.equal(matchingSubtitleForVideo("/v/ep01.mkv", "/v/x.ja.srt", "/v/ep02.mkv", beside), "");
  });
});
