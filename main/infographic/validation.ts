import {isIdeograph} from "../../renderer/utils/radicals/ids";
import {isToolLanguage, type ToolLanguage} from "../language/languages";
import type {Issue} from "./model";
import {childPath, copyJson, isRecord, MAX_CANDIDATE_LENGTH, syntaxIssue} from "./validationJson";
import {infographicSchema, type Schema} from "./validationSchema";

const url = /(?:[a-z][a-z0-9+.-]*:\/\/|\b(?:https?|ftp|file|javascript|blob|mailto|data):|www\.|(?:^|\s)\/\/\S)/i;
const invalidText = /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u200b\u202a-\u202e\u2066-\u2069\ufeff]/u;
const ideograph = (text: string) => isIdeograph(text.replace(/[\ufe00-\ufe0f\u{e0100}-\u{e01ef}]$/u, ""));
const japanese = (text: string) => /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)
  || Array.from(text).some(isIdeograph);

type SectionFilter = (name: string) => boolean;

function checkField(schema: Schema, value: unknown, path: string, issues: Issue[], include?: SectionFilter) {
  const report = (code: string, expected: string, message: string) => issues.push({path, code, expected, message});
  const wrongType = () => report("type", schema.type, `Expected ${schema.type} here.`);
  switch (schema.type) {
    case "object":
      if (!isRecord(value)) return wrongType();
      // Highlights may span separate parts of a sentence. Keep the supplied
      // wording together without forcing it into one literal source span.
      if (schema.anyOf && !schema.anyOf.some(option => option.required.every(key => Object.hasOwn(value, key)))) {
        report("required", "before or after", "Include the original wording, the correction, or both.");
      }
      for (const key of schema.required) {
        if ((!include || include(key)) && !Object.hasOwn(value, key)) {
          issues.push({
            path: childPath(path, key), code: "required", expected: schema.properties[key].type,
            message: `Supply the missing ${key} field.`
          });
        }
      }
      for (const key of Object.keys(value)) {
        if (include && !include(key)) continue;
        const child = childPath(path, key);
        if (Object.hasOwn(schema.properties, key)) checkField(schema.properties[key], value[key], child, issues);
        else issues.push({
          path: child, code: "unknown", expected: Object.keys(schema.properties).join(", "),
          message: "Remove this unsupported field."
        });
      }
      break;
    case "array":
      if (!Array.isArray(value)) return wrongType();
      if (schema.minItems && value.length < schema.minItems) {
        report("minItems", `at least ${schema.minItems} entries`, "Add an expression or remove this comparison.");
      }
      if (value.length > schema.maxItems) {
        report("maxItems", `at most ${schema.maxItems} entries`,
          `Reduce this list from ${value.length} to ${schema.maxItems} entries or fewer.`);
      }
      value.forEach((item, index) => checkField(schema.items, item, path + "/" + index, issues));
      break;
    case "boolean":
      if (typeof value !== "boolean") wrongType();
      break;
    case "integer":
      if (typeof value !== "number" || !Number.isInteger(value)) return wrongType();
      if (value < schema.minimum || value > schema.maximum) {
        report("range", `integer from ${schema.minimum} to ${schema.maximum}`, "Use an index of another grammar entry.");
      }
      break;
    case "string": {
      if (typeof value !== "string") return wrongType();
      if (schema.enum) {
        if (!schema.enum.includes(value)) report("enum", schema.enum.join(" | "), `Choose ${schema.enum.join(", ")}.`);
        break;
      }
      const length = Array.from(value).length;
      if (!/[^\p{White_Space}\p{Cf}\p{M}]/u.test(value)) {
        report("empty", "visible text", "Fill in this field or omit it if optional.");
      } else if (invalidText.test(value)) {
        report("text", "single-line Unicode text", "Remove line breaks, invalid characters and control codes.");
      } else if (length > schema.maxLength) {
        report("maxLength", `at most ${schema.maxLength} characters`,
          `Shorten this text from ${length} to ${schema.maxLength} characters or fewer.`);
      } else if (url.test(value)) {
        report("url", "plain study text", "Supply external assets separately and remove links from this text.");
      } else if (schema.pattern && !new RegExp(schema.pattern, "u").test(value)) {
        report("reading", schema.description, "Check the reading format or omit an unsupported reading.");
      }
      break;
    }
  }
}

function checkGrammar(rows: unknown[], issues: Issue[]) {
  const parents = rows.map(row => isRecord(row) && Number.isInteger(row.parent) ? row.parent as number : undefined);
  parents.forEach((parent, start) => {
    if (parent === undefined || parent < 0 || parent >= infographicSchema.properties.grammar.maxItems) return;
    const path = `/grammar/${start}/parent`;
    if (parent >= parents.length) {
      issues.push({
        path, code: "index", expected: "an existing grammar index",
        message: "Choose another entry in this list or omit parent for a root."
      });
      return;
    }
    // Report the edges in the cycle, without blaming children attached to it.
    let next = parent;
    for (let step = 0; step < rows.length && next !== undefined; step++) {
      if (next === start) {
        issues.push({
          path, code: "cycle", expected: "an acyclic grammar tree",
          message: "Remove this parent or choose an entry outside the cycle."
        });
        break;
      }
      next = parents[next];
    }
  });
}

// Check notation, not the meaning or pronunciation. Never derive a phrase from character readings.
function readingIssue(language: ToolLanguage, value: string) {
  switch (language) {
    case "vi": return "Keep the accents in the Vietnamese expression and omit the separate reading.";
    case "ja": return /^[\p{Script=Hiragana}\p{Script=Katakana}ー\p{M}・ ]+$/u.test(value) && japanese(value)
      ? undefined : "Use kana for the Japanese reading.";
    case "yue": return /^(?:[a-z]+[1-6])(?:[ -]?[a-z]+[1-6])*$/i.test(value)
      ? undefined : "Use Jyutping with a tone number from 1 to 6 on each syllable.";
    case "zh-Hans": case "zh-Hant": {
      const pinyin = value.normalize("NFD");
      return /^[a-z][a-z\u0300\u0301\u0304\u030c\u0308\u0302'’ 1-5-]*$/i.test(pinyin) && !/[1-5 '’-][1-5]/.test(pinyin)
        && /[a-z][\u0308\u0302]?[1-5\u0300\u0301\u0304\u030c]/i.test(pinyin)
        ? undefined : "Use pinyin with tone marks or numbers from 1 to 5.";
    }
  }
}

function checkComparisons(rows: unknown[], source: string | undefined, issues: Issue[]) {
  rows.forEach((row, i) => {
    if (!isRecord(row)) return;
    const path = `/comparisons/${i}`;
    const {text, entries} = row;
    if (source && typeof text === "string" && text.trim()
      && (!source.includes(text) || source.indexOf(text) !== source.lastIndexOf(text))) {
      issues.push({path: path + "/text", code: "source", expected: "one unique source excerpt",
        message: "Copy a phrase from the Japanese text. Include enough context to identify it exactly once."});
    }
    if (!Array.isArray(entries)) return;
    entries.forEach((entry, j) => {
      if (!isRecord(entry) || !isToolLanguage(entry.language) || typeof entry.reading !== "string"
        || !entry.reading.trim()) return;
      const message = readingIssue(entry.language, entry.reading.trim());
      if (message) issues.push({path: `${path}/entries/${j}/reading`, code: "notation", expected: entry.language, message});
    });
  });
}

function checkLinks(data: Record<string, unknown>, issues: Issue[], include: SectionFilter) {
  const source = typeof data.source === "string" ? data.source : undefined;
  if (include("source") && source?.trim()) {
    if (data.kind === "kanji" && !ideograph(source)) {
      issues.push({path: "/source", code: "kanji", expected: "one ideograph", message: "Use one kanji as the source."});
    } else if (!japanese(source)) {
      issues.push({path: "/source", code: "japanese", expected: "Japanese text", message: "Include kana or kanji."});
    }
  }
  if (include("words") && source && Array.isArray(data.words)) {
    let offset = 0;
    data.words.forEach((row, index) => {
      if (!isRecord(row) || typeof row.text !== "string" || !row.text.trim()) return;
      const found = source.indexOf(row.text, offset);
      if (found >= 0) offset = found + row.text.length;
      else issues.push({
        path: `/words/${index}/text`, code: "source", expected: "the next exact source excerpt",
        message: "Use a literal part of the source after the previous word, without overlap."
      });
    });
  }
  if (include("comparisons") && Array.isArray(data.comparisons)) checkComparisons(data.comparisons, source, issues);
  if (include("characters") && Array.isArray(data.characters)) {
    data.characters.forEach((row, index) => {
      if (!isRecord(row) || typeof row.text !== "string" || !row.text.trim()) return;
      const path = `/characters/${index}/text`;
      if (!ideograph(row.text)) {
        issues.push({path, code: "kanji", expected: "one ideograph", message: "Use one kanji per character entry."});
      } else if (source && !source.includes(row.text)) {
        issues.push({path, code: "source", expected: "a kanji in the source", message: "Choose a kanji from the source."});
      }
    });
  }
  if (include("grammar") && Array.isArray(data.grammar)) checkGrammar(data.grammar, issues);
}

/** Recheck edited sections and their dependent links first. Finish the full
 * check in the same pass over each field, preserving unrelated draft issues. */
export function validateChanges(value: unknown, changed: ReadonlySet<string>): Issue[] {
  const checked = copyJson(value);
  if (checked.issue) return [checked.issue];
  const issues: Issue[] = [];
  const data = checked.value;
  if (!isRecord(data)) {
    checkField(infographicSchema, data, "", issues);
    return issues;
  }
  const check = (include: SectionFilter) => {
    checkField(infographicSchema, data, "", issues, include);
    checkLinks(data, issues, include);
  };
  if (changed.size) {
    const affected = (key: string) => changed.has(key) || (key === "source" && changed.has("kind"))
      || ((key === "words" || key === "characters" || key === "comparisons") && changed.has("source"));
    check(affected);
    check(key => !affected(key));
  } else check(() => true);
  return issues;
}

export function validateInfographic(value: unknown): Issue[] {
  return validateChanges(value, new Set());
}

export function parseCandidate(raw: string): {value?: unknown; issues: Issue[]} {
  if (typeof raw !== "string" || raw.length > MAX_CANDIDATE_LENGTH) {
    return {issues: [{
      path: "", code: "limit", expected: `up to ${MAX_CANDIDATE_LENGTH} UTF-16 code units`,
      message: "Provide a shorter JSON string."
    }]};
  }
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return {issues: [syntaxIssue(raw)]}; }
  const issues = validateInfographic(value);
  if (issues.some(issue => issue.code === "unsafe" || issue.code === "limit")) return {issues};
  return {value, issues};
}
