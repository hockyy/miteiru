import "./helpers/loadSpoken";
import assert from "node:assert/strict";
import {test} from "node:test";
import {jmdictImport, type JmdictWord} from "../main/dictionary/jmdictDb";
import {otherJapaneseSpelling, exactJapaneseMatches} from "../main/handler/languages/learningGlosses";
import {besideWord, japaneseUse, japaneseUseIndex, type JapaneseLineContext} from "../main/language/japaneseUses";
import {katakanaHeadword, mimeticSpellings} from "../main/language/katakanaWords";
import {memoryDictionary} from "./helpers/memoryDictionary";

const word = (id: string, kanji: string[], kana: string[], gloss: string, {common = true, pos = "n", misc = [] as string[]} = {}): JmdictWord => ({
  id,
  kanji: kanji.map((text) => ({common, text, tags: []})),
  kana: kana.map((text) => ({common, text, tags: [], appliesToKanji: ["*"]})),
  sense: [{partOfSpeech: [pos], appliesToKanji: ["*"], appliesToKana: ["*"], related: [], antonym: [], field: [], dialect: [], misc, info: [],
    languageSource: [], gloss: [{lang: "eng", text: gloss, type: null}]}]
});

test("the words beside it decide which sense of a Japanese word is meant", () => {
  const sense = (context: JapaneseLineContext, gloss: string) => Boolean(japaneseUse(context)?.gloss.test(gloss));
  assert.ok(sense({surface: "ばかり", previous: "着いた"}, "just (finished, etc.)"));
  assert.equal(japaneseUse({surface: "ばかり", previous: "肉"}), undefined);
  assert.ok(sense({surface: "ところ", previous: "出かける", next: "だ"}, "about to"));
  assert.ok(sense({surface: "ところ", previous: "食べた", next: "です"}, "was just doing"));
  assert.ok(sense({surface: "そば", previous: "の"}, "near"));
  assert.equal(japaneseUse({surface: "そば", next: "を"}), undefined);
  assert.ok(sense({surface: "な", previous: "行く", pos: "助詞-終助詞"}, "don't"));
  assert.equal(japaneseUse({surface: "な", previous: "いい", pos: "助詞-終助詞"}), undefined);
  assert.ok(sense({surface: "すごい", written: "すごく"}, "to a great extent"));
  assert.equal(japaneseUse({surface: "そう", pos: "名詞-特殊-助動詞語幹"})?.lookup, "そうだ");
  assert.equal(japaneseUse({surface: "constructor"}), undefined);
});

test("a rule about the words beside a word waits for the line", () => {
  // Without a line nothing is known of what stands in front. The edge of a line is known.
  assert.equal(japaneseUse({surface: "ねえ"}), undefined);
  assert.ok(japaneseUse({surface: "ねえ", previous: "", next: "", lead: ""})?.gloss.test("hey"));
  assert.ok(!japaneseUse({surface: "ねえ", previous: "金が", next: "", lead: "金が"})?.gloss.test("hey"));
  const line = ["お腹", "が", "空いた", "。"];
  const beside = besideWord((at) => line[at], 2);
  assert.deepEqual(beside, {previous: "が", next: "", lead: "お腹が"});
  // A subtitle sends the number of the use instead of its neighbours.
  const context = {surface: "空く", written: "空いた", reading: "すいた", ...beside};
  const use = japaneseUseIndex(context);
  assert.ok(japaneseUse({surface: "空く", use})?.gloss.test("to be hungry"));
  assert.ok(japaneseUse({...context, lead: "席が", reading: "あいた"})?.gloss.test("to be vacant"));
  assert.ok(japaneseUse({...context, lead: "靴下に穴が", reading: "あいた"})?.gloss.test("to open"));
  assert.equal(japaneseUse({surface: "猫", use: 0}), undefined);
});

test("katakana for effect is a word, and a name isn't", () => {
  assert.equal(katakanaHeadword("オマエ"), "おまえ");
  assert.equal(katakanaHeadword("サイフ"), "財布");
  for (const name of ["トム", "メアリー", "ジョン", "マリ", "constructor"]) assert.equal(katakanaHeadword(name), undefined, name);
  assert.deepEqual(mimeticSpellings("ピタッ"), ["ぴたっと", "ぴたっ"]);
  assert.deepEqual(mimeticSpellings("ヨボヨボ"), ["よぼよぼ"]);
  for (const name of ["トム", "タンタン", "ヤッ", "ケーキ"]) assert.deepEqual(mimeticSpellings(name), [], name);
});

test("a word is found under the spelling that JMdict has", async () => {
  const db = await memoryDictionary(jmdictImport, {version: "test", dictDate: "2026-01-01", dictRevisions: [], tags: {}, words: [
    word("1", ["貴方"], ["あなた"], "you"), word("2", ["正直"], ["しょうじき"], "honest"), word("3", ["最低"], ["さいてい"], "worst"),
    word("4", ["椅子"], ["いす"], "chair"), word("5", [], ["イス"], "swords", {common: false}), word("6", [], ["ケーキ"], "cake"),
    word("7", ["差し伸べる"], ["さしのべる"], "to hold out", {pos: "v1"}), word("8", ["客"], ["きゃく"], "guest"), word("9", ["何らか"], ["なんらか"], "some"),
    word("10", [], ["ぴたっと"], "tightly", {pos: "adv", misc: ["on-mim"]}), word("11", ["刺し延べる"], ["さしのべる"], "another word", {pos: "v1"}), word("12", ["お茶"], ["おちゃ"], "tea")
  ]} as never);
  const found = async (text: string, reading = "") => {
    const other = await otherJapaneseSpelling(db, text, reading, await exactJapaneseMatches(db, text));
    return other && `${other.word} ${other.entries.map(({id}) => id).join(",")}`;
  };
  assert.equal(await found("アナタ"), "あなた 1");
  assert.equal(await found("ショージキ"), "正直 2");
  assert.equal(await found("サイテー"), "最低 3");
  // イス is a chair, although another word has an entry in katakana. Any other entry of its own stays.
  assert.equal(await found("イス"), "椅子 4");
  assert.equal(await found("ケーキ"), undefined);
  // Read the same, and the kanji of 差しのべる has to be in the headword.
  assert.equal(await found("差しのべる", "さしのべる"), "さしのべる 7");
  assert.equal(await found("お客", "おきゃく"), "客 8");
  assert.equal(await found("何らかの", "なんらかの"), "何らか 9");
  assert.equal(await found("ピタッ"), "ぴたっと 10");
  assert.equal(await found("お茶", "おちゃ"), undefined);
  assert.equal(await found("犬小屋", "いぬごや"), undefined);
});
