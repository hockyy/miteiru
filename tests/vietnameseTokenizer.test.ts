import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {beforeEach, test} from "node:test";
import Vietnamese from "../main/handler/vietnamese";
import {vietnameseWords} from "../main/dictionary/studyPacks";
import {cheapestCut, otherSpellings} from "../main/language/vietnamese";

beforeEach(() => {
  // Another test file may have loaded the spoken pack in this process.
  vietnameseWords.meanings.clear();
  vietnameseWords.levels.clear();
  vietnameseWords.phrases.clear();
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

const summarize = (sentence: string) => Vietnamese.tokenize(sentence).map((token) => [
  token.origin,
  token.separation.map((part) => part.main).join(" "),
  token.meaning,
]);

test("the Vietnamese tokenizer matches syllables with punctuation attached", () => {
  assert.deepEqual(summarize("Nga, rồi."), [
    ["Nga", "Nga,", "Russia(n)"],
    ["rồi", "rồi.", "already"],
  ]);
});

test("the Vietnamese tokenizer falls back to the lowercase dictionary entry", () => {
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

test("the Vietnamese tokenizer does not join syllables across punctuation", () => {
  assert.deepEqual(summarize("nước, Nga"), [
    ["nước", "nước,", "country"],
    ["Nga", "Nga", "Russia(n)"],
  ]);
  assert.deepEqual(summarize("nước Nga"), [["nước Nga", "nước Nga", "Russia"]]);
});

test("the Vietnamese tokenizer keeps unknown words and bare punctuation as their own tokens", () => {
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

test("a word is found in its other spellings, with the accent as a separate character, and as a name written small", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "miteiru-vi-"));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const dictPath = path.join(dir, "vnedict.txt");
  await fs.writeFile(dictPath, "hóa đơn : bill\nkỹ : careful\nquý : precious\nđô la : dollar\ncó : to have\nHà Nội : Hanoi\n");
  assert.equal(await Vietnamese.setup({dictPath}), null);
  for (const [written, key] of [["hoá đơn", "hóa đơn"], ["Hoá Đơn", "hóa đơn"], ["kĩ", "kỹ"], ["quí", "quý"], ["đô-la", "đô la"], ["có".normalize("NFD"), "có"], ["hà nội", "Hà Nội"]]) {
    assert.deepEqual(summarize(written).map(([origin]) => origin), [key], written);
  }
  // What is shown stays as it was written.
  assert.equal(summarize("có".normalize("NFD"))[0][1], "có".normalize("NFD"));
  assert.deepEqual(summarize("có,kỹ...quý").map(([origin]) => origin), ["có", "kỹ", "quý"]);
});

test("other spellings move the tone mark and swap final i and y, and leave the rest alone", () => {
  assert.deepEqual(otherSpellings("khoẻ"), ["khỏe"]);
  assert.deepEqual(otherSpellings("thủy"), ["thuỷ"]);
  assert.deepEqual(otherSpellings("lý do"), ["lí do"]);
  assert.deepEqual(otherSpellings("bác sĩ"), ["bác sỹ"]);
  for (const word of ["quá", "hai", "toán", "ngày mai", "mua", "tôi"]) assert.deepEqual(otherSpellings(word), [], word);
});

test("another spelling of a word is found at the start of a sentence too", () => {
  Vietnamese.dictionary = new Map([["lý do", "reason"], ["khỏe", "healthy"], ["là", "to be"]]);
  assert.deepEqual(summarize("Lí do là").map(([origin, , meaning]) => [origin, meaning]), [["lý do", "reason"], ["là", "to be"]]);
  assert.deepEqual(summarize("Khoẻ")[0].slice(1), ["Khoẻ", "healthy"]);
});

test("among the possible cuts the most common words win, and a plain phrase is never one word", () => {
  Vietnamese.dictionary = new Map(["câu", "chuyện", "này", "câu chuyện", "chuyện này", "của", "anh", "của anh"].map((word) => [word, word]));
  for (const [word, level] of [["câu", 6], ["chuyện", 7], ["này", 12], ["câu chuyện", 9], ["chuyện này", 7], ["của", 13], ["anh", 14]] as const) vietnameseWords.levels.set(word, level);
  vietnameseWords.phrases.add("của anh");
  assert.deepEqual(summarize("Câu chuyện này của anh").map(([origin]) => origin), ["câu chuyện", "này", "của", "anh"]);
  // Without levels the fewest words win, and the longer last word where two cuts are as short.
  vietnameseWords.levels.clear();
  assert.deepEqual(summarize("câu chuyện này").map(([origin]) => origin), ["câu", "chuyện này"]);
});

test("the cheapest cut joins only what has a price and can't be longer than the longest word", () => {
  const price = (from: number, to: number) => to - from === 1 ? 5 : from === 1 && to === 3 ? 6 : undefined;
  assert.deepEqual(cheapestCut(4, 3, price), [1, 3, 4]);
  assert.deepEqual(cheapestCut(4, 1, price), [1, 2, 3, 4]);
  assert.deepEqual(cheapestCut(0, 3, price), []);
});
