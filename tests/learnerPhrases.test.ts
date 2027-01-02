import "./helpers/loadSpoken";
import assert from "node:assert/strict";
import {test} from "node:test";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {cantonesePhrases, japanesePhrases} from "../main/dictionary/learnerPhrases";
import {cantoneseSpoken, japaneseSpoken} from "../main/dictionary/spoken";
import {validJyutpingAlignment} from "../main/language/jyutpingReading";
import ja from "../main/dictionary/spoken/jaPhrases.json";
import yue from "../main/dictionary/spoken/yuePhrases.json";
import {conversationFor, phraseAt, phraseLinks, subtitlePhraseAt} from "../renderer/components/Meaning/relatedPhrases";
import {ConversationSection} from "../renderer/components/Meaning/MeaningBox/components/ConversationSection";
import {subtitleWords} from "../renderer/components/Subtitle/SubtitleWords";
import {defaultLearningStyling} from "../renderer/utils/CJKStyling";
import {exampleLanguage} from "../renderer/utils/mandarinScript";

const wordsIn = (...parts: string[]) => parts.map(origin => ({origin}));

test("Cantonese conversation examples follow the reviewed loanword spelling", () => {
  assert.equal(conversationFor("yue", "爆Seed")?.example?.surface, "爆seed");
  assert.equal(conversationFor("zh-CN", "爆Seed"), undefined);
});

test("Japanese responses keep their own words and exclude reported speech", () => {
  const reply = wordsIn("あ", "、", "そう", "です", "か", "ね", "？");
  assert.equal(phraseAt("ja", reply, 2)?.surface, "そうですかね");
  assert.equal(conversationFor("ja", "そう", reply)?.related[0].phrase.hint, "do you think so?");
  assert.equal(phraseAt("ja", wordsIn("そう", "な", "ん", "です", "ね"), 0)?.surface, "そうなんですね");
  assert.equal(phraseAt("ja", wordsIn("そう", "だ", "よ", "ね"), 0)?.surface, "そうだよね");
  assert.equal(phraseAt("ja", wordsIn("明日", "です", "よ", "ね"), 1)?.surface, "ですよね");
  assert.equal(phraseAt("ja", wordsIn("降る", "そう", "です", "か"), 1), undefined);
  assert.equal(phraseAt("ja", wordsIn("高い", "そう", "な", "ん", "だ"), 1), undefined);
  assert.equal(phraseAt("ja", wordsIn("そう", "な", "の", "に"), 0), undefined);
  assert.equal(phraseAt("ja", wordsIn("そう", "です", "から"), 0), undefined);
  assert.equal(phraseAt("ja", [{origin: "そう", pos: "名詞-特殊-助動詞語幹"}, ...wordsIn("です", "か")], 0), undefined);
});

test("a Cantonese phrase is found in the characters typed for its sound", () => {
  const usual = ["唔", "使", "客氣"], typed = [{origin: "唔"}, {origin: "洗", basicForm: "使"}, {origin: "客氣"}];
  assert.equal(phraseAt("yue", typed, 0)?.surface, phraseAt("yue", wordsIn(...usual), 0)?.surface);
  const phrase = Object.keys(Object.fromEntries(cantonesePhrases)).find((surface) => surface.includes("咗") && phraseAt("yue", wordsIn(...surface), 0));
  assert.ok(phrase);
  const line = Array.from(phrase, (char) => char === "咗" ? {origin: "左", basicForm: "咗"} : {origin: char});
  assert.equal(phraseAt("yue", line, 0)?.surface, phraseAt("yue", wordsIn(...phrase), 0)?.surface);
});

test("one phrase hint opens the expression, with separate Japanese and Cantonese word buttons underneath", () => {
  for (const [lang, parts, definitions, expected] of [
    ["ja", ["気", "に", "しないで"], ["spirit", "", "don't do"], "don't worry about it"],
    ["ja", ["じゃあ", "ね"], ["", ""], "see you"],
    ["yue", ["得", "唔", "得"], ["can", "not", "can"], "is that OK?"],
    ["yue", ["睇", "下"], ["watch", "a bit"], "take a look"]
  ] as const) {
    let opened = "";
    const tokens = parts.map(origin => ({origin, basicForm: origin === "しないで" ? "する" : origin,
      separation: [{main: origin}], ...(lang === "ja" ? {hiragana: ""} : {jyutping: "test"})}));
    const props = {lang, tokens, meanings: definitions, setMeaning: (s: string) => { opened = s; },
      hskWords: null, extraClass: "subtitle", subtitleStyling: defaultLearningStyling};
    const group = subtitleWords(props);
    assert.equal(group.length, 1);
    const html = renderToStaticMarkup(React.createElement(React.Fragment, {}, group)).replaceAll("&#x27;", "'");
    assert.ok(html.includes(">" + expected + "</button>"), html);
    assert.doesNotMatch(html, /subtitlestyling=/i);
    assert.equal(html.match(/<button\b/g)?.length, parts.length + 1);
    assert.equal(html.match(/internalMeaning/g)?.length, 1);
    const ruby = (group[0] as React.ReactElement<any>).props.children[0];
    const [base, hint] = ruby.props.children;
    const buttons = base.props.children.map((child: React.ReactElement<any>) => child.props.children[0].props);
    assert.deepEqual(buttons.map((b: any) => b.origin), [...parts]);
    if (parts[0] === "気") assert.equal(buttons[2].basicForm, "する");
    hint.props.children.props.onClick();
    assert.equal(opened, parts.join(""));
    assert.equal(subtitleWords({...props, meanings: []}).length, tokens.length);
    assert.equal(subtitleWords({...props, subtitleStyling: {...defaultLearningStyling, showMeaning: false}}).length, tokens.length);
    assert.equal(subtitleWords({...props, subtitleStyling: {...defaultLearningStyling, maximalMeaningLengthPerCharacter: 1}}).length, tokens.length);
  }
});

test("shared meanings respect manual and contextual definitions, larger units and the next-week reading of 下", () => {
  for (const override of [{userDictionaryId: "id"}, {userDictionarySource: "manual"}, {userDictionaryMeaning: "mine"},
    {contextMeaning: "take a peek"}, {aiRetokenized: true}]) {
    const tokens = [{origin: "睇", ...override}, {origin: "下"}];
    assert.equal(subtitlePhraseAt("yue", tokens, 0, ["watch", "a bit"], 7), undefined);
  }
  assert.equal(subtitlePhraseAt("yue", wordsIn("睇", "下", "個", "星期"), 0, ["watch", "next", "a", "week"], 7), undefined);
  assert.equal(subtitlePhraseAt("yue", wordsIn("睇", "下", "個", "咪"), 0, ["watch", "a bit", "a", "mic"], 7)?.surface, "睇下");
  assert.equal(subtitlePhraseAt("yue", wordsIn("睇", "下", "個", "站"), 0, ["watch", "next", "a", "stop"], 7), undefined);
  assert.equal(subtitlePhraseAt("yue", wordsIn("張", "單", "點", "計"), 1, ["", "bill", "how", "count"], 7), undefined);
  assert.equal(subtitlePhraseAt("yue", wordsIn("想", "單", "點"), 1, ["want", "", ""], 7)?.surface, "單點");
  assert.equal(subtitlePhraseAt("yue", wordsIn("冇", "晒", "電"), 0, ["", "", ""], 7)?.surface, "冇晒電");
  assert.equal(subtitlePhraseAt("ja", wordsIn("元気", "に", "なる"), 0, ["well", "", "become"], 7), undefined);
  assert.equal(subtitlePhraseAt("zh-CN", wordsIn("好", "啦"), 0, ["good", ""], 7), undefined);
  assert.equal(subtitlePhraseAt("yue", wordsIn("得", "唔", "得"), 1, ["can", "not", "can"], 7), undefined);
});

test("pack phrases have original examples and translations, without shadowing spoken entries", () => {
  for (const [lang, phrases, words, data] of [
    ["ja", japanesePhrases, japaneseSpoken, ja], ["yue", cantonesePhrases, cantoneseSpoken, yue]
  ] as const) {
    assert.equal(phrases.size, data.length);
    for (const [s, row] of phrases) {
      assert.equal(s, row.surface);
      assert.ok(!words.has(s) && row.example.includes(s) && row.translation.trim(), s);
      assert.ok(row.hint && row.hint.length <= defaultLearningStyling.maximalMeaningLengthPerCharacter! * s.length, s);
      assert.equal(conversationFor(lang, s)?.example, row);
      if (row.parts) {
        assert.ok(row.parts.length >= 2 && row.parts.every(Boolean), s);
        assert.equal(row.parts.join(""), s);
        for (const part of row.parts) {
          assert.equal(conversationFor(lang, part, wordsIn(...row.parts))?.related[0]?.phrase, row, s + " from " + part);
        }
      }
      if (lang === "ja") assert.match(row.reading, /^[ぁ-ゖー]+$/);
      else {
        assert.match(row.reading, /^[a-z]+[1-6]( [a-z]+[1-6])*$/);
        assert.ok(validJyutpingAlignment(s, row.reading), s);
      }
    }
    for (const [term, links] of Object.entries(phraseLinks[lang])) {
      assert.deepEqual(conversationFor(lang, term)?.related.map(item => item.phrase.surface), links);
      for (const link of links) assert.ok(phrases.has(link) && link.includes(term), link);
    }
  }
});

test("Japanese examples use the local sense and skip ambiguous repeated clicks", () => {
  const example = (term: string, ...line: string[]) => conversationFor("ja", term, wordsIn(...line))?.example;
  assert.match(example("空前", "空前", "で", "撃墜")!.translation, /forward air/);
  assert.match(example("空前", "空前", "の", "ブーム")!.translation, /popular/);
  assert.equal(example("空前", "空前", "の", "ブーム", "。", "空前", "で", "撃墜"), undefined);
  assert.match(example("受け身", "壁", "で", "受け身", "取った")!.translation, /teched/);
  assert.match(example("受け身", "柔道", "で", "受け身", "を", "取る")!.translation, /fall/);
  assert.match(example("ラグ", "床", "に", "ラグ", "を", "敷いた")!.translation, /rug/);
  assert.match(example("ラグ", "ラグ", "が", "ひどい")!.translation, /lag/);
  assert.match(example("リス", "敵", "の", "リス", "、", "反対", "側", "に", "変わった")!.translation, /spawn/);
  assert.match(example("リス", "敵", "の", "リス", "が", "走った")!.translation, /squirrel/);
  assert.match(example("リス", "公園", "で", "リス", "見た")!.translation, /squirrel/);
  assert.match(example("サビ", "この", "曲", "の", "サビ")!.translation, /chorus/);
  assert.equal(example("サビ", "サビ", "を", "落とした")!.contextHint, "rust");
  assert.equal(example("サビ", "サビ", "抜き", "で")!.contextHint, "wasabi");
});

test("social meanings have a matching hint and respect the learner's own analysis", () => {
  const hint = (term: string, ...parts: string[]) => conversationFor("ja", term, wordsIn(...parts))?.example?.contextHint;
  assert.equal(hint("垢", "ゲーム", "の", "垢", "に", "入れない"), "account");
  assert.equal(hint("垢", "首", "の", "垢", "を", "落とす"), undefined);
  assert.equal(hint("浮上", "久々", "に", "浮上", "した"), "back online");
  assert.equal(hint("浮上", "潜水艦", "が", "浮上", "した"), undefined);
  assert.equal(hint("固定", "いつも", "の", "固定", "で", "潜る"), "regular squad");
  assert.equal(hint("固定", "コメント", "を", "固定", "した"), "pinned");
  assert.equal(hint("ピン留め", "投稿", "を", "ピン留め"), "pin to top");
  assert.equal(hint("ピン留め", "髪", "の", "ピン留め"), undefined);
  for (const tag of [{userDictionaryId: "mine"}, {userDictionarySource: "manual"}, {userDictionaryMeaning: ""},
    {contextMeaning: "screen name"}, {aiRetokenized: true}]) {
    assert.equal(conversationFor("ja", "垢", [{origin: "垢", ...tag}, {origin: "凍結"}])?.example, undefined);
  }
});

test("stream reactions and server shorthand leave literal plants, fish, birds and deities alone", () => {
  const hint = (term: string, ...parts: string[]) => conversationFor("ja", term, wordsIn(...parts))?.example?.contextHint;
  assert.equal(hint("草", "それ", "は", "草", "！"), "lol");
  assert.equal(hint("草", "庭", "の", "草", "を", "抜く"), undefined);
  assert.equal(phraseAt("ja", wordsIn("今", "の", "は", "草", "生える"), 3)?.hint, "that's funny");
  assert.equal(phraseAt("ja", wordsIn("庭", "に", "も", "草", "生える"), 3), undefined);
  assert.equal(phraseAt("ja", wordsIn("この", "土", "に", "は", "草", "しか", "生えない"), 4), undefined);
  assert.equal(hint("神", "今", "の", "神", "だろ"), "amazing");
  assert.equal(hint("神", "今", "の", "プレイ", "神"), "amazing");
  assert.equal(hint("神", "海", "の", "神", "に", "祈る"), undefined);
  for (const word of ["サバ", "鯖"]) {
    assert.equal(hint(word, "どの", word, "に", "入れば", "いい"), "server");
    assert.equal(hint(word, word, "が", "落ちた"), "server");
    assert.equal(hint(word, "皿", "から", word, "が", "落ちた"), undefined);
    assert.equal(hint(word, word, "を", "焼いた"), undefined);
    assert.equal(hint(word, "年齢", "の", word, "を", "読む"), "fudge");
    assert.equal(conversationFor("ja", word, wordsIn(word, "を", "焼いて", "から", word, "に", "入る"))?.example, undefined);
  }
  assert.equal(hint("鳩", "配信", "で", "鳩", "しないで"), "relay");
  assert.equal(hint("鳩", "駅前", "で", "鳩", "を", "見た"), undefined);
  assert.equal(hint("枠", "次", "の", "枠", "で", "続き"), "stream");
  assert.equal(hint("枠", "参加", "枠", "が", "空いた"), "slot");
  assert.equal(hint("枠", "写真", "の", "枠", "を", "選ぶ"), undefined);
});

test("Cantonese 尿袋 examples distinguish a power bank from a medical bag", () => {
  const example = (...parts: string[]) => conversationFor("yue", "尿袋", wordsIn(...parts))?.example;
  assert.match(example("有冇", "帶", "尿袋", "呀")!.translation, /power bank/);
  assert.match(example("護士", "幫", "病人", "換", "尿袋")!.translation, /urine bag/);
  assert.equal(example("尿袋", "冇", "電", "，", "病人", "換", "尿袋"), undefined);
});

test("Cantonese examples distinguish quick thinking from a payment and skip conflicting uses", () => {
  const example = (...parts: string[]) => conversationFor("yue", "轉數快", wordsIn(...parts))?.example;
  assert.match(example("我", "用", "轉數快", "畀你")!.translation, /FPS/);
  assert.match(example("佢", "轉數快", "過", "我")!.translation, /quicker/);
  assert.equal(example("佢", "轉數快", "，", "我", "用", "轉數快", "畀錢"), undefined);
});

test("the sentence's longest matching phrase leads the list, without showing private text", () => {
  const related = conversationFor("yue", "係", wordsIn("你", "係", "唔", "係", "真係", "唔", "知", "呀", "？"))!.related;
  assert.equal(related[0].phrase.surface, "係唔係");
  assert.ok(related[0].inLine);
  assert.ok(!related.some(item => item.phrase.surface === "唔係"));
  assert.equal(conversationFor("ja", "気", wordsIn("気", "に", "しないで", "！"))?.related[0].phrase.surface, "気にしないで");
  assert.equal(conversationFor("yue", "唔", wordsIn("唔", "記得", "咗", "。"))?.related[0].phrase.surface, "唔記得");
  assert.equal(conversationFor("ja", "に"), undefined);
  assert.equal(conversationFor("ja", "constructor"), undefined);
  assert.equal(conversationFor("zh-CN", "正", wordsIn("好", "正", "！")), undefined);
  assert.equal(conversationFor("vi", "配信"), undefined);
});

test("separate uses in the same line stay reachable from each word and an inflected part's base", () => {
  assert.equal(phraseAt("yue", wordsIn("跳", "過", "佢"), 0)?.surface, "跳過");
  assert.equal(phraseAt("yue", wordsIn("跳", "過", "舞"), 0), undefined);
  const found = (line: string) => conversationFor("yue", "唔", wordsIn(...line))?.related.filter(r => r.inLine).map(r => r.phrase.surface);
  assert.deepEqual(found("今日唔得呀，聽日得唔得？"), ["唔得", "得唔得"]);
  assert.deepEqual(found("得唔得？唔得呀，真係唔得。"), ["得唔得", "唔得"]);
  assert.deepEqual(found("得唔得？"), ["得唔得"]);
  const worry = [...wordsIn("全然", "気", "に"), {origin: "しないで", basicForm: "する"}];
  const careful = [...wordsIn("気", "を"), {origin: "つけて", basicForm: "つける"}];
  assert.equal(conversationFor("ja", "する", worry)?.related[0].phrase.surface, "気にしないで");
  assert.equal(conversationFor("ja", "つける", careful)?.related[0].phrase.surface, "気をつけて");
  assert.equal(conversationFor("ja", "する", wordsIn("どう", "する", "？")), undefined);
});

test("in-line phrase links require real word boundaries and respect manual entries", () => {
  assert.equal(conversationFor("ja", "なる", wordsIn("元気", "に", "なる")), undefined);
  assert.equal(conversationFor("ja", "なる", wordsIn("気", "に", "なる"))?.related[0].phrase.surface, "気になる");
  assert.ok(!conversationFor("yue", "唔", wordsIn("唔", "使用"))?.related.some(r => r.inLine));
  const custom = [{origin: "唔"}, {origin: "使", userDictionarySource: "manual"}];
  assert.ok(!conversationFor("yue", "唔", custom)?.related.some(r => r.inLine));
});

test("Mandarin questions share a phrase hint in both scripts and keep each part selectable", () => {
  for (const [a, b] of [["什么", "意思"], ["什麼", "意思"], ["还好", "吗"], ["還好", "嗎"]]) {
    const line = wordsIn(a, b, "？");
    for (const term of [a, b]) {
      const match = conversationFor("zh-CN", term, line)?.related.find(r => r.inLine)?.phrase;
      assert.equal(match?.surface, a + b);
      assert.ok(match?.example.includes(a + b));
    }
    assert.equal(subtitlePhraseAt("zh-CN", line, 0, ["", "", ""], 7)?.surface, a + b);
    assert.equal(subtitlePhraseAt("zh-CN", [{origin: a, userDictionaryId: "mine"}, ...line.slice(1)], 0, ["", "", ""], 7), undefined);
  }
  assert.equal(subtitlePhraseAt("zh-CN", wordsIn("吃", "好", "了"), 1, ["", "", ""], 7), undefined);
});

test("Mandarin conversation examples follow the spelling and sense, without guessing between two occurrences", () => {
  const example = (term: string, ...sentence: string[]) => conversationFor("zh-CN", term, wordsIn(...sentence))?.example;
  assert.match(example("后摇", "这", "招", "后摇", "太", "长")!.translation, /recover/);
  assert.match(example("后摇", "我", "爱", "听", "后摇")!.translation, /post-rock/);
  assert.match(example("空前", "他", "用", "空前", "第一段")!.translation, /forward aerial/);
  assert.match(example("空前", "规模", "空前")!.translation, /bigger than ever/);
  assert.match(example("彈幕", "躲開", "彈幕")!.example, /躲開彈幕/);
  assert.equal(example("弹幕", "躲开", "弹幕", "，", "看", "弹幕"), undefined);
  const props = {term: "通關", lang: "zh-CN", tokens: wordsIn("口岸", "通關"), onNavigate: () => {}};
  const html = renderToStaticMarkup(React.createElement(ConversationSection, props));
  assert.match(html, /<strong[^>]*>通關<\/strong>/);
  assert.match(html, /clear customs/);
  assert.doesNotMatch(html, /通关|beat this game/);
  assert.ok(conversationFor("zh-CN", "護盾")?.related.some(r => r.phrase.surface === "格擋"));
});

test("a shared Mandarin spelling follows the surrounding script only when the line is unambiguous", () => {
  const traditional = wordsIn("今晚", "幾點", "開始", "直播", "？");
  const simplified = wordsIn("今晚", "几点", "开始", "直播", "？");
  assert.equal(exampleLanguage("zh-CN", "直播", traditional), "zh-Hant");
  assert.equal(exampleLanguage("zh-CN", "直播", simplified), "zh-CN");
  assert.equal(exampleLanguage("zh-CN", "直播", wordsIn("幾點", "开始", "直播")), "zh-CN");
  assert.equal(exampleLanguage("zh-CN", "通关", traditional), "zh-CN");
  assert.equal(exampleLanguage("zh-CN", "通關", simplified), "zh-Hant");
  assert.equal(exampleLanguage("zh-CN", "主播", traditional), "zh-CN");
  assert.equal(exampleLanguage("yue", "直播", traditional), "yue");
  assert.equal(conversationFor("zh-CN", "直播", traditional)?.example?.example, "今晚幾點開始直播？");
  assert.equal(conversationFor("zh-CN", "直播", simplified)?.example?.example, "今晚几点开始直播？");
  assert.equal(conversationFor("zh-TW", "直播")?.example?.example, "今晚幾點開始直播？");
  const markup = renderToStaticMarkup(React.createElement(ConversationSection,
    {term: "直播", lang: "zh-CN", tokens: traditional, onNavigate: () => {}}));
  assert.match(markup, /lang="zh-Hant"[^>]*>今晚幾點開始<strong[^>]*>直播/);
});

test("the conversation panel highlights the exact term and navigates via the normal dictionary callback", () => {
  let opened = "";
  const props = {term: "睇", lang: "yue", tokens: wordsIn("私密內容", "：", "睇", "下", "啦", "。"), onNavigate: (term: string) => { opened = term; }};
  const markup = renderToStaticMarkup(React.createElement(ConversationSection, props));
  assert.match(markup, /In this line/);
  assert.match(markup, /tai2 haa5/);
  assert.doesNotMatch(markup, /私密內容/);
  const section = ConversationSection(props)!;
  const buttons = React.Children.toArray(section.props.children).filter(child => React.isValidElement(child) && child.type === "button");
  assert.equal(buttons.length, 3);
  (buttons[0] as React.ReactElement<{onClick: () => void}>).props.onClick();
  assert.equal(opened, "睇下");
  const example = renderToStaticMarkup(React.createElement(ConversationSection, {...props, term: opened}));
  assert.match(example, /<strong[^>]*>睇下<\/strong>/);
  assert.match(example, /Have a look at this clip first/);
  assert.equal(renderToStaticMarkup(React.createElement(ConversationSection, {...props, lang: "zh-CN"})), "");
});
