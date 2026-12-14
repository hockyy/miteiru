import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {test} from "node:test";
import ts from "typescript";
import {decodeText} from "../main/helpers/textEncoding";
import {parseSubtitleCues} from "../main/helpers/subtitleParser";
import Japanese from "../main/handler/japanese";
import {setStoreFactory} from "../main/handler/common/storeHandlers";
import {setSys} from "../renderer/platform/backend/sys";

test("media, subtitle and tokenizer paths do not import the retired packages", () => {
  const root = path.resolve(__dirname, "..");
  const retired = ["kuromoji", "@node-rs/jieba", "ass-compiler", "iconv-lite", "video.js", "videojs-youtube", "html-react-parser"];
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const dependencies = {...manifest.dependencies, ...manifest.devDependencies, ...manifest.optionalDependencies};
  for (const name of retired) assert.ok(!Object.hasOwn(dependencies, name), name);
  const files = fs.globSync("**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}", {cwd: root, exclude: [
    "**/node_modules/**", "**/target/**", "**/dist/**", "**/.next/**", "app/**", "renderer/out/**", "renderer/public/**", "src-tauri/resources/**"
  ]});
  for (const file of files) {
    const source = fs.readFileSync(path.join(root, file), "utf8");
    if (!retired.some((name) => source.includes(name))) continue;
    for (const {fileName} of ts.preProcessFile(source, true, true).importedFiles) {
      const specifier = fileName.split("node_modules/").at(-1);
      assert.ok(!retired.some((name) => specifier === name || specifier.startsWith(name + "/")), `${file} imports ${fileName}`);
    }
  }
});

const srt = (text: string) => `1\n00:00:01,000 --> 00:00:03,000\n${text}\n\n2\n00:00:04,000 --> 00:00:06,000\n${text}\n`;

test("decodeText reads legacy CJK encodings that the old detector returned null for", () => {
  // Fixed code-page bytes keep these checks independent of the decoder under test.
  const cases: [string, string, string][] = [
    ["shift_jis","今日はいい天気ですね。駅前の喫茶店でコーヒーを飲みたい。","8da193fa82cd82a282a293568b4382c582b782cb81428977914f82cc8b699283935882c58352815b8371815b82f088f982dd82bd82a28142"],
    ["euc-jp","今日はいい天気ですね。駅前の喫茶店でコーヒーを飲みたい。","baa3c6fca4cfa4a4a4a4c5b7b5a4a4c7a4b9a4cda1a3b1d8c1b0a4ceb5cac3e3c5b9a4c7a5b3a1bca5d2a1bca4f2b0fba4dfa4bfa4a4a1a3"],
    ["gb18030","今天天气真好啊。我想在车站前的咖啡店喝咖啡。","bdf1ccecccecc6f8d5e6bac3b0a1a1a3ced2cfebd4dab3b5d5bec7b0b5c4bfa7b7c8b5eabac8bfa7b7c8a1a3"],
    ["big5","今天天氣真好啊。我想在車站前的咖啡店喝咖啡。","a4b5a4d1a4d1aef0af75a66eb0daa143a7dab751a662a8aeafb8ab65aabaa940b0d8a9b1b3dca940b0d8a143"],
    ["euc-kr","오늘 날씨가 정말 좋네요. 역 앞 카페에서 커피를 마시고 싶어요.","bfc0b4c320b3afbebeb0a120c1a4b8bb20c1c1b3d7bfe42e20bfaa20bed520c4abc6e4bfa1bcad20c4bfc7c7b8a620b8b6bdc3b0ed20bdcdbeeebfe42e"],
    ["windows-1252","Café, déjà vu, à la fenêtre. C’est l’été.","436166e92c2064e96ae02076752c20e0206c612066656eea7472652e204392657374206c92e974e92e"],
    ["windows-1250","Příliš žluťoučký kůň úpěl ďábelské ódy.","50f8ed6c699a209e6c759d6f75e86bfd206bf9f220fa70ec6c20efe162656c736be920f364792e"],
    ["windows-1251","Привет, как дела? Это тест субтитров.","cff0e8e2e5f22c20eae0ea20e4e5ebe03f20ddf2ee20f2e5f1f220f1f3e1f2e8f2f0eee22e"],
  ];
  for (const [encoding, text, hex] of cases) {
    const source = srt(text);
    const buffer = Buffer.from(srt(Buffer.from(hex, "hex").toString("latin1")), "latin1");
    assert.equal(decodeText(buffer).text, source, encoding);
  }
});

test("decodeText honours byte-order marks and BOM-less UTF-16", () => {
  const input = srt("字幕のテスト");
  assert.equal(decodeText(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(input)])).text, input);
  const utf16 = Buffer.from("\ufeff" + input, "utf16le");
  assert.equal(decodeText(utf16).text, input);
  assert.equal(decodeText(utf16.swap16()).text, input);
  assert.equal(decodeText(Buffer.from(input, "utf16le")).text, input);
  const utf32 = Buffer.from("fffe0000575b0000555e0000b5f30100", "hex");
  assert.equal(decodeText(utf32).text, "字幕🎵");
  assert.equal(decodeText(utf32.swap32()).text, "字幕🎵");
  assert.equal(decodeText(Buffer.from(input)).encoding, "utf-8");
});

test("parseSubtitleCues reads ordinary SRT and WebVTT", () => {
  assert.deepEqual(parseSubtitleCues("1\n00:00:01,000 --> 00:00:02,500\nline one\nline two\n\n2\n00:00:03,000 --> 00:00:04,000\nthree\n"), [
    {id: "1", from: 1000, to: 2500, text: "line one\nline two"},
    {id: "2", from: 3000, to: 4000, text: "three"},
  ]);
  assert.deepEqual(parseSubtitleCues("WEBVTT\n\nNOTE a comment\n\nintro\n00:00:01.000 --> 00:00:02.000 align:start\n<v Bob>hello</v>\n"), [
    {id: "intro", from: 1000, to: 2000, text: "<v Bob>hello</v>"},
  ]);
});

test("parseSubtitleCues handles the inputs @plussub/srt-vtt-parser got wrong", () => {
  const first = (input: string) => parseSubtitleCues(input)[0];
  assert.deepEqual(first("1\n00:00:01.500 --> 00:00:02.000\nhello\n"), {id: "1", from: 1500, to: 2000, text: "hello"});
  assert.equal(first("1\n00:00:01,5 --> 00:00:02,000\nhello\n").from, 1500);
  assert.deepEqual(first("1\r\n00:00:01,000 --> 00:00:02,000\r\nhello\r\n\r\n"), {id: "1", from: 1000, to: 2000, text: "hello"});
  assert.deepEqual(first("WEBVTT\n\n00:01.000 --> 00:02.000 line:0\nhello\n"), {id: "", from: 1000, to: 2000, text: "hello"});
  assert.deepEqual(parseSubtitleCues("1\n00:00:01,000 --> 00:00:02,000\n\n2\n00:00:03,000 --> 00:00:04,000\nsecond\n").map((cue) => cue.text), ["", "second"]);
  assert.deepEqual(parseSubtitleCues("1\n00:00:01,000 --> 00:00:02,000\nhello\n\ngarbage\n").map((cue) => cue.text), ["hello"]);
  assert.deepEqual(parseSubtitleCues("1\n00:00:01,000 --> 00:00:02,000\nhello\n2\n00:00:03,000 --> 00:00:04,000\nworld\n"), [
    {id: "1", from: 1000, to: 2000, text: "hello"},
    {id: "", from: 3000, to: 4000, text: "world"},
  ]);
  assert.equal(first("1\n10:02:03,040 --> 10:02:04,000\nlate\n").from, ((10 * 60 + 2) * 60 + 3) * 1000 + 40);
});

test("a failed Japanese dictionary load can be retried", async () => {
  setStoreFactory(async () => ({get: (_key, fallback) => fallback, set: () => undefined}));
  let loads = 0;
  setSys(async (cmd) => {
    if (cmd === "japanese_load" && ++loads === 1) throw new Error("missing IPADIC");
    if (cmd === "japanese_tokenize") return [{surface_form: "見"}];
  });
  await assert.rejects(Japanese.loadKuromojiTokenizer(), /missing IPADIC/);
  const tokenizer = await Japanese.loadKuromojiTokenizer();
  assert.equal((await tokenizer.tokenizeForSentence("見た"))[0].surface_form, "見");
  assert.equal(await Japanese.loadKuromojiTokenizer(), tokenizer);
  assert.equal(loads, 2);
});

test("decodeText keeps UTF-8 with a stray bad byte and reads ISO-2022-JP", () => {
  const french = srt("Café, déjà vu, à la fenêtre. C’est l’été.");
  const utf8 = Buffer.from(french);
  const corrupted = Buffer.concat([utf8.subarray(0, 40), Buffer.from([0xff]), utf8.subarray(40)]);
  const decoded = decodeText(corrupted);
  assert.equal(decoded.encoding, "utf-8");
  assert.ok(decoded.text.includes("déjà vu"));

  // 日本語の字幕 in ISO-2022-JP (JIS escape sequences).
  const jis = Buffer.from([0x1b, 0x24, 0x42, 0x46, 0x7c, 0x4b, 0x5c, 0x38, 0x6c, 0x24, 0x4e, 0x3b, 0x7a, 0x4b, 0x6b, 0x1b, 0x28, 0x42]);
  const jisSubtitle = Buffer.concat(Array.from({length: 6}, () => Buffer.concat([Buffer.from("1\n00:00:01,000 --> 00:00:02,000\n"), jis, Buffer.from("\n\n")])));
  assert.ok(decodeText(jisSubtitle).text.includes("日本語の字幕"));
});

test("parseSubtitleCues keeps a cue whose only text is a number", () => {
  assert.deepEqual(parseSubtitleCues("00:00:01,000 --> 00:00:02,000\n42\n00:00:03,000 --> 00:00:04,000\nnext\n").map((cue) => cue.text), ["42", "next"]);
});
