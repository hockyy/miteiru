import assert from "node:assert/strict";
import {test} from "node:test";
import {buildChanges, type SeenLine} from "../scripts/eval/gapCompare";

const line = (text: string, words: SeenLine["words"], hints: string[] = []): SeenLine =>
  ({text, words, hints: words.map(([surface], index) => [surface, hints[index] ?? ""])});

test("two builds are compared word by word, the most frequent change first", () => {
  const before = [
    line("好感人", [["好感", "hou3 gam2", "goodwill"], ["人", "jan4", "person"]]),
    line("長大", [["長", "coeng4", "long"], ["大", "daai6", "big"]], ["long", "big"]),
    line("長高", [["長", "coeng4", "long"], ["高", "gou1", "tall"]], ["long", "tall"]),
    line("只有舊的", [["只有舊的", "", ""]])
  ];
  const after = [
    line("好感人", [["好", "hou2", "very"], ["感人", "gam2 jan4", "touching"]]),
    line("長大", [["長", "zoeng2", "to grow"], ["大", "daai6", "big"]], ["grow", "big"]),
    line("長高", [["長", "zoeng2", "to grow"], ["高", "gou1", "tall"]], ["grow", "tall"]),
    line("只有新的", [["只有新的", "", ""]])
  ];
  assert.deepEqual(buildChanges(before, after, "reading"), [{what: "長 〔coeng4〕 → 〔zoeng2〕", count: 2, example: "[長]大"}]);
  assert.deepEqual(buildChanges(before, after, "meaning").map(({what}) => what), ["長 〔long〕 → 〔to grow〕"]);
  assert.deepEqual(buildChanges(before, after, "hint").map(({what, count}) => `${count} ${what}`), ["2 長 〔long〕 → 〔grow〕"]);
  // A word that is cut differently is listed there, and not as a changed reading.
  assert.deepEqual(buildChanges(before, after, "cut"), [{what: "好感|人 → 好|感人", count: 1, example: "[好感人]"}]);
  assert.deepEqual(buildChanges(before, before, "cut"), []);
  // The tokens of a Vietnamese subtitle have no spaces between them.
  const spaced = (hint: string): SeenLine => ({text: "Tôi yêu nhà hàng này", words: [], hints: [["tôi", "I"], ["yêu", "love"], ["nhà hàng", hint], ["này", "this"]]});
  assert.deepEqual(buildChanges([spaced("shop")], [spaced("restaurant")], "hint").map(({example}) => example), ["Tôi yêu [nhà hàng] này"]);
});
