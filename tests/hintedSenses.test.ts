import assert from "node:assert/strict";
import {test} from "node:test";
import type {ChineseEntryView} from "../main/language/chineseEntries";
import {COUNTED, entriesByHint, hintMatch, sensesByHint} from "../main/language/hintedSenses";

const entry = (id: string, senses: string[], extra: Partial<ChineseEntryView> = {}): ChineseEntryView => ({
  id, traditional: "", simplified: "", traditionalForms: [], simplifiedForms: [], pinyin: [], jyutping: [], senses,
  measureWords: [], references: [], notes: [], surname: false, properNoun: false, ...extra
});
const always = () => true;

test("a hint matches the sense that says the same, notes and verb forms aside", () => {
  assert.equal(hintMatch("to spend (money, time)", "spend"), 4);
  assert.equal(hintMatch("don't ...!", "don't"), 4);
  assert.equal(hintMatch("fan (loanword)", "fans"), 4);
  assert.ok(hintMatch("then and only then", "then") < 4);
  assert.equal(hintMatch("to be fond of", "on"), 0);
  // These describe a particle, and no definition is worded like them.
  assert.equal(hintMatch("particle signaling a pause, to emphasize the preceding words and", "and…?"), 0);
});

test("the sense a hint names goes in front, and the others keep their order", () => {
  const quilt = ["quilt", "to cover", "used to indicate passive voice"];
  assert.deepEqual(sensesByHint(quilt, {word: "被", text: "passive"}, "zh"), ["used to indicate passive voice", "quilt", "to cover"]);
  assert.deepEqual(sensesByHint(quilt, {word: "被", text: "quilt", usage: "quilt", specific: true}, "zh"), quilt);
  assert.deepEqual(sensesByHint(quilt, {word: "被"}, "zh"), quilt);
  // A number in front makes a measure word of it, and otherwise the usual hint decides.
  const window = ["fan", "classifier for doors, windows"];
  assert.equal(sensesByHint(window, {word: "扇", usage: COUNTED}, "zh")[0], "classifier for doors, windows");
  assert.equal(sensesByHint(["day", "sky"], {word: "天", text: "sky", usage: COUNTED}, "zh")[0], "sky");
  assert.equal(sensesByHint(["to withdraw the mandate of heaven", "revolution"], {word: "革命"}, "zh")[0], "revolution");
});

test("a use without a definition comes first in Miteiru's words, a label or its own entry doesn't", () => {
  const dot = ["point", "dot"];
  assert.deepEqual(sensesByHint(dot, {word: "点", text: "a bit", usage: "some", specific: true}, "zh"), ["a bit", ...dot]);
  assert.deepEqual(sensesByHint(dot, {word: "点", text: "a bit"}, "zh"), dot);
  assert.deepEqual(sensesByHint(dot, {word: "得", text: "links", usage: "complement", specific: true}, "zh"), dot);
  assert.deepEqual(sensesByHint(dot, {word: "大腿", text: "team carry", usage: "carry", specific: true, ours: true}, "zh"), dot);
});

test("the entry with the hint's sense goes in front of another with the same reading", () => {
  const grain = entry("1", ["grain", "harvest (old)"]), year = entry("2", ["year"]), name = entry("3", ["surname Nian"], {surname: true});
  const ids = (entries: ChineseEntryView[]) => entries.map(({id}) => id);
  assert.deepEqual(ids(entriesByHint([grain, year, name], {word: "年", text: "year"}, "zh", (one) => !one.surname)), ["2", "1", "3"]);
  assert.deepEqual(ids(entriesByHint([grain, year], {word: "年", text: "year"}, "zh", (one) => one !== year)), ["1", "2"]);
  assert.deepEqual(ids(entriesByHint([grain, year], {word: "年"}, "zh", always)), ["1", "2"]);
});

test("Miteiru's sense of a slang word is first only when the hint means it", () => {
  const ours = entry("miteiru:zh:大腿", ["A strong player who carries the team"]), thigh = entry("7", ["thigh"]);
  const own = {hint: "team carry", keywords: ["strong player", "carry the team"]};
  const first = (text: string | undefined) => entriesByHint([ours, thigh], {word: "大腿", text}, "zh", always, own)[0].id;
  assert.equal(first("team carry"), ours.id);
  assert.equal(first("thigh"), "7");
  // No definition says "go to prison", and it isn't ours either.
  assert.equal(entriesByHint([ours, thigh], {word: "坐牢", text: "go to prison"}, "zh", always, own)[0].id, "7");
  assert.equal(first(undefined), ours.id);
});
