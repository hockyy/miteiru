import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {writeTable} from "../scripts/data/writeTable";
import {checkNoteEntries, checkPartHeadwords} from "../scripts/eval/studyNotes";
import {noteExampleFocus} from "../renderer/utils/noteExamples";
import {spokenSource} from "../scripts/data/spokenSource";
import {buildStudyPacks, noteEntries, STUDY_PACK_LIMIT} from "../scripts/data/buildStudyPacks";
import {get, tableHeader} from "../main/helpers/dataTable";
import {headlessSpokenPack} from "../main/headless/spokenPack";
import {joinJapaneseSpoken, joinMandarinSpoken} from "../main/helpers/spokenTokens";
import {withJapaneseSpoken} from "../main/dictionary/spoken";
import {
  isStudyNote, loadSpokenPack, readSpokenPack, spokenLemmas, spokenRevision, studyNoteView, type SpokenPack
} from "../main/dictionary/studyPacks";
import {LanguagesPanel} from "../renderer/components/Home/LanguagesPanel";
import {NoteUsageTip} from "../renderer/components/Meaning/NoteExampleSentence";
import type {LanguagePacksState} from "../renderer/hooks/useLanguagePacks";
import {getLocalizedUserNote, normalizeUserNoteEntry} from "../renderer/hooks/useUserNotes";
import {langpackNote} from "../renderer/platform/languagePacks";
import {installedMessage, packRevisionLabel, packSize, studyUpdateMessage, missingPacks, type LanguagePackStatus} from "../renderer/utils/languagePacks";

const note = {
  definition: "to eat",
  grammar: "朝ご飯を食べる — eat breakfast",
  usageNote: "Mark the food with を.",
  relatedTerms: ["飲む"],
  examples: [{sentence: "どこで食べる？", meaning: "Where should we eat?"}, {sentence: "もう食べたよ。", meaning: "I already ate."}]
};

test("Mandarin script variants preserve aligned examples and keep exact Traditional lessons separate", async () => {
  const traditional = {
    term: "國字框", relatedTerms: ["筆順"], grammar: "國字框裡面",
    sentences: ["國字框裡面寫個或，就是「國」。", "國字框裡是個木。"],
    meanings: ["Put 或 inside 囗 to write 國.", "There’s a 木 inside the frame."]
  };
  const raw = {
    term: "国字框", definition: "enclosing square", usageNote: "Close the bottom last.", grammar: "国字框里面",
    examples: [{sentence: "国字框里面写个玉，就是“国”。", meaning: "Put 玉 inside 囗 to write 国."},
      {sentence: "国字框里是个木。", meaning: "There’s a 木 inside the frame."}], relatedTerms: ["笔顺"], traditional
  };
  const rows = noteEntries(JSON.stringify(raw), "zh");
  const view = studyNoteView(raw, true);
  assert.equal(view.script, "Hant");
  assert.equal(view.grammar, "國字框裡面");
  assert.equal(view.usageNote, raw.usageNote);
  assert.equal(view.examples[0].meaning, traditional.meanings[0]);
  assert.equal(view.examples[0].sentence, traditional.sentences[0]);
  assert.equal(studyNoteView(raw, false).examples[0].meaning, "Put 玉 inside 囗 to write 国.");
  assert.equal(studyNoteView({...raw, traditional: {...traditional, meanings: undefined}}, true).examples[1].meaning,
    raw.examples[1].meaning);
  const found = async (word: string) => ["國字框", "筆順"].includes(word);
  const tokenize = async (text: string) => [...text].map(origin => ({origin}));
  const report = await checkNoteEntries(rows, new Map(rows), found, tokenize, undefined, true);
  assert.deepEqual(report.unmarked, []);
  await assert.rejects(checkNoteEntries(rows, new Map(rows), async t => t === "國字框", tokenize, undefined, true),
    /Missing link 國字框 → 筆順/);
  for (const lang of ["ja", "yue"] as const) assert.throws(() => noteEntries(JSON.stringify(raw), lang), /invalid/);
  assert.ok(isStudyNote({...raw, script: "Hant", traditional: undefined}));
  assert.ok(!isStudyNote({...raw, script: "Hant"}));
  assert.ok(!isStudyNote({...raw, script: "other"}));
  for (const bad of [
    {term: " bad"}, {term: "constructor"}, {term: "沒有"}, {term: "<script>"},
    {sentences: ["國字框"]}, {sentences: ["國字框", "國字框"]}, {meanings: ["test"]}, {meanings: ["a", " "]},
    {relatedTerms: []}, {relatedTerms: ["國字框"]}, {relatedTerms: ["__proto__"]}, {relatedTerms: ["a\nb"]},
    {definition: ""}, {grammar: 3}, {usageNote: " ".repeat(20)}
  ]) assert.ok(!isStudyNote({...raw, traditional: {...traditional, ...bad}}));
});

test("Traditional lessons distinguish homographs, literal component forms and wording in translations", () => {
  const source = fs.readFileSync(path.join(__dirname, "../main/dictionary/notes/zh.jsonl"), "utf8");
  const notes = new Map(source.trim().split("\n").map(line => {
    const row = JSON.parse(line);
    return [row.term, row] as const;
  }));
  for (const [key, row] of notes) {
    assert.ok(row.script === "Hant" || row.traditional, key);
  }
  for (const [cn, tw] of [["白干", "白幹"], ["复合", "復合"], ["别着急", "別著急"], ["团粉", "團粉"],
    ["虫字旁", "虫字旁"], ["凶字框", "凶字框"], ["厂字头", "厂字頭"]]) {
    assert.equal(notes.get(cn).traditional.term, tw);
  }
  for (const spelling of ["著", "白乾", "點讚", "試着"]) assert.equal(notes.get(spelling).script, "Hant");
  const traditional = (word: string) => studyNoteView(notes.get(word), true);
  assert.match(traditional("干饭").examples[0].sentence, /幹飯/);
  assert.match(traditional("干饭").examples[2].sentence, /乾飯/);
  assert.match(traditional("国字框").examples[0].meaning, /或.*國/);
  assert.match(traditional("反犬旁").usageNote, /貓.*豸/);
  assert.match(traditional("虎字头").examples[2].sentence, /思.*慮/);
  assert.match(traditional("厂字头").usageNote, /厂.*广/);
});

test("offline note aliases try the clicked spelling first, then at most one language-specific fallback", async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  const calls: string[] = [];
  const present = new Set(["ベスト８", "挨打", "一回戦", "3先", "爆seed", "Ｔシャツ", "つえー"]);
  const invoke = async (command: string, {lang, term}: {lang: string; term: string}) => {
    assert.equal(command, "langpack_note");
    calls.push(lang + "/" + term);
    return present.has(term) ? {...note, matchedTerm: term} : null;
  };
  try {
    loadSpokenPack(spokenSource);
    Object.defineProperty(globalThis, "window", {configurable: true, value: {__TAURI_INTERNALS__: {invoke}}});
    for (const [lang, query, key] of [
      ["ja", "ベスト8", "ベスト８"], ["ja", "1回戦", "一回戦"],
      ["ja", "３先", "3先"], ["zh-TW", "捱打", "挨打"],
      ["yue", "爆Seed", "爆seed"], ["ja", "Tシャツ", "Ｔシャツ"], ["ja", "強ぇ", "つえー"]
    ]) {
      assert.equal((await langpackNote(lang, query))?.matchedTerm, key);
      assert.deepEqual(calls.splice(0), [lang + "/" + query, lang + "/" + key]);
      present.add(query);
      assert.equal((await langpackNote(lang, query))?.matchedTerm, query);
      assert.deepEqual(calls.splice(0), [lang + "/" + query]);
    }
    present.delete("捱打");
    assert.equal(await langpackNote("yue", "捱打"), null);
    assert.equal(await langpackNote("vi", "捱打"), null);
    assert.deepEqual(calls, ["yue/捱打"]);
  } finally {
    if (original) Object.defineProperty(globalThis, "window", original);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("all character component drilldowns have note keys, including Traditional Mandarin lookups", async () => {
  for (const lang of ["ja", "zh", "yue"] as const) {
    const source = fs.readFileSync(path.join(__dirname, "../main/dictionary/notes", lang + ".jsonl"), "utf8");
    const notes = new Set(source.trim().split("\n").map(line => JSON.parse(line).term as string));
    const headwords = new Set<string>();
    await checkPartHeadwords(lang, notes, async word => headwords.add(word));
    assert.ok(headwords.has(lang === "ja" ? "木偏" : "三點水"));
    if (lang === "zh") {
      assert.ok(headwords.has("三点水"));
      await assert.rejects(checkPartHeadwords(lang, notes, async word => word !== "三點水"), /三點水 → 三点水/);
    }
    notes.delete(lang === "ja" ? "木偏" : lang === "zh" ? "三点水" : "三點水");
    await assert.rejects(checkPartHeadwords(lang, notes, async () => true), /Missing character component/);
  }
});

test("note audits read every packed row, verify links and keep inflected examples intact", async () => {
  const rows = noteEntries(JSON.stringify({term: "食べる", ...note}), "ja");
  const source = new Map(rows);
  const tokens = async (origin: string) => [{origin, basicForm: "食べる"}];
  const found = async () => true;
  assert.deepEqual(await checkNoteEntries(rows, source, found, tokens),
    {notes: 1, examples: 2, matched: 2, phrases: 0, substring: 0, unmarkedNotes: 0, sharedExamples: 0,
      links: 1, linkedNotes: 0, unmarked: [], shared: []});
  const unmarked = await checkNoteEntries(rows, source, found, async origin => [{origin}]);
  assert.deepEqual(unmarked.unmarked, ["食べる"]);
  const repeated = noteEntries(["食べる", "どこ"].map(term => JSON.stringify({term, ...note})).join("\n"), "ja");
  const audit = await checkNoteEntries(repeated, new Map(repeated), found, tokens);
  assert.equal(audit.sharedExamples, 2);
  assert.equal(audit.shared[0], "食べる / どこ");
  await assert.rejects(checkNoteEntries(rows, source, async term => term !== "飲む", tokens), /Missing link 食べる → 飲む/);
  await assert.rejects(checkNoteEntries(rows, source, async term => term !== "食べる", tokens), /Missing headword 食べる/);
  await assert.rejects(checkNoteEntries(rows, source, found, async () => []), /Example text changed/);
  await assert.rejects(checkNoteEntries([["食べる", Buffer.from("{}")]], source, found, tokens), /differs from source/);
  await assert.rejects(checkNoteEntries([], source, found, tokens), /Expected 1 notes/);
});

test("study focus marks inflections and phrases across whole tokens but never extracts a piece of an unrelated word", async () => {
  const line = (...words: string[]) => words.map(origin => ({origin}));
  assert.deepEqual([...noteExampleFocus("食べる", [{origin: "食べた", basicForm: "食べる"}])], [0]);
  assert.deepEqual([...noteExampleFocus("有冇", line("你", "有", "冇", "帶", "遮"))], [1, 2]);
  assert.deepEqual([...noteExampleFocus("門", line("澳門", "嘅", "門", "口"))], [2]);
  assert.deepEqual([...noteExampleFocus("門", line("澳門"), ["門口"])], []);
  assert.deepEqual([...noteExampleFocus("然", line("當然", "冇", "問題"), ["當然", "竟然"])], [0]);
  assert.deepEqual([...noteExampleFocus("関して", line("価格", "に関して"), ["に関して"])], [1]);
  assert.deepEqual([...noteExampleFocus("屋企", line("想", "返屋企"), ["返屋企"])], [1]);
  assert.deepEqual([...noteExampleFocus("从来", line("我", "从来没", "去过"), ["从来没"])], [1]);
  assert.deepEqual([...noteExampleFocus("屋企", line("返屋企", "屋企"), ["返屋企"])], [1]);
  assert.deepEqual([...noteExampleFocus("関して", line("に関して"), ["について"])], []);
  // Japanese keeps 具体的 and 選挙権 whole. A word of its own goes first, and an ending isn't one.
  const noun = (...words: string[]) => words.map((origin) => ({origin, pos: "名詞-一般"}));
  assert.deepEqual([...noteExampleFocus("具体", noun("もう少し", "具体的"))], [1]);
  assert.deepEqual([...noteExampleFocus("権", noun("選挙権"))], [0]);
  assert.deepEqual([...noteExampleFocus("お", noun("お水", "一杯"))], [0]);
  assert.deepEqual([...noteExampleFocus("新", noun("新製品", "新", "機能"))], [1]);
  assert.deepEqual([...noteExampleFocus("か", noun("かばん"))], []);
  assert.deepEqual([...noteExampleFocus("原", [{origin: "呢"}, {origin: "原價", part: "n"}])], [1]);
  assert.deepEqual([...noteExampleFocus("門", [{origin: "澳門", part: "ns"}])], []);
  assert.deepEqual([...noteExampleFocus("か", line("かっこいい"), ["かっこいい"])], []);
  assert.deepEqual([...noteExampleFocus("本书", line("这本", "书"))], []);
  assert.deepEqual([...noteExampleFocus("本书", line("本", "，", "书"))], []);
  assert.deepEqual([...noteExampleFocus("億", line("一億", "円"))], [0]);
  assert.deepEqual([...noteExampleFocus("百", line("兩百", "蚊"))], [0]);
  assert.deepEqual([...noteExampleFocus("万", line("三万", "人", "万年筆"))], [0]);
  assert.deepEqual([...noteExampleFocus("十", line("十分", "です"))], []);
  assert.deepEqual([...noteExampleFocus("聊天", line("聊", "了", "会儿", "天"))], [0, 3]);
  assert.deepEqual([...noteExampleFocus("食飯", line("食", "咗", "飯"))], [0, 2]);
  assert.deepEqual([...noteExampleFocus("離婚", line("佢哋", "離", "咗", "婚"))], [1, 3]);
  assert.deepEqual([...noteExampleFocus("出門口", line("出", "咗", "門口"))], [0, 2]);
  assert.deepEqual([...noteExampleFocus("行山", line("行", "吓", "山"))], [0, 2]);
  assert.deepEqual([...noteExampleFocus("踢波", line("踢", "開", "波"))], [0, 2]);
  assert.deepEqual([...noteExampleFocus("走樣", line("影", "到", "我", "走", "晒", "樣"))], [3, 5]);
  assert.deepEqual([...noteExampleFocus("走樣", line("攞", "走", "個", "樣"))], []);
  assert.deepEqual([...noteExampleFocus("升呢", line("升", "咗", "呢", "喎"))], [0, 2]);
  assert.deepEqual([...noteExampleFocus("升呢", line("升", "咗", "呢", "個", "人"))], []);
  assert.deepEqual([...noteExampleFocus("打爆機", line("打爆", "咗", "機"))], [0, 2]);
  assert.deepEqual([...noteExampleFocus("打爆機", line("打爆", "咗", "部", "機"))], []);
  assert.deepEqual([...noteExampleFocus("打波", line("打開", "波鞋", "盒"))], []);
  assert.deepEqual([...noteExampleFocus("食嘢", line("食", "緊", "嘢"))], [0, 2]);
  assert.deepEqual([...noteExampleFocus("打乞嗤", line("打", "咗", "三", "個", "乞嗤"))], [0, 4]);
  assert.deepEqual([...noteExampleFocus("打喊露", line("打", "咗", "個", "喊露"))], [0, 3]);
  assert.deepEqual([...noteExampleFocus("睇醫生", line("睇", "完", "醫生"))], [0, 2]);
  assert.deepEqual([...noteExampleFocus("睇醫生", line("睇", "完", "醫生紙"))], []);
  assert.deepEqual([...noteExampleFocus("cap圖", line("cap", "咗", "張", "圖"))], [0, 3]);
  assert.deepEqual([...noteExampleFocus("cap圖", line("cap", "住", "幅", "圖"))], []);
  assert.deepEqual([...noteExampleFocus("cap圖", line("cap", "咗", "張", "圖表"))], []);
  assert.deepEqual([...noteExampleFocus("開cam", line("開", "返", "cam"))], [0, 2]);
  assert.deepEqual([...noteExampleFocus("開live", line("開", "咗", "live"))], [0, 2]);
  assert.deepEqual([...noteExampleFocus("放飛機", line("放", "咗", "我", "飛機"))], [0, 3]);
  assert.deepEqual([...noteExampleFocus("放飛機", line("放", "紙", "飛機"))], []);
  assert.deepEqual([...noteExampleFocus("放飛機", line("放", "我", "飛機", "票"))], []);
  assert.deepEqual([...noteExampleFocus("攞假", line("攞", "咗", "兩", "日", "假"))], [0, 4]);
  assert.deepEqual([...noteExampleFocus("请假", line("请", "了", "三", "天", "假"))], [0, 4]);
  assert.deepEqual([...noteExampleFocus("食飯", line("食", "咗", "，", "飯"))], []);
  assert.deepEqual([...noteExampleFocus("上堂", line("我", "上", "緊", "堂"))], [1, 3]);
  assert.deepEqual([...noteExampleFocus("打電話", line("打", "咗", "兩", "次", "電話"))], [0, 4]);
  assert.deepEqual([...noteExampleFocus("打电话", line("打", "个", "电", "话"))], [0, 2, 3]);
  assert.deepEqual([...noteExampleFocus("叫外賣", line("叫", "咗", "外賣"))], [0, 2]);
  assert.deepEqual([...noteExampleFocus("食飯", line("食", "完", "啲", "炒飯"))], []);
  assert.deepEqual([...noteExampleFocus("买东西", line("买", "了", "东", "西瓜"))], []);
  assert.deepEqual([...noteExampleFocus("買樓", line("買", "唔", "起", "樓"))], [0, 3]);
  assert.deepEqual([...noteExampleFocus("帮忙", line("帮", "我", "一", "个", "小", "忙"))], [0, 5]);
  assert.deepEqual([...noteExampleFocus("找不到", line("找", "不", "到"))], [0, 1, 2]);
  assert.deepEqual([...noteExampleFocus("找到", line("找", "不", "到"))], [0, 2]);
  assert.deepEqual([...noteExampleFocus("找到", line("找", "一", "个", "人", "到"))], []);
  assert.deepEqual([...noteExampleFocus("睡觉", line("睡", "了", "个", "好", "觉"))], [0, 4]);
  assert.deepEqual([...noteExampleFocus("聊天", line("聊", "了", "别的", "天"))], []);
  assert.deepEqual([...noteExampleFocus("停下来", line("停", "不", "下来"))], [0, 2]);
  const verb = (origin: string, basicForm: string) => ({origin, basicForm, pos: "動詞-自立"});
  assert.deepEqual([...noteExampleFocus("ている", [verb("食べている", "食べる"), ...line("ところ")])], [0]);
  assert.deepEqual([...noteExampleFocus("てる", [verb("捨てる", "捨てる")])], []);
  assert.deepEqual([...noteExampleFocus("てない", [verb("見てる", "見る")])], []);
  assert.deepEqual([...noteExampleFocus("てから", [verb("読んで", "読む"), ...line("から")])], [0, 1]);
  assert.deepEqual([...noteExampleFocus("れる", [verb("呼ばれる", "呼ぶ"), verb("聞かれた", "聞く"),
    verb("される", "する"), verb("言われる", "言う"), verb("知れる", "知る"), verb("見られた", "見る"),
    verb("照れる", "照れる"), {...verb("呼ばれた", "呼ぶ"), userDictionaryId: "mine"}])], [0, 1, 2, 3]);
  assert.deepEqual([...noteExampleFocus("れる", [
    {...verb("帰られます", "帰る"), conjugatedType: "五段・ラ行"},
    {...verb("食べられる", "食べる"), conjugatedType: "一段"}])], [0]);
  assert.deepEqual([...noteExampleFocus("ては", [verb("飲んで", "飲む"), ...line("は", "寝る")])], [0, 1]);
  assert.deepEqual([...noteExampleFocus("ちゃう", [verb("食べちゃった", "食べる"), verb("読んじゃう", "読む")])], [0, 1]);
  assert.deepEqual([...noteExampleFocus("ても", [verb("座って", "座る"), ...line("も", "いい")])], [0, 1]);
  assert.deepEqual([...noteExampleFocus("ても", [verb("読んで", "読む"), ...line("も", "分からない")])], [0, 1]);
  assert.deepEqual([...noteExampleFocus("ても", line("とても", "大事"))], []);
  assert.deepEqual([...noteExampleFocus("ます", [verb("読みました", "読む")])], [0]);
  assert.deepEqual([...noteExampleFocus("ません", [verb("飲みません", "飲む")])], [0]);
  assert.deepEqual([...noteExampleFocus("られる", [verb("食べられる", "食べる"), verb("見られた", "見る"),
    verb("来られません", "来る"), verb("知られる", "知る"), verb("走られる", "走る"),
    {...verb("見られる", "見る"), userDictionaryId: "mine"}])], [0, 1, 2]);
  assert.deepEqual([...noteExampleFocus("られる", [
    {...verb("比べられた", "比べる"), conjugatedType: "一段"},
    {...verb("帰られる", "帰る"), conjugatedType: "五段・ラ行"},
    {...verb("かえられる", "かえる"), conjugatedType: "五段・ラ行"},
    {...verb("かえられる", "かえる"), conjugatedType: "一段"}
  ])], [0, 3]);
  assert.deepEqual([...noteExampleFocus("たら", [verb("読んだら", "読む")])], [0]);
  assert.deepEqual([...noteExampleFocus("たり", [verb("読んだり", "読む"), verb("書いたり", "書く")])], [0, 1]);
  assert.deepEqual([...noteExampleFocus("たり", [verb("あたり", "あたる")])], []);
  assert.deepEqual([...noteExampleFocus("てしまう", [verb("やっちゃった", "やる")])], [0]);
  assert.deepEqual([...noteExampleFocus("ちゃ", [verb("入っちゃ", "入る"), verb("急いじゃ", "急ぐ"),
    verb("帰らなくちゃ", "帰る"), verb("食べちゃった", "食べる"), ...line("おもちゃ")])], [0, 1, 2]);
  assert.deepEqual([...noteExampleFocus("つ", [...line("二つ", "三つ"), verb("持つ", "持つ")])], [0, 1]);
  assert.deepEqual([...noteExampleFocus("三", line("二つ", "三つ", "第三"))], [1]);
  assert.deepEqual([...noteExampleFocus("ない", [verb("飲まない", "飲む"), verb("行かなかった", "行く"),
    ...["危ない", "危なかった", "危なくなかった"].map(origin => ({origin, basicForm: "危ない", pos: "形容詞-自立"}))])], [0, 1, 4]);
  assert.deepEqual([...noteExampleFocus("いく", [verb("なっていく", "なる")])], [0]);
  assert.deepEqual([...noteExampleFocus("ば", [...line("そば"), verb("走れば", "走る"),
    verb("分からなければ", "分かる")])], [1, 2]);
  assert.deepEqual([...noteExampleFocus("くれる", [verb("閉めてくれる", "閉める")])], [0]);
  assert.deepEqual([...noteExampleFocus("みる", [verb("聞いてみる", "聞く"), verb("読んでみたかった", "読む"),
    verb("読みたい", "読む"), ...line("みたい")])], [0, 1]);
  assert.deepEqual([...noteExampleFocus("おく", [verb("開けといた", "開ける"), verb("ほどいた", "ほどく")])], [0]);
  assert.deepEqual([...noteExampleFocus("もらう", [verb("買ってもらった", "買う")])], [0]);
  assert.deepEqual([...noteExampleFocus("ぬ", [verb("知らぬ", "知る"), verb("死ぬ", "死ぬ"), ...line("いぬ")])], [0]);
  assert.deepEqual([...noteExampleFocus("ず", [verb("聞かず", "聞く"), ...line("必ず")])], [0]);
  assert.deepEqual([...noteExampleFocus("たい", [verb("行きたかった", "行く"),
    {origin: "冷たかった", basicForm: "冷たい", pos: "形容詞-自立"}])], [0]);
  assert.deepEqual([...noteExampleFocus("気にしないで", [...line("気", "に"), verb("しないでください", "する")])], [0, 1, 2]);
  assert.deepEqual([...noteExampleFocus("ちょっと待って", [...line("ちょっと"), verb("待ってて", "待つ")])], [0, 1]);
  assert.deepEqual([...noteExampleFocus("", line("本", "书"))], []);
  const rows = noteEntries(JSON.stringify({...note, term: "門", relatedTerms: ["窗"],
    examples: [{sentence: "開門", meaning: "Open the door."}, {sentence: "澳門", meaning: "Macau"}]}), "yue");
  const review: unknown[] = [];
  const report = await checkNoteEntries(rows, new Map(rows), async () => true,
    async s => s === "開門" ? line("開", "門") : line("澳門"), row => review.push(row));
  assert.deepEqual(review, [{term: "門", sentence: "澳門", reason: "substring", tokens: ["澳門"]}]);
  assert.equal(report.substring, 1);
  assert.equal(report.matched, 1);
  assert.equal(report.unmarkedNotes, 0);
});

test("only structured pack tips split the setting, clickable dialogue and translation", () => {
  const render = (text: string, fromPack = true, lang = "yue") => renderToStaticMarkup(
    React.createElement(NoteUsageTip, {text, fromPack, lang, tokenizeMiteiru: async () => []})
  );
  const text = "Ordering tea\n唔該，少冰。 — Less ice, please.";
  assert.match(render(text), /lang="en"[^>]*>Ordering tea<.*lang="yue".*唔該，少冰。.*lang="en"[^>]*>Less ice, please\.</);
  assert.match(render("Going home\n回家吧。 — Let's go home.", true, "zh-Hans"), /lang="zh-Hans"/);
  assert.match(render("At school\n放學了。 — School’s out.", true, "zh-Hant"), /lang="zh-Hant".*放學了/);
  assert.match(render(text, false), /Ordering tea\n唔該，少冰。 — Less ice, please\./);
  assert.doesNotMatch(render("A simple tip.\nUse two words — for clarity."), /lang=/);
  assert.match(render("Short tip <b>here<\/b>"), /&lt;b&gt;here/);
});

const added = {surface: "テスト語", reading: "てすとご", example: "テスト語です。", hint: "test", meaning: "a test word", partOfSpeech: ["n"]};
test("reviewed Japanese spellings follow their pack and cannot override another word or a phrase with parts", () => {
  const pack = (spellings: unknown) => ({...spokenSource, ja: {...spokenSource.ja,
    entries: [...spokenSource.ja.entries, {...added, nativeWord: true, spellings}]}});
  const tokens = ["てすと", "語"].map(origin => ({origin, pos: "名詞", basicForm: origin, hiragana: "", separation: []}));
  try {
    loadSpokenPack(pack(["てすと語"]));
    assert.equal(joinJapaneseSpoken(tokens)[0].basicForm, added.surface);
    assert.ok(JSON.parse(spokenLemmas()).some((row: {surface: string; reading: string}) =>
      row.surface === "てすと語" && row.reading === added.reading));
    for (const invalid of [null, [], ["語"], ["強ぇ"], ["つえー"], ["てすと語", "てすと語"], [added.surface], ["て すと"]]) {
      assert.throws(() => readSpokenPack(pack(invalid)));
    }
    const phrase = {...spokenSource.ja.phrases[0], spellings: ["てすと語"], parts: Array.from(spokenSource.ja.phrases[0].surface)};
    assert.throws(() => readSpokenPack({...spokenSource, ja: {...spokenSource.ja, phrases: [phrase], links: {}}}));
  } finally {
    loadSpokenPack(spokenSource);
  }
  assert.equal(joinJapaneseSpoken(tokens).length, 2);
  assert.ok(!spokenLemmas().includes("てすと語"));
});

const revised: SpokenPack = {
  ...spokenSource, revision: spokenSource.revision + 1, ja: {...spokenSource.ja, entries: [...spokenSource.ja.entries, added]}
};

test("replacing a spoken pack refreshes the existing token joiners, lookup maps and native lemma payload together", () => {
  const tokens = ["テスト", "語"].map(origin => ({origin, pos: "名詞", basicForm: origin, hiragana: "", separation: []}));
  try {
    loadSpokenPack(revised);
    assert.deepEqual(joinJapaneseSpoken(tokens).map(t => t.origin), [added.surface]);
    assert.equal(withJapaneseSpoken([], added.surface).length, 1);
    assert.ok(spokenLemmas().includes(added.surface));
    assert.throws(() => loadSpokenPack({...spokenSource, ja: {...spokenSource.ja, entries: [added, added]}}));
    assert.equal(spokenRevision(), revised.revision);
    assert.throws(() => readSpokenPack({...spokenSource, format: 2}));
    assert.throws(() => readSpokenPack({...spokenSource, revision: 0}));
  } finally {
    loadSpokenPack(spokenSource);
  }
  assert.equal(joinJapaneseSpoken(tokens).length, 2);
  assert.equal(withJapaneseSpoken([], added.surface).length, 0);
  assert.ok(!spokenLemmas().includes(added.surface));
});

test("the offline supplement is deterministic and a headless process ignores a corrupted installed update", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "miteiru-spoken-"));
  try {
    const [built] = buildStudyPacks(root, true);
    assert.ok(built.bytes < STUDY_PACK_LIMIT);
    assert.equal(built.schemaCategory, "spoken");
    assert.equal(built.schemaVersion, 1);
    assert.deepEqual(buildStudyPacks(root, true), [built]);
    assert.deepEqual(built.languages, []);
    const seed = path.join(root, built.file);
    assert.equal((await tableHeader(seed)).dataset, "language-pack/spoken");
    assert.deepEqual(JSON.parse((await get(seed, "spoken/data.json"))!.toString()), spokenSource);
    const install = path.join(root, "spoken-test-1");
    const file = path.join(install, "language-assets", "spoken", "data.mtrpack");
    fs.mkdirSync(path.dirname(file), {recursive: true});
    const version = "v1-r" + revised.revision;
    writeTable(file, {
      dataset: "language-pack/spoken", version, codec: "file", source: {name: "test", url: "", license: ""}
    }, [["spoken/data.json", Buffer.from(JSON.stringify(revised))]]);
    const bytes = fs.readFileSync(file);
    const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
    const marker = path.join(install, "pack.json");
    const info = {id: "spoken", version, bytes: bytes.length, sha256};
    fs.writeFileSync(marker, JSON.stringify({...info, schemaCategory: "spoken", schemaVersion: 2}));
    assert.equal(await headlessSpokenPack(root, [], spokenSource), spokenSource);
    fs.writeFileSync(marker, JSON.stringify(info));
    assert.equal((await headlessSpokenPack(root, [], spokenSource)).revision, revised.revision);
    bytes[bytes.length - 1] ^= 1;
    fs.writeFileSync(file, bytes);
    assert.equal(await headlessSpokenPack(root, [], spokenSource), spokenSource);
  } finally {
    fs.rmSync(root, {recursive: true, force: true});
  }
});

test("Mandarin is optional for older packs but rejects malformed readings and ambiguous traditional spellings", () => {
  const base = {...spokenSource, zh: undefined};
  assert.equal(readSpokenPack(base).zh, undefined);
  const entry = spokenSource.zh!.entries[0];
  const mixed = {surface: "横B", traditional: "橫B", reading: "heng2 B", meaning: "side special",
    example: "他又用了横B。", hint: "side special"};
  assert.deepEqual(readSpokenPack({...base, zh: {entries: [mixed]}}).zh?.entries, [mixed]);
  for (const entries of [
    [{...mixed, reading: "heng2 C"}], [{...mixed, reading: "heng2 bi1"}], [{...mixed, traditional: "橫N"}],
    [{...mixed, reading: "B B", surface: "BB", example: "BB", traditional: undefined}],
    [], [{...entry, reading: "qu3 jian4"}], [{...entry, reading: "qu3 jian4 ma6"}],
    [{...entry, traditional: entry.surface}], [{...entry, traditional: "短"}],
    [entry, {...entry, surface: "付款码", example: "付款码"}],
  ]) assert.throws(() => readSpokenPack({...base, zh: {entries}}), /spoken dictionary/);
});

test("reviewed spans reject duplicate, colliding and malformed cuts in both Chinese modes", () => {
  for (const lang of ["zh", "yue"] as const) {
    const joined = {...spokenSource[lang], boundaries: [["後年"]]};
    assert.deepEqual(readSpokenPack({...spokenSource, [lang]: joined})[lang]?.boundaries, [["後年"]]);
    const outsideBmp = {...spokenSource[lang], boundaries: [["𠵱家", "先"], ["𠵱".repeat(8), "話"]]};
    assert.doesNotThrow(() => readSpokenPack({...spokenSource, [lang]: outsideBmp}));
    for (const boundaries of [null, [[]], [["嘅"]], [["𠵱"]], [["𠵱".repeat(9), "先"]], [["🍜", "飯"]],
      [["嘅", "嘢!"]], [["再", "試下"], ["再試", "下"]], [[""]]]) {
      const update = {...spokenSource, [lang]: {...spokenSource[lang], boundaries}};
      assert.throws(() => readSpokenPack(update), /spoken dictionary/);
    }
  }
  const zh = {...spokenSource.zh, boundaries: [spokenSource.zh!.splits![0]]};
  assert.throws(() => readSpokenPack({...spokenSource, zh}), /spoken dictionary/);
});

test("Mandarin spelling fallbacks are one hop, same-length Han and separate from entries and splits", () => {
  const word = spokenSource.zh!.entries[0];
  const pack = (variants: unknown, splits?: string[][]) => ({...spokenSource, zh: {entries: [word], variants, splits}});
  const variants = {"捱打": "挨打", "上週": "上周"};
  assert.doesNotThrow(() => readSpokenPack(pack(variants)));
  assert.throws(() => readSpokenPack(pack(variants, [["上", "週"]])));
  for (const bad of [[], null, {"a": "b"}, {"捱打": "挨"}, {"捱打": "挨打", "挨打": "捱打"}, {"捱打": 42},
    {"你好": "你好"}, {"字體": "字体", "字体": "字形"}, {[word.surface]: "同".repeat(word.surface.length)}]) {
    assert.throws(() => readSpokenPack(pack(bad)), /spoken dictionary/);
  }
});

test("Mandarin split lists refresh in place and cannot cut pack headwords, aliases or malformed text", () => {
  const word = {surface: "开门", traditional: "開門", reading: "kai1 men2", meaning: "open the door",
    example: "请开门。", hint: "open the door"};
  const withSplits = (splits?: unknown) => ({...spokenSource, zh: {entries: [word], splits}});
  const sentence = [{origin: "坐飞机", separation: [{main: "坐"}, {main: "飞"}, {main: "机"}]}];
  const words = () => joinMandarinSpoken(sentence).map(t => t.origin);
  try {
    loadSpokenPack(withSplits([["坐", "飞机"]]));
    assert.deepEqual(words(), ["坐", "飞机"]);
    for (const bad of [
      {}, null, ["坐飞机"], [["坐飞机"]], [["坐", " 飞"]], [["坐", ""]], [["坐", "123"]], [["坐", null]],
      [["坐", "飞机"], ["坐飞", "机"]], [["开", "门"]], [["開", "門"]], [["一", "二", "三", "四", "五", "六"]]
    ]) assert.throws(() => loadSpokenPack(withSplits(bad)), /spoken dictionary/);
    assert.deepEqual(words(), ["坐", "飞机"]);
    loadSpokenPack(withSplits());
    assert.deepEqual(words(), ["坐飞机"]);
    loadSpokenPack({...spokenSource, zh: undefined});
    assert.deepEqual(words(), ["坐飞机"]);
  } finally {
    loadSpokenPack(spokenSource);
  }
});

test("Mandarin reading corrections stay on existing words and leave personal and split words alone", () => {
  const word = {surface: "开门", traditional: "開門", reading: "kai1 men2", meaning: "open the door",
    example: "请开门。", hint: "open the door"};
  const pack = (readings?: unknown) => ({...spokenSource, zh: {entries: [word], readings}});
  const story = {origin: "故事", pinyin: "gu4 shi4", separation: [{main: "故"}, {main: "事"}]};
  try {
    loadSpokenPack(pack({"故事": "gu4 shi5"}));
    assert.equal(joinMandarinSpoken([story])[0].pinyin, "gu4 shi5");
    assert.deepEqual(joinMandarinSpoken([story], "symbol")[0].separation, [
      {main: "故", pinyin: "gù"}, {main: "事", pinyin: "shi"}
    ]);
    const custom = {...story, userDictionaryId: "mine"};
    assert.equal(joinMandarinSpoken([custom])[0], custom);
    const split = story.separation.map(row => ({origin: row.main, separation: [row]}));
    assert.deepEqual(joinMandarinSpoken(split), split);
    for (const bad of [
      [], null, {"故": "gu4"}, {"故事": "gu4"}, {"故事": "gu4 shi6"}, {"故事": "gu4  shi5"},
      {"故事": 2}, {"故a": "gu4 shi5"}, {"故事": "gù shi"}, {"開門": "kai1 men2"}
    ]) assert.throws(() => loadSpokenPack(pack(bad)), /spoken dictionary/);
    assert.equal(joinMandarinSpoken([story])[0].pinyin, "gu4 shi5");
    loadSpokenPack(pack());
    assert.equal(joinMandarinSpoken([story])[0], story);
  } finally {
    loadSpokenPack(spokenSource);
  }
});

test("a malformed Mandarin sense or script variant cannot replace a working pack", () => {
  const variant = {example: "我看弹幕。", traditionalExample: "我看彈幕。", translation: "I'm reading the comments."};
  const phrase = {surface: "弹幕", traditional: "彈幕", reading: "dan4 mu4", hint: "comments",
    ...variant, usageExamples: {comments: variant}};
  const pack = (change: object) => ({...spokenSource, zh: {
    entries: [spokenSource.zh!.entries[0]], phrases: [{...phrase, ...change}]
  }});
  assert.equal(readSpokenPack(pack({})).zh?.phrases?.[0].usageExamples?.comments, variant);
  for (const changes of [
    {traditionalExample: "我看留言。"}, {traditional: undefined}, {usageExamples: []},
    {usageExamples: {constructor: variant}}, {usageExamples: {"": variant}},
    {usageExamples: {comments: null}}, {usageExamples: {comments: {...variant, translation: " "}}},
    {usageExamples: {comments: {...variant, example: "我看留言。"}}},
    {usageExamples: {comments: {...variant, traditionalExample: "我看弹幕。"}}}
  ]) assert.throws(() => readSpokenPack(pack(changes)), /spoken dictionary/);
});

test("supplemental Cantonese readings require one syllable per Han character and cannot force a global pronunciation", () => {
  const item = spokenSource.yue.entries.find(e => e.additionalReading)!;
  assert.equal(item.surface, "中");
  const pack = (lang: "ja" | "yue" | "zh", updates = {}) => ({
    ...spokenSource, [lang]: {...spokenSource[lang], entries: [{...item, ...updates}]}
  });
  assert.doesNotThrow(() => readSpokenPack(pack("yue")));
  const grade = {surface: "小二", reading: "siu2 ji6", example: "我讀小二。"};
  assert.doesNotThrow(() => readSpokenPack(pack("yue", grade)));
  for (const reading of ["siu2", "siu2 ji2 aa1", "siu2 ji9", "siu2  ji6"]) {
    assert.throws(() => readSpokenPack(pack("yue", {...grade, reading})), /spoken dictionary/);
  }
  assert.throws(() => readSpokenPack(pack("ja")));
  assert.throws(() => readSpokenPack(pack("zh")));
  const sense = {additionalReading: false, senseKeywords: ["toward", "with respect to"]};
  assert.doesNotThrow(() => readSpokenPack(pack("yue", sense)));
  assert.doesNotThrow(() => readSpokenPack(pack("zh", {...sense, reading: "zhong1"})));
  const date = {...sense, surface: "几号", traditional: "幾號", example: "今天几号？",
    reading: "ji3 hao4", senseKeywords: ["which day"], joinWhenSplit: true};
  assert.doesNotThrow(() => readSpokenPack(pack("zh", date)));
  for (const invalid of [{additionalReading: true}, {traditional: "幾A"}, {preferReading: true}, {reading: "ji3"}]) {
    assert.throws(() => readSpokenPack(pack("zh", {...date, ...invalid})));
  }
  assert.throws(() => readSpokenPack(pack("ja", sense)));
  assert.throws(() => readSpokenPack(pack("yue", {...sense, additionalReading: true})));
  assert.doesNotThrow(() => readSpokenPack(pack("yue", {...sense, ...grade, joinWhenSplit: true})));
  for (const invalid of [{...sense, joinWhenSplit: true}, {...grade, joinWhenSplit: true},
    {...sense, ...grade, joinWhenSplit: "true"}]) {
    assert.throws(() => readSpokenPack(pack("yue", invalid)));
  }
  for (const keys of [[], [""], ["  "], ["x", "x"], "hello", ["test.*"], ["a  b"], ["go".repeat(34)]]) {
    assert.throws(() => readSpokenPack(pack("yue", {...sense, senseKeywords: keys})));
  }
  for (const invalid of [{reading: "zung7"}, {preferReading: true}, {otherReadings: ["zung1"]},
    {additionalReading: "true"}, {surface: "中咗"}]) {
    assert.throws(() => readSpokenPack(pack("yue", invalid)));
  }
});

test("pack authoring rejects duplicate, blank, unrelated and untranslated examples", () => {
  const row = JSON.stringify({term: "食べる", ...note});
  assert.deepEqual(noteEntries(row, "ja"), [["食べる", Buffer.from(JSON.stringify(note))]]);
  assert.throws(() => noteEntries(row + "\n" + row, "ja"), /duplicate/);
  assert.throws(() => noteEntries(row.replace("どこで食べる", "どこで飲む"), "ja"), /invalid/);
  assert.throws(() => noteEntries(row.replace("Where should we eat?", ""), "ja"), /invalid/);
  assert.ok(isStudyNote(note));
  assert.ok(!isStudyNote({...note, grammar: " "}));
  assert.ok(!isStudyNote({...note, examples: [note.examples[0], note.examples[0]]}));
  assert.ok(!isStudyNote({...note, relatedTerms: ["a", "b", "c"]}));
});

test("saving an editable pack copy preserves grammar, detaches its arrays and keeps the legacy fallback safe", () => {
  const personal = normalizeUserNoteEntry(note);
  personal.examples[0].sentence = "customized";
  personal.relatedTerms.push("料理");
  assert.equal(personal.grammar, note.grammar);
  assert.notEqual(note.examples[0].sentence, "customized");
  assert.equal(note.relatedTerms.length, 1);
  assert.equal(getLocalizedUserNote({}, "constructor", "ja"), null);
  assert.equal(getLocalizedUserNote({"食べる": personal}, "食べる", "ja"), personal);
});

test("the Languages panel separates optional notes, shows revisions and never requires them to play", () => {
  const status: LanguagePackStatus = {
    manifestFound: true, appVersion: "1", baseUrl: "", root: "", running: [], packs: [{
      id: "notes-ja", title: "Japanese notes", file: "", bytes: 1600300, sha256: "test", installedSha256: "old",
      languages: [], plugins: [], dir: "installed", state: "outdated", installedRevision: 2, revision: 3, canRollback: true
    }]
  };
  const html = renderToStaticMarkup(React.createElement(LanguagesPanel, {packs: {status} as LanguagePacksState}));
  assert.match(html, /Check for pack updates/);
  assert.match(html, /Optional study notes/);
  assert.match(html, /Restore previous/);
  assert.match(html, /Your own notes always appear first/);
  assert.match(html, /r2 → r3/);
  assert.equal(studyUpdateMessage(status), "1 study pack update available.");
  const [pack] = status.packs;
  assert.match(installedMessage(status, pack), /Japanese notes are ready/);
  const pending = {status, active: {packId: pack.id, progress: null, fraction: 0, cancelable: true}, busy: true};
  const waiting = renderToStaticMarkup(React.createElement(LanguagesPanel, {packs: pending as LanguagePacksState}));
  assert.match(waiting, /Cancel Japanese notes download/);
  assert.equal(packRevisionLabel({...pack, installedRevision: 5}), "r5");
  assert.equal(packSize(35 * 1024), "35 KB");
  assert.deepEqual(missingPacks({...status, packs: [{...pack, state: "missing"}]}, "japanese-kuromoji"), []);
});

test("English notes are optional for every study language and point to the translation track", () => {
  const pack: LanguagePackStatus["packs"][number] = {
    id: "notes-en", title: "English dictionary and notes", file: "Miteiru-language-notes-en.mtrpack",
    bytes: 7777000, sha256: "hash", installedSha256: null, languages: [], plugins: [], dir: null, state: "missing",
  };
  const status = {manifestFound: true, appVersion: "1", baseUrl: "", root: "", running: [], packs: [pack]};
  const html = renderToStaticMarkup(React.createElement(LanguagesPanel, {packs: {status} as LanguagePacksState}));
  assert.match(html, /Download English dictionary and notes/);
  assert.match(html, /English translations/);
  assert.doesNotMatch(html, /My Notes/);
  assert.match(installedMessage(status, pack), /English translation/);
  for (const lang of ["japanese-kuromoji", "cantonese-jieba", "mandarin-jieba", "vietnamese"]) {
    assert.deepEqual(missingPacks(status, lang), []);
  }
});
