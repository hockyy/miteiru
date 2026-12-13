import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {beforeEach, test} from "node:test";
import Vietnamese from "../main/handler/vietnamese";

beforeEach(() => {
  Vietnamese.dictionary = new Map([
    ["Nga", "Russia(n)"],
    ["nga", "Russia"],
    ["rồi", "already"],
    ["Việt Nam", "Vietnam"],
    ["tôi", "I"],
    ["yêu", "to love"],
    ["nước", "country"],
    ["nước Nga", "Russia"],
    ["hôm nay", "today"],
  ]);
});

const summarize = (sentence: string) => Vietnamese.tokenizeLongestSuffix(sentence).map((token) => [
  token.origin,
  token.separation.map((part) => part.main).join(" "),
  token.meaning,
]);

test("tokenizeLongestSuffix matches syllables with punctuation attached", () => {
  assert.deepEqual(summarize("Nga, rồi."), [
    ["Nga", "Nga,", "Russia(n)"],
    ["rồi", "rồi.", "already"],
  ]);
});

test("tokenizeLongestSuffix falls back to the lowercase dictionary entry", () => {
  assert.deepEqual(summarize("Tôi yêu Việt Nam!"), [
    ["tôi", "Tôi", "I"],
    ["yêu", "yêu", "to love"],
    ["Việt Nam", "Việt Nam!", "Vietnam"],
  ]);
  assert.deepEqual(summarize("Hôm nay"), [["hôm nay", "Hôm nay", "today"]]);
  assert.deepEqual(summarize("Nước Nga, rồi."), [
    ["nước Nga", "Nước Nga,", "Russia"],
    ["rồi", "rồi.", "already"],
  ]);
});

test("tokenizeLongestSuffix does not join syllables across punctuation", () => {
  assert.deepEqual(summarize("nước, Nga"), [
    ["nước", "nước,", "country"],
    ["Nga", "Nga", "Russia(n)"],
  ]);
  assert.deepEqual(summarize("nước Nga"), [["nước Nga", "nước Nga", "Russia"]]);
});

test("tokenizeLongestSuffix keeps unknown words and bare punctuation as their own tokens", () => {
  assert.deepEqual(summarize("- Xin  chào..."), [
    ["-", "-", ""],
    ["Xin", "Xin", ""],
    ["chào", "chào...", ""],
  ]);
});

test("the longest suffix is bounded by the loaded dictionary and respects both punctuation edges", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "miteiru-vi-"));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const dictPath = path.join(dir, "vnedict.txt");
  await fs.writeFile(dictPath, "ignored line\r\nNam : south\r\nViệt Nam : Vietnam : extra\nnước Việt Nam : country");
  assert.equal(await Vietnamese.setup({dictPath}), null);
  assert.deepEqual(summarize("«Nước Việt Nam!»"), [["nước Việt Nam", "«Nước Việt Nam!»", "country"]]);
  assert.deepEqual(summarize("nước «Việt Nam»"), [["nước", "nước", ""], ["Việt Nam", "«Việt Nam»", "Vietnam"]]);
  assert.deepEqual(summarize("nước Việt, Nam"), [["nước", "nước", ""], ["Việt", "Việt,", ""], ["Nam", "Nam", "south"]]);
  const lookup = t.mock.method(Vietnamese, "findDictionaryKey");
  assert.equal(summarize("unknown ".repeat(200)).length, 200);
  assert.ok(lookup.mock.callCount() <= 200 * 3);
  await fs.writeFile(dictPath, "yêu nước Việt Nam : love Vietnam\nhôm nay : today\n");
  await Vietnamese.loadDictionary();
  assert.deepEqual(summarize("HÔM NAY"), [["hôm nay", "HÔM NAY", "today"]]);
  assert.deepEqual(summarize("Yêu nước Việt Nam"), [["yêu nước Việt Nam", "Yêu nước Việt Nam", "love Vietnam"]]);
});
