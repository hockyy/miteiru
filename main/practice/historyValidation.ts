import {getPracticeLanguages, type PracticeFeedback, type PracticeSpan} from "../../renderer/utils/translationPractice";
import type {PrivatePracticeInput, PrivatePracticeRecord} from "./history";

const feedbackFields = ["sentence", "attempt", "correct", "translation", "explanation", "changes", "words"];
const links = ["source", "replacement", "reading"];
const wordFields = [...links, "gloss"];
const changeFields = [...links, "original", "explanation", "kind", "mark", "pattern", "example", "exampleMeaning"];
const spanFields = ["start", "end"];
const fields = [...new Set([...feedbackFields, ...wordFields, ...changeFields, ...spanFields])];
const kinds = ["grammar", "vocabulary", "spelling", "order", "meaning", "style"];
const marks = ["strike", "highlight", "underline"];
const recordFields = ["id", "lang", "toEnglish", "level", "sentence", "createdAt", "updatedAt", "generated", "map", "earlierMaps", "tries"];
const tryFields = ["id", "createdAt", "attempt", "spoken", "feedback"];

const only = (value: object, keys: string[]) => !!value && typeof value === "object" && !Array.isArray(value)
  && Object.keys(value).every(key => keys.includes(key));
const list = (value: unknown) => Array.isArray(value) && Object.keys(value).length === value.length;
const text = (value: unknown) => typeof value === "string" && !!value.trim();
const stamp = (value: number) => Number.isSafeInteger(value) && value > 0 && value < Number.MAX_SAFE_INTEGER;
const id = (value: string) => typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const study = (row: PrivatePracticeInput | PrivatePracticeRecord) => !!row && typeof row.toEnglish === "boolean"
  && !!getPracticeLanguages(row.lang, row.toEnglish) && ["Beginner", "Intermediate", "Advanced"].includes(row.level)
  && text(row.sentence);

function spans(value: PracticeSpan[], line: string) {
  const boundary = (n: number) => Number.isInteger(n) && n >= 0 && n <= line.length
    && !(n > 0 && /[\uD800-\uDBFF]/.test(line[n - 1]) && /[\uDC00-\uDFFF]/.test(line[n]));
  return list(value) && value.every(s => only(s, spanFields) && s.start < s.end && boundary(s.start) && boundary(s.end));
}

/** The persisted form contains resolved UTF-16 links, never provider JSON or prompts. */
function validFeedback(f: PracticeFeedback, sentence: string, map: boolean) {
  if (!only(f, feedbackFields) || f.sentence !== sentence || typeof f.correct !== "boolean"
    || !text(f.translation) || typeof f.explanation !== "string" || !list(f.changes) || !list(f.words)) return false;
  if (map) {
    if (f.attempt !== "" || f.correct || f.changes.length || !f.words.length) return false;
  } else if (!text(f.attempt) || !text(f.explanation) || (f.correct && f.translation !== f.attempt)) return false;
  return f.words.every(w => only(w, wordFields) && text(w.gloss) && typeof w.reading === "string"
    && spans(w.source, sentence) && spans(w.replacement, f.translation) && (w.source.length || w.replacement.length))
    && f.changes.every(c => only(c, changeFields) && kinds.includes(c.kind) && marks.includes(c.mark)
      && text(c.explanation) && [c.reading, c.pattern, c.example, c.exampleMeaning].every(v => typeof v === "string")
      && spans(c.source, sentence) && spans(c.original, f.attempt) && spans(c.replacement, f.translation)
      && (c.source.length || c.original.length || c.replacement.length));
}

export function validInput(input: PrivatePracticeInput) {
  return study(input) && (input.id === undefined || typeof input.id === "string")
    && (input.type === "generate" ? input.feedback === undefined && !/[\r\n]/.test(input.sentence)
      : (input.type === "map" || input.type === "check") && validFeedback(input.feedback, input.sentence, input.type === "map"));
}

/** Reject a damaged document as a whole. Silently filtering rows would lose history on the next save. */
export function validRecords(rows: PrivatePracticeRecord[]) {
  if (!Array.isArray(rows)) return false;
  const seen = new Set<string>();
  return rows.every(row => {
    if (!only(row, recordFields) || !study(row) || !id(row.id) || seen.has(row.id) || !stamp(row.createdAt)
      || !stamp(row.updatedAt) || row.updatedAt < row.createdAt || typeof row.generated !== "boolean"
      || !Array.isArray(row.tries) || row.tries.length > 10 || !(row.generated || row.map || row.tries.length)
      || (row.map !== undefined && !validFeedback(row.map, row.sentence, true))
      || (row.earlierMaps !== undefined && (!row.map || !Array.isArray(row.earlierMaps)
        || !row.earlierMaps.every(map => validFeedback(map, row.sentence, true))))) return false;
    seen.add(row.id);
    return row.tries.every(t => {
      if (!only(t, tryFields) || !id(t.id) || seen.has(t.id) || !stamp(t.createdAt)
        || t.createdAt < row.createdAt || t.createdAt > row.updatedAt
        || (t.spoken !== undefined && typeof t.spoken !== "boolean")
        || !validFeedback(t.feedback, row.sentence, false) || t.attempt !== t.feedback.attempt) return false;
      seen.add(t.id);
      return true;
    });
  });
}

// A retry after a lost acknowledgement may have its object keys in a different order.
export function matchesFeedback(value: PracticeFeedback) {
  const canonical = JSON.stringify(value, fields);
  return (other: PracticeFeedback) => other.translation === value.translation && JSON.stringify(other, fields) === canonical;
}
