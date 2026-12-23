import assert from "node:assert/strict";
import {test, type TestContext} from "node:test";
import {parseAssScript, type AssScript} from "../main/helpers/assSubtitles";
import {unpackMkvFonts} from "../renderer/hooks/useAssFonts";
import {face, names} from "./helpers/assFont";
import {deferred, flushPromises, HookHost, loadHooks} from "./helpers/reactHookHost";

function font(name: string, weight = 400, italic = false) {
  const bytes = Buffer.alloc(256);
  const os2 = Buffer.alloc(64);
  os2.writeUInt16BE(weight, 4);
  os2.writeUInt16BE(italic ? 1 : 0, 62);
  face(bytes, 0, [["OS/2", 64, os2], ["name", 128, names([1, name])]]);
  return bytes;
}

function packet(...fonts: Buffer[]) {
  const payload = Buffer.concat(fonts.flatMap(bytes => {
    const size = Buffer.alloc(4);
    size.writeUInt32LE(bytes.length);
    return [size, bytes];
  }));
  return Uint8Array.from(payload).buffer;
}

function subtitle(...fonts: Buffer[]) {
  const script = parseAssScript("[V4+ Styles]\nStyle: Default,My Sans,36\n[Events]\n" +
    "Dialogue: 0,0:00:00,0:00:05,Default,,0,0,0,,Hello {\\fn@明朝}世界");
  if (fonts.length) script.fonts = fonts.map(data => ({name: "unrelated-name.ttf", data: Uint8Array.from(data)}));
  return script;
}

type TestFace = Pick<FontFace, "family" | "weight" | "style">;

function setup(t: TestContext, response: () => Promise<ArrayBuffer>, onLoad: (face: TestFace) => Promise<void> = async () => {}) {
  const host = new HookHost();
  const calls: string[] = [];
  const fonts = new Set<TestFace>();
  const attempted: TestFace[] = [];
  const globals = {
    window: {__TAURI_INTERNALS__: {}},
    document: {fonts},
    FontFace: class {
      weight: string;
      style: string;
      constructor(public family: string, _bytes: Uint8Array, descriptors: FontFaceDescriptors) {
        Object.assign(this, descriptors);
      }
      async load() {
        attempted.push(this);
        await onLoad(this);
        return this;
      }
    }
  };
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, {configurable: true, value});
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  const {useAssFonts} = loadHooks<typeof import("../renderer/hooks/useAssFonts")>(
    "renderer/hooks/useAssFonts.ts", host, {
      invoke: async (cmd: string, {path}: {path: string}) => {
        calls.push(cmd + " " + path);
        return response();
      }
    });
  const render = (path: string, primary?: AssScript, secondary?: AssScript) =>
    host.render(() => useAssFonts(path, primary, secondary));
  return {render, calls, fonts, attempted, host};
}

test("MKV attachment frames respect lengths, byte offsets and truncated data", () => {
  const bytes = packet(Buffer.from("abc"), font("My Sans"));
  const [first, second] = unpackMkvFonts(bytes);
  assert.equal(first.buffer, bytes);
  assert.equal(second.byteOffset, 11);
  assert.deepEqual(second, Uint8Array.from(font("My Sans")));
  assert.deepEqual(unpackMkvFonts(bytes.slice(0, -1)), [first]);
  assert.deepEqual(unpackMkvFonts(Uint8Array.of(255, 255, 255, 255).buffer), []);
  assert.equal(unpackMkvFonts(packet(...Array(80).fill(Buffer.from("a")))).length, 64);
});

test("both slots share an MKV family, matching aliases and inline overrides, with private script fonts", async t => {
  const {render, calls, fonts, attempted, host} = setup(t, async () => packet(
    font("ABCDEF+My  Sans"), font("my sans", 700, true), font("明朝"), font("Unused")
  ));
  const primary = subtitle();
  const secondary = subtitle(font("My Sans"));
  const read = () => render("/C:/Movie.MKV", primary, secondary);
  assert.equal(read()("My Sans", true), undefined);
  await flushPromises();
  const lookup = read();
  assert.deepEqual(calls, ["mkv_extract_fonts C:/Movie.MKV"]);
  assert.equal(attempted.length, 4, "skips the unused attachment");
  const main = lookup("My Sans", true);
  const translation = lookup("My Sans", false);
  assert.ok(main && translation);
  assert.notEqual(main, translation);
  assert.notEqual(main, "My Sans");
  assert.deepEqual([...fonts].filter(f => f.family === main).map(f => [f.weight, f.style]),
    [["400", "normal"], ["700", "italic"]]);
  assert.ok(lookup("@明朝", true));
  assert.equal(lookup("@明朝", true), lookup("明朝", false));
  assert.equal(lookup("Unused", true), undefined);
  render("/C:/Movie.MKV", primary);
  await flushPromises();
  assert.equal(calls.length, 1);
  assert.ok(![...fonts].some(f => f.family === translation));
  host.dispose();
  assert.equal(fonts.size, 0);
});

test("invalid and rejected fonts fall back independently, including on remote and non-MKV videos", async t => {
  const {render, calls, fonts, host} = setup(t, async () => { throw new Error("unreadable"); },
    async f => { if (f.weight === "700") throw new Error("rejected"); });
  const primary = subtitle(font("My Sans", 700), font("明朝"), Buffer.from("invalid"));
  render("https://example.org/movie.mkv", primary);
  await flushPromises();
  const lookup = render("/movie.mp4", primary);
  assert.equal(lookup("My Sans", true), undefined);
  assert.ok(lookup("明朝", true));
  assert.equal(lookup("明朝", false), undefined);
  assert.deepEqual(calls, []);
  render("/movie.mkv", primary);
  await flushPromises();
  assert.equal(fonts.size, 1);
  assert.equal(calls.length, 1);
  host.dispose();
});

test("a late attachment response or completed face never registers on the next video", async t => {
  const reply = deferred<ArrayBuffer>();
  const loading = deferred<void>();
  const {render, fonts, attempted, host} = setup(t, () => reply.promise, () => loading.promise);
  render("/first.mkv", subtitle(font("My Sans")));
  assert.equal(attempted.length, 1);
  render("/second.mp4", subtitle());
  reply.resolve(packet(font("明朝")));
  loading.resolve();
  await flushPromises();
  assert.equal(attempted.length, 1);
  assert.equal(fonts.size, 0);
  host.dispose();
});
