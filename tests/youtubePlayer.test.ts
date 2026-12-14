import assert from "node:assert/strict";
import {afterEach, test} from "node:test";
import {mountYoutubeEmbed, YoutubePlayer} from "../renderer/utils/youtubePlayer";

const source = "https://www.youtube.com/watch?v=abcdefghijk";
const globals = globalThis as Record<string, any>;
const saved = {window: globals.window, document: globals.document};
afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete globals[key];
    else globals[key] = value;
  }
});

function fakeFrame() {
  const commands: unknown[] = [];
  const frame = {
    playVideo() { commands.push("play"); },
    pauseVideo() { commands.push("pause"); },
    seekTo(t: number, fast: boolean) { commands.push(["seek", t, fast]); },
    getCurrentTime: () => 8,
    getDuration: () => 90,
    getVideoLoadedFraction: () => 0.5,
    getPlaybackRate: () => 1,
    setPlaybackRate: (rate: number) => commands.push(["speed", rate]),
    getVolume: () => 61,
    setVolume: (level: number) => commands.push(["volume", level]),
    mute() { commands.push("mute"); },
    unMute() { commands.push("unmute"); },
    unloadModule: (name: string) => commands.push(["unload", name]),
    destroy: () => commands.push("destroy")
  };
  return {frame, commands};
}

test("embed maps state, metadata, time, captions, speed and volume and stops on disposal", async () => {
  const {frame, commands} = fakeFrame();
  const clock = {ticks: [] as number[], set(n: number) { this.ticks.push(n); }};
  const player = new YoutubePlayer(frame, clock, source, 7);
  const received: string[] = [];
  try {
    for (const name of ["play", "pause", "playing", "ended", "durationchange", "loadedmetadata"]) {
      player.on(name, () => received.push(name));
    }
    player.play();
    player.setState(1);
    player.setState(1);
    assert.equal(player.paused(), false);
    assert.equal(player.duration(), 90);
    assert.equal(player.bufferedEnd(), 45);
    assert.equal(player.currentSrc(), source);
    assert.equal(player.initialTime, 7);
    assert.equal(player.currentTime(), 8);
    assert.equal(player.currentTime(-5), 0);
    assert.equal(player.playbackRate(), 1);
    player.playbackRate(1.5);
    assert.equal(player.volume(), 0.61);
    player.volume(0.5);
    player.setState(3);
    assert.equal(player.paused(), false);
    player.pause();
    player.setState(2);
    assert.equal(player.paused(), true);
    const late = () => received.push("late");
    player.on("loadedmetadata", late);
    await Promise.resolve();
    player.off("loadedmetadata", late);
    player.setState(0);
    assert.deepEqual(received, ["loadedmetadata", "durationchange", "play", "playing", "pause", "late", "pause", "ended"]);
    assert.deepEqual(clock.ticks, [8, 8, 8, 8]);
  } finally {
    player.dispose();
    player.dispose();
  }
  player.setState(1);
  player.play();
  assert.deepEqual(commands, [
    "play", ["unload", "captions"], ["unload", "cc"], ["seek", 0, true], ["speed", 1.5],
    ["volume", 50], "unmute", "pause", "destroy"
  ]);
});

test("rapid reopens share one script and a cancelled load cannot take over the new iframe", async () => {
  const {frame, commands} = fakeFrame();
  const scripts: any[] = [];
  const errors: Error[] = [];
  const opened: YoutubePlayer[] = [];
  const params = {
    source, start: 17.55, muted: true, clock: {set() {}},
    onError: (error: Error) => errors.push(error),
    onReady: (ready: YoutubePlayer) => opened.push(ready)
  };
  const mount = {replaceChildren(child) { this.child = child; }} as unknown as HTMLDivElement;
  globals.window = {location: {origin: "http://127.0.0.1:12345"}};
  globals.document = {createElement: (tag: string) => ({tag}), head: {appendChild: (el: any) => scripts.push(el)}};
  const stopEarly = mountYoutubeEmbed(mount, params);
  stopEarly();
  const stop = mountYoutubeEmbed(mount, params);
  let events: any;
  try {
    assert.equal(scripts.length, 1);
    assert.equal(scripts[0].src, "https://www.youtube.com/iframe_api");
    globals.window.YT = {
      Player: function(iframe, opts) {
        assert.equal(iframe.referrerPolicy, "strict-origin-when-cross-origin");
        const url = new URL(iframe.src);
        assert.equal(url.pathname, "/embed/abcdefghijk");
        assert.equal(url.searchParams.get("origin"), globals.window.location.origin);
        assert.equal(url.searchParams.get("start"), "17");
        events = opts.events;
        return frame;
      }
    };
    globals.window.onYouTubeIframeAPIReady();
    await new Promise((resolve) => setTimeout(resolve, 0));
    events.onReady({target: frame});
    events.onStateChange({data: 1});
    events.onAutoplayBlocked();
    events.onError({data: 150});
    assert.equal(opened.length, 1);
    assert.equal(opened[0].paused(), true);
    assert.deepEqual(errors.map((e) => e.message), ["YouTube player error 150"]);
  } finally {
    stop();
  }
  events.onError({data: 153});
  assert.equal(errors.length, 1);
  assert.deepEqual(commands, ["mute", ["unload", "captions"], ["unload", "cc"], "destroy"]);
});

test("the embed rejects arbitrary links before any third-party request", async () => {
  const errors: Error[] = [];
  const stop = mountYoutubeEmbed({replaceChildren() {}} as HTMLElement, {
    source: "https://test.invalid/watch?v=abcdefghijk", start: 0, muted: false,
    clock: {set() {}}, onReady: () => assert.fail(), onError: (e) => errors.push(e)
  });
  await Promise.resolve();
  assert.match(errors[0].message, /invalid youtube/i);
  stop();
});
