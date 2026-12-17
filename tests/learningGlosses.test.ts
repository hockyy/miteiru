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
import {memoryDictionary} from "./helpers/memoryDictionary";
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
  for (const [basicForm, pos] of [["まじで", "その他"], ["レイド", "その他"], ["ゲーム", "名詞-一般"],
    ["すごい", "形容詞-自立"], ["やる", "動詞-自立"], ["えっと", "感動詞"]]) {
    assert.equal(lookup({basicForm, pos})?.target, basicForm);
  }
  for (const [basicForm, pos] of [["から", "助詞-格助詞"], ["です", "助動詞"], ["たち", "名詞-接尾-一般"],
    ["いる", "動詞-非自立"], ["*", "名詞-一般"], ["ね", undefined]]) {
    assert.equal(lookup({basicForm, pos}), null);
  }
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
      word("8", [], ["する"], "to do", "vs-i")
    ]
  });
  for (const [target, reading, hint] of [
    ["勝つ", "かつ", "to win"], ["勝つ", "かてる", "can win"], ["勝つ", "かてない", "can't win"],
    ["読む", "よめた", "could read"], ["読む", "よまなかった", "didn't read"],
    ["読む", "よめなかった", "couldn't read"], ["読む", "よめませんでした", "couldn't read"],
    ["できる", "できない", "can't do"], ["わかる", "わからない", "don't get it"],
    ["知る", "しらない", "don't know"], ["食べる", "たべたくない", "don't want to eat"],
    ["食べる", "たべたい", "want to eat"], ["勝つ", "かちたかった", "wanted to win"],
    ["する", "したい", "want to do"], ["する", "してみたい", "want to try it"],
    ["する", "してません", "haven't done"], ["食べる", "たべられない", "eat (negative)"],
    ["知る", "しらん", "don't know"], ["わかる", "わかんない", "don't get it"],
    ["わかる", "わかんなかった", "didn't get it"], ["できる", "できなくて", "can't do"],
    ["切れる", "きれない", "don't snap"], ["読む", "よまなきゃ", "to read"]
  ]) {
    assert.equal(await japaneseLearningGloss(db, {target, reading, pos: "動詞-自立"}), hint, reading);
  }
  assert.equal(await japaneseLearningGloss(db, {target: "勝つ", reading: "かてない"}), "to win");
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
    ["俾", "段", "片", "蚊"].map((content, i) => ({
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
  }
  assert.equal(await hint(1, "呢", "段", "片"), "counter");
  assert.equal(await hint(2, "呢", "段", "片"), "video");
  assert.equal(await hint(2, "呢", "套", "片"), "film");
  assert.equal(await hint(2, "10", " ", "蚊"), "dollar");
  assert.equal(await hint(1, "隻", "蚊"), "insect");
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

test("Chinese and Vietnamese glosses keep their short-meaning rules", () => {
  const entry = {content: "學生，学生", simplified: "学生", meaning: ["student (school); pupil", "schoolchild [formal]"]};
  assert.equal(pickChineseGloss([entry], "學生"), "student");
  assert.equal(pickChineseGloss([entry], "学生"), "student");
  assert.equal(pickChineseGloss([entry], "大學"), "");
  assert.equal(pickVietnameseGloss("to eat (food); to consume, dine"), "dine");
  assert.equal(pickVietnameseGloss("a very long meaning that will not fit, another overly long meaning"), "");
});

test("glossAll keeps request order and turns a failed lookup into an empty gloss", async () => {
  const glosses = await glossAll([{target: "a"}, {target: "boom"}, {target: "c"}], async ({target}) => {
    if (target === "boom") throw new Error("lookup failed");
    return target.toUpperCase();
  });
  assert.deepEqual(glosses, ["A", "", "C"]);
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
