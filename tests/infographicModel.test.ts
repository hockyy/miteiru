import assert from "node:assert/strict";
import {test} from "node:test";
import Ajv from "ajv";
import {
  applyPatches, infographicSchema, MAX_CANDIDATE_LENGTH, parseCandidate, validateInfographic,
  type InfographicContent, type InfographicReview, type Issue, type Patch
} from "../main/infographic/model";

const fox: InfographicContent = {kind: "kanji", source: "狐", meaning: "fox"};
const sentence: InfographicContent = {
  kind: "sentence", source: "狐と狐が走る。", meaning: "Two foxes run.",
  words: [{text: "狐", meaning: "fox"}, {text: "狐", meaning: "fox"}, {text: "走る", meaning: "run", reading: "はしる"}],
  grammar: [{text: "狐と狐が", explanation: "Marks the pair as the subject.", parent: 1},
    {text: "走る", explanation: "Describes what they do."}],
  characters: [{text: "狐", meaning: "fox", kun: ["きつね"], on: ["コ"]}]
};
const paths = (issues: Issue[]) => issues.map(issue => issue.path);

test("comparison groups span multiple links and support pairs, several languages and alternative expressions", () => {
  const entries = [
    {language: "ja", text: "へや", reading: "へや"},
    {language: "zh-Hans", text: "房间", reading: "fa\u0301ngjiān"},
    {language: "zh-Hant", text: "房間", reading: "fang2 jian1"},
    {language: "yue", text: "房", reading: "fong2"},
    {language: "yue", text: "房間", reading: "fong4 gaan1"},
    {language: "vi", text: "căn phòng", explanation: "Use căn before phòng."}
  ];
  const pairs = {kind: "sentence", source: "部屋が散らかっている。", meaning: "The room is messy.",
    words: [{text: "散らかって", meaning: "get messy"}, {text: "いる", meaning: "the state continues"}],
    comparisons: [{text: "部屋", meaning: "room", entries},
      {text: "散らかっている", meaning: "is messy", entries: [{language: "vi", text: "lộn xộn"}]}]};
  const check = new Ajv().compile(infographicSchema);
  assert.equal(check(pairs), true);
  assert.deepEqual(validateInfographic(pairs), []);
  const edited = applyPatches(pairs, [
    {op: "remove", path: "/comparisons/0/entries/0"},
    {op: "add", path: "/comparisons/1/entries/-", value: {language: "yue", text: "好亂", reading: "hou2 lyun6"}}
  ]);
  assert.deepEqual(edited.issues, []);
  assert.equal((edited.value as InfographicContent).comparisons[0].entries[0].language, "zh-Hans");
  assert.equal(pairs.comparisons[1].entries.length, 1);
  const changed = applyPatches(edited.value, [{op: "replace", path: "/source", value: "部屋がきれいだ。"}]);
  assert.deepEqual(paths(changed.issues), ["/words/0/text", "/words/1/text", "/comparisons/1/text"]);
});

test("ambiguous anchors, missing expressions, wrong scripts for readings and misplaced fields stay repairable", () => {
  const group = {text: "狐", meaning: "fox", entries: []};
  const invalid = {...sentence, comparisons: [group]};
  assert.equal(new Ajv().compile(infographicSchema)(invalid), false);
  assert.deepEqual(paths(validateInfographic(invalid)), ["/comparisons/0/entries", "/comparisons/0/text"]);
  const check = (entry: unknown) => validateInfographic({...fox, comparisons: [{...group, entries: [entry]}]});
  for (const [language, reading] of [["ja", "kitsune"], ["zh-Hant", "hu2 li6"], ["zh-Hans", "huli"],
    ["yue", "wu4 lei"], ["yue", "hú"], ["vi", "cao"]]) {
    assert.deepEqual(paths(check({language, text: "狐", reading})), ["/comparisons/0/entries/0/reading"]);
  }
  assert.deepEqual(paths(check({language: "other", text: "x", radical: "犬", explanation: "https://invalid.test"})),
    ["language", "radical", "explanation"].map(key => "/comparisons/0/entries/0/" + key));
  assert.deepEqual(check({language: "vi", text: "cáo"}), []);
});

const review: InfographicReview = {
  attempt: "昨日は庭で作業をしています。",
  summary: "Use the past tense for yesterday.",
  edits: [{before: "しています", after: "していました", explanation: "The work was in progress in the past."}]
};
const reviewed: InfographicContent = {
  kind: "sentence", source: "昨日は庭で作業をしていました。", meaning: "I was working in the garden yesterday.", review
};

test("one Practice try keeps its original attempt, prompt and correction independent of draft edits", () => {
  const parsed = parseCandidate(JSON.stringify(reviewed));
  assert.deepEqual(parsed, {value: reviewed, issues: []});
  const changed = applyPatches(reviewed, [
    {op: "replace", path: "/review/edits/0/explanation", value: "Use the past progressive."},
    {op: "remove", path: "/review/summary"}
  ]);
  assert.deepEqual(changed.issues, []);
  assert.deepEqual(changed.value, {...reviewed, review: {
    attempt: review.attempt, edits: [{...review.edits[0], explanation: "Use the past progressive."}]
  }});
  assert.deepEqual(reviewed, parsed.value);
  assert.notEqual((changed.value as InfographicContent).review.edits[0], review.edits[0]);
});

test("review edits allow insertions, removals, separated highlights and a correct try with no edits", () => {
  const check = new Ajv().compile(infographicSchema);
  for (const edits of [
    [], [{before: "は", explanation: "Omit the topic marker."}],
    [{after: "は", explanation: "Mark the topic."}],
    [{before: "昨日…しています", after: "昨日…していました", explanation: "Match the time phrase."}]
  ]) {
    const value = {...reviewed, review: {attempt: review.attempt, edits}};
    assert.equal(check(value), true);
    assert.deepEqual(validateInfographic(value), []);
  }
  const invalid = {...reviewed, review: {edits: [{explanation: "Missing both sides."}, {after: "は"}]}};
  assert.equal(check(invalid), false);
  assert.deepEqual(paths(validateInfographic(invalid)), ["/review/attempt", "/review/edits/0", "/review/edits/1/explanation"]);
  const repaired = applyPatches(invalid, [
    {op: "add", path: "/review/attempt", value: review.attempt},
    {op: "add", path: "/review/edits/0/before", value: "は"},
    {op: "add", path: "/review/edits/1/explanation", value: "Mark the topic."}
  ]);
  assert.deepEqual(repaired.issues, []);
});

test("Practice review bounds count code points and identify exact oversized or private fields", () => {
  const edit = {before: "𠮷".repeat(100), after: "吉".repeat(100), explanation: "a".repeat(200)};
  const valid = {attempt: "𠮷".repeat(320), summary: "a".repeat(220), edits: Array(8).fill(edit)};
  assert.deepEqual(validateInfographic({...reviewed, review: valid}), []);
  const invalid = {
    attempt: valid.attempt + "。", summary: valid.summary + "!", edits: [...valid.edits,
      {before: edit.before + "は", after: edit.after + "の", explanation: edit.explanation + "!"}],
    practiceId: "private"
  };
  assert.deepEqual(paths(validateInfographic({...reviewed, review: invalid})), [
    "/review/attempt", "/review/summary", "/review/edits", "/review/edits/8/before",
    "/review/edits/8/after", "/review/edits/8/explanation", "/review/practiceId"
  ]);
});

test("schema is JSON and agrees with the verifier on structural limits and required fields", () => {
  const check = new Ajv().compile(JSON.parse(JSON.stringify(infographicSchema)));
  for (const value of [fox, sentence, {kind: "word", source: "きつね", meaning: "fox"}]) {
    assert.equal(check(value), true);
    assert.deepEqual(validateInfographic(value), []);
  }
  for (const invalid of [null, [], {}, {...fox, kind: "book"}, {...fox, layout: {theme: "night"}},
    {...fox, layout: {showReadings: 1}}, {...fox, image: {}}, {...fox, meaning: "a".repeat(161)},
    {...fox, words: Array(13).fill({text: "狐", meaning: "fox"})}, {...fox, grammar: [{text: "狐"}]},
    {...fox, characters: [{text: "狐", meaning: "fox", on: [5]}]}]) {
    assert.equal(check(invalid), false);
    assert.ok(validateInfographic(invalid).length);
  }
});

test("counts Unicode code points, accepts kana and ideographic variants, never supplies absent readings", () => {
  for (const source of ["𠮷", "𠮷\u{e0100}", "〇"]) {
    const value = {...fox, source, characters: [{text: source, meaning: "test"}], memory: "𠮷".repeat(160)};
    assert.deepEqual(parseCandidate(JSON.stringify(value)), {value, issues: []});
  }
  assert.deepEqual(validateInfographic({...fox, kind: "word", source: "ｷﾂﾈ"}), []);
  for (const source of ["fox", "き", "狐狐", "々", "🐾"]) {
    assert.deepEqual(paths(validateInfographic({...fox, source})), ["/source"]);
  }
  assert.deepEqual(paths(validateInfographic({...fox, kind: "sentence", source: "123"})), ["/source"]);
});

test("returns a repairable draft and precise escaped paths without dropping good fields", () => {
  const value = {...fox, "extra/~": 1, reading: "\t", characters: [{text: "狐", on: [null]}],
    layout: {showReadings: "yes", width: 100}};
  const parsed = parseCandidate(JSON.stringify(value));
  assert.deepEqual(parsed.value, value);
  assert.deepEqual(paths(parsed.issues), ["/extra~1~0", "/reading", "/characters/0/meaning",
    "/characters/0/on/0", "/layout/showReadings", "/layout/width"]);
  assert.ok(parsed.issues.every(issue => issue.expected && issue.message && issue.code));
  const repaired = applyPatches(parsed.value, [
    {op: "remove", path: "/extra~1~0"}, {op: "remove", path: "/reading"},
    {op: "replace", path: "/characters/0/meaning", value: "fox"},
    {op: "replace", path: "/characters/0/on/0", value: "コ"},
    {op: "replace", path: "/layout", value: {showReadings: false}}
  ]);
  assert.deepEqual(repaired.issues, []);
  assert.deepEqual(repaired.value, {...fox, characters: [{text: "狐", meaning: "fox", on: ["コ"]}],
    layout: {showReadings: false}});
});

test("syntax diagnostics locate bad tokens and truncated JSON without leaking text", () => {
  for (const [raw, location] of [
    ['{\r\n  "狐": }', "line 2, column 8"], ['{"𠮷": [1, ]}', "line 1, column 11"],
    ['{"secret":"\\u00q0"}', "line 1, column 16"], ['{"secret":true', "line 1, column 15"],
    ['{"secret":null} []', "line 1, column 17"], ["", "line 1, column 1"]
  ]) {
    const {value, issues} = parseCandidate(raw);
    assert.equal(value, undefined);
    assert.equal(issues[0].code, "syntax");
    assert.ok(issues[0].message.includes(location), issues[0].message);
    assert.ok(!issues[0].message.includes("secret"));
  }
});

test("prevents links and invisible or malformed text at any depth", () => {
  for (const text of ["https://example.invalid", "file:///test", "data:image/png;base64,QQ==", "www.example.invalid",
    "  ", "\u200b", "\u202efox", "\ud800", "two\nlines"]) {
    const issues = validateInfographic({...fox, characters: [{text: "狐", meaning: "fox", memory: text}]});
    assert.deepEqual(paths(issues), ["/characters/0/memory"]);
  }
});

test("checks reading formats without requiring, guessing or changing readings", () => {
  const row = {text: "狐", meaning: "fox", kun: ["きつね"], on: ["コ"], mandarin: ["hú", "hu2"], jyutping: ["wu4"]};
  const content = {...fox, reading: "きつね", characters: [row]};
  assert.deepEqual(parseCandidate(JSON.stringify(content)), {value: content, issues: []});
  const marked = {text: "女", meaning: "woman", mandarin: ["nǚ".normalize("NFD")]};
  assert.deepEqual(validateInfographic({...fox, source: "女", meaning: "woman", characters: [marked]}), []);
  const wrong = {...fox, reading: "?", characters: [
    {...row, kun: ["コ"], on: ["きつね"], mandarin: ["hu9"], jyutping: ["wu"]}
  ]};
  assert.deepEqual(paths(validateInfographic(wrong)), ["/reading", "/characters/0/kun/0",
    "/characters/0/on/0", "/characters/0/mandarin/0", "/characters/0/jyutping/0"]);
  const dictionary = {...fox, source: "走", meaning: "run",
    characters: [{text: "走", meaning: "run", kun: ["はし.る"], on: ["ソウ"]}]};
  assert.deepEqual(validateInfographic(dictionary), []);
});

test("matches repeated words in order with gaps, rejects overlaps and rechecks links on source edits", () => {
  const edited = applyPatches(sentence, [{op: "replace", path: "/source", value: "走る。"}]);
  assert.deepEqual(paths(edited.issues), ["/words/0/text", "/words/1/text", "/characters/0/text"]);
  assert.notEqual(edited.value, sentence);
  const repeated = {...sentence, words: ["狐と狐", "狐", "走る"].map(text => ({text, meaning: "test"}))};
  assert.deepEqual(paths(validateInfographic(repeated)), ["/words/1/text"]);
  assert.deepEqual(validateInfographic(sentence), []);
});

test("repairs recheck dependent sections first and retain all remaining errors", () => {
  const draft = {...sentence, meaning: "", layout: {theme: "bad"}};
  const {value, issues} = applyPatches(draft, [{op: "replace", path: "/source", value: "狐と狐。"}]);
  assert.deepEqual(paths(issues), ["/words/2/text", "/meaning", "/layout/theme"]);
  assert.deepEqual(paths(validateInfographic(value)).sort(), paths(issues).sort());
});

test("grammar errors identify only out-of-range, non-integer or cyclic parents", () => {
  const grammar = [1, 2, 1, 3, 7, -1, 0.5].map(parent => ({text: "狐", explanation: "test", parent}));
  const issues = validateInfographic({...sentence, grammar});
  assert.deepEqual(paths(issues.filter(i => i.code === "cycle")), ["/grammar/1/parent", "/grammar/2/parent", "/grammar/3/parent"]);
  assert.deepEqual(paths(issues.filter(i => i.code !== "cycle")).sort(), ["/grammar/4/parent", "/grammar/5/parent", "/grammar/6/parent"]);
  const removed = applyPatches(sentence, [{op: "remove", path: "/grammar/1"}]);
  assert.deepEqual(paths(removed.issues), ["/grammar/0/parent"]);
  assert.deepEqual(applyPatches(removed.value, [{op: "remove", path: "/grammar/0/parent"}]).issues, []);
});

test("creates missing sections and arrays, retaining the partial result until its required fields are complete", () => {
  const partial = applyPatches(fox, [
    {op: "replace", path: "/layout/theme", value: "ink"},
    {op: "add", path: "/characters/-/kun/-", value: "きつね"}
  ]);
  assert.deepEqual(paths(partial.issues), ["/characters/0/text", "/characters/0/meaning"]);
  const done = applyPatches(partial.value, [
    {op: "replace", path: "/characters/0/text", value: "狐"},
    {op: "add", path: "/characters/0/meaning", value: "fox"},
    {op: "replace", path: "/characters/0/on/0", value: "コ"}
  ]);
  assert.deepEqual(done, {issues: [], value: {...fox, layout: {theme: "ink"},
    characters: [{text: "狐", meaning: "fox", kun: ["きつね"], on: ["コ"]}]}});
});

test("array insertion, replacement, deletion, append and whole document replacement are detached", () => {
  const entry = {text: "狐", meaning: "fox"};
  const changed = applyPatches(sentence, [
    {op: "remove", path: "/words/0"}, {op: "add", path: "/words/0", value: entry},
    {op: "replace", path: "/words/0/role", value: "noun"},
    {op: "add", path: "/characters/0/components/-", value: "犭"}
  ]);
  assert.deepEqual(changed.issues, []);
  const data = changed.value as InfographicContent;
  assert.equal(data.words[0].role, "noun");
  assert.equal(data.words.length, 3);
  assert.deepEqual(data.characters[0].components, ["犭"]);
  assert.equal(sentence.characters[0].components, undefined);
  assert.deepEqual(entry, {text: "狐", meaning: "fox"});
  const replaced = applyPatches(null, [{op: "replace", path: "", value: fox}]);
  assert.deepEqual(replaced, {value: fox, issues: []});
  assert.notEqual(replaced.value, fox);
});

test("rejects malformed operations, sparse or unsafe paths and prototype payloads atomically", () => {
  const invalid: Patch[] = [
    {op: "remove", path: "/absent"}, {op: "replace", path: "/meaning"},
    {op: "add", path: "/layout/__proto__/bad", value: true}, {op: "remove", path: "/constructor/prototype"},
    {op: "add", path: "/words/0", value: JSON.parse('{"__proto__":{"bad":true}}')},
    {op: "add", path: "/layout/theme", value: undefined},
    ...["words", "/words/01", "/words/3.1", "/words/length", "/words/4294967294", "/words/4",
      "/words/0/text/wrong", "/words/~2", "/layout/toString"].map(path => ({op: "add" as const, path, value: 1}))
  ];
  for (const patch of invalid) {
    const result = applyPatches(sentence, [{op: "replace", path: "/meaning", value: "changed"}, patch]);
    assert.equal(result.value, sentence);
    assert.ok(result.issues.length);
    assert.equal(sentence.meaning, "Two foxes run.");
  }
  assert.equal(Object.hasOwn(Object.prototype, "bad"), false);
});

test("bounds raw and structured inputs without executing accessors", () => {
  assert.equal(parseCandidate(" ".repeat(MAX_CANDIDATE_LENGTH + 1)).issues[0].code, "limit");
  assert.equal(parseCandidate("[".repeat(1000) + "]".repeat(1000)).issues[0].code, "limit");
  assert.equal(parseCandidate('{"constructor":{"prototype":{}}}').value, undefined);
  assert.equal(validateInfographic({words: new Array(2 ** 31)})[0].code, "limit");
  const cycle: Record<string, unknown> = {};
  cycle.loop = cycle;
  assert.equal(validateInfographic(cycle)[0].code, "limit");
  let accessed = false;
  const bad = {get meaning() { accessed = true; return "fox"; }};
  assert.equal(validateInfographic(bad)[0].code, "unsafe");
  assert.equal(accessed, false);
  assert.equal(applyPatches(fox, Array(65).fill({op: "remove", path: "/meaning"})).value, fox);
});
