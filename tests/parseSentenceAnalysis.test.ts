import assert from "node:assert/strict";
import { test } from "node:test";
import { buildAnalysisSystemPrompt, buildAnalysisUserPrompt } from "../renderer/utils/aiAnalysisPrompts";
import { normalizeSentenceAnalysis, parseSentenceAnalysis } from "../renderer/utils/parseSentenceAnalysis";

test("the analysis prompt requests translation first and only one phrase breakdown", () => {
  for (const [lang, guide] of [["ja", "hiragana"], ["yue", "Jyutping"], ["zh-CN", "Pinyin"], ["vi", "Omit reading"]]) {
    const prompt = buildAnalysisSystemPrompt(lang);
    const schema = JSON.parse(prompt.split("\n").find(line => line.startsWith("{"))!);
    assert.deepEqual(Object.keys(schema), ["translation", "phrases"]);
    const sentence = schema.phrases.map((part: {text: string}) => part.text).join("");
    assert.ok(prompt.includes(buildAnalysisUserPrompt(sentence, lang)));
    assert.equal(schema.phrases.filter((part: {contrast?: object}) => part.contrast).length, 1);
    assert.deepEqual(normalizeSentenceAnalysis(schema)?.phrases, schema.phrases);
    assert.ok(prompt.includes(guide));
  }
  const sentence = '彼は "hello" と言った。\n次は？';
  assert.deepEqual(JSON.parse(buildAnalysisUserPrompt(sentence, "ja")), { language: "Japanese", sentence });
});

test("phrase analysis preserves the source order and English matches in a different order", () => {
  const phrases = [
    { text: "昨日、", role: "When", gloss: "yesterday", reading: "きのう", match: "yesterday" },
    { text: "パンを", role: "What", gloss: "bread", match: "bread", why: "を marks the object." },
    { text: "食べた。", role: "Action", gloss: "ate", reading: "たべた", match: "ate",
      why: "た marks past tense.", contrast: { text: "食べる", gloss: "eat" } },
  ];
  const parsed = parseSentenceAnalysis(JSON.stringify({ translation: "I ate bread yesterday.", phrases }));
  assert.ok(parsed);
  assert.deepEqual(parsed.phrases, phrases);
  assert.equal(parsed.phrases.map(part => part.text).join(""), "昨日、パンを食べた。");
  assert.equal(parsed.summary, "");
  assert.deepEqual(parsed.vocabulary, []);
});

test("normalization keeps exact source spacing, omits malformed fields and takes one useful contrast", () => {
  const who = { text: "Tôi ", role: "Who", gloss: "I" };
  const action = { text: "đã ăn ", role: "Action", gloss: "ate" };
  const what = { text: "cơm.", role: "What", gloss: "rice" };
  const contrast = { text: "đang ăn", gloss: "am eating" };
  const parsed = normalizeSentenceAnalysis({
    translation: " I ate rice. ",
    phrases: [
      null, false, 1, [], {}, { ...who, text: " " }, { ...who, role: null }, { ...who, gloss: [] },
      { ...who, role: " Who ", gloss: " I ", match: " I ", why: false, reading: "  ", contrast: { text: "bạn" } },
      { ...action, reading: 7, match: {}, why: " đã marks past time. ", contrast },
      { ...what, contrast: { text: "bánh", gloss: "cake" } },
    ],
  });
  assert.ok(parsed);
  assert.equal(parsed.translation, "I ate rice.");
  assert.equal(parsed.phrases.map(part => part.text).join(""), "Tôi đã ăn cơm.");
  assert.deepEqual(parsed.phrases, [{ ...who, match: "I" }, { ...action, why: "đã marks past time.", contrast }, what]);
  assert.equal(normalizeSentenceAnalysis({ phrases: [null, "bad", { text: "unfinished" }] }), null);
  assert.deepEqual(normalizeSentenceAnalysis({ translation: "Hello", phrases: "bad" })?.phrases, []);
});

test("legacy register translations still prefer neutral and have an empty phrase list", () => {
  const parsed = normalizeSentenceAnalysis({ translation: { formal: "Good day.", neutral: "Hello.", casual: "Hi." } });
  assert.equal(parsed?.translation, "Hello.");
  assert.deepEqual(parsed?.phrases, []);
});

test("parseSentenceAnalysis parses fenced JSON", () => {
  const raw = `\`\`\`json
{
  "summary": "A polite greeting.",
  "translation": "Hello.",
  "grammar": [{ "pattern": "です", "explanation": "Polite copula." }],
  "vocabulary": [{ "word": "こんにちは", "reading": "konnichiwa", "meaning": "hello" }],
  "culturalNotes": [],
  "learningTips": ["Use with acquaintances."]
}
\`\`\``;

  const parsed = parseSentenceAnalysis(raw);
  assert.ok(parsed);
  assert.equal(parsed.summary, "A polite greeting.");
  assert.deepEqual(parsed.phrases, []);
  assert.equal(parsed.translation, "Hello.");
  assert.equal(parsed.grammar.length, 1);
  assert.equal(parsed.vocabulary[0].word, "こんにちは");
  assert.equal(parsed.learningTips[0], "Use with acquaintances.");
});

test("parseSentenceAnalysis returns null for invalid JSON", () => {
  assert.equal(parseSentenceAnalysis("not json"), null);
});
