import assert from "node:assert/strict";
import {test} from "node:test";
import {parseAssFonts} from "../main/helpers/assFonts";

test("inline ASS fonts decode across wrapped lines, adjacent records, sections and EOF", () => {
  const source = [
    "\uFEFF[Script Info]", "fontname: outside.ttf", "!1",
    "[Fonts]", "fontname: My Font_BI0.ttf", "!!%", "!!!",
    "fontname: Regular.otf", "4V254Q", "",
    "[Graphics]", "fontname: image.ttf", "!1)",
    "[Events]", "Dialogue: 0,0:00:01,0:00:02,Default,,0,0,0,,fontname: normal text",
    "[FONTS]", "FontName: Second.woff2", "!1)"
  ].join("\r\n");
  assert.deepEqual(parseAssFonts(source), [
    {name: "My Font_BI0.ttf", data: Uint8Array.of(0, 1, 0, 0)},
    {name: "Regular.otf", data: Uint8Array.of(79, 84, 84, 79)},
    {name: "Second.woff2", data: Uint8Array.of(1, 2)}
  ]);
  assert.deepEqual(parseAssFonts("[Events]\nfontname: outside.ttf\n!1"), []);
});

test("all 64 digit values are valid, including brackets at both ends of a payload line", () => {
  const expected = Uint8Array.from({length: 257}, (_, i) => i);
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const digits = Array.from(Buffer.from(expected).toString("base64").replace(/=/g, ""),
    c => String.fromCharCode(33 + alphabet.indexOf(c))).join("");
  const [font, brackets] = parseAssFonts("\uFEFF[Fonts]\rfontname: Test.ttf\r" +
    digits.match(/.{1,80}/g).join("\r") + "\rfontname: brackets.ttf\r[!!]");
  assert.deepEqual(font.data, expected);
  assert.deepEqual(brackets.data, Uint8Array.of(232, 0, 60));
});

test("bad names, empty payloads, illegal digits and incomplete groups do not damage later records", () => {
  const source = [
    "[Fonts]", "fontname: empty.ttf", "fontname:", "!1",
    "fontname: ../outside.ttf", "!1", "fontname: bad.ttf", "!1)$", "aabc",
    "fontname: truncated.ttf", "!1)$!", "fontname: good.ttf", "!1"
  ].join("\n");
  assert.deepEqual(parseAssFonts(source), [{name: "good.ttf", data: Uint8Array.of(1)}]);
});

test("the attachment count is bounded", () => {
  const source = "[Fonts]\n" + "fontname: repeated.ttf\n!1\n".repeat(1000);
  assert.equal(parseAssFonts(source).length, 64);
});
