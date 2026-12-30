import assert from "node:assert/strict";
import {test} from "node:test";
import {emit} from "@tauri-apps/api/event";
import {mockIPC, mockWindows} from "@tauri-apps/api/mocks";
import {NativePlayer} from "../renderer/utils/nativePlayer";

test("native playback fits ASS to the displayed picture across rotation and source changes", async () => {
  const globals = globalThis as Record<string, any>;
  const saved = {window: globals.window, document: globals.document};
  const css = new Map<string, string>();
  globals.document = {documentElement: {style: {
    setProperty: (name: string, value: string) => css.set(name, value),
    removeProperty: (name: string) => css.delete(name)
  }}};
  globals.window = {crypto: globalThis.crypto};
  const player = new NativePlayer({} as HTMLElement, {set() {}});
  try {
    let observed: string[] = [];
    mockWindows("main");
    mockIPC((command, args) => {
      if (command === "player_observe") observed = (args as {names: string[]}).names;
    }, {shouldMockEvents: true});
    await player.open();
    const send = (name: string, value: string | null) => {
      assert.ok(observed.includes(name));
      return emit("player://event", {type: "property", name, value});
    };
    const aspect = () => css.get("--video-aspect");
    await send("video-out-params/aspect", "1.250000");
    assert.equal(aspect(), "1.25");
    await send("video-out-params/rotate", "90");
    assert.equal(aspect(), "0.8");
    await send("video-out-params/rotate", "0");
    await send("time-pos", "1.5");
    player.currentTime(4);
    assert.equal(player.observedTime(), 1.5);
    await send("time-pos", "4");
    assert.equal(player.observedTime(), 4);
    player.src({src: "next.mkv", path: "next.mkv"});
    assert.equal(player.observedTime(), null);
    assert.equal(aspect(), undefined);
    await emit("player://event", {type: "playback-restart"});
    assert.equal(aspect(), "1.25");
    for (const invalid of [null, "0", "-1", "nan", "Infinity"]) {
      await send("video-out-params/aspect", invalid);
      assert.equal(aspect(), undefined);
    }
    await send("video-out-params/aspect", "1.777778");
    assert.equal(aspect(), "1.777778");
    player.dispose();
    assert.equal(aspect(), undefined);
  } finally {
    player.dispose();
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete globals[key];
      else globals[key] = value;
    }
  }
});
