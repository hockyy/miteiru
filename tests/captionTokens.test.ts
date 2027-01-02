import assert from "node:assert/strict";
import {test} from "node:test";
import {
  analyzeCaptionTokens, updateCaptionTokens,
  type CaptionTokenResult, type CaptionTokenState
} from "../main/helpers/captionTokens";

const revise = (text: string, words: string[], previous?: CaptionTokenState) =>
  updateCaptionTokens("ja", text, words.map(origin => ({origin})), previous);
const ids = (state: CaptionTokenState) => state.tokens.map(token => token.id);
const empty = {insert: [], update: [], remove: []};

/** Apply only the wire delta, as a reconnect snapshot builder would. */
function verify(result: CaptionTokenResult, previous?: CaptionTokenState) {
  const {state, delta} = result;
  const folded = new Map(previous?.tokens.map(token => [token.id, token]));
  for (const id of delta.remove) assert.ok(folded.delete(id));
  for (const token of delta.insert) {
    assert.ok(!folded.has(token.id));
    folded.set(token.id, token);
  }
  for (const token of delta.update) {
    const old = folded.get(token.id);
    assert.equal(old?.text, token.text);
    assert.notDeepEqual(old, token);
    folded.set(token.id, token);
  }
  assert.deepEqual([...folded.values()].sort((a, b) => a.start - b.start), state.tokens);
  let end = 0;
  for (const token of state.tokens) {
    assert.ok(token.start >= end && token.end > token.start);
    assert.equal(state.text.slice(token.start, token.end), token.text);
    end = token.end;
  }
  if (previous) {
    const retained = new Set(ids(previous).filter(id => !delta.remove.includes(id)));
    assert.deepEqual(ids(state).filter(id => retained.has(id)), [...retained]);
  }
}

test("native words have UTF-16 offsets into the exact caption with distinct IDs per occurrence", () => {
  const initial = revise("👩‍💻 𠮷、𠮷 e\u0301!", ["𠮷", "、", "𠮷", "e\u0301"]);
  verify(initial);
  assert.deepEqual(initial.state.tokens.map(t => [t.text, t.start, t.end]),
    [["𠮷", 6, 8], ["𠮷", 9, 11], ["e\u0301", 12, 14]]);
  assert.equal(new Set(ids(initial.state)).size, 3);
  assert.deepEqual(initial.delta.insert, initial.state.tokens);
});

test("anchored repeats survive corrections, insertions, shifts and deletion without recycled IDs", () => {
  const first = revise("猫と猫が寝る", ["猫", "と", "猫", "が", "寝る"]).state;
  const before = structuredClone(first);
  const changed = revise("😀犬と猫が寝る", ["犬", "と", "猫", "が", "寝る"], first);
  verify(changed, first);
  assert.deepEqual(changed.delta.remove, [ids(first)[0]]);
  assert.deepEqual(changed.delta.update.map(t => t.id), ids(first).slice(1));
  assert.deepEqual(changed.delta.insert.map(t => t.text), ["犬"]);
  assert.deepEqual(first, before);
  const again = revise("猫と猫が寝る", ["猫", "と", "猫", "が", "寝る"], changed.state);
  verify(again, changed.state);
  assert.notEqual(ids(again.state)[0], ids(first)[0]);
  assert.deepEqual(ids(again.state).slice(1), ids(first).slice(1));
  const appended = revise("猫と猫が寝る猫", ["猫", "と", "猫", "が", "寝る", "猫"], again.state);
  verify(appended, again.state);
  assert.deepEqual(appended.delta.update, []);
  assert.deepEqual(ids(appended.state).slice(0, -1), ids(again.state));
});

test("resegmentation cannot borrow IDs from other identical surfaces", () => {
  const initial = revise("東京都東京", ["東京都", "東京"]).state;
  const split = revise("東京都東京", ["東京", "都", "東京"], initial);
  verify(split, initial);
  assert.deepEqual(ids(split.state).slice(-1), ids(initial).slice(-1));
  assert.deepEqual(split.delta.remove, ids(initial).slice(0, 1));
  assert.deepEqual(split.delta.insert.map(t => t.text), ["東京", "都"]);
  const merged = revise("東京都東京", ["東京都", "東京"], split.state);
  verify(merged, split.state);
  assert.deepEqual(merged.delta.remove, ids(split.state).slice(0, 2));
  assert.notEqual(ids(merged.state)[0], ids(initial)[0]);
});

test("a partial common prefix never steals an unchanged suffix token", () => {
  const first = revise("eat rice", ["eat", "rice"]).state;
  const revised = revise("eat red rice", ["eat", "red", "rice"], first);
  verify(revised, first);
  assert.deepEqual(revised.delta.update, [{...first.tokens[1], start: 8, end: 12}]);
  assert.deepEqual(revised.delta.insert.map(t => t.text), ["red"]);
});

test("interior matching retains unambiguous occurrences only and never crosses anchors", () => {
  const old = revise("甲猫乙猫丙", ["甲", "猫", "乙", "猫", "丙"]).state;
  const middle = revise("前猫乙猫後", ["前", "猫", "乙", "猫", "後"], old);
  verify(middle, old);
  assert.deepEqual(ids(middle.state).slice(1, 4), ids(old).slice(1, 4));
  const ambiguous = revise("前猫後", ["前", "猫", "後"], old);
  verify(ambiguous, old);
  assert.deepEqual(ambiguous.delta.remove, ids(old));
  const moved = revise("丙猫乙猫甲", ["丙", "猫", "乙", "猫", "甲"], old);
  verify(moved, old);
  assert.deepEqual(moved.delta.remove, [ids(old)[0], ids(old)[4]]);
});

test("unplaced or ambiguous native rows cannot lend a reading to another occurrence", () => {
  const bad = {origin: "猫", hiragana: "incorrect"};
  assert.deepEqual(updateCaptionTokens("ja", "猫 猫", [bad]).state.tokens, []);
  const result = updateCaptionTokens("ja", "ＡA猫", [{origin: "A"}, {origin: "A"}, {origin: "猫", hiragana: "ねこ"}]);
  assert.deepEqual(result.state.tokens, [{id: "t1", text: "猫", start: 2, end: 3, reading: "ねこ"}]);
});

test("project only native language fields and replace stale metadata, never carry dictionary notes", () => {
  const raw = {origin: "行った", hiragana: "いった", basicForm: "行く", pos: "動詞-自立", meaning: "private note"};
  const initial = updateCaptionTokens("ja", raw.origin, [raw]);
  const first = {id: "t1", text: "行った", start: 0, end: 3, reading: "いった", base: "行く", pos: "動詞-自立"};
  assert.deepEqual(initial.state.tokens, [first]);
  const changed = updateCaptionTokens("ja", raw.origin, [{...raw, hiragana: "おこなった", basicForm: "行う"}], initial.state);
  verify(changed, initial.state);
  assert.deepEqual(changed.delta.update, [{...first, reading: "おこなった", base: "行う"}]);
  const custom = updateCaptionTokens("ja", raw.origin, [{...raw, userDictionaryId: "private"}], changed.state);
  verify(custom, changed.state);
  assert.deepEqual(custom.delta.update, [{id: "t1", text: "行った", start: 0, end: 3}]);
  const chinese = {origin: "行", pinyin: "xing2", jyutping: "haang4", part: "v"};
  const mandarin = updateCaptionTokens("zh-Hans", "行", [chinese]);
  const cantonese = updateCaptionTokens("yue", "行", [chinese], mandarin.state);
  verify(cantonese, mandarin.state);
  assert.equal(mandarin.state.tokens[0].reading, "xing2");
  assert.equal(cantonese.state.tokens[0].reading, "haang4");
  assert.equal(cantonese.state.tokens[0].pos, "v");
  assert.deepEqual(cantonese.delta.remove, ids(mandarin.state));
});

test("Vietnamese uses raw syllables, original case and whitespace without swallowing punctuation or gaps", () => {
  const vi = {origin: "thành phố", separation: [{main: "“Thành"}, {main: "phố,”"}]};
  const result = updateCaptionTokens("vi", "😀 “Thành   phố,”", [vi]);
  verify(result);
  assert.deepEqual(result.state.tokens, [{id: "t1", text: "Thành   phố", base: "thành phố", start: 4, end: 15}]);
  assert.deepEqual(updateCaptionTokens("vi", "“Thành mất phố,”", [vi]).state.tokens, []);
});


test("no upstream work for idle, punctuation-only or unchanged captions, including an unchanged final", async () => {
  const calls: string[] = [];
  const deps = {
    async ensureLanguage(language: string) { calls.push(language); },
    async analyze(language: string, text: string, tone: string) {
      calls.push([language, text, tone].join("/"));
      return [{origin: text}];
    }
  };
  const run = (text: string, prev?: CaptionTokenState) => analyzeCaptionTokens(deps, "ja", text, prev);
  assert.deepEqual((await run("…!")).delta, empty);
  assert.deepEqual(calls, []);
  const initial = await run("声");
  for (let i = 0; i < 100; i++) assert.deepEqual((await run("声", initial.state)).delta, empty);
  const cleared = await run("", initial.state);
  verify(cleared, initial.state);
  assert.deepEqual(cleared.delta.remove, ids(initial.state));
  assert.deepEqual(calls, ["ja", "ja/声/num"]);
});

test("abort before loading, between native stages or during analysis never yields a result", async () => {
  for (const stop of ["before", "loading", "analyzing"]) {
    const controller = new AbortController();
    let loads = 0;
    let calls = 0;
    if (stop === "before") controller.abort();
    const deps = {
      async ensureLanguage() { loads++; if (stop === "loading") controller.abort(); },
      async analyze() { calls++; if (stop === "analyzing") controller.abort(); return [{origin: "声"}]; }
    };
    await assert.rejects(analyzeCaptionTokens(deps, "ja", "声", undefined, controller.signal), {name: "AbortError"});
    assert.equal(loads, stop === "before" ? 0 : 1);
    assert.equal(calls, stop === "analyzing" ? 1 : 0);
  }
});

test("Cantonese typed for its sound carries the usual form, and the learner's own words stay private", () => {
  const line = [{origin: "食", jyutping: "sik6"}, {origin: "左", basicForm: "咗", jyutping: "zo2"}, {origin: "飯", jyutping: "faan6"}];
  const {state} = updateCaptionTokens("yue", "食左飯", line);
  assert.deepEqual(state.tokens.map(({text, base}) => [text, base]), [["食", undefined], ["左", "咗"], ["飯", undefined]]);
  const own = updateCaptionTokens("yue", "食左飯", [line[0], {...line[1], userDictionaryId: "1"}, line[2]]);
  assert.equal(own.state.tokens[1].base, undefined);
  // Mandarin tokens have no other form.
  assert.equal(updateCaptionTokens("zh-Hans", "你好", [{origin: "你好", basicForm: "other"}]).state.tokens[0].base, undefined);
});

test("synthetic revisions with repeated surfaces reconstruct the ordered snapshot from only deltas", () => {
  let seed = 243;
  function pick(n: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % n;
  }
  const parts = ["あ", "あ", "猫", "🐱", "𠮷", "は", "は", "1", "で", "す"];
  let previous: CaptionTokenState;
  for (let i = 0; i < 400; i++) {
    const words = Array.from({length: pick(24)}, () => parts[pick(parts.length)]);
    const result = revise(words.join(""), words, previous);
    assert.deepEqual(result.state.tokens.map(token => token.text), words.filter(t => t !== "🐱"));
    verify(result, previous);
    previous = result.state;
  }
});

test("cancelling a pending native call releases the caller immediately and suppresses late results", async () => {
  const controller = new AbortController();
  let started: () => void;
  const ready = new Promise<void>(resolve => { started = resolve; });
  let complete: (value: {origin: string}[]) => void;
  const result = new Promise<{origin: string}[]>(resolve => { complete = resolve; });
  const pending = analyzeCaptionTokens({
    ensureLanguage: async () => {},
    analyze: () => { started(); return result; }
  }, "ja", "声", undefined, controller.signal);
  await ready;
  controller.abort(new Error("sensitive reason"));
  await assert.rejects(pending, {name: "AbortError", message: "Caption analysis cancelled."});
  complete([{origin: "声"}]);
  await assert.rejects(analyzeCaptionTokens({
    ensureLanguage: async () => {},
    analyze: async () => { throw new Error("sensitive path"); }
  }, "ja", "声"), {message: "Caption analysis unavailable."});
});

test("oversized revisions keep anchored ends and renew uncertain interior occurrences", () => {
  const old = ["始", "甲".repeat(1100), "共", "旧", "終"];
  const next = ["始", "乙".repeat(1100), "共", "新", "終"];
  const initial = revise(old.join(""), old).state;
  const result = revise(next.join(""), next, initial);
  verify(result, initial);
  assert.deepEqual(result.delta.remove, ids(initial).slice(1, 4));
  assert.deepEqual(result.delta.insert.map(token => token.text), next.slice(1, 4));
});
