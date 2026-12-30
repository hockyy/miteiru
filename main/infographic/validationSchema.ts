import {TOOL_LANGUAGES} from "../language/languages";

type Fields = Record<string, Schema>;
export type Schema =
  | {type: "string"; minLength?: number; maxLength?: number; enum?: string[]; description?: string; pattern?: string}
  | {type: "boolean"}
  | {type: "integer"; minimum: number; maximum: number; description?: string}
  | {type: "array"; items: Schema; maxItems: number; minItems?: number}
  | {type: "object"; properties: Fields; required: string[]; additionalProperties: false; anyOf?: {required: string[]}[]};

const text = (maxLength: number, description?: string, pattern?: RegExp) => ({
  type: "string" as const, minLength: 1, maxLength,
  ...(description && {description}), ...(pattern && {pattern: pattern.source})
});
const list = <T extends Schema>(maxItems: number, items: T) => ({type: "array" as const, items, maxItems});
const fields = <T extends Fields>(properties: T, ...required: (keyof T & string)[]) => ({
  type: "object" as const, properties, required, additionalProperties: false as const
});

const maxGrammar = 8;
const reading = (length: number) => text(length, "A Japanese reading in kana", /[\p{Script=Hiragana}\p{Script=Katakana}]/u);
const readings = (description: string, pattern: RegExp) => list(6, text(18, description, pattern));
// Accept numbered and marked tones, including decomposed Unicode tone marks.
const letters = /[a-zA-ZüÜêÊ\u0308\u0302]/u.source;
const tone = /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜńňǹḿĀÁǍÀĒÉĚÈĪÍǏÌŌÓǑÒŪÚǓÙǕǗǙǛŃŇǸḾ\u0300\u0301\u0304\u030c]/u.source;
const pinyin = new RegExp("^(?:" + letters + "+[1-5]|" + letters + "*" + tone + letters + "*)$", "u");

const reviewEdit = {
  ...fields({
    before: text(100, "Highlighted wording from the attempt. Omit for an insertion."),
    after: text(100, "Corresponding wording from the correction. Omit for a removal."),
    explanation: text(200)
  }, "explanation"),
  anyOf: [{required: ["before"]}, {required: ["after"]}]
};

/** The same limits drive discovery, field diagnostics and creation of missing patch parents. */
export const infographicSchema = {
  description: "Short single-line study text only. Omit unknown readings. Supply images separately, without URLs in this object.",
  ...fields({
    kind: {type: "string", enum: ["kanji", "word", "sentence"]},
    source: text(80, "Japanese source text. For kanji use a single ideograph."),
    reading: reading(112),
    meaning: text(160),
    review: fields({
      attempt: text(320, "The learner's original Japanese wording for this Practice try. Source is the correction and meaning is the original English prompt."),
      summary: text(220),
      edits: list(8, reviewEdit)
    }, "attempt", "edits"),
    memory: text(160),
    words: list(12, fields({
      text: text(32, "An exact, non-overlapping excerpt, in source order."),
      reading: reading(48),
      meaning: text(64),
      role: text(32)
    }, "text", "meaning")),
    comparisons: list(8, fields({
      text: text(80, "One exact, unique Japanese excerpt. It may span several word links. Include context for repeated words."),
      reading: reading(112),
      meaning: text(64, "One shared sense in context. Use the exact English gloss common to the two entries or a reviewed phrase sense."),
      entries: {...list(8, fields({
        language: {type: "string", enum: [...TOOL_LANGUAGES]},
        text: text(64, "A whole verified expression in this language and script. A glyph or variant alone is insufficient. Keep Vietnamese tone marks."),
        reading: text(96, "Optional kana (ja), toned pinyin (zh-Hans, zh-Hant) or numbered Jyutping (yue). Omit for vi."),
        explanation: text(108, "Short usage or grammar note about this expression.")
      }, "language", "text")), minItems: 1}
    }, "text", "meaning", "entries")),
    grammar: list(maxGrammar, fields({
      text: text(40),
      explanation: text(108),
      parent: {
        type: "integer", minimum: 0, maximum: maxGrammar - 1,
        description: "Zero-based index of another grammar entry. Omit for a root. Cycles are invalid."
      }
    }, "text", "explanation")),
    characters: list(6, fields({
      text: text(2, "One ideograph from the source, optionally with a variation selector."),
      meaning: text(64),
      reading: reading(32),
      kun: readings("A Japanese kun reading in hiragana", /^-?[\p{Script=Hiragana}ー\u3099\u309a]+(?:\.[\p{Script=Hiragana}ー\u3099\u309a]+)?-?$/u),
      on: readings("A Japanese on reading in katakana", /^-?[\p{Script=Katakana}ー\u3099\u309a]+-?$/u),
      mandarin: readings("A pinyin syllable with a tone mark or number (1–5)", pinyin),
      jyutping: readings("A Jyutping syllable with a tone number (1–6)", /^[a-zA-Z]+[1-6]$/u),
      radical: text(20, "Canonical dictionary radical, e.g. 邑 for 部. A verified Japanese layout can supply the tree when parts are omitted."),
      components: list(8, text(16, "One visible Japanese component in IDS order, including repeats. Only verified sets form a tree.")),
      memory: text(96)
    }, "text", "meaning")),
    layout: fields({
      theme: {type: "string", enum: ["sky", "ink", "sun"]},
      showReadings: {type: "boolean"}
    }),
    imageCaption: text(90)
  }, "kind", "source", "meaning")
};
