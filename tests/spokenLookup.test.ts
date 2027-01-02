import "./helpers/loadSpoken";
import assert from "node:assert/strict";
import {test} from "node:test";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {chineseImport} from "../main/dictionary/chineseDictionaryDb";
import {jmdictImport} from "../main/dictionary/jmdictDb";
import {mandarinPhrases} from "../main/dictionary/learnerPhrases";
import {cantoneseSpoken, japaneseSpoken, mandarinSpoken} from "../main/dictionary/spoken";
import {
  CHINESE_HINT_LENGTH, chineseHint, chineseLearningGloss, exactChineseEntries, exactChineseViews, exactJapaneseMatches,
  japaneseLearningGloss, queryChineseDictionary, searchJapanese
} from "../main/handler/languages/learningGlosses";
import {hasExactJapaneseDefault} from "../main/helpers/japaneseDictionaryPriority";
import {joinCantoneseSpoken} from "../main/helpers/spokenTokens";
import {lineUsage, matchesCantoneseUsage} from "../main/language/cantoneseUsage";
import {createLanguageTools} from "../main/mcp/languageTools";
import {getSubtitleLanguageSupport} from "../renderer/components/Subtitle/subtitleLanguageSupport";
import {MeaningContent} from "../renderer/components/Meaning/MeaningBox/components/entries/MeaningContent";
import {ChineseEntry} from "../renderer/components/Meaning/MeaningBox/components/entries/ChineseEntry";
import {memoryDictionary} from "./helpers/memoryDictionary";

const empty = () => memoryDictionary(chineseImport, {version: "test", words: [], characters: []});

test("Japanese spoken spellings give full popup definitions and short subtitle hints", async () => {
  const db = await empty();
  for (const {surface, meaning, reading, example, hint} of japaneseSpoken.values()) {
    const matches = await searchJapanese(db, surface, 5);
    assert.equal(matches.length, 1, surface);
    assert.equal(matches[0].kana[0].text, reading);
    assert.equal(matches[0].sense[0].gloss[0].text, meaning);
    assert.deepEqual(matches[0].sense[0].info, [example]);
    assert.ok(await hasExactJapaneseDefault(db, surface), surface);
    const gloss = await japaneseLearningGloss(db, {target: surface, reading, pos: "名詞-一般"});
    assert.ok(gloss, surface);
    if (hint) assert.equal(gloss, hint, surface);
  }
  assert.deepEqual(await exactJapaneseMatches(db, "からりぷ"), []);
  assert.deepEqual(await searchJapanese(db, "空リ", 5), []);
});

test("Cantonese exact lookup, popup and short subtitle hints are isolated from Mandarin", async () => {
  const db = await empty();
  for (const {surface, meaning, reading, otherReadings, example, hint} of cantoneseSpoken.values()) {
    const matches = await queryChineseDictionary(db, surface, 5, "yue");
    assert.equal(matches.length, 1, surface);
    assert.equal(matches[0].comments, example);
    const [view] = await exactChineseViews(db, surface, "yue");
    assert.deepEqual(view.jyutping, [reading, ...otherReadings ?? []]);
    assert.deepEqual(view.senses, [meaning]);
    assert.deepEqual(view.notes, [example]);
    assert.equal(await chineseLearningGloss(db, {target: surface}, "yue"), hint ?? chineseHint(view), surface);
    if (hint) assert.ok(hint.length <= CHINESE_HINT_LENGTH, surface);
    const phrase = mandarinPhrases.get(surface);
    const mandarin = mandarinSpoken.get(surface) ?? (phrase?.definition ? phrase : undefined);
    const ids = mandarin ? ["miteiru:zh:" + surface] : [];
    assert.deepEqual((await queryChineseDictionary(db, surface, 5)).map(e => e.id), ids);
    assert.deepEqual((await exactChineseEntries(db, surface)).map(e => e.id), ids);
    assert.equal(await chineseLearningGloss(db, {target: surface}, "zh-CN"), mandarin?.hint ?? "");
  }
  assert.deepEqual(await queryChineseDictionary(db, "世", 5, "yue"), []);
  // 接電話 is a Cantonese dictionary word and independently a Mandarin phrase.
  const [zh] = await exactChineseViews(db, "接電話", "zh-CN");
  const [yue] = await exactChineseViews(db, "接電話", "yue");
  assert.deepEqual(zh.pinyin, ["jie1 dian4 hua4"]);
  assert.deepEqual(yue.jyutping, ["zip3 din6 waa2"]);
  assert.deepEqual(zh.jyutping, []);
  assert.deepEqual(yue.pinyin, []);
});

test("Mandarin spoken forms share one definition and preserve language-specific readings", async () => {
  const db = await empty();
  assert.ok(mandarinSpoken.has("取件码") && mandarinSpoken.has("取件碼"));
  for (const [form, row] of mandarinSpoken) {
    const [result] = await queryChineseDictionary(db, form, 5, "zh-CN");
    assert.equal(result.id, "miteiru:zh:" + form);
    assert.equal(result.content, row.traditional ?? row.surface);
    assert.equal(result.simplified, row.surface);
    assert.deepEqual(result.pinyin, [row.reading]);
    assert.deepEqual(result.meaning, [row.meaning]);
    assert.equal(result.comments, form === row.traditional ? row.traditionalExample ?? row.example : row.example);
    assert.ok(result.comments.includes(form));
    assert.equal(await chineseLearningGloss(db, {target: form}, "zh-CN"), row.hint);
    assert.ok(!(await exactChineseEntries(db, form, "yue")).some(entry => entry.id === result.id));
  }
});

test("Mandarin date questions add an everyday sense without hiding the original reading or duplicating a later update", async () => {
  const dbFor = (meaning: string[], pinyin = ["ji3 hao4"]) => memoryDictionary(chineseImport, {
    version: "test", characters: [], words: [{id: "42", content: "幾號", simplified: "几号", meaning, pinyin}]
  });
  const db = await dbFor(["(slang) heroin"]);
  for (const word of ["几号", "幾號"]) {
    const results = await queryChineseDictionary(db, word, 5, "zh-CN");
    assert.deepEqual(results.map(row => row.id), ["miteiru:zh:" + word, "42"]);
    assert.match(results[0].meaning[0], /day of the month/);
    assert.equal(await chineseLearningGloss(db, {target: word}, "zh-CN"), "what date?");
    const updated = await dbFor(["(slang) heroin", "what day of the month?"]);
    for (const other of [updated, await dbFor(["unrelated"], []), await dbFor(["unrelated"], ["ji1 hao4"])]) {
      assert.deepEqual((await exactChineseEntries(other, word, "zh-CN")).map(row => row.id), ["42"]);
    }
  }
});

test("Cantonese typed with a character of the same sound is found under its usual spelling", async () => {
  const db = await memoryDictionary(chineseImport, {version: "test", characters: [], words: [
    {id: "17571", content: "傾偈", simplified: "傾偈", jyutping: ["king1 gai2"], meaning: ["to chat"]},
    {id: "2322", content: "唔係", simplified: "唔係", jyutping: ["m4 hai6"], meaning: ["to be not"]},
    {id: "9", content: "左手", simplified: "左手", jyutping: ["zo2 sau2"], meaning: ["left hand"]}
  ]});
  for (const [typed, id] of [["傾計", "17571"], ["唔系", "2322"]]) {
    assert.deepEqual((await exactChineseViews(db, typed, "yue")).map((view) => [view.id, view.traditional]), [[id, typed]]);
  }
  assert.deepEqual((await exactChineseViews(db, "左手", "yue")).map((view) => view.id), ["9"]);
  // In Mandarin 系 is a department, and nothing is respelled.
  assert.deepEqual(await exactChineseViews(db, "唔系", "zh-CN"), []);
});

test("Mandarin spoken senses rank above a longer literary entry and defer to an upstream colloquial sense", async () => {
  const base = {id: "9", content: "慫", simplified: "怂", pinyin: ["song3"],
    meaning: ["used in 慫恿", "(literary) terrified"]};
  const open = (...words: typeof base[]) => memoryDictionary(chineseImport, {version: "test", characters: [], words});
  for (const word of ["怂", "慫"]) {
    const db = await open(base, {...base, id: "10", pinyin: ["song2"], meaning: ["variant spelling"]});
    const results = await queryChineseDictionary(db, word, 5);
    assert.deepEqual(results.map(row => row.id), ["miteiru:zh:" + word, "9", "10"]);
    assert.equal(await chineseLearningGloss(db, {target: word}, "zh-CN"), "chicken");
    const updated = await open({...base, meaning: [...base.meaning, "to chicken out (slang)"]});
    assert.deepEqual((await exactChineseEntries(updated, word)).map(row => row.id), ["9"]);
  }
});

test("Traditional Mandarin variants retain the clicked form and fall back only when the exact spelling is absent", async () => {
  const base = {id: "10", content: "挨打", simplified: "挨打", pinyin: ["ai2 da3"], meaning: ["take a beating"]};
  const entry = {...base, id: "20", content: "捱打", meaning: ["native spelling"]};
  const open = (...words: typeof base[]) => memoryDictionary(chineseImport, {version: "test", characters: [], words});
  const db = await open(base);
  const [word] = await exactChineseEntries(db, "捱打");
  assert.deepEqual(word, {...base, content: "捱打"});
  assert.equal((await queryChineseDictionary(db, "捱打", 5))[0].id, "10");
  assert.deepEqual(await exactChineseEntries(db, "挨打"), [base]);
  assert.deepEqual(await exactChineseEntries(db, "捱打", "yue"), []);
  assert.deepEqual(await exactChineseEntries(await open(base, entry), "捱打"), [entry]);
});

test("a split expression or verb ending is searchable without taking over upstream entries", async () => {
  const db = await empty();
  const [suffix] = await exactJapaneseMatches(db, "てから");
  assert.equal(suffix.id, "miteiru:ja:てから");
  assert.match(suffix.sense[0].gloss[0].text, /after doing/i);
  assert.equal(await japaneseLearningGloss(db, {target: "てから", reading: "てから"}), "after doing");
  const [question] = await exactChineseEntries(db, "會唔會", "yue");
  assert.equal(question.id, "miteiru:yue:會唔會");
  assert.deepEqual(await exactChineseEntries(db, "會唔會", "zh-CN"), []);
  const hk = await memoryDictionary(chineseImport, {version: "test", characters: [], words: [{...question, id: "42"}]});
  assert.deepEqual((await exactChineseEntries(hk, "會唔會", "yue")).map(row => row.id), ["42"]);
});

test("manual Japanese searches can use tournament spellings, while an exact dictionary entry wins", async () => {
  const db = await empty();
  const [set] = await exactJapaneseMatches(db, "３先");
  assert.equal(set.id, "miteiru:ja:3先");
  assert.equal((await searchJapanese(db, "三タテ"))[0].id, "miteiru:ja:3タテ");
  assert.equal(await japaneseLearningGloss(db, {target: "３先"}), "first to three");
  assert.deepEqual(await exactJapaneseMatches(db, "三先"), []);
  const original = {...set, id: "1", kanji: [{...set.kanji[0], text: "ベスト８"}],
    kana: [{...set.kana[0], text: "ベストエイト"}]};
  const direct = {...original, id: "2", kanji: [{...set.kanji[0], text: "ベスト8"}]};
  for (const words of [[original], [original, direct]]) {
    const jm = await memoryDictionary(jmdictImport, {
      version: "test", dictDate: "2026-01-01", dictRevisions: [], tags: {}, words
    });
    const expected = words.at(-1)!.id;
    assert.equal((await exactJapaneseMatches(jm, "ベスト8"))[0].id, expected);
    assert.equal((await searchJapanese(jm, "ベスト8"))[0].id, expected);
    if (words.length === 1) assert.equal(await japaneseLearningGloss(jm, {target: "ベスト8"}), "last eight");
  }
});

test("an upstream dictionary adding a matching spelling takes precedence", async () => {
  const [word] = await exactJapaneseMatches(await empty(), "空リプ");
  const jm = await memoryDictionary(jmdictImport, {
    version: "test", dictDate: "2026-01-01", dictRevisions: [], tags: {}, words: [{...word, id: "1"}]
  });
  const hk = await memoryDictionary(chineseImport, {
    version: "test", words: [{id: "2", content: "世一", meaning: ["world's best"]}], characters: []
  });
  assert.deepEqual((await searchJapanese(jm, "空リプ")).map((entry) => entry.id), ["1"]);
  assert.deepEqual((await exactJapaneseMatches(jm, "空リプ")).map((entry) => entry.id), ["1"]);
  assert.deepEqual((await queryChineseDictionary(hk, "世一", 5, "yue")).map((entry) => entry.id), ["2"]);
  assert.equal(await chineseLearningGloss(hk, {target: "世一"}, "yue"), "world's best");
});

test("Cantonese senses follow the line without using entry numbers or confusing repeated forms", () => {
  for (const [term, text, match, other] of [
    ["記", "記 低 個 名", "to record", "affix to show affinity"],
    ["記", "我 記 唔 住", "to remember", "affix to show affinity"],
    ["氹", "氹 返 佢", "to cheer up", "pool"], ["氹", "跳 落 個 氹", "pool", "to coax"],
    ["呵", "呵 返 你", "to comfort somebody", "the sound of laughter"],
    ["漏", "聽 漏 咗", "to leave out", "to leak"],
    ["假", "請 兩 日 假", "holiday", "false"], ["假", "係 假 嘅", "false", "holiday"],
    ["蝦", "半 斤 蝦", "shrimp", "to bully"], ["蝦", "畀人 蝦", "to bully", "shrimp"],
    ["碼", "你 著 幾多 碼", "size of clothing, shoes, etc.", "code"],
    ["收到", "未 收到 信", "to have received (sth.)", "understood"],
    ["幾", "都 幾 得意", "quite", "how many"]
  ]) {
    const usage = lineUsage(text.split(" ").map(origin => ({origin})), term);
    assert.ok(matchesCantoneseUsage(term, usage, [match]), text);
    assert.ok(!matchesCantoneseUsage(term, usage, [other]), text);
  }
  assert.equal(lineUsage("有 假 放 ， 真 定 假 嘅".split(" ").map(origin => ({origin})), "假"), undefined);
});

test("Quick input is a second Cantonese sense of 速成 until the base dictionary includes it", async () => {
  const course = {id: "1", content: "速成", jyutping: ["cuk1", "sing4"], meaning: ["a crash course"]};
  const quick = {...course, id: "2", meaning: ["Quick input method for Chinese"]};
  const dictionary = (words) => memoryDictionary(chineseImport, {version: "test", words, characters: []});
  const db = await dictionary([course]);
  const views = await exactChineseViews(db, "速成", "yue");
  assert.deepEqual(views.map(e => e.id), ["1", "miteiru:yue:速成"]);
  for (const [text, id, hint] of [["用 速成 打字", 1, "Quick input"], ["速成 班", 0, "accelerated"]] as const) {
    const usage = lineUsage(text.split(" ").map(origin => ({origin})), "速成");
    assert.ok(matchesCantoneseUsage("速成", usage, views[id].senses));
    assert.ok(!matchesCantoneseUsage("速成", usage, views[1 - id].senses));
    assert.equal(await chineseLearningGloss(db, {target: "速成", usage}, "yue"), hint);
  }
  assert.deepEqual((await exactChineseViews(await dictionary([course, quick]), "速成", "yue")).map(e => e.id), ["1", "2"]);
});

test("a missing Cantonese pronunciation coexists with the original and yields to a later upstream reading", async () => {
  const middle = {id: "1", content: "中", jyutping: "zung1", meaning: [["centre", " middle"]]};
  const dictionary = (words) => memoryDictionary(chineseImport, {version: "test", words, characters: []});
  const db = await dictionary([middle]);
  assert.deepEqual((await exactChineseViews(db, "中", "yue")).map(e => e.jyutping), [["zung1"], ["zung3"]]);
  assert.equal((await queryChineseDictionary(db, "中", 10, "yue"))[0].id, middle.id);
  assert.equal(await chineseLearningGloss(db, {target: "中"}, "yue"), "centre");
  const tokens = (...s: string[]) => joinCantoneseSpoken(s.map(origin => ({origin, jyutping: "zung1", separation: []})));
  for (const phrase of [["估", "中"], ["估", "唔", "中"], ["講", "中", "咗"], ["中", "咗", "招"]]) {
    const line = tokens(...phrase);
    const i = phrase.indexOf("中");
    assert.deepEqual(line.map(t => t.origin), phrase);
    assert.deepEqual(line[i].separation, [{main: "中", jyutping: "zung3"}]);
    const usage = lineUsage(line, "中");
    assert.equal(await chineseLearningGloss(db, {target: "中", usage}, "yue"), i ? "right" : "hit");
    assert.ok(matchesCantoneseUsage("中", usage, [cantoneseSpoken.get("中")!.meaning]));
  }
  assert.equal(tokens("講", "中", "文")[1].jyutping, "zung1");
  assert.equal(tokens("估", "中", "國")[1].jyutping, "zung1");
  assert.equal(lineUsage(tokens("估", "中", "，", "射", "唔", "中"), "中"), undefined);
  const personal = {origin: "中", jyutping: "personal", separation: [], userDictionaryId: "mine"};
  assert.equal(joinCantoneseSpoken([...tokens("估"), personal])[1].jyutping, "personal");
  for (const jyutping of ["zung3", ["zung3"], "zung1*3", undefined]) {
    const updated = await dictionary([middle, {id: "2", content: "中", jyutping, meaning: [["hit a target"]]}]);
    assert.deepEqual((await exactChineseEntries(updated, "中", "yue")).map(e => e.id), ["1", "2"]);
  }
});

test("Cantonese can add a missing sense of the same reading without replacing the dictionary", async () => {
  const pair = {id: "1", content: "對", jyutping: "deoi3", meaning: [["pair"]]};
  const correct = {...pair, id: "2", meaning: [["correct", "right"]]};
  const dictionary = (...words: typeof pair[]) => memoryDictionary(chineseImport,
    {version: "test", words, characters: []});
  const db = await dictionary(pair, correct);
  const entries = await exactChineseViews(db, "對", "yue");
  assert.deepEqual(entries.map(e => e.id), ["1", "2", "miteiru:yue:對"]);
  assert.equal((await queryChineseDictionary(db, "對", 5, "yue")).length, 3);
  assert.equal((await queryChineseDictionary(db, "對", 5, "zh-CN")).length, 2);
  for (const [words, expected] of [
    ["對 我哋 好好", "toward"], ["對 今次 個 成績 滿 唔 滿意", "toward"],
    ["對 邊 樣 嘢 最 有 興趣", "toward"], ["對 花生 敏感", "to"],
    ["一 對 鞋", "pair"], ["三 對 三", "vs."], ["對 吓 答案", "check"],
    ["答案 係 對 嘅 ， 我 對象 好 有 興趣", "right"]
  ]) {
    const usage = lineUsage(words.split(" ").map(origin => ({origin})), "對");
    assert.equal(await chineseLearningGloss(db, {target: "對", usage}, "yue"), expected, words);
  }
  for (const meaning of [[["towards people"]], [["With respect", "to something"]], [["regarding, concerning"]]]) {
    const newer = await dictionary(pair, correct, {...pair, id: "3", meaning});
    assert.deepEqual((await exactChineseEntries(newer, "對", "yue")).map(e => e.id), ["1", "2", "3"]);
  }
  const unknown = await dictionary({...pair, jyutping: ""});
  assert.equal((await exactChineseEntries(unknown, "對", "yue")).length, 1);
});

test("Cantonese defaults favor daily meanings and keep the other definitions available", async () => {
  const db = await memoryDictionary(chineseImport, {version: "test", characters: [], words: [
    {id: "1", content: "飲湯", meaning: [["to see one's mistress", " to cheat"]]},
    {id: "2", content: "飲湯", meaning: ["[v] to drink soup"]},
    {id: "3", content: "覆", meaning: [["to cover"], ["to overturn"]]},
    {id: "4", content: "覆", meaning: [["to reply"]]},
    {id: "5", content: "約", meaning: [["short form of contract"], ["a village"]]},
    {id: "6", content: "約", meaning: [["to make appointment", " to arrange"]]},
  ]});
  for (const [word, first, second, gloss] of [["飲湯", "2", "1", "have soup"], ["覆", "4", "3", "reply"], ["約", "6", "5", "arrange"]]) {
    assert.deepEqual((await queryChineseDictionary(db, word, 10, "yue")).map(entry => entry.id), [first, second]);
    assert.equal(await chineseLearningGloss(db, {target: word}, "yue"), gloss);
  }
});

test("Cantonese reactions, final particles and modifiers use only the immediate context", async () => {
  const db = await memoryDictionary(chineseImport, {version: "test", characters: [],
    words: ["嘅", "啦", "呢", "甲", "爆", "拾", "喎", "要", "好", "信", "飛", "架", "車", "泊", "班", "打", "份", "機",
      "點知", "個鐘", "位", "到", "做到", "約", "局", "着", "房", "相", "切", "話", "畀", "俾", "嚟", "並", "得", "冇",
      "掂", "數", "定", "住", "放", "放飛機", "飛機", "極", "都", "叫"]
      .map((content, i) => ({id: String(i), content, meaning: ["other"]}))});
  const support = getSubtitleLanguageSupport("yue");
  const check = async (parts: string[], i: number, expected: string, reading?: string) => {
    const tokens = joinCantoneseSpoken(parts.map(origin => ({origin, jyutping: "aa3", separation: []})));
    const request = support.lookup(tokens[i], tokens, i)!;
    assert.equal(await chineseLearningGloss(db, request, "yue"), expected, parts.join(""));
    if (reading) assert.equal(tokens[i].jyutping, reading);
  };
  await check(["啊", "？"], 0, "huh?", "aa2");
  await check(["啊", "！", "係"], 0, "ah!", "aa1");
  await check(["係", "啊", "？"], 1, "softens", "aa3");
  await check(["我", "呢", "，"], 1, "as for…");
  await check(["你", "呢", "？"], 1, "and…?");
  await check(["我", "嘅", "嘢"], 1, "’s");
  await check(["講", "嘅", "嘢"], 1, "that");
  await check(["一齊", "走", "啦"], 2, "let’s");
  await check(["快", "啲", "啦"], 2, "urging");
  await check(["爆", "甲"], 0, "break");
  await check(["爆", "甲"], 1, "armour");
  await check(["甲", "乙"], 0, "other");
  await check(["貳", "拾"], 1, "ten");
  await check(["拾", "起"], 0, "other");
  await check(["唔", "係", "喎"], 2, "though");
  await check(["要", "點", "做"], 0, "should");
  await check(["兩", "張", "飛"], 2, "ticket");
  await check(["飛", "去", "東京"], 0, "fly");
  await check(["封", "信"], 1, "letter");
  await check(["我", "信", "你"], 1, "believe");
  await check(["架", "車"], 0, "counter", "gaa3");
  await check(["架", "車", "泊", "邊"], 2, "park", "paak3");
  await check(["我", "車", "你", "返屋企"], 1, "drive");
  await check(["班", "車"], 0, "service");
  await check(["份", "工"], 0, "counter", "fan6");
  await check(["部", "機"], 1, "device");
  await check(["打", "緊", "波"], 0, "play");
  await check(["你", "點知", "㗎"], 1, "how know?");
  await check(["點知", "佢", "冇", "嚟"], 0, "but then");
  await check(["幾", "個鐘"], 1, "hours");
  await check(["一", "個鐘"], 1, "hour");
  await check(["兩", "位"], 1, "counter", "wai2");
  await check(["個", "位"], 1, "spot", "wai2");
  await check(["個", "火", "着"], 2, "light", "zoek6");
  await check(["瞓", "唔", "着"], 2, "asleep", "zoek6");
  await check(["着", "衫"], 0, "wear", "zoek3");
  await check(["約", "三", "個鐘"], 0, "about");
  await check(["下", "局"], 1, "round", "guk6");
  await check(["影", "張", "相"], 2, "photo", "soeng2");
  await check(["等", "到", "夜晚"], 1, "until", "dou3");
  await check(["帶", "唔", "到"], 2, "manage", "dou2");
  await check(["唔好", "掂", "我"], 1, "touch", "dim3");
  await check(["掂", "喇"], 0, "sorted", "dim6");
  await check(["條", "數"], 1, "amount", "sou3");
  await check(["數", "吓", "人頭"], 0, "count", "sou2");
  await check(["買", "定", "飛"], 1, "ahead");
  await check(["企", "定", "啲"], 1, "still");
  await check(["唔好", "走", "住"], 2, "yet");
  await check(["唔好", "望", "住", "部", "電話"], 2, "keep");
  await check(["會", "話", "你", "知"], 1, "tell", "waa6");
  await check(["等", "唔", "切"], 2, "in time");
  await check(["行", "到", "成", "身", "汗"], 1, "so…that", "dou3");
  await check(["做到", "幾", "點"], 0, "work until", "zou6 dou3");
  await check(["放", "咗", "我", "飛機"], 0, "stand…");
  await check(["放", "我", "飛機"], 2, "…up (no-show)");
  await check(["畀人", "放飛機"], 1, "stand someone up");
  await check(["放飛機"], 0, "stand someone up");
  await check(["放飛機", "仔"], 0, "other");
  await check(["搭", "飛機"], 1, "plane");
  await check(["叫", "人", "幫手"], 0, "ask to");
  await check(["試", "極", "都", "唔", "得"], 1, "so much");
  await check(["搵", "極", "都", "搵", "唔", "到"], 2, "still");
  assert.ok(matchesCantoneseUsage("放飛機", lineUsage([{origin: "又"}, {origin: "放飛機"}], "放飛機"), ["to fail to turn up for a date"]));
  await check(["做", "唔", "切"], 2, "in time");
  await check(["有啲", "人", "話", "係"], 2, "say", "waa6");
  await check(["話", "畀", "我", "聽"], 0, "tell", "waa6");
  await check(["話", "俾", "你", "知"], 1, "to");
  await check(["我", "係", "老師", "嚟", "㗎"], 3, "is");
  await check(["佢", "幾時", "嚟", "㗎"], 2, "come");
  await check(["佢", "打", "得", "好好"], 1, "play");
  await check(["佢", "打", "得", "好好"], 2, "links");
  await check(["我", "並", "冇", "食"], 1, "at all");
  await check(["我", "並", "冇", "食"], 2, "didn't");
  assert.equal(lineUsage(["你", "點知", "㗎", "？", "點知", "佢"].map(origin => ({origin})), "點知"), undefined);
  const words = [{origin: "你"}, {origin: "好"}, {origin: "可愛", part: "a"}];
  assert.equal(await chineseLearningGloss(db, support.lookup(words[1], words, 1)!, "yue"), "very");
});

test("the Japanese popup displays the example only for spoken entries", async () => {
  const [word] = await searchJapanese(await empty(), "空リプ");
  const render = (id: string) => renderToStaticMarkup(React.createElement(MeaningContent, {
    lang: "ja", tags: {}, meaningContent: {id, sense: word.sense, content: "空リプ", simplified: "", single: []}
  }));
  assert.ok(render(word.id).includes(word.sense[0].info[0]));
  assert.match(render(word.id), /Colloquial/);
  assert.ok(!render("101").includes(word.sense[0].info[0]));
});

test("a spoken verb keeps one inflecting base entry and its ordinary register", async () => {
  const db = await empty();
  const target = "呼び続ける";
  const [word] = await exactJapaneseMatches(db, target);
  assert.deepEqual(word.sense[0].partOfSpeech, ["v1", "vt"]);
  assert.deepEqual(await exactJapaneseMatches(db, "呼び続けてる"), []);
  const gloss = (reading: string) => japaneseLearningGloss(db, {target, reading, pos: "動詞-自立"});
  assert.equal(await gloss("よびつづけてる"), "to keep calling");
  assert.equal(await gloss("よびつづけない"), "don't keep calling");
  assert.equal(await gloss("よびつづけなかった"), "didn't keep calling");
  const output = renderToStaticMarkup(React.createElement(MeaningContent, {
    lang: "ja", tags: {v1: "Ichidan verb"}, meaningContent: {
      id: word.id, sense: word.sense, content: target, simplified: "", single: []
    }
  }));
  assert.match(output, /Ichidan verb/);
  assert.doesNotMatch(output, /Colloquial/);
  assert.ok(output.includes(word.sense[0].info[0]));
});

test("the Mandarin popup renders its spoken sentence once, with the correct language", () => {
  const output = renderToStaticMarkup(React.createElement(ChineseEntry, {meaningContent: {
    id: "miteiru:zh:取件码", single: [], sense: [], content: "取件碼", simplified: "取件码",
    meaning: ["pickup code"], comments: "取件码发到你手机上了。"
  }}));
  assert.match(output, /lang="zh-CN"/);
  assert.equal(output.match(/手机/g)?.length, 1);
  assert.ok(output.indexOf("pickup code") < output.indexOf("手机"));
});

test("the Cantonese popup renders the example once, separate from the reading", () => {
  const output = renderToStaticMarkup(React.createElement(ChineseEntry, {meaningContent: {
    id: "miteiru:yue:世一", single: [], sense: [], content: "世一", simplified: "", jyutping: "sai3 jat1",
    meaning: ["the best"], comments: "呢間舖嘅蛋撻真係世一！"
  }}));
  assert.ok(output.includes('lang="yue"'));
  assert.equal(output.match(/蛋撻/g)?.length, 1);
  assert.ok(output.indexOf("the best") < output.indexOf("蛋撻"));
});

test("MCP attributes spoken entries, readings and token glosses to Miteiru", async () => {
  const db = await empty();
  const tools = createLanguageTools({
    defaultLanguage: async () => "ja", ensureLanguage: async () => undefined,
    jmdict: () => db, jmdictTags: () => ({}), chineseDictionary: () => db, kanjidic: () => null,
    vietnameseDictionary: () => null, strokeSvg: async () => "", savedWords: async () => ({}),
    saveWordLevels: async () => ({previous: new Map(), updated: 0}), userWords: async () => [], pitchAccents: async () => null,
    hskWords: async () => null, japaneseLevels: async () => null,
    analyze: async (language, origin) => language === "ja"
      ? [{origin, basicForm: origin, hiragana: "いんぷれぞんび", pos: "名詞-一般"}]
      : [{origin, jyutping: "sai3 jat1", separation: [{main: "世", jyutping: "sai3"}, {main: "一", jyutping: "jat1"}]}]
  });
  for (const [language, word, reading] of [["ja", "インプレゾンビ", "いんぷれぞんび"], ["yue", "世一", "sai3 jat1"]]) {
    const {entries} = await tools.lookup_word({language, word, reading, limit: 5});
    assert.equal(entries.length, 1);
    assert.equal(entries[0].source, "Miteiru");
    const result = await tools.readings({language, word});
    assert.equal(result.source, "Miteiru");
    assert.equal(result.readings.length, 1);
    assert.deepEqual(result.readings[0].entry_ids, [entries[0].entry_id]);
    const analysis = await tools.analyze({language, text: word, detail: "full"}, "number");
    assert.ok("tokens" in analysis);
    const token = analysis.tokens[0] as {gloss: {source: string}; reading_check: string};
    assert.equal(token.gloss.source, "Miteiru");
    assert.equal(token.reading_check, "dictionary");
  }
  assert.equal((await tools.lookup_word({language: "zh-Hant", word: "世一", limit: 5})).total, 0);
});
