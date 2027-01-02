import assert from "node:assert/strict";
import {test, type TestContext} from "node:test";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {parseAssScript} from "../main/helpers/assSubtitles";
import {AssSubtitle, assText} from "../renderer/components/Subtitle/AssSubtitle";
import {assOpacity, assPlacement, assWords} from "../renderer/components/Subtitle/assPresentation";
import {activeLineIndicesAt, findLineIndexAt, Line, SubtitleContainer} from "../renderer/components/Subtitle/DataStructures";
import {PlaybackClock} from "../renderer/utils/playbackClock";

function mockGlobal(t: TestContext, name: string, value: unknown) {
  const saved = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, {configurable: true, value});
  t.after(() => {
    if (saved) Object.defineProperty(globalThis, name, saved);
    else Reflect.deleteProperty(globalThis, name);
  });
}

const header = "[Script Info]\nPlayResX: 640\nPlayResY: 360\n[Events]\n";
const main = header + [
  "Dialogue: 0,0:00:01.00,0:00:05.00,Default,,0,0,0,,[音楽] 食{\\1c&H0000FF&}べた\\Nよ",
  "Dialogue: 2,0:00:02.00,0:00:03.00,Default,,0,0,0,,{\\an7\\pos(160,90)}駅",
].join("\n");
const translation = header + "Dialogue: 0,0:00:01.00,0:00:05.00,Default,,0,0,0,,{\\i1}I ate. <script>literal</script>";

test("original tracks keep overlaps and shifts without applying the main dictionary to the translation", async t => {
  mockGlobal(t, "window", {miteiru: {parseSubtitle: async (path: string) => ({
    type: "ass", content: path === "ja.ass" ? main : translation
  })}});
  const previous = Line.removeHearingImpairedFlag;
  t.after(() => { Line.removeHearingImpairedFlag = previous; });
  Line.removeHearingImpairedFlag = true;
  const primary = await SubtitleContainer.create("ja.ass", "ja", true, true);
  const secondary = await SubtitleContainer.create("en.ass", "ja", true, true);
  assert.equal(primary.lines[0].text, "[音楽] 食べた\nよ");
  assert.deepEqual(activeLineIndicesAt(primary.lines, 2000), [0, 1]);
  assert.deepEqual(activeLineIndicesAt(primary.lines, 3000), [0]);
  assert.equal(findLineIndexAt(primary.lines, 3100), 0);
  assert.deepEqual(activeLineIndicesAt(primary.lines, 5000), []);

  const clock = new PlaybackClock();
  const draw = (primaryShift = 0, secondaryShift = 0) => renderToStaticMarkup(React.createElement(AssSubtitle,
    {clock, primary, secondary, primaryShift, secondaryShift, setMeaning() {}}));
  clock.set(2);
  const both = draw();
  assert.match(both, /left:25%;top:25%/);
  assert.match(both, /color:#ff0000/);
  assert.match(both, /font-style:italic/);
  assert.match(both, /&lt;script&gt;literal&lt;\/script&gt;/);
  assert.match(both, /<button/);
  assert.equal(both.match(/position:absolute/g)?.length, 2, "shared bottom edge stacks dialogue, sign has its own position");
  assert.doesNotMatch(draw(1500), /<button|駅/);
  assert.doesNotMatch(draw(0, 1500), /I ate/);
  clock.preview(5);
  assert.equal(draw(), "");
  clock.cancelPreview();
  assert.equal(draw(), both);
});

test("a primary word split across ASS runs has one hit target and normal lookup, copy and save actions", t => {
  const copied: string[] = [], lookedUp: string[] = [], saved: string[] = [];
  mockGlobal(t, "navigator", {clipboard: {writeText: async (term: string) => { copied.push(term); }}});
  const event = parseAssScript(main).events[0];
  const content = [{origin: "音楽", basicForm: "*"}, {origin: "食べた", basicForm: "食べる"}, {origin: "よ"}];
  const {children} = assText(event, 360, "ja", content, {
    setMeaning: term => lookedUp.push(term), changeLearningState: term => saved.push(term)
  });
  const buttons = children.filter((child): child is React.ReactElement<any> =>
    React.isValidElement(child) && child.type === "button");
  const word = buttons.find(b => b.props.children.map(span => span.props.children).join("") === "食べた");
  assert.equal(word.props.children.length, 2);
  word.props.onClick({shiftKey: false});
  word.props.onClick({shiftKey: true});
  let prevented = false;
  word.props.onContextMenu({preventDefault() { prevented = true; }});
  assert.equal(prevented, true);
  assert.deepEqual(lookedUp, ["食べる", "食べた"]);
  assert.deepEqual(copied, lookedUp);
  assert.deepEqual(saved, ["食べる"]);
  assert.equal(renderToStaticMarkup(React.createElement("div", {}, children)).replace(/<[^>]+>/g, ""), event.text);
  assert.equal(assWords("音楽", content, "ja")[0].lookup, "音楽");
  assert.equal(assWords("你好", [{origin: "你好", pinyin: "nǐ hǎo", basicForm: "other"}], "zh-CN")[0].lookup, "你好");
  // 边度 was saved in simplified characters, so a right click changes that word.
  const changed: string[] = [];
  const where = assText({...event, text: "边度", runs: [{...event.runs[0], text: "边度"}]}, 360, "yue", [{origin: "边度", basicForm: "邊度", jyutping: "bin1 dou6"}],
    {setMeaning() {}, changeLearningState: (text) => { changed.push(text); }, getLearningStateClass: (text) => text === "边度" ? "state2" : "state0"});
  (React.Children.toArray(where.children)[0] as React.ReactElement<any>).props.onContextMenu({preventDefault() {}});
  assert.deepEqual(changed, ["边度"]);
  // 左 typed for 咗 opens 咗.
  assert.equal(assWords("左", [{origin: "左", jyutping: "zo2", basicForm: "咗"}], "yue")[0].lookup, "咗");
});

test("position and fade follow script time on a seek", () => {
  const script = parseAssScript(header + "Dialogue: 1,0:00:01.00,0:00:05.00,Default,,0,0,0,," +
    "{\\an9\\move(0,0,640,360,0,2000)\\fad(400,500)}sign");
  const event = script.events[0];
  const middle = assPlacement(script, event, 2000);
  assert.deepEqual([middle.left, middle.top, middle.transform], ["50%", "50%", "translate(-100%, 0%)"]);
  assert.equal(assPlacement(script, event, 4000).left, "100%");
  assert.equal(assOpacity(event, 1200), 0.5);
  assert.equal(assOpacity(event, 2000), 1);
  assert.equal(assOpacity(event, 4750), 0.5);
});

test("an embedded face remeasures clickable text and keeps the authored family as fallback", t => {
  const measured: string[] = [];
  const canvas = {
    font: "",
    measureText() {
      measured.push(this.font);
      return {fontBoundingBoxAscent: this.font.includes("PrivateFace") ? 175 : 75, fontBoundingBoxDescent: 25};
    }
  };
  mockGlobal(t, "document", {createElement: () => ({getContext: () => canvas})});
  const event = parseAssScript(header + "Dialogue: 0,0:00:01,0:00:02,Default,,0,0,0,,{\\fnMy Font}Word").events[0];
  const draw = (family?: string) => {
    const {children} = assText(event, 100, "en", "Word", {setMeaning() {}}, () => family);
    const button = children[0] as React.ReactElement<any>;
    assert.equal(button.type, "button");
    return button.props.children[0].props.style;
  };
  assert.equal(draw().fontSize, "20cqh");
  const style = draw("PrivateFace");
  assert.equal(style.fontSize, "10cqh");
  assert.equal(style.fontFamily, '"PrivateFace", "My Font", var(--miteiru-subtitle-font, sans-serif)');
  assert.deepEqual(measured, ['100px "My Font", sans-serif', '100px "PrivateFace", "My Font", sans-serif']);
});
