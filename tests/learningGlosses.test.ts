import "./helpers/loadSpoken";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {after, before, test} from "node:test";
import {setupJmdict, type JmdictWord} from "../main/dictionary/jmdictDb";
import {chineseImport} from "../main/dictionary/chineseDictionaryDb";
import {jmdictImport} from "../main/dictionary/jmdictDb";
import {normalizeChineseEntry, rankChineseEntries} from "../main/language/chineseEntries";
import {fillLineWithLearningContent, getSubtitleLanguageSupport} from "../renderer/components/Subtitle/subtitleLanguageSupport";
import {japaneseUseIndex} from "../main/language/japaneseUses";
import {memoryDictionary} from "./helpers/memoryDictionary";
import {kanjiNumeralHint} from "../main/language/japaneseNumbers";
import {
  chineseLearningGloss,
  glossAll,
  japaneseLearningGloss,
  type LearningGlossRequest,
  pickChineseGloss,
  pickJapaneseGloss,
  pickVietnameseGloss,
  queryChineseDictionary
} from "../main/handler/languages/learningGlosses";

let directory: string;

before(async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), "miteiru-gloss-test-"));
});

after(async () => {
  await fs.rm(directory, {recursive: true, force: true});
});

const word = (id: string, kanji: string[], kana: string[], gloss: string, pos = "n", common = true): JmdictWord => ({
  id,
  kanji: kanji.map((text) => ({common, text, tags: []})),
  kana: kana.map((text) => ({common, text, tags: [], appliesToKanji: ["*"]})),
  sense: [{
    partOfSpeech: [pos], appliesToKanji: [], appliesToKana: [], related: [], antonym: [], field: [], dialect: [],
    misc: [], info: [], languageSource: [], gloss: [{lang: "eng", text: gloss, type: null}]
  }],
});

const tags = {n: "noun (common) (futsuumeishi)", v5r: "Godan verb with 'ru' ending", suf: "suffix", exp: "expressions"};

test("pickJapaneseGloss matches JMdict kana against furigana readings and strips notes", () => {
  assert.equal(pickJapaneseGloss([word("1", ["大いさ"], ["おおきい"], "big (in size)")], "大きい", "おおきい"), "big");
  // Token readings keep ー while JMdict may spell the vowel out.
  assert.equal(pickJapaneseGloss([word("2", [], ["コーヒー"], "coffee")], "コーヒー", "こーひー"), "coffee");
  assert.equal(pickJapaneseGloss([word("3", ["別"], ["べつ"], "other")], "違う", "ちがう"), "");
  assert.equal(pickJapaneseGloss([word("4", ["犬"], ["いぬ"], "dog (Canis (lupus) familiaris)")], "犬", "いぬ"), "dog");
  assert.equal(pickJapaneseGloss([word("5", [], ["やる"], "to do")], "やる", "やって"), "to do");
});

test("short Japanese lexical kana are eligible without glossing particles or auxiliaries", () => {
  const {lookup} = getSubtitleLanguageSupport("ja");
  assert.equal(lookup({origin: "ほ", basicForm: "ほる", pos: "動詞-自立"}), null);
  assert.equal(lookup({origin: "かも", basicForm: "かも", pos: "助詞-副助詞"})?.pos, "助詞-副助詞");
  assert.equal(lookup({origin: "かも", basicForm: "かも", pos: "名詞-一般"})?.pos, "名詞-一般");
  assert.equal(lookup({origin: "てか", basicForm: "てか", pos: "接続詞"})?.target, "てか");
  for (const [basicForm, pos] of [["まじで", "その他"], ["レイド", "その他"], ["ゲーム", "名詞-一般"],
    ["すごい", "形容詞-自立"], ["やる", "動詞-自立"], ["えっと", "感動詞"]]) {
    assert.equal(lookup({basicForm, pos})?.target, basicForm);
  }
  for (const [basicForm, pos] of [["から", "助詞-格助詞"], ["です", "助動詞"], ["たち", "名詞-接尾-一般"],
    ["いる", "動詞-非自立"], ["*", "名詞-一般"], ["ね", undefined]]) {
    assert.equal(lookup({basicForm, pos}), null);
  }
});

test("Japanese event hints distinguish a tournament from a festival, a draw from an election and close games from tangles", () => {
  const {lookup} = getSubtitleLanguageSupport("ja");
  function usage(line: string, form: string, basicForm = form, pos = "名詞-一般") {
    const tokens = line.split(" ").map(origin => ({origin}));
    const index = tokens.findIndex(t => t.origin === form);
    const request = lookup({...tokens[index], basicForm, pos}, tokens, index);
    assert.ok(request, line);
    return request.usage;
  }
  assert.equal(usage("選挙 で 当選 した", "当選"), "election");
  assert.equal(usage("抽選 で 当選 した", "当選"), undefined);
  assert.equal(usage("花火 大会 に 行く", "大会"), "event");
  assert.equal(usage("党 大会 が 開幕", "大会"), "gathering");
  assert.equal(usage("全国 大会 に 出る", "大会"), undefined);
  assert.equal(usage("５ 本 目 まで もつれた", "もつれた", "もつれる", "動詞-自立"), "game");
  assert.equal(usage("髪 が もつれた", "もつれた", "もつれる", "動詞-自立"), undefined);
  assert.equal(usage("ベスト8 入り", "入り"), "qualified");
  assert.equal(usage("砂糖 入り", "入り"), undefined);
  assert.equal(usage("つまり 、 休み だ", "つまり", "つまり", "接続詞"), "summary");
  assert.equal(usage("排水 口 の つまり 。", "つまり"), undefined);
  assert.equal(usage("初戦 の 相手", "相手"), "opponent");
  assert.equal(usage("相談 相手", "相手"), undefined);
  assert.equal(usage("今回 の 目玉 は", "目玉"), "highlight");
  assert.equal(usage("魚 の 目玉", "目玉"), undefined);
  assert.equal(usage("ちょ 、 待って", "ちょ", "ちょ", "名詞-動詞非自立的"), "wait");
  assert.equal(lookup({origin: "ちょ", basicForm: "ちょ"}, [{origin: "見せて"}, {origin: "ちょ"}], 1), null);
  for (const [before, sense] of [
    ["大会 に", "compete"], ["電話 に", "answer"], ["ラジオ に も", "perform"],
    ["会議 に", "attend"], ["会議 を", undefined], ["部屋 から", undefined], ["試合 の 後 に 家 を", undefined]
  ]) assert.equal(usage(before + " 出た", "出た", "出る", "動詞-自立"), sense);
});

test("a verb keeps its dictionary meaning but the learning hint distinguishes ability and negation", async () => {
  const db = await memoryDictionary(jmdictImport, {
    version: "1", dictDate: "2026-01-01", dictRevisions: [], tags,
    words: [
      word("1", ["勝つ"], ["かつ"], "to win", "v5t"),
      word("2", ["読む"], ["よむ"], "to read", "v5m"),
      word("3", ["食べる"], ["たべる"], "to eat", "v1"),
      word("4", ["出来る"], ["できる"], "to be able to do", "v1"),
      word("5", ["分かる"], ["わかる"], "to understand", "v5r"),
      word("6", ["知る"], ["しる"], "to know", "v5r"),
      word("7", ["切れる"], ["きれる"], "to snap", "v1"),
      word("8", [], ["する"], "to do", "vs-i"),
      word("9", ["待つ"], ["まつ"], "to wait", "v5t"),
      word("10", ["座る"], ["すわる"], "to sit", "v5r"),
      word("12", ["出る"], ["でる"], "to leave", "v1"),
      word("11", ["怒る"], ["おこる"], "to get angry", "v5r")
    ]
  });
  for (const [reading, usage, hint] of [
    ["でなかった", "answer", "didn't answer"], ["でない", "compete", "don't compete"],
    ["でていない", "attend", "not attending"], ["でてなかった", "perform", "wasn't appearing"],
    ["でてない", undefined, "not out yet"]
  ]) {
    assert.equal(await japaneseLearningGloss(db, {target: "出る", reading, usage, pos: "動詞-自立"}), hint);
  }
  for (const [target, reading, hint] of [
    ["勝つ", "かつ", "to win"], ["勝つ", "かてる", "can win"], ["勝つ", "かてない", "can't win"],
    ["読む", "よめた", "could read"], ["読む", "よまなかった", "didn't read"],
    ["読む", "よめなかった", "couldn't read"], ["読む", "よめませんでした", "couldn't read"],
    ["できる", "できない", "can't do"], ["わかる", "わからない", "don't get it"],
    ["知る", "しらない", "don't know"], ["食べる", "たべたくない", "don't want to eat"],
    ["食べる", "たべたい", "want to eat"], ["勝つ", "かちたかった", "wanted to win"],
    ["食べる", "たべたがってる", "wants to eat"], ["勝つ", "かちたがる", "wants to win"],
    ["読む", "よみたがらない", "doesn't want to read"], ["する", "したがっていた", "wanted to do"],
    ["食べる", "たべたがらなかった", "didn't want to eat"], ["読む", "よみたがらなくて", "doesn't want to read"],
    ["する", "したい", "want to do"], ["する", "してみたい", "want to try it"],
    ["する", "してません", "haven't done"], ["食べる", "たべられない", "eat (negative)"],
    ["食べる", "たべてない", "haven't eaten"], ["読む", "よんでいませんでした", "hadn't read"],
    ["怒る", "おこってない", "not angry"], ["待つ", "おまちください", "please wait"],
    ["待つ", "まってください", "please wait"], ["座る", "おすわりください", "have a seat"],
    ["読む", "およみください", "please read"], ["待つ", "まちがいください", "to wait"],
    ["知る", "しらん", "don't know"], ["わかる", "わかんない", "don't get it"],
    ["わかる", "わかんなかった", "didn't get it"], ["できる", "できなくて", "can't do"],
    ["切れる", "きれない", "don't snap"], ["読む", "よまなきゃ", "to read"]
  ]) {
    assert.equal(await japaneseLearningGloss(db, {target, reading, pos: "動詞-自立"}), hint, reading);
  }
  assert.equal(await japaneseLearningGloss(db, {target: "勝つ", reading: "かてない"}), "to win");
});

test("Japanese counters reflect the object, temperature or action without affecting standalone nouns", async () => {
  const db = await memoryDictionary(jmdictImport, {
    version: "1", dictDate: "2026-01-01", dictRevisions: [], tags, words: [
      word("1", ["口"], ["くち"], "mouth"), word("2", ["枚"], ["まい"], "counter for flat items"),
      word("3", ["度"], ["ど"], "degree"),
      word("4", ["日間"], ["にっかん"], "daytime"),
      word("5", ["本"], ["ほん"], "book"),
      word("6", ["話"], ["はなし"], "talk")
    ]
  });
  const {lookup} = getSubtitleLanguageSupport("ja");
  for (const [line, target, hiragana, expected] of [
    ["一 口 飲んだ", "口", "くち", "sip"], ["二 口 で 食べた", "口", "くち", "bites"],
    ["二 日間 降った", "日間", "かかん", "days"], ["一 日間", "日間", "にちかん", "day"],
    ["第 一 話", "話", "わ", "episode"], ["全 十 話", "話", "わ", "episodes"],
    ["水 を 一 本", "本", "ぽん", "bottle"], ["動画 を 三 本", "本", "ぼん", "videos"],
    ["映画 を 1 本 観た", "本", "ぽん", "film"], ["ペン を 三 本", "本", "ぼん", "long items"],
    ["二 口 コンロ", "口", "くち", "burners"], ["一 口 ずつ", "口", "くち", "unit"],
    ["チケット を 二 枚", "枚", "まい", "tickets"], ["皿 が 三 枚", "枚", "まい", "plates"],
    ["食パン を 一 枚", "枚", "まい", "slice"], ["六 枚 切り", "枚", "まい", "slices"],
    ["写真 を 1 枚", "枚", "まい", "photo"], ["紙 を １ 枚", "枚", "まい", "sheet"],
    ["写真 を 十一 枚", "枚", "まい", "photos"], ["紙 を 十 枚", "枚", "まい", "sheets"],
    ["気温 は 三十 度", "度", "ど", "degrees"], ["四十 度 の 熱", "度", "ど", "degrees"],
    ["何 度 も 聞いた", "度", "ど", "times"], ["たった 一 度 だけ", "度", "ど", "time"]
  ]) {
    const tokens = line.split(" ").map(origin => ({origin}));
    const index = tokens.findIndex(t => t.origin === target);
    const request = lookup({origin: target, basicForm: target, hiragana, pos: "名詞-接尾-助数詞"}, tokens, index)!;
    assert.equal(await japaneseLearningGloss(db, request), expected, line);
  }
  assert.equal(await japaneseLearningGloss(db, {target: "口", pos: "名詞-一般", reading: "くち"}), "mouth");
  assert.equal(await japaneseLearningGloss(db, {target: "本", pos: "名詞-一般", reading: "ほん"}), "book");
  assert.equal(await japaneseLearningGloss(db, {target: "日間", pos: "名詞-一般", reading: "にっかん"}), "daytime");
});

test("written Japanese numeral hints respect place values, compound boundaries and numeric POS", async () => {
  const db = await memoryDictionary(jmdictImport, {
    version: "1", dictDate: "2026-01-01", dictRevisions: [], tags,
    words: [word("1", ["千二百"], ["せんにひゃく"], "a label", "n")]
  });
  for (const [target, expected] of [
    ["三十二", "32"], ["千二百", "1,200"], ["七万五千", "75,000"], ["二〇二六", "2026"],
    ["一億二万三", "100,020,003"], ["十一兆", "11,000,000,000,000"],
    ["九千九百九十九兆九千九百九十九億九千九百九十九万九千九百九十九", "9,999,999,999,999,999"]
  ]) assert.equal(await japaneseLearningGloss(db, {target, pos: "名詞-数"}), expected);
  for (const invalid of ["一", "一二", "万一", "一回", "一万億", "十百", "一〇万", "三万八億", "十二月"]) {
    assert.equal(kanjiNumeralHint(invalid), undefined);
  }
  assert.equal(await japaneseLearningGloss(db, {target: "千二百", pos: "名詞-一般"}), "a label");
});

test("Japanese food hints follow the reading and preserve contrasts with hardship and skill", async () => {
  const db = await memoryDictionary(jmdictImport, {
    version: "1", dictDate: "2026-01-01", dictRevisions: [], tags, words: [
      word("1", ["辛い"], ["つらい"], "painful", "adj-i"),
      word("2", ["辛い"], ["からい"], "spicy", "adj-i"),
      word("3", ["辛さ"], ["つらさ", "からさ"], "pain", "n"),
      word("4", [], ["うまい"], "skillful", "adj-i"),
      word("5", [], ["おろしたて"], "newly used", "n")
    ]
  });
  const {lookup} = getSubtitleLanguageSupport("ja");
  for (const [line, origin, basicForm, hiragana, expected] of [
    ["カレー は 辛くない", "辛くない", "辛い", "からくない", "not spicy"],
    ["もう 辛くない", "辛くない", "辛い", "つらくない", "not painful"],
    ["見た目 は 辛そう", "辛そう", "辛い", "からそう", "looks spicy"],
    ["辛さ は お 好み で", "辛さ", "辛さ", "からさ", "spiciness"],
    ["辛さ が 分かる", "辛さ", "辛さ", "つらさ", "pain"],
    ["おろしたて の 大根", "おろしたて", "おろしたて", "おろしたて", "freshly grated"],
    ["おろしたて の シャツ", "おろしたて", "おろしたて", "おろしたて", "brand-new"],
    ["ラーメン が うまかった", "うまかった", "うまい", "うまかった", "was tasty"],
    ["魚 を 描く の が うまい", "うまい", "うまい", "うまい", "skillful"]
  ]) {
    const tokens = line.split(" ").map(origin => ({origin}));
    const index = tokens.findIndex(t => t.origin === origin);
    const pos = basicForm.endsWith("い") ? "形容詞-自立" : "名詞-一般";
    const request = lookup({origin, basicForm, hiragana, pos}, tokens, index)!;
    assert.equal(await japaneseLearningGloss(db, request), expected, line);
  }
});

test("lines of text use the ぎょう counter while bank counts keep こう", async () => {
  const db = await memoryDictionary(jmdictImport, {
    version: "1", dictDate: "2026-01-01", dictRevisions: [], tags, words: [
      word("1", ["行"], ["こう"], "bank counter", "ctr"),
      word("2", ["行"], ["ぎょう"], "row", "n")
    ]
  });
  const {lookup} = getSubtitleLanguageSupport("ja");
  for (const [count, hiragana, expected] of [
    ["一", "ぎょう", "line"], ["何", "ぎょう", "lines"], ["二", "こう", "bank counter"]
  ]) {
    const token = {origin: "行", basicForm: "行", pos: "名詞-接尾-助数詞", hiragana};
    assert.equal(await japaneseLearningGloss(db, lookup(token, [{origin: count}, token], 1)!), expected);
  }
});

test("settings and degrees favor everyday senses while keeping specialist uses", async () => {
  const db = await memoryDictionary(jmdictImport, {
    version: "1", dictDate: "2026-01-01", dictRevisions: [], tags, words: [
      word("1", ["高め"], ["たかめ"], "mahjong tile", "n"),
      word("2", ["安め"], ["やすめ"], "mahjong tile", "n"),
      word("3", ["設定"], ["せってい"], "establishment", "n")
    ]
  });
  const {lookup} = getSubtitleLanguageSupport("ja");
  for (const [lead, origin, hiragana, rest, expected] of [
    ["少し", "高め", "たかめ", "の 店", "a bit high"],
    ["家賃 が", "安め", "やすめ", "だ", "a bit cheaper"],
    ["今 の は", "安め", "やすめ", "で ロン", "lower score"],
    ["あと は", "高め", "たかめ", "ツモ", "higher score"],
    ["この 小説 の", "設定", "せってい", "が 面白い", "premise"],
    ["アプリ の", "設定", "せってい", "しか ない", "settings"],
    ["低め に", "設定", "せってい", "して", "to set"]
  ]) {
    const tokens = [...lead.split(" "), origin, ...rest.split(" ")].map(origin => ({origin}));
    const req = lookup({origin, basicForm: origin, hiragana, pos: "名詞-一般"}, tokens, lead.split(" ").length)!;
    assert.equal(await japaneseLearningGloss(db, req), expected, lead + origin + rest);
  }
});

test("weather, transport and a descent give 降 different hints without changing the dictionary target", async () => {
  const db = await memoryDictionary(jmdictImport, {
    version: "1", dictDate: "2026-01-01", dictRevisions: [], tags, words: [
      word("1", ["降る"], ["ふる"], "to fall", "v5r"),
      word("2", ["降りる"], ["おりる"], "to descend", "v1")
    ]
  });
  const {lookup} = getSubtitleLanguageSupport("ja");
  for (const [lead, origin, basicForm, hiragana, expected] of [
    ["雪 が また", "降りました", "降る", "ふりました", "snowed"],
    ["雨", "降りそう", "降る", "ふりそう", "looks like rain"],
    ["雨 が", "降ってない", "降る", "ふってない", "not raining"],
    ["雨 は", "降らなかった", "降る", "ふらなかった", "didn't rain"],
    ["雪 が まだ", "降っている", "降る", "ふっている", "snowing"],
    ["星 が", "降る", "降る", "ふる", "to fall"],
    ["次 の 駅 で", "降ります", "降りる", "おります", "to get off"],
    ["バス を", "降りたい", "降りる", "おりたい", "want to get off"],
    ["雨 の 中 階段 を", "降りた", "降りる", "おりた", "to descend"]
  ]) {
    const tokens = [...lead.split(" "), origin].map(origin => ({origin}));
    const req = lookup({origin, basicForm, hiragana, pos: "動詞-自立"}, tokens, tokens.length - 1)!;
    assert.equal(req.target, basicForm);
    assert.equal(await japaneseLearningGloss(db, req), expected, lead + origin);
  }
});

test("Japanese sound words describe wet clothing, falling tears and worn objects", async () => {
  const db = await memoryDictionary(jmdictImport, {
    version: "1", dictDate: "2026-01-01", dictRevisions: [], tags, words: [
      word("1", [], ["びしょびしょ"], "incessantly", "adv"),
      word("2", [], ["ボロボロ"], "worn-out", "n"),
      word("3", [], ["ぽろぽろ"], "crumbling", "adv")
    ]
  });
  const {lookup} = getSubtitleLanguageSupport("ja");
  for (const [line, term, expected] of [
    ["靴下 まで びしょびしょ だ", "びしょびしょ", "sopping wet"],
    ["涙 が ボロボロ 出た", "ボロボロ", "streaming down"],
    ["ぽろぽろ と 涙 を 流した", "ぽろぽろ", "in drops"],
    ["涙 で 手紙 が ボロボロ だ", "ボロボロ", "worn-out"],
    ["パン が ぽろぽろ 落ちた", "ぽろぽろ", "crumbling"]
  ]) {
    const tokens = line.split(" ").map(origin => ({origin, basicForm: origin, pos: origin === "ボロボロ" ? "名詞-一般" : "副詞-一般"}));
    const i = tokens.findIndex(t => t.origin === term);
    assert.equal(await japaneseLearningGloss(db, lookup(tokens[i], tokens, i)!), expected, line);
  }
});

test("Japanese compound adjectives keep the past and negative with both readings of 格好", async () => {
  const db = await memoryDictionary(jmdictImport, {
    version: "1", dictDate: "2026-01-01", dictRevisions: [], tags, words: [
      word("1", ["格好いい", "かっこ良い"], ["かっこういい", "かっこいい", "かっこよい"], "attractive", "adj-ix"),
      word("2", ["格好悪い"], ["かっこうわるい"], "unattractive", "adj-i")
    ]
  });
  for (const [target, reading, expected] of [
    ["格好いい", "かっこうよかった", "was cool"], ["格好いい", "かっこうよくない", "not cool"],
    ["かっこ良い", "かっこよくなかった", "wasn't cool"], ["格好悪い", "かっこうわるかった", "was uncool"]
  ]) {
    assert.equal(await japaneseLearningGloss(db, {target, reading, pos: "形容詞-自立"}), expected);
  }
});

test("Japanese chat and game senses only use an adjacent cue and preserve the clicked lemma", async () => {
  const db = await memoryDictionary(jmdictImport, {
    version: "1", dictDate: "2026-01-01", dictRevisions: [], tags, words: [
      word("1", ["落ちる"], ["おちる"], "to fall", "v1"),
      word("2", ["抜ける"], ["ぬける"], "to come out", "v1"),
      word("3", ["誤爆"], ["ごばく"], "bombing the wrong target"),
      word("4", ["切り抜き"], ["きりぬき"], "clipping"),
      word("5", ["沼る"], ["ぬまる"], "get hooked", "v5r"),
      word("6", ["詰む"], ["つむ"], "to become fine", "v5m"),
      word("7", [], ["テンパる"], "ready hand", "v5r"),
      word("8", ["徹する"], ["てっする"], "to penetrate", "vs-s"),
      word("9", ["守り"], ["まもり"], "protection"),
      word("10", ["門構え"], ["もんがまえ"], "gate"),
      word("11", ["下心"], ["したごころ"], "ulterior motive"),
      word("12", ["開く"], ["ひらく"], "to open", "v5k"),
      word("13", ["割引"], ["わりびき"], "discount")
    ]
  });
  const {lookup} = getSubtitleLanguageSupport("ja");
  for (const [lead, surface, basicForm, hiragana, expected] of [
    ["回線 が また", "落ちた", "落ちる", "おちた", "to disconnect"],
    ["アプリ が 急 に", "落ちる", "落ちる", "おちる", "to crash"],
    ["サーバー", "落ちた", "落ちる", "おちた", "to go down"],
    ["あと 一 戦 で", "落ちる", "落ちる", "おちる", "to log off"],
    ["試験 に", "落ちた", "落ちる", "おちた", "to fail"],
    ["汚れ が", "落ちた", "落ちる", "おちた", "to come off"],
    ["試験 中 に ペン が", "落ちた", "落ちる", "おちた", "to fall"],
    ["ゲーム 。 階段 から", "落ちた", "落ちる", "おちた", "to fall"],
    ["チーム を", "抜けた", "抜ける", "ぬけた", "to leave"],
    ["歯 が", "抜けた", "抜ける", "ぬけた", "to come out"],
    ["守り に", "徹する", "徹する", "てっする", "to focus on"],
    ["攻め と", "守り", "守り", "まもり", "defense"],
    ["城 の", "守り", "守り", "まもり", "protection"],
    ["立派 な", "門構え", "門構え", "もんがまえ", "gateway"],
    ["「 間 」 は", "門構え", "門構え", "もんがまえ", "gate radical"],
    ["下 の 心 は 「", "下心", "下心", "したごころ", "heart radical"],
    ["何 か", "下心", "下心", "したごころ", "ulterior motive"],
    ["同窓会 を", "開く", "開く", "ひらく", "to hold"],
    ["会議 で 本 を", "開く", "開く", "ひらく", "to open"],
    ["全品 二", "割引", "割引", "わりびき", "× 10% off"],
    ["学生", "割引", "割引", "わりびき", "discount"],
    ["チャット に", "誤爆", "誤爆", "ごばく", "wrong chat"],
    ["配信 の", "切り抜き", "切り抜き", "きりぬき", "clip"],
    ["新聞 の", "切り抜き", "切り抜き", "きりぬき", "clipping"],
    ["あの バンド に", "沼った", "沼る", "ぬまった", "to get hooked"],
    ["ここ で", "沼った", "沼る", "ぬまった", "to get stuck"],
    ["これ もう", "詰んだ", "詰む", "つんだ", "to be stuck"],
    ["目 の", "詰んだ", "詰む", "つんだ", "tightly woven"],
    ["本番 で", "テンパった", "テンパる", "てんぱった", "to panic"],
    ["麻雀 で", "テンパった", "テンパる", "てんぱった", "one tile away"]
  ]) {
    const token = {origin: surface, basicForm, hiragana, pos: basicForm.endsWith("る") ? "動詞-自立" : "名詞-一般"};
    const tokens = [...lead.split(" ").map(origin => ({origin})), token];
    const query = lookup(token, tokens, tokens.length - 1)!;
    assert.equal(query.target, basicForm);
    assert.equal(await japaneseLearningGloss(db, query), expected, lead);
  }
});

test("a restaurant party count and kana homophones use local Japanese cues", async () => {
  const db = await memoryDictionary(jmdictImport, {
    version: "1", dictDate: "2026-01-01", dictRevisions: [], tags, words: [
      word("1", ["何"], ["なん"], "what"),
      word("2", ["名"], ["めい"], "name"),
      word("3", ["様"], ["さま"], "Mr"),
      word("4", ["済む"], ["すむ"], "to finish", "v5m")
    ]
  });
  const {lookup} = getSubtitleLanguageSupport("ja");
  const party = [
    {origin: "何", basicForm: "何", hiragana: "なん", pos: "名詞-代名詞-一般"},
    {origin: "名", basicForm: "名", hiragana: "めい", pos: "名詞-接尾-助数詞"},
    {origin: "様", basicForm: "様", hiragana: "さま", pos: "名詞-接尾-人名"}
  ];
  for (const [index, expected] of ["how many", "people", "polite"].entries()) {
    assert.equal(await japaneseLearningGloss(db, lookup(party[index], party, index)!), expected);
  }
  assert.equal(await japaneseLearningGloss(db, lookup(party[2], [{origin: "田中"}, party[2]], 1)!), "Mr");
  for (const [before, expected] of [["空気 が", "to be clear"], ["町 に", "to live"], ["用事 が", "to finish"]]) {
    const token = {origin: "すんで", basicForm: "すむ", hiragana: "すんで", pos: "動詞-自立"};
    const tokens = [...before.split(" ").map(origin => ({origin})), token];
    assert.equal(await japaneseLearningGloss(db, lookup(token, tokens, 2)!), expected);
  }
});

test("Japanese glosses keep the hunger cue, pronunciation and negation separate in one subtitle", async () => {
  const db = await memoryDictionary(jmdictImport, {
    version: "1", dictDate: "2026-01-01", dictRevisions: [], tags, words: [
      word("1", ["空く"], ["すく"], "to become less crowded", "v5k"),
      word("2", ["空く"], ["あく"], "to become free", "v5k"),
      word("3", ["空"], ["そら"], "sky"), word("4", ["空"], ["から"], "emptiness"),
      word("5", ["減る"], ["へる"], "to decrease", "v5r"),
      word("6", ["開く"], ["ひらく"], "to open a book", "v5k"),
      word("7", ["開く"], ["あく"], "to open by itself", "v5k")
    ]
  });
  const verb = (origin: string, hiragana: string, basicForm = "空く") =>
    ({origin, hiragana, basicForm, pos: "動詞-自立"});
  const tokens = [
    {origin: "お腹"}, {origin: "が"}, verb("空いた", "すいた"),
    {origin: "腹"}, verb("空いてない", "すいてない"), {origin: "席"}, verb("空いた", "あいた"),
    {origin: "道"}, verb("空いた", "すいた"), {origin: "おなか"}, {origin: "。"}, verb("空いた", "すいた"),
    {origin: "腹"}, verb("減った", "へった", "減る"), {origin: "数"}, verb("減った", "へった", "減る"),
    verb("開いた", "あいた", "開く"), verb("開いた", "ひらいた", "開く"),
    {...verb("空いた", "すいた"), userDictionarySource: "manual", userDictionaryMeaning: "mine"}
  ];
  const line = {text: tokens.map(t => t.origin).join(""), content: null as unknown, meaning: [] as string[],
    async fillContentSeparations() { this.content = tokens; }};
  const requests: LearningGlossRequest[] = [];
  const globals = globalThis as Record<string, unknown>;
  const saved = globals.window;
  globals.window = {backend: {invoke: async (channel: string, batch: LearningGlossRequest[]) => {
    assert.equal(channel, "learningGlossesJapanese");
    requests.push(...batch);
    return glossAll(batch, q => japaneseLearningGloss(db, q));
  }}};
  try {
    assert.equal(await fillLineWithLearningContent(line as never, "ja", async () => [], new Map()), true);
    assert.deepEqual(line.meaning, ["", "", "hungry", "", "not hungry", "", "available", "", "less crowded", "", "",
      "less crowded", "", "hungry", "", "to decrease", "to open by itself", "to open a book", "mine"]);
    assert.equal(requests.filter(request => request.target === "空く").length, 4);
    assert.equal(await japaneseLearningGloss(db, {target: "空", reading: "から"}), "empty");
    assert.equal(await japaneseLearningGloss(db, {target: "空", reading: "そら"}), "sky");
    assert.equal(await japaneseLearningGloss(db, {target: "空く", reading: "あいていません"}), "not available");
  } finally {
    if (saved === undefined) delete globals.window;
    else globals.window = saved;
  }
});

test("Japanese adjective hints reflect the verified reading, adjective class and inflection", async () => {
  const db = await memoryDictionary(jmdictImport, {
    version: "1", dictDate: "2026-01-01", dictRevisions: [], tags,
    words: [
      word("1", [], ["ラグい"], "laggy", "adj-i"),
      word("2", ["悪い"], ["わるい"], "bad", "adj-i"),
      word("3", ["欲しい"], ["ほしい"], "wanting", "adj-i"),
      word("4", ["多い"], ["おおい"], "many", "adj-i"),
      word("5", ["楽しい"], ["たのしい"], "enjoyable", "adj-i"),
      word("6", ["近い"], ["ちかい"], "near", "n")
    ]
  });
  for (const [target, reading, hint] of [
    ["ラグい", "らぐい", "laggy"], ["ラグい", "らぐくない", "not laggy"],
    ["ラグい", "らぐくなかった", "wasn't laggy"], ["ラグい", "らぐすぎる", "too laggy"],
    ["悪い", "わるくない", "not bad"], ["楽しい", "たのしかった", "was fun"],
    ["欲しい", "ほしかった", "wanted"], ["欲しい", "ほしくない", "don't want"],
    ["多い", "おおすぎる", "too many"], ["メロい", "めろすぎる", "too swoon-worthy"],
    ["近い", "ちかすぎる", "near"], ["悪い", "よくない", "bad"]
  ]) {
    assert.equal(await japaneseLearningGloss(db, {target, reading, pos: "形容詞-自立"}), hint, reading);
  }
  assert.equal(await japaneseLearningGloss(db, {target: "悪い", reading: "わるくない"}), "bad");
});

test("Cantonese loan spellings share a dictionary entry unless an exact spelling exists", async () => {
  const db = await memoryDictionary(chineseImport, {version: "1", characters: [], words: [
    {id: "1", content: "爆seed", jyutping: "baau3 sit1", meaning: ["to unleash one's power"]},
    {id: "2", content: "爆SEED", jyutping: "baau3 sit1", meaning: ["exact spelling"]}
  ]});
  assert.equal(await chineseLearningGloss(db, {target: "爆Seed"}, "yue"), "go all out");
  assert.equal(await chineseLearningGloss(db, {target: "爆SEED"}, "yue"), "exact spelling");
  assert.equal(await chineseLearningGloss(db, {target: "CAP圖"}, "yue"), "screenshot");
  assert.equal(await chineseLearningGloss(db, {target: "CAP圖"}, "zh-CN"), "");
  const [row] = await queryChineseDictionary(db, "爆Seed", 5, "yue");
  assert.equal(row.content, "爆Seed");
  assert.equal(row.id, "1");
  assert.equal((await queryChineseDictionary(db, "爆SEED", 5, "yue"))[0].id, "2");
});

test("Mandarin context distinguishes chat slang, meals, health and literal senses without crossing punctuation", async () => {
  const {lookup} = getSubtitleLanguageSupport("zh-CN");
  const rows = [
    ["医生 说 我 的 肝 没 问题", "肝", "", "liver"],
    ["明天 要 检查 ， 今天 先 肝 装备", "肝", "grind", "grind"],
    ["服 了 兩 片 藥", "服", "dose", "take"], ["他們 服 了 嗎", "服", "concede", "concede"],
    ["我 很 服 他", "服", "admire", "respect"], ["蹭 點 傷害", "蹭", "chip", "chip"],
    ["我 想 蹭 你 的 车", "蹭", "ride", "hitch"], ["小猫 蹭 我 的 腿", "蹭", "", "rub"],
    ["排位 又 撞車 了", "撞車", "match", "match up"], ["直播 时间 撞车 了", "撞车", "clash", "clash"],
    ["比赛 结束 了 ， 前面 两 辆 车 撞车 了", "撞车", "", "crash"],
    ["上線 一起 吃雞 嗎", "吃雞", "game", "battle royale"], ["这 局 吃鸡 了", "吃鸡", "", "win a round"],
    ["小说 里 的 伏地魔", "伏地魔", "fiction", "Voldemort"],
    ["空下 打出 陨石", "陨石", "spike", "meteor smash"], ["隕石 擊飛", "隕石", "spike", "meteor smash"],
    ["看 完 大亂鬥 ， 去 看 隕石", "隕石", "", "meteorite"],
    ["今晚 排班 需要 補人", "補人", "fill", "fill a slot"], ["对面 忙着 补人", "补人", "finish", "finish off"],
    ["别 老 空挥", "老", "always", "always"], ["这次 得 抓住 机会", "得", "must", "must"],
    ["排班 缺 人 得 补人", "得", "must", "must"], ["他 得 補人", "得", "must", "must"],
    ["你 别 光 看戏", "看戏", "sidelines", "just watch"], ["去 劇院 看戲", "看戲", "", "watch a play"],
    ["這 兩 種 顏色 不配", "不配", "mismatch", "don't match"], ["不 配合", "配合", "cooperate", "cooperate"]
  ];
  const db = await memoryDictionary(chineseImport, {version: "1", characters: [], words:
    [...new Set(rows.map(row => row[1]))].map((content, i) => ({id: String(i), content, simplified: content, meaning: ["literal"]}))});
  for (const [line, target, usage, hint] of rows) {
    const tokens = line.split(" ").map(origin => ({origin}));
    const index = tokens.findIndex(t => t.origin === target);
    const request = lookup(tokens[index], tokens, index)!;
    assert.equal(request.usage ?? "", usage, line);
    assert.equal(await chineseLearningGloss(db, request), hint, line);
  }
});

test("Mandarin stream comments and a barrage of shots can appear in adjacent clauses", async () => {
  const db = await memoryDictionary(chineseImport, {version: "1", characters: [], words: [
    {id: "1", content: "彈幕", simplified: "弹幕", meaning: ["barrage", "on-screen comments"]},
    {id: "2", content: "卡", simplified: "卡", meaning: ["to block", "card"]},
  ]});
  const {lookup} = getSubtitleLanguageSupport("zh-CN");
  const tokens = ["躲开", "弹幕", "，", "看", "弹幕", "里", "说", "太", "卡", "了"].map(origin => ({origin}));
  const requests = [1, 4, 8].map(i => lookup(tokens[i], tokens, i)!);
  assert.deepEqual(requests.map(q => q.usage), ["barrage", "comments", "lag"]);
  assert.deepEqual(await glossAll(requests, q => chineseLearningGloss(db, q)), ["barrage", "live comments", "laggy"]);
  assert.equal(await chineseLearningGloss(db, {target: "彈幕", usage: "comments"}), "live comments");
  assert.equal(await chineseLearningGloss(db, {target: "卡"}), "to block");
  const card = lookup({origin: "卡"}, [{origin: "这张"}, {origin: "卡"}], 1)!;
  assert.deepEqual(card, {target: "卡", usage: "card"});
  assert.equal(await chineseLearningGloss(db, card), "card");
  assert.deepEqual(lookup({origin: "卡"}, [{origin: "卡"}, {origin: "在"}, {origin: "门口"}], 0), {target: "卡"});
  assert.equal(lookup({origin: "卡"}, [{origin: "手機"}, {origin: "卡"}, {origin: "了"}], 1)?.usage, "lag");
});

test("Mandarin game and everyday senses stay in their own clauses in either script", async () => {
  const db = await memoryDictionary(chineseImport, {version: "1", characters: [], words:
    ["开播", "開播", "通关", "通關", "粉丝", "粉絲", "得", "打", "还", "還", "局", "場", "的", "個", "没", "被", "首", "種", "只", "塊", "块", "坐", "倒", "上", "關", "重", "面", "棒",
      "拿下", "聯動", "联动", "保底", "出貨", "出货", "传送", "傳送", "法师", "法師", "角色", "點", "台",
      "上路", "中路", "中", "中招", "一块儿", "一塊兒", "一块", "一塊", "来", "把", "刀", "对面", "對面", "家", "一家", "张",
      "本", "为", "為", "加油", "打气", "打氣", "借钱", "借錢",
      "点", "一点", "一點", "分", "早点", "早點", "对", "對", "信", "长", "長", "打电话", "打電話", "关", "一通", "班", "吧", "亲", "親", "亲亲", "明", "行", "章", "名", "排", "樓", "才", "才能", "花", "天才",
      "时", "時", "干嘛", "在", "王", "曾", "教", "陈", "先生", "张", "報", "幾", "起来", "弹",
      "觉", "覺", "着", "著", "睡着", "困", "根本", "不", "了", "不想", "想",
      "挂", "掛", "接", "回", "讲", "講", "电话", "電話",
      "多", "几", "多少", "離", "离", "开", "開", "前", "后", "後", "千万", "千萬", "千", "塊",
      "数", "數", "遍", "颗", "顆", "空", "有空", "空地", "间",
      "早晚", "浪", "奶", "血", "口舌", "比", "定", "周", "週", "号", "號", "路", "线", "線", "月", "生", "车",
      "人家", "老子", "精神", "琢磨", "地方", "拜拜", "干",
      "装", "裝", "带", "帶", "画", "畫", "笔", "筆", "撇", "捺", "横", "橫", "竖", "豎", "提",
      "站", "地", "制服", "部", "朝", "老", "小", "李", "一边", "一邊", "下去", "全场", "块", "一", "炸", "假", "片", "组", "发", "背", "样",
      "处", "好处", "当", "带上", "帶上", "系", "繫", "嘘", "噓",
      "会", "會", "不会", "不會", "怪", "东西", "東西", "萌", "切片", "厉害", "厲害", "上头", "上頭", "呢",
      "跟", "赶", "人头", "人頭", "悬", "懸", "凉", "涼", "轻松", "輕鬆", "漂亮",
      "盏", "盞", "看好", "放水", "种草", "種草", "靠",
      "成", "八成", "把握", "度", "電", "量", "份", "罐", "可樂", "可乐",
      "搬运", "搬運", "天花板", "开荒", "坐牢", "副本", "干饭", "下头", "抽象", "低下",
      "小号", "小號", "马甲", "馬甲", "下饭", "下飯", "拿捏", "盖楼", "灌水", "沙发",
      "还是", "還是", "夸", "誇", "损", "損", "退出", "起飛", "起飞",
      "登录", "登錄", "注册", "註冊", "密码", "密碼", "账号", "帳號", "关掉", "窗口", "訪問", "趕",
      "失败", "失敗", "註銷",
      "打卡", "代入", "对家", "真香", "出圈", "路透", "限流", "斷層", "衝浪",
      "上場", "上场", "松", "一口气", "一口氣", "路人",
      "前任", "现任", "對象", "复合", "複合", "復合", "請", "请",
      "下场", "下場", "犯规", "犯規", "新人", "裁判",
      "轮", "輪", "战",
      "之", "差", "分子", "分之",
      "票", "投", "运营",
      "开票", "開票", "票数", "票數",
      "上岸", "裂开", "裂開", "可不", "贼", "賊", "坑",
      "刷新", "模组", "模組", "整点", "整點",
      "大腿", "辅助", "輔助", "输出", "輸出",
      "网卡", "網卡",
      "下",
      "过", "過", "住", "快", "所", "米", "及", "消息", "特别", "上台", "起", "一直", "节", "節"]
      .map((content, i) => ({id: String(i), content, meaning: ["test"]}))});
  const {lookup} = getSubtitleLanguageSupport("zh-CN");
  const check = async (text: string, index: number, expected: string) => {
    const tokens = text.split(" ").map(origin => ({origin}));
    const query = lookup(tokens[index], tokens, index)!;
    assert.equal(await chineseLearningGloss(db, query, "zh-CN"), expected, text);
    assert.deepEqual(Object.keys(query).sort(), query.usage ? ["target", "usage"] : ["target"]);
  };
  await check("游戏 终于 通关 ， 明天 在 口岸 通關", 2, "beat the game");
  await check("这个 字 有 八 画", 4, "stroke");
  await check("这 局 有点 悬", 3, "iffy");
  await check("一 盏 路灯", 1, "counter");
  await check("八成 是 他", 0, "probably");
  await check("我 有 八成 把握", 2, "80%");
  await check("我 有 八成 把握", 3, "confidence");
  await check("把握 機會", 0, "test");
  await check("他 占 三 成", 3, "tenth");
  await check("他 變 成 了 甚麼", 2, "become");
  await check("今天 几 度", 1, "number?");
  await check("零下 三 度", 2, "degrees");
  await check("向 右 轉 ９０ 度", 4, "degrees");
  await check("用 了 一 度 電", 3, "kWh");
  await check("用 了 一 度 電", 4, "power");
  await check("他 两 度 获奖", 2, "times");
  await check("退出 全屏", 0, "exit");
  await check("球员 受伤 下场", 2, "come off");
  await check("下場 比賽 什麼 時候", 0, "next");
  await check("上场 比赛 他 赢 了", 0, "previous");
  await check("我 想 上場 比賽", 2, "play");
  await check("教練 親自 下場 示範", 2, "step in");
  await check("没 什么 好 下场", 3, "outcome");
  await check("他 一 笑 也 太 犯规 了", 5, "unfair!");
  await check("裁判 說 他 犯規 了", 0, "referee");
  await check("裁判 說 他 犯規 了", 3, "foul");
  await check("一 对 新人", 2, "newlyweds");
  await check("三 战 全胜", 1, "game");
  await check("第 三 轮", 2, "round");
  await check("记得 回 个 消息", 1, "reply");
  await check("记得 回 个 消息", 3, "message");
  await check("讀 完 消息", 2, "message");
  await check("一 分 之 差", 2, "of");
  await check("两 分 之 差", 3, "gap");
  await check("還 差 一 票", 1, "short");
  await check("信号 太 差", 2, "poor");
  await check("分母 和 分子", 2, "numerator");
  await check("两 票 之 差", 1, "vote");
  await check("演唱會 明天 開票", 2, "go on sale");
  await check("这 笔 钱 能 开票 吗", 4, "issue invoice");
  await check("投票 结束 后 开票", 3, "count votes");
  await check("我 终于 考研 上岸 了", 3, "finally get in");
  await check("他 終於 游 上岸 了", 3, "go ashore");
  await check("屏幕 裂开 了", 1, "split open");
  await check("我 直接 裂開 了", 2, "losing it");
  await check("可不 嘛", 0, "exactly");
  await check("我 可不 敢", 1, "certainly not");
  await check("跑 得 贼 快", 2, "really");
  await check("家裡 進 賊 了", 2, "thief");
  await check("我 坑 了 队友", 1, "let down");
  await check("这 套餐 是 个 坑", 4, "a rip-off");
  await check("地上 有 个 坑", 3, "pit");
  await check("刷新 页面", 0, "refresh");
  await check("野怪 多久 刷新", 2, "respawn");
  await check("刷新 世界 紀錄", 0, "break a record");
  await check("攝像頭 模組", 1, "module");
  await check("下 个 整点", 2, "on the hour");
  await check("整點 庫存", 0, "inventory");
  await check("整点 夜宵", 0, "get some");
  await check("这 个 模组 可以 改 天气", 2, "game mod");
  await check("我 的 大腿 酸", 2, "thigh");
  await check("她 是 我們 隊 的 大腿", 5, "team carry");
  await check("我 打 輔助", 2, "play support");
  await check("打开 辅助 功能", 1, "assist");
  await check("队友 的 输出 不够", 2, "deal damage");
  await check("音頻 輸出 設備", 1, "output");
  await check("我 这边 网卡 ， 换 个 无线 网卡", 2, "laggy internet");
  await check("我 这边 网卡 ， 换 个 无线 网卡", 7, "adapter");
  await check("網卡 得 連 聲音 都 聽 不到", 0, "laggy internet");
  await check("更新 網卡 驅動", 1, "adapter");
  await check("网卡", 0, "adapter");
  await check("訂票 前 確認 票數", 3, "ticket count");
  await check("最後 的 票數", 2, "votes");
  await check("兩 張 票", 2, "ticket");
  await check("我 投 你 一 票", 1, "vote");
  await check("票 投 給 他", 0, "vote");
  await check("投 了 十 几 份 简历", 0, "submit");
  await check("投 三 分 球", 0, "shoot");
  await check("这 局 运营 很 好", 2, "manage economy");
  await check("水 分子 的 模型", 1, "molecule");
  await check("三 輪 車", 1, "test");
  await check("他 跟 前任 复合 了", 2, "ex");
  await check("他 跟 前任 复合 了", 3, "reunite");
  await check("他們 復合 了", 1, "reunite");
  await check("複合 材料", 0, "compound");
  await check("我们 的 前任 教练", 2, "test");
  await check("他 现任 队长", 1, "test");
  await check("找 對象", 1, "partner");
  await check("研究 對象", 1, "test");
  await check("请 了 三 天 假", 0, "request");
  await check("請 個 假", 2, "leave");
  await check("请 你 先 走", 0, "please");
  await check("下半场 他 才 上场", 3, "play");
  await check("一 上場 我 就 忘了 台詞", 0, "as soon");
  await check("一 上場 我 就 忘了 台詞", 1, "go onstage");
  await check("松 了 一口气", 0, "relax");
  await check("松 了 一口气", 2, "breath");
  await check("一口氣 看 了 六 集", 0, "in one go");
  await check("純 路人", 1, "outsider");
  await check("这 首 歌 出圈 了", 3, "go mainstream");
  await check("豬舍 出圈", 1, "muck out");
  await check("消息 来自 路透 记者", 2, "Reuters");
  await check("新 剧 的 路透", 3, "set photos");
  await check("把 数 代入 公式", 2, "substitute");
  await check("他 的 对家 是 搭档", 2, "opposite seat");
  await check("汤 闻 着 真香", 3, "smells great");
  await check("结果 真香 了", 1, "won me over");
  await check("他 的 视频 被 限流", 4, "limit views");
  await check("斷層 第一", 0, "big gap");
  await check("網上 衝浪", 1, "surf the web");
  await check("上班 打卡", 1, "clock in");
  await check("坚持 每天 打卡", 2, "log progress");
  await check("去 店 里 打卡", 3, "check in");
  await check("重新 登录", 1, "sign in");
  await check("登錄 書目", 0, "record");
  await check("註冊 帳號", 0, "sign up");
  await check("註冊 帳號", 1, "account");
  await check("输入 账号 和 密码", 1, "account ID");
  await check("输入 账号 和 密码", 3, "password");
  await check("摩爾斯 密碼", 1, "code");
  await check("关掉 窗口", 0, "close");
  await check("一 号 窗口", 2, "counter");
  await check("訪問 網站", 0, "access");
  await check("趕 火車", 0, "catch");
  await check("赶 进度", 0, "rush");
  await check("先 退出 登錄", 1, "log out");
  await check("他 要 退出 比賽", 2, "test");
  await check("播放量 直接 起飛", 2, "take off fast");
  await check("飞机 起飞 前", 1, "test");
  await check("飞机 起飞 前", 2, "before");
  await check("我 量 过 体温 了", 1, "measure");
  await check("護士 量 了 兩 次 血壓", 1, "measure");
  await check("量 過 血壓 了 嗎", 1, "before");
  await check("这 家 的 量 很 大", 3, "amount");
  await check("先 量 一下 身高", 1, "measure");
  await check("來 一 份 薯條", 2, "portion");
  await check("这 份 菜单", 1, "copy");
  await check("一 份 面試 通知", 1, "counter");
  await check("一 份 工作", 1, "counter");
  await check("一 份 合同", 1, "copy");
  await check("一 罐 可樂", 1, "can");
  await check("一 罐 可樂", 2, "cola");
  await check("这 事 真 可乐", 3, "amusing");
  await check("搬运 家具 ， 别 搬运 视频", 0, "carry");
  await check("搬運 家具 ， 別 搬運 影片", 4, "repost");
  await check("這 個 概念 挺 抽象", 4, "abstract");
  await check("这 波 操作 真 抽象", 4, "bizarre");
  await check("颜值 天花板", 1, "top tier");
  await check("房间 的 天花板 漏水", 2, "ceiling");
  await check("组队 开荒 新 副本", 1, "first runs");
  await check("组队 开荒 新 副本", 3, "dungeon");
  await check("打印 一 份 合同 副本", 4, "copy");
  await check("这 局 在 下路 坐牢", 4, "a brutal grind");
  await check("他 因为 诈骗 坐牢", 3, "go to prison");
  await check("出去 干饭", 1, "dig in");
  await check("粥 还是 干饭", 2, "cooked rice");
  await check("桌子 下头", 1, "below");
  await check("低下 头", 0, "lower");
  await check("上 一 集", 0, "prior");
  await check("下 一 站", 0, "next");
  await check("下 一場", 0, "next");
  await check("桌子 上 一 把 刀", 1, "on");
  await check("乐队 里 吹 小号", 3, "trumpet");
  await check("這 件 有 小號 嗎", 3, "small size");
  await check("我 用 小号 发 的", 2, "alt account");
  await check("衣服 外面 穿 件 马甲", 4, "vest");
  await check("論壇 上 的 馬甲", 3, "alias");
  await check("这 盘 菜 挺 下饭", 4, "go with rice");
  await check("這 個 綜藝 很 下飯", 4, "easy viewing");
  await check("这 波 操作 太 下饭 了", 4, "a bad play");
  await check("被 小猫 拿捏", 2, "control");
  await check("在 评论区 盖楼", 2, "add replies");
  await check("别 在 群 里 灌水", 4, "add filler");
  await check("抢到 沙发", 1, "first reply");
  await check("你 喝 茶 还是 喝 咖啡", 3, "or");
  await check("你 开车 还是 我 开车", 2, "or");
  await check("虽然 是 单败 每 场 还是 三 局 两 胜", 5, "still");
  await check("這 是 直播 還是 錄播 ？", 3, "or");
  await check("你 还是 想 去 吗 ？", 1, "still");
  await check("半糖 会不会 还是 太 甜 ？", 2, "still");
  await check("他 還是 沒 來", 1, "still");
  await check("咱们 还是 坐车 吧", 1, "better");
  await check("留 盞 燈", 1, "counter");
  await check("请 看好 自己 的 行李", 1, "watch over");
  await check("小朋友 要 看好 啊", 2, "watch over");
  await check("你 看好 哪 支 隊", 1, "rate highly");
  await check("我 看好 孩子 的 未来", 1, "rate highly");
  await check("看好 时间 再 出发", 0, "check");
  await check("这 局 别 放水", 3, "go easy");
  await check("別 往 浴缸 裡 放水", 4, "run water");
  await check("別 靠 著 牆", 1, "lean");
  await check("我 又 被 种草 了", 3, "get tempted");
  await check("朋友 给 我 种草 了 一 双 鞋", 3, "recommend");
  await check("在 院子 裡 種草", 3, "plant grass");
  await check("贏 得 太 懸 了", 3, "close!");
  await check("贏 得 很 輕鬆", 3, "easily");
  await check("赢 得 漂亮", 2, "nicely");
  await check("漂亮 的 花", 0, "test");
  await check("燈 懸 在 上面", 1, "hang");
  await check("这 把 凉 了", 1, "round");
  await check("这 把 要 凉 了", 3, "doomed");
  await check("湯 快 涼 了", 2, "test");
  await check("這 個 字 幾 畫", 4, "stroke");
  await check("房间 里 挂 着 一 幅 画", 6, "picture");
  await check("第 一 笔 是 横", 2, "stroke");
  await check("最 後 一 筆 是 提", 5, "flick ↗");
  await check("写 一 横", 2, "bar →");
  await check("寫 一 豎", 2, "line ↓");
  await check("一 撇 一 捺", 1, "slant ↙");
  await check("一 撇 一 捺", 3, "slant ↘");
  await check("你 花 了 一 笔 钱", 4, "counter");
  await check("一 提 到 他", 1, "test");
  await check("带 木字旁 的 字", 0, "with");
  await check("帶 三點水 的 字", 0, "with");
  await check("带 水 出门", 0, "bring");
  await check("这 关 死 了 就 得 重来", 5, "must");
  await check("你 得 重來 一次", 1, "must");
  await check("手机 老 闪退", 1, "always");
  await check("我 老 按 錯 鍵", 1, "always");
  await check("我 老 按錯 鍵", 1, "always");
  await check("老 学生", 0, "test");
  await check("我 打 不 中", 2, "can't");
  await check("我 打 不 中", 3, "hit");
  await check("你 猜 得 中 嗎", 3, "right");
  await check("他 中 了 彩票", 1, "win");
  await check("他 中 了 一 槍", 1, "hit by");
  await check("這下 又 中招 了", 2, "fall for it");
  await check("中招 考试", 0, "HS admissions");
  await check("直播 中", 1, "ongoing");
  await check("比賽 中 的 對手", 1, "test");
  await check("我 猜 了 三 次 ， 一次 都 没 中", 9, "right");
  await check("抽獎 ， 他 沒 中", 4, "win");
  await check("本 週五 見", 0, "this");
  await check("下 周一 还 钱", 0, "next");
  await check("我 还 你 钱", 1, "return");
  await check("書 我 還沒 還 呢", 3, "return");
  await check("他 借钱 给 我", 1, "lend money");
  await check("向 朋友 借錢", 2, "borrow money");
  await check("我 一 帮 他 ， 他 就 笑", 1, "as soon");
  await check("这 本 小说", 1, "volume");
  await check("我 真 为 你 高兴", 2, "for");
  await check("我 以 你 為 榜樣", 3, "as");
  await check("我 為 你 加油", 3, "cheer on");
  await check("给 车 加油", 2, "refuel");
  await check("给 轮胎 打气", 2, "inflate");
  await check("為 隊友 打氣", 2, "encourage");
  await check("别 老 看 我", 1, "always");
  await check("別 老 把 我 關 在 外面", 1, "always");
  await check("我 姓 陈", 2, "Chen");
  await check("你 问 小 李 吧", 3, "Li");
  await check("老 陈 来 了", 0, "Lao");
  await check("一 小 张 纸", 1, "test");
  await check("一边 走 一边 聊", 0, "while");
  await check("一邊 走 一邊 聊", 2, "while");
  await check("一边 是 河 一边 是 山", 0, "test");
  await check("再 这么 拖 下去", 3, "keep going");
  await check("她 还 在 打球 呢", 4, "ongoing");
  await check("你 呢", 1, "and…?");
  await check("他 跟 不 上", 1, "keep up");
  await check("还 赶 得 及 吗", 1, "make it");
  await check("別 追 人頭 了", 2, "kill");
  await check("按 人头 算 钱", 1, "per person");
  await check("我 跟 他 一直 说不来", 4, "don't click");
  await check("你 在 擺爛 嗎", 1, "-ing");
  await check("这 只 猫 好 萌", 4, "cute");
  await check("那 個 選手 很 厲害", 4, "impressive");
  await check("头 疼 得 厉害", 3, "severe");
  await check("直播 切片 ， 土豆 切片", 1, "video clip");
  await check("这 首 歌 好 上头", 4, "addictive");
  await check("別 上頭 ， 先 歇 一會兒", 1, "get worked up");
  await check("子弹 都 打光 了 ， 拍 视频 怎么 打光", 2, "use up");
  await check("子彈 都 打光 了 ， 拍 影片 怎麼 打光", 8, "set lighting");
  await check("你 要 不 要 冰块", 2, "or not?");
  await check("你 想 不 想 家", 1, "miss");
  await check("你 想 不 想 家", 3, "miss");
  await check("我 不想 去", 1, "don't want");
  await check("我 買 不 到", 2, "can't");
  await check("我 去 不 了 了", 3, "manage");
  await check("我 去 不 了 了", 4, "now");
  await check("我 登录 不 了 了", 2, "can't");
  await check("我 登录 不 了 了", 3, "manage");
  await check("我 登录 不 了 了", 4, "now");
  await check("支付 失败", 1, "failed");
  await check("登入 失敗", 1, "failed");
  await check("註銷 帳號", 0, "close account");
  await check("我 见 过 他", 2, "before");
  await check("過 馬路", 0, "cross");
  await check("坐 过 站", 1, "past");
  await check("我 打 不 过 你", 3, "beat");
  await check("快 撐 不 住 了", 0, "almost");
  await check("撑 不 住", 2, "hold");
  await check("還 來 得 及", 3, "in time");
  await check("我 买 不 起", 3, "afford");
  await check("他 第 一 个 上台", 4, "go onstage");
  await check("我 一 上台 就 紧张", 1, "as soon");
  await check("一 起来 就 喝 水", 1, "get up");
  await check("我 一 上台 就 紧张", 2, "go onstage");
  await check("上臺 前 我 做了 深呼吸", 1, "before");
  await check("你 买 了 部 手机", 3, "counter");
  await check("拿 了 把 伞", 2, "counter");
  await check("把 苹果 切成 四 块", 4, "piece");
  await check("他 花 了 四 塊", 4, "yuan");
  await check("每个 三 块 五", 2, "yuan");
  await check("朝 西", 0, "toward");
  await check("你 怎么 老 迟到", 2, "always");
  await check("你 有 六 位 数", 4, "number");
  await check("全场 打 八折", 0, "storewide");
  await check("他 一直 往 前 走", 1, "straight");
  await check("他 一直 没 回来", 1, "all along");
  await check("一 条 消息", 2, "message");
  await check("天气 特别 好", 1, "very");
  await check("一 百 米", 2, "meter");
  await check("两 年 前", 2, "ago");
  await check("出門 前", 1, "before");
  await check("我 在 前", 2, "test");
  await check("三 分鐘 後", 2, "later");
  await check("半 小时 后", 2, "later");
  await check("下班 后", 1, "after");
  await check("千萬 別 忘", 0, "be sure");
  await check("千万 要 小心", 0, "be sure");
  await check("三 千万 人", 1, "test");
  await check("兩 千 多 塊 錢", 1, "1,000");
  await check("兩 千 多 塊 錢", 2, "over");
  await check("兩 千 多 塊 錢", 3, "yuan");
  await check("我 数 到 三", 1, "count");
  await check("数 十 个 数", 0, "count");
  await check("数 十 个 数", 3, "number");
  await check("現場 有 數 十 人", 2, "several");
  await check("再 过 几 天", 1, "after");
  await check("聊 过", 1, "before");
  await check("好 几 年 前", 3, "ago");
  await check("好几年 前", 1, "ago");
  await check("好几 遍", 1, "time");
  await check("听 了 无数 遍", 3, "time");
  await check("無數 顆 星星", 1, "counter");
  await check("几 户 人家", 2, "household");
  await check("人家 快 走 了", 0, "others");
  await check("在 琢磨", 1, "mull over");
  await check("琢磨 玉石", 0, "polish");
  await check("我 老子", 1, "dad");
  await check("老子 的 思想", 0, "Laozi");
  await check("老子 不 干 了", 0, "I (rough)");
  await check("毛巾 没 干", 2, "dry");
  await check("没 精神", 1, "energy");
  await check("地方 政府", 0, "local");
  await check("好 地方", 1, "place");
  await check("去 庙 里 拜拜", 3, "pay respects");
  await check("我 装 了 个 新 游戏", 1, "install");
  await check("別 裝 了", 1, "pretend");
  await check("装 不 下 了", 0, "fit");
  await check("裝 進 盒子", 0, "pack");
  await check("你 早晚 得 休息", 1, "eventually");
  await check("早晚 得 累倒", 1, "must");
  await check("加 点 奶", 1, "a bit");
  await check("只 剩 一 滴 血", 4, "HP");
  await check("別 浪", 1, "risk it");
  await check("奶 我 一 口", 0, "heal");
  await check("加 點 奶", 2, "milk");
  await check("我 快 沒 血 了", 3, "HP");
  await check("別 白費 口舌", 2, "words");
  await check("你 有空 吗", 1, "have time");
  await check("你 有沒有 空", 2, "free");
  await check("你 明天 空 不 空", 4, "free");
  await check("瓶子 空 不 空", 3, "empty");
  await check("有 空 座位", 1, "empty");
  await check("留 一 块 空地", 3, "open space");
  await check("一 间 房", 1, "room");
  await check("你 几 岁 了", 1, "number?");
  await check("他 大 我 幾 歲", 3, "a few");
  await check("包 有 多 重", 2, "how");
  await check("这 袋 米 多 重", 4, "heavy");
  await check("他 長 多 高 了", 1, "grow");
  await check("他 開 得 多 快", 1, "drive");
  await check("学校 離 這兒 有 多 遠", 1, "from");
  await check("他 住 了 多少 年", 3, "how many?");
  await check("多少 有点 累", 0, "somewhat");
  await check("人数 的 多少", 2, "number");
  await check("我 不会 游泳", 1, "can't");
  await check("我 不會 說 中文", 1, "can't");
  await check("明天 不会 下雨", 1, "won't");
  await check("他 會 不 會 來", 1, "will");
  await check("他 會 不 會 來", 3, "will");
  await check("你 会 不 会 说 日语", 1, "can");
  await check("你 会 不 会 说 日语", 3, "can");
  await check("他 不會 來 吧", 3, "right?");
  await check("别 怪 我", 1, "blame");
  await check("你 可 不 可以 帮 我", 2, "or not?");
  await check("这 好 不 好吃", 2, "or not?");
  await check("买 东西", 1, "thing");
  await check("東西 方向", 0, "east-west");
  await check("一 所 學校", 1, "counter");
  await check("一 節 課", 1, "counter");
  await check("便宜 二十 块 吗", 2, "yuan");
  await check("二十 块 石头", 1, "piece");
  await check("游戏 终于 通关 ， 明天 在 口岸 通關", 7, "clear customs");
  await check("小麦 开播 ， 主播 今晚 開播", 1, "begin sowing");
  await check("小麦 开播 ， 主播 今晚 開播", 5, "go live");
  await check("新劇 明晚 開播", 2, "start airing");
  await check("粉丝 送 了 一 份 蒜蓉 粉絲", 6, "noodles");
  await check("粉丝 送 了 一 份 蒜蓉 粉絲", 0, "fans");
  await check("谢谢 粉丝 的 支持", 1, "fans");
  await check("人机 交互", 0, "human–computer");
  await check("第一 場 比賽", 1, "match");
  await check("我 打 一 局 游戏", 1, "play");
  await check("我 打 一 局 游戏", 3, "round");
  await check("你 得 走 了", 1, "must");
  await check("他 跑 得 快", 2, "links");
  await check("我 得 了 奖", 1, "get");
  await check("这局 你 走 上路 ， 我 走 中路", 3, "top lane");
  await check("我们 明早 上路", 2, "set off");
  await check("去 吃 一块儿 蛋糕", 2, "one piece");
  await check("一塊兒 去 吃飯", 0, "together");
  await check("这局 我 打 中路", 2, "play");
  await check("这局 我 打 中路", 3, "mid lane");
  await check("对面 团灭 了", 0, "other team");
  await check("车站 对面 有 一家 公司", 1, "opposite");
  await check("车站 对面 有 一家 公司", 3, "one");
  await check("他 在 一 家 电竞 俱乐部 工作", 3, "counter");
  await check("给 我 发 张 照片", 3, "counter");
  await check("张 老师 教 我", 0, "Zhang");
  await check("这 张 老师 的 照片", 1, "counter");
  await check("王 先生", 0, "Wang");
  await check("王 先生", 1, "Mr.");
  await check("他 信 什么 教", 3, "faith");
  await check("他 教 钢琴", 1, "teach");
  await check("她 弹 钢琴", 1, "play");
  await check("你 在 干嘛 呢", 1, "-ing");
  await check("你 在 干嘛 呢", 2, "doing what?");
  await check("他 睡 了 个 好 觉", 5, "sleep");
  await check("睡 不 著 覺", 3, "sleep");
  await check("睡 不 著 覺", 2, "asleep");
  await check("睡 得 着", 2, "asleep");
  await check("睡着 睡着 就 笑 了", 1, "sleeping");
  await check("我 有点 困 了", 2, "sleepy");
  await check("我 根本 就 不 知道", 1, "at all");
  await check("找 不 着", 2, "result");
  await check("他 看 著 書", 2, "-ing");
  await check("站 著 等", 0, "stand");
  await check("下 一 站", 2, "stop");
  await check("站 在 門口", 0, "stand");
  await check("終於 站 上 領獎臺", 1, "stand");
  await check("下 一 站 上 车", 2, "stop");
  await check("慢慢 地 走", 1, "-ly");
  await check("一 块 地", 2, "test");
  await check("穿 著 制服", 2, "uniform");
  for (const text of ["睡 ， 觉 得", "睡 觉 察", "被 困 在 车 上", "他 看 着 书"]) {
    const tokens = text.split(" ").map(origin => ({origin}));
    const i = tokens.findIndex(t => ["觉", "困", "着"].includes(t.origin));
    assert.equal(lookup(tokens[i], tokens, i)?.usage, undefined, text);
  }
  await check("你 報 了 幾 項 比賽 ？", 1, "sign up");
  await check("十 時 整", 1, "o'clock");
  await check("你 打 来 时", 3, "when");
  await check("他 笑 了 起来", 3, "start");
  await check("一块 蛋糕", 0, "one piece");
  await check("咱们 一块 去", 1, "together");
  await check("只要 一塊 錢", 1, "one yuan");
  await check("那 家 書店", 1, "counter");
  await check("他 回 家", 2, "test");
  await check("我 一家 都 去", 1, "test");
  await check("晚上 九 点 集合", 2, "o'clock");
  await check("三 點 十 分", 1, "o'clock");
  await check("三 點 十 分", 3, "minute");
  await check("八 点 三十 五 分", 4, "minute");
  await check("下午 一点", 1, "one o'clock");
  await check("會議 一點 開始", 1, "one o'clock");
  await check("一点 也 不 累", 0, "test");
  await check("三 點 傷害", 1, "test");
  await check("我 想 点 一 首 歌", 2, "request");
  await check("再 點 兩 杯 咖啡", 1, "order");
  await check("不 点 外卖", 1, "order");
  await check("我 想 喝 點 咖啡", 3, "a bit");
  await check("我 喝 了 点 粥", 3, "a bit");
  await check("在 这里 点 了 取消", 2, "tap");
  await check("別 點 那 個 連結", 1, "tap");
  await check("点 右边 的 按钮", 0, "tap");
  await check("他 點 了 個 讚", 1, "like");
  await check("點 支 蠟燭", 0, "light");
  await check("小 地图 上 有 个 红 点", 6, "dot");
  await check("拿下 这 个 点", 3, "test");
  await check("他 在 夸 我 还是 损 我", 2, "praise");
  await check("他 在 夸 我 还是 损 我", 5, "tease");
  await check("你 真 損", 2, "mean");
  await check("比 他 多 两 点", 4, "test");
  await check("加 三 分", 2, "score");
  await check("八 點 一刻", 2, "quarter past");
  await check("那 一刻", 1, "a moment");
  await check("五 点 三 刻", 1, "o'clock");
  await check("你 早点 来", 1, "earlier");
  await check("我 吃 早點", 2, "test");
  await check("你 少 喝 点", 3, "a bit");
  await check("倒 点 水", 1, "a bit");
  await check("对 我 来说", 0, "for");
  await check("對 我 來說", 0, "for");
  await check("我 信 他", 1, "believe");
  await check("收到 一 封 信", 3, "test");
  await check("她 长 得 很 高", 1, "grow");
  await check("他 長 得 很 帥", 1, "look");
  await check("路 太 長", 2, "long");
  await check("他 很少 遲到", 1, "rarely");
  await check("路上 车 很少", 2, "few / little");
  await check("我 打电话", 1, "make a call");
  await check("你 打電話", 1, "make a call");
  await check("我 打 个 电话", 1, "call");
  await check("她 打 了 一 個 電話", 1, "call");
  await check("我 打 了 他", 1, "hit");
  await check("我 接 了 个 电话", 1, "answer");
  await check("他 接 了 我 的 電話", 5, "call");
  await check("他 在 讲 电话", 2, "talk on");
  await check("先 别 挂 电话", 2, "hang up");
  await check("她 把 電話 掛 了", 3, "hang up");
  await check("他 回 了 一 通 電話", 5, "call");
  for (const text of ["挂 在 墙 上", "讲 电话 费", "打 电话号码", "接 ， 电话", "回 家 ， 电话", "接 电话 线"]) {
    const tokens = text.split(" ").map(origin => ({origin}));
    assert.equal(lookup(tokens[0], tokens, 0)?.usage, undefined, text);
  }
  await check("别 打 我", 1, "hit");
  await check("别 打 我 电话", 1, "call");
  await check("她 打 過 他 的 電話", 1, "call");
  await check("我 的 親 妹妹", 2, "own");
  await check("想 亲 你 一下", 1, "kiss");
  await check("亲亲 我", 0, "kiss");
  await check("比 姐妹 还 亲", 3, "close");
  await check("亲兄弟 ， 明 算账", 2, "clearly");
  await check("他 来 收钱", 2, "take payment");
  await check("三 个 天才", 2, "genius");
  await check("她 花 了 三 天 才 画 完", 1, "spend");
  await check("一 朵 花 开 了", 2, "test");
  await check("我 看 了 三 遍 才 懂", 5, "at last");
  await check("现在 才 七 点", 1, "only");
  await check("他 十 点 才 到", 2, "o'clock");
  await check("什么时候 才能 来", 1, "only then can");
  await check("升 两 级 才能 用", 3, "only then can");
  await check("音乐 才能", 1, "test");
  await check("这 才 是 我 的", 1, "really");
  await check("第 三 行 字", 2, "line");
  await check("行 吗", 0, "OK");
  await check("第 七 名", 2, "place");
  await check("三 名 同学", 1, "person");
  await check("坐 第 三 排 吧", 3, "row");
  await check("第 三十 一 章", 3, "chapter");
  await check("十二 樓", 1, "floor");
  await check("我 在 炸 雞翅", 2, "fry");
  await check("我 的 手机 炸 了", 3, "test");
  await check("休 两 天 假", 3, "leave");
  await check("照片 很 假", 2, "test");
  await check("球 弹 回来 了", 1, "bounce");
  await check("兩 片 麵包", 1, "slice");
  await check("两 起 事故", 1, "case");
  await check("几 组 数据", 1, "set");
  await check("两 发 子弹", 1, "round");
  await check("他 背 我 上楼", 1, "carry");
  await check("他 背 着 我 偷偷 买 了", 1, "secretly");
  await check("我 的 背 有 点 疼", 2, "back");
  await check("要 背 這 篇 文章", 1, "recite");
  await check("三 样 东西", 1, "kind");
  await check("把 我 当 家人", 2, "treat as");
  await check("把 门 带上", 2, "pull shut");
  await check("把 門 鎖 住", 3, "hold");
  await check("把 門 帶上", 2, "pull shut");
  await check("出門 帶上 雨傘", 1, "bring along");
  await check("系 鞋带", 0, "fasten");
  await check("繫 好 安全帶", 0, "fasten");
  await check("中文 系 的 学生", 1, "dept.");
  await check("被 嘘 了", 1, "boo");
  await check("噓 ， 小聲 點", 0, "shh");
  await check("他 当 老师", 1, "test");
  await check("你们 处 得 不错", 1, "get along");
  await check("这 人 挺 好处 的", 3, "easygoing");
  await check("这 对 你 有 好处", 1, "for");
  await check("他 對 我 說", 1, "to");
  await check("这 对 情侣", 1, "pair");
  await check("你 去 收錢 吧", 2, "take payment");
  await check("先 等一下 吧", 2, "let's");
  await check("高二 三 班", 2, "class");
  await check("下 一 班 巴士", 2, "counter");
  await check("这 一 关", 2, "stage");
  await check("打 了 一通 電話", 2, "one call");
  await check("我 得 来 杯 咖啡", 2, "have");
  await check("来 一 把 吧", 2, "round");
  await check("他 带 了 一 把 伞", 4, "counter");
  await check("她 打赏 了 十 刀", 4, "dollars");
  assert.equal(lookup({origin: "刀"}, ["砍", "了", "两", "刀"].map(origin => ({origin})), 3)?.usage, undefined);
  await check("你 還 錢 了 嗎", 1, "return");
  await check("他 还 给 我 买 了 票", 1, "also");
  await check("你 還 回來 嗎", 1, "still");
  await check("这 是 我 的 书", 3, "’s");
  await check("那 個 人", 1, "counter");
  await check("我 没 看到", 1, "didn't");
  await check("我 被 发现 了", 1, "passive");
  await check("这 首 歌", 1, "counter");
  await check("首 都", 0, "test");
  await check("哪 種 車", 1, "kind");
  await check("这 只 是 练习", 1, "only");
  await check("那 只 猫", 1, "counter");
  await check("十 塊 錢", 1, "yuan");
  await check("一 块 蛋糕", 1, "piece");
  await check("我 坐 地铁", 1, "take");
  await check("倒 杯 水", 0, "pour");
  await check("墙 上", 1, "on");
  await check("記得 關 燈", 1, "shut");
  await check("这 包 太 重 了", 3, "heavy");
  await check("吃 碗 面", 2, "noodles");
  await check("太 棒 了", 1, "great");
  await check("拿下 第三 局 比賽 ， 把 眼鏡 拿下 來", 0, "win");
  await check("拿下 第三 局 比賽 ， 把 眼鏡 拿下 來", 7, "take");
  await check("比赛 前 拿下 了 帽子", 2, "take");
  await check("三 比 二 拿下", 1, "to");
  await check("比分 是 ３ 比 ０", 3, "to");
  await check("三 比 二 大", 1, "than");
  await check("你 比 我 快", 1, "than");
  await check("兩邊 的 命數 又 一樣 了", 2, "lives");
  await check("这 就是 命数 ， 他 还剩 一局", 2, "lot in life");
  await check("一 局 定 勝負", 2, "decide");
  await check("今天 几号", 1, "what date?");
  await check("穿 幾號 鞋", 1, "what size?");
  await check("坐 几号 线", 1, "which number?");
  await check("一 瓶 白干", 2, "grain spirit");
  await check("今天 算是 白乾 了", 2, "work in vain");
  await check("喝 白乾 了", 1, "grain spirit");
  await check("不 给 钱 就 白干", 4, "work in vain");
  await check("坐 几 号 线", 0, "take");
  await check("坐 三 號 線", 3, "line");
  await check("十 月 九 号", 3, "day");
  await check("一 号 选手", 1, "number");
  await check("哪 天 生 的", 2, "born");
  await check("哪個 月", 1, "month");
  await check("今天 周 几", 1, "week");
  await check("今天 週 幾", 2, "which?");
  await check("幾 月 幾 號", 0, "which?");
  await check("再 过 几 天", 2, "a few");
  await check("你们 几 个 人", 1, "number?");
  await check("幾 公里 ？", 0, "number?");
  await check("请问 几 位", 1, "number?");
  await check("我 买 了 几 本 书 ， 你 呢 ？", 3, "a few");
  await check("你 坐 几 路 车", 4, "bus");
  await check("我 过 生日", 1, "mark");
  await check("他 没 过 过 生日", 2, "mark");
  await check("他 没 过 过 生日", 3, "before");
  await check("我 沒 在 北方 過 過 冬", 4, "spend");
  await check("我 沒 在 北方 過 過 冬", 5, "before");
  await check("她 过 过 这样 的 日子", 2, "before");
  await check("十連 出貨 ， 工廠 下週 出货", 1, "get a rare");
  await check("十連 出貨 ， 工廠 下週 出货", 5, "ship out");
  await check("卡池 多少 抽 保底", 3, "pity guarantee");
  await check("保底 工资", 0, "minimum");
  await check("聯動 直播", 0, "collab");
  await check("系统 联动", 1, "work together");
  await check("文件 已经 传送 了", 2, "send");
  await check("傳送 到 主城", 0, "teleport");
  await check("中路 法师", 1, "mage");
  await check("法師 講經", 0, "Dharma teacher");
  await check("拉人 进 群", 0, "bring in");
  await check("队友 倒地 快 拉人", 3, "revive");
  await check("掩護 我 拆包", 2, "defuse");
  await check("收到 快递 再 拆包", 3, "unpack");
  await check("佔 點 時間", 1, "a bit");
  await check("一 台 电脑", 1, "counter");
  await check("团队 中 的 角色", 3, "role");
  await check("选择 角色", 1, "character");
});

test("two uses of a Cantonese word share a line but not a cached sense, and personal hints take priority", async () => {
  const db = await memoryDictionary(chineseImport, {version: "1", characters: [], words:
    ["好", "正", "喺度", "呢", "個", "你", "使", "唔", "下", "睇"].map((content, i) => ({
      id: String(i), content, meaning: [content === "個" ? "dollar" : content === "唔" ? "not" : "other"]
    }))});
  const tokens = ["呢", "個", "好", "正", "，", "正", "喺度", "睇", "下", "，", "唔", "使", "，", "你", "呢", "？",
    "好", "正", "正", "正"].map((origin, i) => ({origin,
    ...(i === 18 ? {userDictionarySource: "manual", userDictionaryMeaning: "mine", contextMeaning: "ignored"} : {}),
    ...(i === 19 ? {contextMeaning: "from AI"} : {})}));
  const line = {text: tokens.map(t => t.origin).join(""), content: null as unknown, meaning: [] as string[],
    async fillContentSeparations() { this.content = tokens; }};
  const requests: LearningGlossRequest[] = [];
  const globals = globalThis as Record<string, unknown>;
  const saved = globals.window;
  globals.window = {backend: {invoke: async (channel: string, batch: LearningGlossRequest[]) => {
    assert.equal(channel, "learningGlossesChinese");
    requests.push(...batch);
    return glossAll(batch, q => chineseLearningGloss(db, q, "yue"));
  }}};
  try {
    assert.equal(await fillLineWithLearningContent(line as never, "yue", async () => [], new Map()), true);
    assert.deepEqual(line.meaning, ["this", "counter", "very", "awesome", "", "now", "here / -ing", "watch", "a bit", "",
      "not", "need", "", "other", "and…?", "", "very", "awesome", "mine", "from AI"]);
    assert.deepEqual(requests.filter(q => q.target === "正"), [{target: "正", usage: "praise"}, {target: "正", usage: "ongoing"}]);
    assert.equal(await chineseLearningGloss(db, {target: "個"}, "zh-CN"), "dollar");
    assert.equal(await chineseLearningGloss(db, {target: "幫"}, "yue"), "");
    assert.equal(await chineseLearningGloss(db, {target: "正", usage: "need"}, "yue"), "other");
    assert.equal(await chineseLearningGloss(db, {target: "正", usage: "constructor"}, "yue"), "other");
  } finally {
    if (saved === undefined) delete globals.window;
    else globals.window = saved;
  }
});

test("Cantonese hints distinguish letting, giving and passive uses as well as videos and prices", async () => {
  const db = await memoryDictionary(chineseImport, {version: "1", characters: [], words:
    ["俾", "段", "片", "蚊", "搭", "機", "女", "仔", "生", "似樣", "唧", "覺", "過", "叫", "嗌",
      "畀人", "一陣", "蝦", "頓", "多", "碼", "先", "埋", "好嘢", "炒", "幾", "假", "請", "放", "收到", "唔", "得",
      "氹", "記", "漏", "呵", "住", "一場", "打", "鍾", "開"].map((content, i) => ({
      id: String(i), content, meaning: [content === "片" ? "film" : "other"]
    }))});
  const hint = (index: number, ...words: string[]) => {
    const tokens = words.map(origin => ({origin}));
    const query = getSubtitleLanguageSupport("yue").lookup(tokens[index], tokens, index)!;
    return chineseLearningGloss(db, query, "yue");
  };
  assert.equal(await hint(0, "畀", "我", "啲", "時間"), "give");
  for (const spelling of ["畀", "俾"]) {
    assert.equal(await hint(0, spelling, "我", "試", "下"), "let");
    assert.equal(await hint(1, "我", spelling, "隻", "蚊", "咬", "咗"), "passive");
    assert.equal(await hint(1, "我", spelling, "佢", "呃", "咗"), "passive");
    assert.equal(await hint(1, "阿媽", spelling, "我", "睇", "電視"), "let");
    assert.equal(await hint(1, "我", spelling, "老師", "鬧"), "passive");
    assert.equal(await hint(1, "袋", spelling, "人哋", "攞走", "咗"), "passive");
    assert.equal(await hint(0, spelling, "人哋", "啲", "時間"), "give");
    assert.equal(await hint(0, spelling + "人", "知"), "let others");
    assert.equal(await hint(0, spelling + "人", "偷", "咗"), "by someone");
  }
  assert.equal(await hint(1, "食", "多", "一", "碗"), "more");
  assert.equal(await hint(1, "食", "埋", "飯", "先", "去"), "finish");
  assert.equal(await hint(5, "食", "埋", "呢", "碗", "麵", "先", "走"), "then");
  assert.notEqual(await hint(3, "做", "完", "，", "先", "走"), "then");
  assert.equal(await hint(1, "我", "一陣", "再", "嚟"), "in a bit");
  assert.equal(await hint(0, "一陣", "風"), "a burst of");
  assert.equal(await hint(1, "坐", "一陣", "先"), "a while");
  assert.equal(await hint(3, "鬧", "咗", "一", "頓"), "counter");
  assert.equal(await hint(1, "幾多", "碼"), "size");
  assert.equal(await hint(3, "大", "一", "個", "碼"), "size");
  assert.equal(await hint(2, "掃", "個", "碼"), "code");
  assert.equal(await hint(1, "畀人", "蝦"), "bully");
  assert.equal(await hint(1, "食", "蝦"), "shrimp");
  assert.equal(await hint(1, "俾人", "炒", "咗"), "fire");
  assert.equal(await hint(1, "啲", "好嘢"), "good stuff");
  assert.equal(await hint(2, "佢", "都", "幾", "靚"), "quite");
  assert.equal(await hint(2, "我", "有", "幾", "個", "朋友"), "several");
  assert.equal(await hint(2, "我", "有", "幾", "日", "假", "？"), "how…?");
  assert.equal(await hint(1, "好", "唔", "好食"), "or not?");
  assert.equal(await hint(1, "記", "唔", "記得"), "or not?");
  assert.equal(await hint(0, "鍾", "唔", "鍾意"), "like?");
  assert.equal(await hint(0, "開", "唔", "開心"), "happy?");
  assert.equal(await hint(1, "介", "唔", "介意"), "or not?");
  assert.equal(await hint(2, "買", "唔", "過"), "worth");
  assert.equal(await hint(0, "記", "低", "佢"), "note");
  assert.equal(await hint(0, "記", "唔", "起"), "recall");
  assert.equal(await hint(2, "記", "唔", "住"), "keep");
  assert.equal(await hint(1, "聽", "漏", "咗"), "miss");
  assert.equal(await hint(1, "啲水", "漏", "咗"), "other");
  assert.equal(await hint(0, "氹", "返", "佢"), "coax");
  assert.equal(await hint(1, "個", "氹"), "pool");
  assert.equal(await hint(0, "呵", "返", "你"), "soothe");
  assert.equal(await hint(0, "打", "多", "一場"), "play");
  assert.equal(await hint(2, "打", "多", "一場"), "one game");
  assert.equal(await hint(1, "打", "多", "一場", "呀"), "more");
  assert.equal(await hint(2, "打", "多", "一場", "呀"), "one game");
  assert.equal(await hint(1, "落咗", "一場", "大雨"), "a spell of");
  assert.equal(await hint(1, "睇", "一場", "戲"), "one show");
  assert.equal(await hint(1, "想", "唔", "想"), "or not?");
  assert.equal(await hint(1, "好", "唔", "開心"), "not");
  assert.equal(await hint(0, "得", "唔", "得閒"), "free?");
  assert.equal(await hint(0, "請", "兩", "日", "假"), "ask for");
  assert.equal(await hint(3, "有", "兩", "日", "假"), "leave");
  assert.equal(await hint(0, "假", "嘅"), "fake");
  assert.equal(await hint(1, "未", "收到", "個", "驗證碼"), "receive");
  assert.equal(await hint(2, "每", "個月", "搵", "三", "萬幾"), "earn");
  assert.equal(await hint(1, "三", "萬幾"), "×10,000 + more");
  assert.equal(await hint(1, "幾萬", "蚊"), "dollar");
  assert.equal(await hint(1, "呢", "段", "片"), "counter");
  assert.equal(await hint(2, "呢", "段", "片"), "video");
  assert.equal(await hint(2, "呢", "套", "片"), "film");
  assert.equal(await hint(2, "10", " ", "蚊"), "dollar");
  assert.equal(await hint(1, "隻", "蚊"), "insect");
  assert.equal(await hint(2, "八", "點", "搭", "三"), "×5 min");
  assert.equal(await hint(2, "八", "點", "搭", "三", "號", "巴士"), "ride");
  assert.equal(await hint(3, "搭", "幾", "點", "機"), "flight");
  assert.equal(await hint(1, "部", "機"), "device");
  assert.equal(await hint(2, "我", "個", "女"), "daughter");
  assert.equal(await hint(2, "我", "個", "女", "同學"), "female");
  assert.equal(await hint(2, "我", "個", "仔"), "son");
  assert.equal(await hint(1, "佢", "生", "咗", "個", "女"), "have");
  assert.equal(await hint(1, "啲", "生", "魚"), "raw");
  assert.equal(await hint(3, "兩", "父子", "好", "似樣"), "look alike");
  assert.equal(await hint(1, "咪", "唧", "我"), "tickle");
  assert.equal(await hint(0, "唧", "啲", "牙膏"), "squeeze");
  assert.equal(await hint(3, "你", "笑", "咩", "唧", "？"), "really?");
  assert.equal(await hint(2, "瞓", "緊", "覺"), "sleep");
  assert.equal(await hint(1, "我", "叫", "咗", "外賣"), "order");
  assert.equal(await hint(1, "我", "嗌", "嘢食"), "order");
  assert.equal(await hint(1, "你", "叫", "咩", "名"), "called");
  assert.equal(await hint(1, "幫我", "叫", "架", "車"), "call");
  assert.equal(await hint(1, "佢", "叫", "我", "食飯"), "ask to");
  assert.equal(await hint(1, "我", "叫", "外賣員", "等", "一", "等"), "ask to");
  assert.equal(await hint(0, "叫", "我", "阿明"), "call");
  assert.equal(await hint(1, "我", "嗌", "咗", "杯", "凍奶茶"), "order");
  assert.equal(await hint(1, "輕", "過", "另一", "塊"), "than");
});

test("Cantonese lookups prefer definitions to lists of pointers, while preserving specific readings", async () => {
  const words = [
    {id: "1", content: "做咩", jyutping: "zou6 me1", meaning: [["see "], ["做乜"], [" zou6 mat1、"], ["做乜嘢"], [" zou6 mat1 je5"]]},
    {id: "2", content: "做咩", jyutping: ["zou6", "me1"], meaning: ["why?"]},
    {id: "3", content: "幫", meaning: ["gang", "inspector"]},
    {id: "4", content: "幫", meaning: ["to help, to assist"]},
    {id: "5", content: "聽", jyutping: "teng1", meaning: ["to listen, to hear"]},
    {id: "6", content: "聽", jyutping: "ting3", meaning: ["to await"]}
  ];
  const db = await memoryDictionary(chineseImport, {version: "1", characters: [], words});
  const hk = await queryChineseDictionary(db, "做咩", 5, "yue");
  assert.deepEqual(hk.map(e => e.id), ["2", "1"]);
  assert.deepEqual(normalizeChineseEntry(hk[1])?.referenceTargets?.map(t => [t.traditional, t.jyutping]),
    [["做乜", "zou6 mat1"], ["做乜嘢", "zou6 mat1 je5"]]);
  assert.equal((await queryChineseDictionary(db, "幫", 5, "yue"))[0].id, "4");
  assert.equal((await queryChineseDictionary(db, "幫", 5))[0].id, "3");
  const listen = words.slice(4).map(e => normalizeChineseEntry(e)!);
  assert.equal(rankChineseEntries(listen, {word: "聽", cantonese: true, reading: "ting3"})[0].id, "6");
});

test("japaneseLearningGloss reads exact spellings, not every word that starts with them", async () => {
  const file = path.join(directory, "jmdict.json");
  await fs.writeFile(file, JSON.stringify({
    version: "1", dictDate: "2026-01-01", dictRevisions: [], tags,
    words: [
      word("108", ["方"], ["かた", "ほう"], "direction"),
      word("100", ["人形"], ["にんぎょう"], "doll"),
      word("101", ["人"], ["ひと"], "person (human)"),
      word("102", ["人"], ["にん"], "counter for people", "suf"),
      word("103", ["成る"], ["なる"], "to become", "v5r"),
      word("104", [], ["なるほど"], "I see", "exp"),
      word("107", ["凄い"], ["すごい"], "terrible", "adj-i"),
      // 数 has entries for several readings; the one matching the token's reading wins.
      word("105", ["屡々", "数"], ["しばしば"], "often", "adv"),
      word("106", ["数"], ["かず"], "number"),
      // Neither 尤も spelling is common; the word spelled 尤も first wins over 最も's variant.
      word("1293700", ["最も", "尤も"], ["もっとも"], "most", "adv", false),
      word("1535810", ["尤も"], ["もっとも"], "but then", "conj", false),
      // A kana word with homophones gets the common one.
      word("1182010", ["黄梢"], ["こうしょう"], "spring of yellow buds", "n", false),
      word("1272110", ["交渉"], ["こうしょう"], "negotiations"),
    ]
  }), "utf8");
  const {db} = await setupJmdict(path.join(directory, "jmdict-db"), file);
  try {
    assert.equal(await japaneseLearningGloss(db, {target: "方", reading: "かた", pos: "名詞-非自立-一般"}), "person");
    assert.equal(await japaneseLearningGloss(db, {target: "方", reading: "かた", pos: "名詞-接尾-特殊"}), "how to");
    assert.equal(await japaneseLearningGloss(db, {target: "方", reading: "ほう"}), "direction");
    assert.equal(await japaneseLearningGloss(db, {target: "人", reading: "ひと"}), "person");
    assert.equal(await japaneseLearningGloss(db, {target: "人形", reading: "にんぎょう"}), "doll");
    assert.equal(await japaneseLearningGloss(db, {target: "なるほど", reading: "なるほど"}), "I see");
    assert.equal(await japaneseLearningGloss(db, {target: "すごい", reading: "すごく", pos: "形容詞-自立"}), "really");
    assert.equal(await japaneseLearningGloss(db, {target: "すごい", reading: "すごい", pos: "形容詞-自立"}), "amazing");
    assert.equal(await japaneseLearningGloss(db, {target: "成る", reading: "なる"}), "to become");
    // No word is spelled 成: fall back to spellings starting with it, matched by reading.
    assert.equal(await japaneseLearningGloss(db, {target: "成", reading: "なる"}), "to become");
    assert.equal(await japaneseLearningGloss(db, {target: "数", reading: "かず"}), "number");
    assert.equal(await japaneseLearningGloss(db, {target: "尤も", reading: "もっとも"}), "but then");
    assert.equal(await japaneseLearningGloss(db, {target: "こうしょう", reading: "こうしょう"}), "negotiations");
    // A kana word missing from JMdict gets no gloss (and no spelling scan).
    assert.equal(await japaneseLearningGloss(db, {target: "ナルトス", reading: "なるとす"}), "");
    assert.equal(await japaneseLearningGloss(db, {target: "", reading: ""}), "");
    assert.equal(await japaneseLearningGloss(db, {target: "*", reading: ""}), "");
  } finally {
    await db.close();
  }
});

test("a Japanese hint follows the use a word has in its line", async () => {
  const verb = (id: string, kanji: string, kana: string, ...glosses: string[]) => ({
    id, kanji: [{common: true, text: kanji, tags: []}], kana: [{common: true, text: kana, tags: [], appliesToKanji: ["*"]}],
    sense: glosses.map((text) => ({partOfSpeech: ["v5r", "v1"], appliesToKanji: ["*"], appliesToKana: ["*"], related: [], antonym: [], field: [], dialect: [], misc: [], info: [],
      languageSource: [], gloss: [{lang: "eng", text, type: null}]}))
  });
  const db = await memoryDictionary(jmdictImport, {version: "test", dictDate: "2026-01-01", dictRevisions: [], tags: {}, words: [
    verb("1", "得る", "える", "to get", "to be able to ..., can ..."), verb("2", "富む", "とむ", "to be rich in"), verb("3", "財布", "さいふ", "purse")
  ]} as never);
  const use = japaneseUseIndex({surface: "得る", pos: "動詞-非自立", previous: "あり", next: "", lead: "あり"});
  assert.equal(await japaneseLearningGloss(db, {target: "得る", reading: "える", pos: "動詞-非自立", use}), "can");
  assert.equal(await japaneseLearningGloss(db, {target: "得る", reading: "えない", pos: "動詞-非自立", use}), "can't");
  assert.equal(await japaneseLearningGloss(db, {target: "得る", reading: "える", pos: "動詞-自立"}), "to get");
  // トム is a name and no 富む. サイフ is 財布.
  assert.equal(await japaneseLearningGloss(db, {target: "トム", reading: "とむ", pos: "名詞-固有名詞-人名-名"}), "");
  assert.equal(await japaneseLearningGloss(db, {target: "サイフ", reading: "さいふ", pos: "名詞-一般"}), "purse");
});

test("Chinese and Vietnamese glosses keep their short-meaning rules", () => {
  const entry = {content: "學生，学生", simplified: "学生", meaning: ["student (school); pupil", "schoolchild [formal]"]};
  assert.equal(pickChineseGloss([entry], "學生"), "student");
  assert.equal(pickChineseGloss([entry], "学生"), "student");
  assert.equal(pickChineseGloss([entry], "大學"), "");
  // này is "this" before it is "hey", and nhau "each other" before "placenta".
  assert.equal(pickVietnameseGloss("to eat (food); to consume, dine"), "to eat");
  assert.equal(pickVietnameseGloss("(final particle, stresses); muscle; machine, engine"), "muscle");
  assert.equal(pickVietnameseGloss("a very long meaning that will not fit, another overly long meaning"), "");
});

test("glossAll keeps request order and omits failed lookups without logging private words or causes", async () => {
  const errors: unknown[][] = [];
  const report = console.error;
  console.error = (...args) => errors.push(args);
  try {
    const glosses = await glossAll([{target: "a"}, {target: "private word"}, {target: "c"}], async ({target}) => {
      if (target === "private word") throw new Error("private meaning");
      return target.toUpperCase();
    });
    assert.deepEqual(glosses, ["A", "", "C"]);
    assert.deepEqual(errors, []);
  } finally {
    console.error = report;
  }
  assert.deepEqual(await glossAll(undefined as never, async () => "x"), []);
});

// ---- Bug fixes: POS-blind Japanese glosses, and Chinese meanings over 10 characters dropped ----------

const sense = (pos: string[], glosses: string[], info: string[] = []) => ({
  partOfSpeech: pos, appliesToKanji: ["*"], appliesToKana: ["*"], related: [], antonym: [], field: [], dialect: [],
  misc: [], info, languageSource: [], gloss: glosses.map((text) => ({lang: "eng", text, type: null}))
});

test("japaneseLearningGloss picks the entry and sense that fit the token's part of speech", async () => {
  const file = path.join(directory, "jmdict-pos.json");
  await fs.writeFile(file, JSON.stringify({
    version: "1", dictDate: "2026-01-01", dictRevisions: [], tags,
    words: [
      // JMdict's さん entries: the common noun 酸 sorts before the suffix, which used to win.
      {id: "1304260", kanji: [{common: true, text: "酸", tags: []}], kana: [{common: true, text: "さん", tags: [], appliesToKanji: ["*"]}], sense: [sense(["n"], ["acid"])]},
      {id: "1005340", kanji: [], kana: [{common: true, text: "さん", tags: [], appliesToKanji: ["*"]}], sense: [sense(["suf"], ["Mr.", "Mrs.", "Miss"])]},
      {id: "1008490", kanji: [], kana: [{common: true, text: "と", tags: [], appliesToKanji: ["*"]}], sense: [
        sense(["prt", "conj"], ["if", "when"]), sense(["prt", "conj"], ["and"]), sense(["prt"], ["with"]),
        sense(["prt"], ["used for quoting (thoughts, speech, etc.)"])
      ]}
    ]
  }), "utf8");
  const {db} = await setupJmdict(path.join(directory, "jmdict-pos-db"), file);
  try {
    // Without a part of speech the old order stands (what a 7.x renderer still asks).
    assert.equal(await japaneseLearningGloss(db, {target: "さん", reading: "さん"}), "acid");
    assert.equal(await japaneseLearningGloss(db, {target: "さん", reading: "さん", pos: "名詞-接尾-人名"}), "Mr.");
    assert.equal(await japaneseLearningGloss(db, {target: "と", reading: "と", pos: "助詞-格助詞-一般"}), "with");
    assert.equal(await japaneseLearningGloss(db, {target: "と", reading: "と", pos: "助詞-並立助詞"}), "and");
    assert.equal(await japaneseLearningGloss(db, {target: "と", reading: "と", pos: "助詞-接続助詞"}), "if");
    assert.equal(await japaneseLearningGloss(db, {target: "と", reading: "と", pos: "助詞-格助詞-引用"}), "used for quoting");
  } finally {
    await db.close();
  }
});

test("pickChineseGloss keeps meanings longer than 10 characters and reads CantoDict's nested senses", () => {
  // CC-CEDICT entries as the Mandarin pack stores them.
  assert.equal(pickChineseGloss([{id: "61934", content: "沒想到", simplified: "没想到", pinyin: ["mei2 xiang3 dao4"], meaning: ["didn't expect"]}], "没想到"), "didn't expect");
  assert.equal(pickChineseGloss([{id: "71381", content: "玉皇大帝", simplified: "玉皇大帝", pinyin: ["Yu4 huang2 Da4 di4"], meaning: ["Jade Emperor"]}], "玉皇大帝"), "Jade Emperor");
  assert.equal(pickChineseGloss([{id: "122276", content: "龍王", simplified: "龙王", pinyin: ["Long2 wang2"], meaning: ["Dragon King (mythology)"]}], "龙王"), "Dragon King");
  // 后 is a surname, empress, and the simplified form of 後: the common word wins.
  const hou = [
    {id: "19995", content: "后", simplified: "后", pinyin: ["Hou4"], meaning: ["surname Hou"]},
    {id: "19996", content: "后", simplified: "后", pinyin: ["hou4"], meaning: ["empress", "queen", "(archaic) monarch", "ruler"]},
    {id: "39216", content: "後", simplified: "后", pinyin: ["hou4"], meaning: ["back", "behind", "rear", "afterwards", "after", "later", "post-"]}
  ];
  assert.equal(pickChineseGloss(hou, "后"), "back");
  assert.equal(pickChineseGloss(hou, "後"), "back");
  // CantoDict's word list: each inner list is a sense cut at its commas.
  const yumCha = {id: "15178", content: "飲茶", simplified: "", pinyin: null, jyutping: "jam2 caa4",
    meaning: [["to drink tea"], ["to go yumcha", " to have dim sum at a teahouse, usually referring to a meal at the time of breakfast or lunch only"]]};
  assert.equal(pickChineseGloss([yumCha], "飲茶", {cantonese: true}), "to drink tea");
  const zo = {id: "2372", content: "咗", simplified: "", pinyin: null, jyutping: "zo2",
    meaning: [["used after a verb as a perfective aspect marker for completed actions or past events"]]};
  const hint = pickChineseGloss([zo], "咗", {cantonese: true});
  assert.ok(hint.startsWith("used after a verb") && hint.endsWith("…") && hint.length <= 25, hint);
});
