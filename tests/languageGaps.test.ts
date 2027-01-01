import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {test} from "node:test";
import {defaultAddonPath} from "../main/headless/nativeAddon";
import {assets, openLanguage, root, type FullToken} from "../scripts/eval/engines";
import {compareLine, parseBatch} from "../scripts/eval/languageGaps";

const fixtures = path.join(root, "tests/fixtures/language-gaps");
const files = fs.readdirSync(fixtures).filter((name) => name.endsWith(".txt"));
const token = (s: string, pinyin: string, gloss = true): FullToken =>
  ({s, word: true, pos: "noun", reading: {pinyin_num: pinyin}, gloss: gloss ? {en: ["something"], source: "test"} : null});

test("a batch holds words, a syllable for each character, alternatives, names and notes", () => {
  const [first, second, third] = parseBatch("# a note\nzh-Hans\n谁 来 了 | shei2/shui2 lai2 le5 # asked\nja\n一晩 で 乾いた | ひとばん で かわいた\nvi\nHôm_nay tôi gặp Lan* .");
  assert.equal(first.text, "谁来了");
  assert.deepEqual(first.words[0].readings, [["shei2", "shui2"]]);
  assert.deepEqual(second.words.map(({readings}) => readings[0][0]), ["ひとばん", "で", "かわいた"]);
  assert.equal(third.text, "Hôm nay tôi gặp Lan .");
  assert.deepEqual(third.words.map(({name}) => name), [false, false, false, true, false]);
  assert.throws(() => parseBatch("你 好 | ni3 hao3"), /the language comes first/);
  assert.throws(() => parseBatch("zh-Hans\n你 好 | ni3"), /2 characters, 1 syllables/);
});

test("a comparison names misread characters, words cut across and words without a meaning", () => {
  const [line] = parseBatch("zh-Hans\n我 没 喷 香水 | wo3 mei2 pen1 xiang1 shui3");
  const kinds = (tokens: FullToken[]) => compareLine(line, tokens).map(({kind, word, got}) => `${kind} ${word} ${got}`);
  assert.deepEqual(kinds([token("我", "wo3"), token("没", "mei2"), token("喷", "pen1"), token("香水", "xiang1 shui3")]), []);
  assert.deepEqual(kinds([token("我", "wo3"), token("没", "mei2"), token("喷香", "pen4 xiang1"), token("水", "shui3")]),
    ["boundary 喷香 喷香", "reading 喷 in 喷香 pen4"]);
  // A finer cut is no mistake, and a light tone is told apart from a wrong reading.
  assert.deepEqual(kinds([token("我", "wo3"), token("没", "mei2"), token("喷", "pen1"), token("香", "xiang1"), token("水", "shui5", false)]),
    ["light tone 水 shui5", "meaning 水 no meaning"]);
});

// The engines need the addon and the downloaded language data, which a fresh checkout doesn't have.
const ready = fs.existsSync(defaultAddonPath(root)) && fs.existsSync(assets);

for (const file of files) {
  test(`${file}: every sentence is read and cut as written`, {skip: !ready}, async () => {
    const lines = parseBatch(fs.readFileSync(path.join(fixtures, file), "utf8"), file);
    for (const language of new Set(lines.map((line) => line.language))) {
      const own = lines.filter((line) => line.language === language);
      const results = await (await openLanguage(language)).full(own.map((line) => line.text));
      const wrong = own.flatMap((line, index) => compareLine(line, results[index].tokens)
        .filter(({kind}) => kind !== "light tone").map(({kind, word, got, want}) => `${line.text}: ${kind} ${word} ${got} ${want}`));
      assert.deepEqual(wrong, [], language);
    }
  });
}
