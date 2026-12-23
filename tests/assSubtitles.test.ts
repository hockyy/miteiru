import assert from "node:assert/strict";
import {test} from "node:test";
import {parseAssEntries, parseAssScript} from "../main/helpers/assSubtitles";

const script = [
  "[Script Info]",
  "PlayResX: 1280",
  "PlayResY: 720",
  "[V4+ Styles]",
  "Style: Default,Open Sans,40,&H80112233,&H00FFFFFF,&H00123456,&H7F010203,-1,0,0,0,95,100,1,0,1,2.5,3,2,30,40,50,1",
  "Style: Sign,Arial,22,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,-1,0,0,100,100,0,0,3,0,0,7,12,12,12,1",
  "[Events]",
  "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text"
].join("\r\n") + "\r\n";

test("ASS preserves overlapping events and layers, stable ties, custom margins and script resolution", () => {
  const parsed = parseAssScript(script + [
    "Dialogue: 1,0:00:03.20,0:00:06.03,Default,,0000,0,0,,Last",
    "Dialogue: 3,0:00:01.00,0:00:04.00,Sign,,4,0,25,,{\\an9\\pos(1200.5,52)\\fad(50,375)}A, B",
    "Dialogue: 0,0:00:01.00,0:00:04.00,Default,,0,0,0,,First\\Nline",
    "Comment: 0,0:00:01.00,0:00:04.00,Default,,0,0,0,,Ignored"
  ].join("\r\n"));
  assert.deepEqual([parsed.width, parsed.height], [1280, 720]);
  const [sign, first, last] = structuredClone(parsed).events;
  assert.deepEqual(parsed.events.map(({from, to, layer, text}) => [from, to, layer, text]), [
    [1000, 4000, 3, "A, B"], [1000, 4000, 0, "First\nline"], [3200, 6030, 1, "Last"]
  ]);
  assert.deepEqual([sign.marginL, sign.marginR, sign.marginV, sign.alignment], [4, 12, 25, 9]);
  assert.deepEqual(sign.position, {x: 1200.5, y: 52});
  assert.deepEqual(sign.fade, {in: 50, out: 375});
  assert.equal(sign.runs[0].style.borderStyle, 3);
  assert.deepEqual([first.marginL, first.marginR, first.marginV, first.alignment], [30, 40, 50, 2]);
  assert.equal(first.runs[0].style, last.runs[0].style);
  assert.deepEqual(first.runs[0].style, {
    font: "Open Sans", size: 40, color: "#3322117f", outlineColor: "#563412", shadowColor: "#03020180",
    bold: true, italic: false, underline: false, strikeout: false, scaleX: 95, scaleY: 100,
    spacing: 1, angle: 0, borderStyle: 1, outline: 2.5, shadow: 3
  });
});

test("inline overrides apply only to later text and reset to named or dialogue styles", () => {
  const [line] = parseAssScript(script + "Dialogue: 0,0:00:00.1,0:00:02.000,Default,,0,0,0,," +
    "a{\\fnMS Gothic\\fs45\\b0\\i1\\u1\\s1\\fscx110\\fscy120\\fsp2\\frz-15\\bord0\\shad1}b" +
    "{\\alpha&H40&\\1a&H00&\\c&H0000FF&\\3c&H00FF00&\\4c&HFF0000&}c{\\rSign}d{\\r}e").events;
  assert.equal(line.text, "abcde");
  assert.equal(line.runs.map((run) => run.text).join(""), line.text);
  const [a, b, c, d, e] = line.runs.map((run) => run.style);
  assert.deepEqual(b, {...a, font: "MS Gothic", size: 45, bold: false, italic: true, underline: true, strikeout: true,
    scaleX: 110, scaleY: 120, spacing: 2, angle: -15, outline: 0, shadow: 1});
  assert.deepEqual(c, {...b, color: "#ff0000", outlineColor: "#00ff00bf", shadowColor: "#0000ffbf"});
  assert.equal(d.size, 22);
  assert.equal(line.alignment, 2);
  assert.equal(e, a);
});

test("motion times are relative to the event and unsupported transformations stay isolated", () => {
  const [one, two] = parseAssScript(script + [
    "Dialogue: 0,0:00:01.20,0:00:03.50,Default,,0,0,0,,{\\move(-20,40,0,3)\\t(0,50,\\fs99)}A",
    "Dialogue: 0,0:00:02.00,0:00:04.00,Default,,0,0,0,,{\\move(10, 20, 30, 40, 250, 500)\\fade(255,0,255,0,100,1850,2000)}B"
  ].join("\n")).events;
  assert.equal(one.runs[0].style.size, 40);
  assert.deepEqual(one.move, {x1: -20, y1: 40, x2: 0, y2: 3, t1: 0, t2: 2300});
  assert.deepEqual(two.move, {x1: 10, y1: 20, x2: 30, y2: 40, t1: 250, t2: 500});
  assert.deepEqual(two.fade, {in: 100, out: 150});
});

test("SSA maps legacy alignment, custom field order, decimal colors and wrapping", () => {
  const result = parseAssScript([
    "[Script Info]", "PlayResY: 480", "WrapStyle: 2",
    "[V4 Styles]", "Format: Name, Fontname, PrimaryColour, Alignment, BackColour",
    "Style: Main,Serif,255,10,16711680",
    "[Events]", "Format: Marked, Style, Start, End, Text",
    "Dialogue: Marked=0,Main,0:00:00.5,0:00:03.01,a\\nb\\hc",
    "Dialogue: Marked=1,Main,0:00:01.5,0:00:03.01,{\\a5\\q0}d\\ne"
  ].join("\n"));
  assert.deepEqual([result.width, result.height], [640, 480]);
  const [a, b] = result.events;
  assert.deepEqual([a.from, a.to, a.layer, a.text, a.alignment, a.noWrap], [500, 3010, 0, "a\nb\u00a0c", 5, true]);
  assert.equal(a.runs[0].style.color, "#ff0000");
  assert.equal(a.runs[0].style.outlineColor, "#0000ff");
  assert.deepEqual([b.text, b.alignment, !!b.noWrap], ["d e", 7, false]);
});

test("both paths omit drawings, invalid attachments and malformed lines, retaining commas and literal text", () => {
  const source = [
    "Format: End, Start, Text",
    "Dialogue: 0:00:02,0:00:01,{\\p1}m 0 0 l 10 10",
    "Dialogue: 0:00:03,0:00:01,one{\\p1}m 0 0{\\c&HFF&}l 3 3{\\p0}, two{\\p1}m 5 5{\\r}\\N<i>three</i>",
    "Dialogue: 0:00:01,0:00:02,backward", "Dialogue: broken", "Dialogue: wrong,0:00:01,bad",
    "[Fonts]", "fontname: SomeFont.ttf", "Dialogue: 0,0:00:01,0:00:05,Default,,0,0,0,,attachment"
  ].join("\n");
  const expected = "one, two\n<i>three</i>";
  assert.deepEqual(parseAssEntries(source), [{id: "0", from: 1000, to: 3000, text: expected}]);
  const parsed = parseAssScript(source);
  assert.deepEqual(parsed.events.map((event) => event.text), [expected]);
  assert.equal(parsed.events[0].runs.map((run) => run.text).join(""), expected);
  assert.equal(JSON.stringify(parsed).includes("attachment"), false);
});

test("only original ASS sends font bytes through the worker alongside the dialogue", () => {
  const source = script + "Dialogue: 0,0:00:01,0:00:02,Default,,0,0,0,,Test\n[Fonts]\nfontname: cover.ttf\n!!%!!!";
  const parsed = structuredClone(parseAssScript(source));
  assert.deepEqual(parsed.fonts, [{name: "cover.ttf", data: Uint8Array.of(0, 1, 0, 0)}]);
  assert.deepEqual(parsed.events.map(e => e.text), ["Test"]);
  assert.deepEqual(parseAssEntries(source), [{id: "0", from: 1000, to: 2000, text: "Test"}]);
});
