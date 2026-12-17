import assert from "node:assert/strict";
import {test} from "node:test";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {cantonesePhrases, japanesePhrases} from "../main/dictionary/learnerPhrases";
import {cantoneseSpoken, japaneseSpoken} from "../main/dictionary/spoken";
import ja from "../main/dictionary/spoken/jaPhrases.json";
import yue from "../main/dictionary/spoken/yuePhrases.json";
import {conversationFor, phraseLinks, subtitlePhraseAt} from "../renderer/components/Meaning/relatedPhrases";
import {ConversationSection} from "../renderer/components/Meaning/MeaningBox/components/ConversationSection";
import {subtitleWords} from "../renderer/components/Subtitle/SubtitleWords";
import {defaultLearningStyling} from "../renderer/utils/CJKStyling";

const wordsIn = (...parts: string[]) => parts.map(origin => ({origin}));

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
        assert.equal(row.reading.split(" ").length, Array.from(s).length, s);
      }
    }
    for (const [term, links] of Object.entries(phraseLinks[lang])) {
      assert.deepEqual(conversationFor(lang, term)?.related.map(item => item.phrase.surface), links);
      for (const link of links) assert.ok(phrases.has(link) && link.includes(term), link);
    }
  }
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
