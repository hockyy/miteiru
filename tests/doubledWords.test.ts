import assert from "node:assert/strict";
import {test} from "node:test";
import {doubledJyutping, doubledPinyin, undoubled} from "../main/language/doubledWords";
import {changedTones} from "../main/language/mandarinTones";

test("a doubled word is the word with both characters said twice", () => {
  assert.equal(undoubled("高高兴兴"), "高兴");
  assert.equal(undoubled("乾乾淨淨"), "乾淨");
  for (const word of ["高兴", "哈哈哈哈", "商量商量", "慢慢来", "开开心", "AABB", ""]) assert.equal(undoubled(word), undefined);
});

test("the second half of a doubled word keeps its own tone", () => {
  assert.deepEqual(doubledPinyin("漂漂亮亮", ["piao4", "piao5", "liang5", "liang5"]), ["piao4", "piao5", "liang4", "liang4"]);
  assert.deepEqual(doubledPinyin("清清楚楚", ["qīng", "qīng", "chu", "chǔ"]), ["qīng", "qīng", "chǔ", "chǔ"]);
  assert.deepEqual(doubledPinyin("暖暖和和", ["nuan3", "nuan3", "he2", "he2"]), ["nuan3", "nuan3", "huo2", "huo2"]);
  assert.equal(doubledPinyin("高高兴兴", ["gao1", "gao1", "xing4", "xing4"]), undefined);
  assert.equal(doubledPinyin("高兴", ["gao1", "xing4"]), undefined);
  assert.deepEqual(doubledJyutping("高高興興", ["gou1", "gou1", "hing3", "hing1"]), ["gou1", "gou1", "hing3", "hing3"]);
  assert.equal(doubledJyutping("公公婆婆", ["gung4", "gung1", "po4", "po2"]), undefined);
});

test("一 and 不 inside a word change their tone as in a line", () => {
  const said = (word: string, reading: string) => changedTones(word, reading.split(" ")).join(" ");
  assert.equal(said("一次次", "yi1 ci4 ci4"), "yi2 ci4 ci4");
  assert.equal(said("一开始", "yi1 kai1 shi3"), "yi4 kai1 shi3");
  assert.equal(said("再来一个", "zai4 lai2 yi1 ge5"), "zai4 lai2 yi2 ge5");
  assert.equal(said("不是吧", "bu4 shi4 ba5"), "bu2 shi4 ba5");
  assert.equal(said("不敢信", "bu4 gan3 xin4"), "bu4 gan3 xin4");
  for (const [word, reading] of [["第一名", "di4 yi1 ming2"], ["高一", "gao1 yi1"], ["一对二", "yi1 dui4 er4"], ["让一追二", "rang4 yi1 zhui1 er4"]]) assert.equal(said(word, reading), reading);
});
