import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {afterEach, beforeEach, test} from "node:test";
import {validateInfographic, type InfographicContent} from "../main/infographic/model";
import {paintInfographic} from "../renderer/utils/paintInfographic";
import {breakdown} from "../renderer/utils/paintInfographicTree";
import {createRadicalLoader} from "../renderer/utils/radicals/data";
import {
  alignReading, breakLines, compose, furigana, lineCuts, linkMeanings, placeEdits, placeWords, sentenceCuts,
} from "../renderer/utils/paintInfographicText";

type Box = {x0: number; y0: number; x1: number; y1: number};
type Ink = Box & {text: string; font: string; color: string};

/** Square kana and kanji, narrower Latin. Enough to check the layout. Real fonts are checked on native exports. */
class FakeCanvas {
  lang = "";
  inks: Ink[] = [];
  shapes: (Box & {color: unknown})[] = [];
  pictures: number[][] = [];
  private sides = [300, 150];
  private context = new FakeContext(this);
  get width() { return this.sides[0]; }
  set width(value) { this.resize(0, value); }
  get height() { return this.sides[1]; }
  set height(value) { this.resize(1, value); }
  private resize(side: number, value: number) {
    this.sides[side] = value;
    this.inks = [];
    this.shapes = [];
  }
  getContext() { return this.context; }
}

class FakeContext {
  font = ""; fontKerning = ""; textRendering = ""; textAlign = "left"; textBaseline = "";
  fillStyle: unknown = ""; strokeStyle: unknown = ""; lineWidth = 1; lineCap = ""; lineJoin = ""; imageSmoothingQuality = "";
  private points: number[][] = [];
  private last = "";
  constructor(readonly canvas: FakeCanvas) {}
  get size() { return Number(/([\d.]+)px/.exec(this.font)[1]); }
  measureText(text: string) {
    const width = Array.from(text).reduce((sum, letter) => sum + (/\p{M}/u.test(letter) ? 0 : letter > "\u2e7f" ? 1 : .55), 0) * this.size;
    return {width, actualBoundingBoxLeft: 0, actualBoundingBoxRight: width,
      actualBoundingBoxAscent: this.size * .8, actualBoundingBoxDescent: this.size * .1};
  }
  fillText(text: string, x: number, y: number) {
    this.last = text;
    const {width} = this.measureText(text);
    const left = this.textAlign === "center" ? x - width / 2 : x;
    assert.ok(Number.isFinite(left + y), `position of ${text}`);
    if (text.trim()) this.canvas.inks.push({
      text, font: this.font, color: String(this.fillStyle), x0: left, x1: left + width, y0: y - this.size * .75, y1: y + this.size * .05,
    });
  }
  clearRect() { this.last = ""; }
  // An unassigned character and one no font covers both paint the empty box.
  getImageData() { return {data: [/[\u2fdf\u{30edd}]/u.test(this.last) ? 0 : 1 + this.last.codePointAt(0)]}; }
  beginPath() { this.points = []; }
  moveTo(...point: number[]) { this.points.push(point); }
  lineTo(...point: number[]) { this.points.push(point); }
  arc(x: number, y: number, radius: number) { this.points.push([x - radius, y - radius], [x + radius, y + radius]); }
  roundRect(x: number, y: number, width: number, height: number) { this.points.push([x, y], [x + width, y + height]); }
  setLineDash() {}
  createLinearGradient() {
    const colors: string[] = [];
    return {colors, addColorStop: (_at: number, color: string) => colors.push(color)};
  }
  drawImage(_image: unknown, ...where: number[]) { this.canvas.pictures.push(where); }
  private shape(color: unknown) {
    const [xs, ys] = [0, 1].map(side => this.points.map(point => point[side]));
    this.canvas.shapes.push({color, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys)});
  }
  fill() { this.shape(this.fillStyle); }
  stroke() { this.shape(this.strokeStyle); }
}

let loaded: string[] = [];
const real = Object.getOwnPropertyDescriptor(globalThis, "document");
beforeEach(() => {
  loaded = [];
  Object.defineProperty(globalThis, "document", {configurable: true, value: {
    createElement: () => new FakeCanvas(), fonts: {load: async (font: string) => { loaded.push(font); return []; }},
  }});
});
afterEach(() => {
  if (real) Object.defineProperty(globalThis, "document", real);
  else delete (globalThis as {document?: unknown}).document;
});

const credits = ["JMdict & KANJIDIC2 © EDRDG · adapted · CC BY-SA 4.0"];
const localData = createRadicalLoader(async path => ({
  ok: true, json: async () => JSON.parse(readFileSync(resolve(__dirname, "../renderer/public" + path), "utf8")),
}));
async function paint(content: InfographicContent, options: {image?: object; credits?: string[]} = {}) {
  assert.deepEqual(validateInfographic(content), []);
  return await paintInfographic(content, {credits, ...options} as {credits: string[]}, localData) as unknown as FakeCanvas;
}
/** Everything written on the sheet except the link numbers. */
const drawn = (canvas: FakeCanvas) => canvas.inks.map(ink => ink.text).filter(text => !/^\d+$/.test(text)).join("");
const bare = (text: string) => text.replace(/\s/g, "");

const room: InfographicContent = {
  kind: "sentence", source: "部屋が散らかっている。", reading: "へやがちらかっている。", meaning: "The room is messy.",
  words: [
    {text: "部屋", reading: "へや", meaning: "room", role: "noun"}, {text: "が", meaning: "marks the subject", role: "particle"},
    {text: "散らかって", reading: "ちらかって", meaning: "messy"}, {text: "いる", meaning: "is"},
  ],
  grammar: [
    {text: "散らかっている", explanation: "It got messy earlier, and it still is."},
    {text: "部屋が", explanation: "Names what is messy.", parent: 0},
  ],
  characters: [
    {text: "部", meaning: "section", on: ["ブ"], components: ["咅", "阝"], radical: "邑", mandarin: ["bù"], jyutping: ["bou6"]},
    {text: "屋", meaning: "house, shop", kun: ["や"], on: ["オク"], mandarin: ["wū"], jyutping: ["uk1"]},
    {text: "散", reading: "ち", meaning: "scatter", kun: ["ち.る", "ち.らす"], on: ["サン"]},
  ],
  memory: "Papers scatter until someone picks them up.",
};
const review: InfographicContent = {
  kind: "sentence", source: "昨日は庭で作業をしていました。", meaning: "I was working in the garden yesterday.",
  review: {
    attempt: "昨日は庭で作業をしています。", summary: "Only the time needs to change.",
    edits: [{before: "しています", after: "していました", explanation: "Yesterday is over, so use the past."}],
  },
};
const place = (text: string, {start, end}: {start: number; end: number}) => [text.slice(start, end), start];

test("a reading is divided only when the written kana allow a single answer", () => {
  assert.deepEqual(alignReading("散らかって", "ちらかって"), [{start: 0, end: 1, text: "ち"}]);
  assert.deepEqual(alignReading("部屋", "ヘヤ"), [{start: 0, end: 2, text: "へや"}]);
  assert.deepEqual(alignReading("3月、雨", "さんがつ、あめ").map(ruby => ruby.text), ["さんがつ", "あめ"]);
  // はは + は + はな, or は + は + ははな.
  assert.equal(alignReading("母は花が", "ははははなが"), undefined);
  assert.equal(alignReading("猫が", "ねこを"), undefined);
});

test("word readings win, the full reading fills the rest and unknown kanji stay bare", () => {
  const words = placeWords(room.source, [{text: "部屋", reading: "へや", meaning: "room"}]);
  assert.deepEqual(furigana(room, words), {complete: true,
    rubies: [{start: 0, end: 2, text: "へや"}, {start: 3, end: 4, text: "ち"}]});
  assert.equal(furigana({source: room.source}, words).complete, false);
});

test("a meaning is linked only when the translation has it once for a single word", () => {
  const link = (translation: string, ...meanings: string[]) => {
    const words = meanings.map((meaning, i) => ({start: i, end: i + 1, number: i + 1, word: {text: "語", meaning}}));
    return linkMeanings(translation, words).map(({start, end, number}) => [translation.slice(start, end), number]);
  };
  assert.deepEqual(link("The room is messy.", "Room", "messy", "to be"), [["room", 1], ["messy", 2]]);
  assert.deepEqual(link("The fox saw a fox.", "fox"), []);
  assert.deepEqual(link("Two foxes ran.", "fox", "foxes", "ran", "ran"), [["foxes", 2]]);
  assert.deepEqual(link("My little brother left.", "brother", "little brother"), [["little brother", 2]]);
});

test("lines follow Japanese rules and never strand a particle or a last word", () => {
  const lines = (text: string, max: number, cuts = lineCuts(text)) => breakLines(text, cuts, (from, to) => to - from, max)
    .lines.map(({start, end}) => text.slice(start, end));
  // 「ちょっ cannot be divided, so four is the narrowest line that can follow the rules.
  for (let max = 4; max < 20; max++) {
    const rows = lines("彼女は「ちょっと待って。」と言った、けれども。", max);
    assert.equal(rows.join(""), "彼女は「ちょっと待って。」と言った、けれども。");
    for (const row of rows) {
      assert.ok(row.length <= max);
      assert.doesNotMatch(row, /^[、。」っょ]|「$/);
    }
  }
  // A full first line would leave "is." alone on the second.
  const [first, second, ...rest] = lines("it got messy and it still is.", 27);
  assert.ok(first.length >= 12 && second.length >= 12 && !rest.length);
  const rain = "昨日は雨が降ったので、家で本を読む。";
  const words = placeWords(rain, [{text: "雨", meaning: "rain"}, {text: "が", meaning: "subject", role: "particle"},
    {text: "降った", meaning: "fell"}, {text: "ので", meaning: "because", role: "connector"}]);
  assert.deepEqual(lines(rain, 11, sentenceCuts(rain, words, [])), ["昨日は雨が降ったので、", "家で本を読む。"]);
});

test("each edit finds its own place, and a repeated phrase is never guessed", () => {
  const {attempt} = review.review;
  const [{before, after}] = placeEdits(review.review, review.source);
  assert.deepEqual([place(attempt, before[0]), place(review.source, after[0])], [["しています", 8], ["していました", 8]]);
  const edit = (tried: string, fixed: string, ...edits: {before?: string; after?: string}[]) =>
    placeEdits({attempt: tried, edits: edits.map(row => ({...row, explanation: "x"}))}, fixed)
      .map(row => [row.before.map(span => span.start), row.after.map(span => span.start)]);
  // Only the second は differs.
  assert.deepEqual(edit("私は本は読む", "私は本を読む", {before: "は", after: "を"}), [[[3], [3]]]);
  // Both differ, but another edit claims the second one.
  assert.deepEqual(edit("友達は来て、私は寝た", "友達が来て、寝た", {before: "は", after: "が"}, {before: "私は"}), [[[2], [2]], [[6], []]]);
  assert.deepEqual(edit("はは", "がが", {before: "は", after: "が"}), [[[], []]]);
  assert.deepEqual(edit("昨日庭で寝ます", "昨日庭で寝ました", {before: "昨日 … ます", after: "昨日…ました"}), [[[0, 5], [0, 5]]]);
});

test("the whole sheet is drawn inside its margins with every font loaded first", async () => {
  const canvas = await paint(room);
  assert.equal(canvas.width, 1080);
  assert.ok(Number.isInteger(canvas.height));
  assert.deepEqual(loaded.map(font => /"(.+)"/.exec(font)[1]), ["Nunito Variable", "Noto Sans JP Variable", "Noto Sans SC Variable"]);
  const text = bare(drawn(canvas));
  for (const part of [room.meaning, room.memory, ...credits, ...room.words.flatMap(word => [word.text, word.meaning, word.reading ?? ""]),
    ...room.grammar.flatMap(row => [row.text, row.explanation]), "咅", "邑", "bou6", "ち·らす", "Cantonese"]) {
    assert.ok(text.includes(bare(part)), part);
  }
  checkBounds(canvas);
});

function checkBounds(canvas: FakeCanvas) {
  for (const ink of canvas.inks) {
    assert.ok(ink.x0 >= 32 && ink.x1 <= 1048 && ink.y0 >= 0 && ink.y1 <= canvas.height, `${ink.text} is cut off`);
    for (const other of canvas.inks) {
      const apart = ink === other || Math.min(ink.x1, other.x1) - Math.max(ink.x0, other.x0) < 1
        || Math.min(ink.y1, other.y1) - Math.max(ink.y0, other.y0) < 1;
      assert.ok(apart, `${ink.text} touches ${other.text}`);
    }
  }
  for (const shape of canvas.shapes) assert.ok(shape.x0 >= 0 && shape.x1 <= 1080 && shape.y1 <= canvas.height);
}

test("phrase cards keep shared word numbers, natural pairs, longer phrases and the existing trees", async () => {
  const content: InfographicContent = {...room, comparisons: [
    {text: "部屋", meaning: "room", entries: [
      {language: "zh-Hans", text: "房间", reading: "fángjiān"},
      {language: "zh-Hant", text: "房間", reading: "fángjiān"},
      {language: "yue", text: "房", reading: "fong2"},
      {language: "vi", text: "ca\u0306n pho\u0300ng", explanation: "Use căn before phòng."},
    ]},
    {text: "散らかっている", meaning: "is messy", reading: "ちらかっている", entries: [
      {language: "yue", text: "好亂", reading: "hou2 lyun6"},
      {language: "vi", text: "đồ đạc để lộn xộn khắp nơi"},
      {language: "ja", text: "散らかってる", reading: "ちらかってる", explanation: "Spoken contraction."},
    ]},
  ]};
  const canvas = await paint(content);
  checkBounds(canvas);
  const at = (word: string) => canvas.inks.find(ink => ink.text === word);
  assert.ok(loaded.some(font => font.includes("Noto Sans TC")));
  assert.match(at("房间").font, /px "Noto Sans SC/);
  assert.match(at("房間").font, /px "Noto Sans TC/);
  assert.equal(at("房间").y0, at("房間").y0);
  assert.ok(at("房间").x1 < at("房間").x0);
  assert.ok(at("房") && at("căn phòng"));
  assert.ok(bare(drawn(canvas)).includes("đồđạcđểlộnxộnkhắpnơi"));
  const numbers = canvas.inks.filter(ink => ink.y0 > at("Across languages").y0 && ink.y0 < at("Grammar").y0 && /^\d+$/.test(ink.text));
  assert.deepEqual(numbers.map(ink => ink.text), ["1", "3", "4"]);
  assert.ok(at("Radical"));
  const hidden = await paint({...content, layout: {showReadings: false}});
  assert.doesNotMatch(drawn(hidden), /fángjiān|hou2|ちらかってる/);
  assert.match(drawn(hidden), /căn phòng/);
});

test("a Vietnamese phrase needs no separate reading, character card or word-by-word link", async () => {
  const base: InfographicContent = {kind: "word", source: "部屋", meaning: "room"};
  assert.deepEqual((await paint(base)).inks, (await paint({...base, comparisons: []})).inks);
  const sheet = await paint({...base, comparisons: [{text: "部屋", meaning: "room", entries: [{language: "vi", text: "căn phòng"}]}]});
  assert.match(drawn(sheet), /Vietnamese.*căn phòng/);
  const left = sheet.inks.findLast(ink => ink.text === "部屋");
  const right = sheet.inks.find(ink => ink.text === "căn phòng");
  assert.equal(sheet.inks.find(ink => ink.text === "Japanese").y0, sheet.inks.find(ink => ink.text === "Vietnamese").y0);
  assert.ok(Math.abs(left.y0 - right.y0) < 2, "Japanese and Latin baselines differ by 3% of the 60 px type size");
  assert.ok(left.x1 < right.x0);
  assert.doesNotMatch(drawn(sheet), /Kanji|Radical|Word links/);
  checkBounds(sheet);
});

test("a shared reading is set above its whole word, apart from the dictionary readings", async () => {
  const {inks} = await paint({...room, words: room.words.slice(0, 1), characters: room.characters.slice(0, 2)});
  assert.equal(inks.filter(ink => ink.text === "Word").length, 2);
  assert.ok(!inks.some(ink => ink.text.startsWith("In this")));
  // Once in the word list. Everywhere else the kana sit above 部屋, letter by letter.
  assert.equal(inks.filter(ink => ink.text === "へや").length, 1);
  assert.equal(inks.filter(ink => ink.text === "へ").length, 3);
});

test("the Japanese tree checks position, alternate forms, repeated parts and the complete authored list", async () => {
  const data = await localData();
  const tree = (text: string, radical?: string, components?: string[]) => {
    const info = breakdown({text, radical, components, meaning: "test"}, data);
    if (!info?.glyphs.length) return;
    return {glyphs: info.glyphs, marked: info.marked, radical: info.radical, groups: info.tree.children.map(child => child.children.length)};
  };
  assert.deepEqual(tree("部", "邑", ["咅", "阝"]), {glyphs: ["咅", "阝"], marked: 1, radical: "邑", groups: [0, 0]});
  assert.equal(tree("降", "阜").marked, 0);
  assert.equal(tree("屋", undefined, ["尸", "至"]).marked, 0);
  assert.equal(tree("部", "阜", ["咅", "阝"]).marked, -1);
  assert.deepEqual(tree("散", "攴"), {glyphs: ["龷", "⺝", "攵"], marked: 2, radical: "攴", groups: [2, 0]});
  assert.deepEqual(tree("林", "木", ["木", "木"]), {glyphs: ["木", "木"], marked: -1, radical: "木", groups: [0, 0]});
  assert.deepEqual(tree("自", "自", ["㇒", "目"]), {glyphs: ["㇒", "目"], marked: -1, radical: "自", groups: [0, 0]});
  assert.equal(tree("部", "邑", ["阝", "咅"]), undefined);
  assert.equal(tree("屋", "尸", ["尸"]), undefined);
  assert.equal(tree("雨", "雨"), undefined);
  assert.equal(breakdown(room.characters[0], undefined), undefined);
});

test("unverified parts and conflicting radical text stay editable without a false branch or label", async () => {
  const content: InfographicContent = {kind: "kanji", source: "部", meaning: "section",
    characters: [{...room.characters[0], radical: "阜", components: ["口", "月"]}]};
  const canvas = await paint(content);
  assert.ok(drawn(canvas).includes("Notes口月阜"));
  assert.doesNotMatch(drawn(canvas), /Radical|阝|邑/);
  assert.equal(canvas.inks.filter(ink => ink.font.includes("86px")).length, 0);
  const offline = await paintInfographic(room, {credits}, async () => { throw new Error("No asset"); }) as unknown as FakeCanvas;
  assert.ok(drawn(offline).includes("Notes咅阝邑"));
  assert.doesNotMatch(drawn(offline), /Radical/);
});

test("the same saved room lesson gains three trees without changing its text or attachment", async () => {
  const lesson = {...room, characters: [
    room.characters[0], {...room.characters[1], radical: "尸", components: ["尸", "至"]}, {...room.characters[2], radical: "攴"},
  ]};
  const saved = structuredClone(lesson);
  const image = {width: 1200, height: 900};
  const {inks, pictures} = await paint(lesson, {image});
  assert.deepEqual(lesson, saved);
  assert.deepEqual(pictures, (await paint({...lesson, characters: []}, {image})).pictures);
  assert.equal(inks.find(ink => ink.text === "部" && ink.font.includes("86px")).y0,
    inks.find(ink => ink.text === "屋" && ink.font.includes("86px")).y0);
  for (const [root, first, second, marked] of [["部", "咅", "阝", "阝"], ["屋", "尸", "至", "尸"], ["散", "龷", "攵", "攵"]]) {
    const head = inks.find(ink => ink.text === root && ink.font.includes("86px"));
    const [left, right] = [first, second].map(text => inks.find(ink => ink.text === text && ink.font.includes("68px")));
    assert.ok(head.y1 < left.y0 && left.y0 === right.y0 && left.x1 < right.x0);
    const highlight = first === marked ? left : right;
    assert.equal(highlight.color, "#ffffff");
    assert.ok(inks.some(ink => ink.text === "Radical" && ink.y0 > highlight.y1 && ink.y0 < highlight.y1 + 60 &&
      ink.x0 < highlight.x1 && ink.x1 > highlight.x0));
  }
  assert.equal(inks.filter(ink => ink.text === "Radical").length, 3);
  assert.ok(inks.some(ink => ink.text === "邑") && inks.some(ink => ink.text === "攴"));
  assert.ok(!inks.some(ink => ink.text === "Parts"));
});

test("compact, repeated and crowded trees stay legible inside their cards", async () => {
  const single = {text: "屋", meaning: "house", radical: "尸"};
  const compact = await paint({kind: "kanji", source: "屋", meaning: "house", characters: [single]});
  assert.ok(drawn(compact).includes("屋尸至Radical"));
  const many = await paint({kind: "word", source: "林熏", meaning: "sample", characters: [
    {text: "林", meaning: "grove", radical: "木"}, {text: "熏", meaning: "smoke", radical: "火"},
  ]});
  const leaves = many.inks.filter(ink => ink.font.includes("68px"));
  assert.equal(leaves.length, 10);
  assert.ok(leaves.slice(0, 2).every(ink => ink.text === "木" && ink.color !== "#ffffff" && ink.x1 <= 494));
  for (const [i, ink] of leaves.slice(2).entries()) {
    assert.ok(ink.x0 >= 586 && ink.x1 <= 988 && ink.y1 < many.height);
    if (i) assert.ok(ink.y0 > leaves[i + 1].y1);
  }
});

test("a marked letter is composed and drawn on its own, so its macron stays above it", async () => {
  assert.equal(compose("wu\u0304 か\u3099 神"), "wū が 神");
  for (const mandarin of ["wū", "wu\u0304"]) {
    const {inks} = await paint({...room, characters: [{...room.characters[1], mandarin: [mandarin]}]});
    assert.ok(inks.some(ink => ink.text === "ū" && /px "Noto Sans JP/.test(ink.font)));
    assert.ok(!inks.some(ink => ink.text.length > 1 && /ū|\u0304/.test(ink.text)));
  }
});

test("absent settings mean readings shown and an Auto color", async () => {
  const hero = async (content: InfographicContent) => (await paint(content)).shapes[0].color;
  assert.equal(await hero(room), await hero({...room, layout: {theme: "sun", showReadings: true}}));
  const kanji: InfographicContent = {kind: "kanji", source: "屋", meaning: "house"};
  assert.equal(await hero(kanji), await hero({...kanji, layout: {theme: "sky"}}));
  assert.equal(await hero(review), await hero({...review, layout: {theme: "sky"}}));
  assert.notEqual(await hero(room), await hero({...room, layout: {theme: "ink"}}));
  const shown = await paint(room);
  const hidden = await paint({...room, layout: {showReadings: false}});
  assert.equal(drawn(shown), drawn(await paint({...room, layout: {}})));
  assert.ok(drawn(shown).includes("ちらかって"));
  assert.ok(!drawn(hidden).includes("ちらかって"));
  assert.ok(drawn(hidden).includes("ち·らす"), "dictionary readings stay");
});

test("a Practice review joins the original wording to the correction and leaves both unchanged", async () => {
  const frozen = structuredClone(review);
  for (const part of [frozen, frozen.review, frozen.review.edits, ...frozen.review.edits]) Object.freeze(part);
  const {inks, shapes} = await paint(frozen);
  assert.deepEqual(frozen, review);
  const text = inks.map(ink => ink.text).join("");
  for (const part of ["Your try", "Suggested", review.review.summary, "しています", "していました"]) assert.ok(bare(text).includes(bare(part)), part);
  const [tried, fixed] = ["Your try", "Suggested"].map(title => inks.find(ink => ink.text === title));
  assert.ok(tried.y1 < fixed.y0);
  // One number on both sentences and on the stroke between the two phrases.
  assert.equal(inks.filter(ink => ink.text === "1").length, 3);
  const pair = ["しています", "していました"].map(phrase => inks.find(ink => ink.text === phrase));
  const boxes = pair.map(ink => shapes.filter(box => box.x0 <= ink.x0 && box.x1 >= ink.x1 && box.y0 <= ink.y0 && box.y1 >= ink.y1).at(-1));
  assert.notEqual(boxes[0].color, boxes[1].color);
  assert.ok(shapes.some(({color, x0, x1}) => (color as {colors?: string[]}).colors?.length === 2 && x0 >= boxes[0].x1 && x1 <= boxes[1].x0));
});

test("insertions, removals and a correct try each say what they are", async () => {
  const with_ = (attempt: string, edits: InfographicContent["review"]["edits"]) => paint({...review, review: {attempt, edits}});
  const changed = drawn(await with_("昨日は庭に作業していました。", [
    {after: "を", explanation: "Mark the object."}, {before: "に", explanation: "Not needed here."}]));
  assert.ok(changed.includes("Add") && changed.includes("Leave out"));
  const right = drawn(await with_(review.source, [{before: "庭で", explanation: "Good particle."}]));
  assert.ok(right.includes("Your try works") && !right.includes("Suggested"));
  assert.ok(!right.includes("Leave out"));
});

test("a picture is shown whole and its caption needs a picture", async () => {
  const captioned = {...room, imageCaption: "Books everywhere."};
  assert.ok(!drawn(await paint(captioned)).includes("Books"));
  for (const [width, height] of [[1600, 900], [400, 3000], [90, 90]]) {
    const canvas = await paint(captioned, {image: {width, height}});
    const [x, , w, h] = canvas.pictures[0];
    assert.ok(Math.abs(w / h - width / height) < .01 && x >= 0 && x + w <= 1080 && h <= 1440);
    assert.ok(drawn(canvas).includes("Books everywhere."));
  }
  await assert.rejects(paint(room, {image: {width: 0, height: 0}}), /Replace or remove it/);
});

test("a glyph no font has is reported, and never leaves half a kanji", async () => {
  await assert.rejects(paint({...room, memory: "Like 𰻝."}), /can draw 𰻝\. Replace it/);
  const parts = {...room, characters: [{...room.characters[0], components: ["咅", "𰻝"]}]};
  assert.doesNotMatch(drawn(await paint(parts)), /咅|𰻝|Parts/);
});

test("the sheet grows with its content and names what to shorten past the limit", async () => {
  const short = await paint({kind: "kanji", source: "屋", meaning: "house", characters: [{...room.characters[1], memory: "A roof."}]});
  assert.ok(short.height < (await paint(room)).height);
  const wide = Array.from({length: 6}, () => "あ".repeat(9) + "." + "い".repeat(8));
  const packed: InfographicContent = {
    kind: "sentence", source: "部屋散弟続気", meaning: "messy ".repeat(26).trim(),
    grammar: Array.from({length: 8}, (_, i) => ({text: "部屋".repeat(20), explanation: "word ".repeat(21).trim(), ...(i && {parent: i - 1})})),
    characters: Array.from("部屋散弟続気", text => ({text, meaning: "part ".repeat(12).trim(), kun: wide,
      on: wide.map(() => "ア".repeat(18)), memory: "word ".repeat(19).trim()})),
  };
  await assert.rejects(paint(packed), /px tall, and the limit is 16,000\. .*Kanji takes the most room/);
});
