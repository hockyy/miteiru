import {invoke} from "@tauri-apps/api/core";
import {langpackStatus} from "../platform/languagePacks";
import {englishBaseForms} from "./englishLookup";

export type EnglishSelection = {text: string; start: number; end: number};
export type EnglishLookup = (word: EnglishSelection) => void;
export type EnglishNote = {definition: string; note: string};
type Sense = [part: string, meaning: string, example?: string];
export type EnglishEntry = {
  note?: EnglishNote;
  headword?: string;
  senses: Sense[];
  source?: "WordNet" | "Webster";
  unchanged?: {word: string; label: string};
  related?: Array<{word: string; label: string}>;
  unavailable?: boolean;
  packMissing?: boolean;
};
type Row = EnglishEntry & {hint?: string; unchangedTenses?: string};

export const englishKey = (word: string) =>
  word.normalize("NFC").toLowerCase().replace(/[’‘]/g, "'").replace(/[‐‑]/g, "-");

// Keep contractions, hyphenated compounds and game dice together, using UTF-16
// offsets so the same hit targets work across styled ASS runs and plain text.
const WORD = /\d{1,2}:\d{2}(?:am|pm)|\d*d\d+s?\b|\d+(?:\.\d+)?(?:st|nd|rd|th|%)?|[\p{Script=Latin}\p{M}]+(?:['’‘‐‑-][\p{Script=Latin}\p{M}]+)*/giu;

export function englishWords(text: string) {
  return Array.from(text.matchAll(WORD), match => ({
    start: match.index, end: match.index + match[0].length, surface: match[0], lookup: match[0],
  }));
}

// The player stores the study language on both subtitle containers. Use the
// translation file's own tag, or sample unlabelled embedded tracks instead.
export function hasEnglishTranslation(path: string, lines: {text: string}[]) {
  const name = path?.split(/[\\/]/).pop() ?? "";
  const stem = name.replace(/\.[^.]+$/, "").replace(/[._-](?:forced|sdh|cc)$/i, "");
  const tag = stem.match(/(?:^|[._-])(english|eng|[a-z]{2}|jpn|chi|zho|yue|vie|spa|fre|ger|ind)(?:[-_](?:us|gb|au|ca|cn|tw|hk|hans|hant))?$/i);
  if (tag) return /^(en|eng|english)$/i.test(tag[1]);
  const sample = lines.slice(0, 50).map(line => line.text.slice(0, 180)).join(" ").replace(/<[^>]*>/g, "");
  if (/\b(?:the|there|this|that|are|and|you|your|we|with|have|what|it's|from|just|but|they)\b/i.test(sample)) return true;
  return lines.length < 10 && /[a-z]/i.test(sample) && !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(sample);
}

const SMALL = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

function readNumber(digits: string) {
  const n = Number(digits);
  if (n >= 100) return digits;
  return SMALL[n] ?? TENS[Math.floor(n / 10)] + (n % 10 ? "-" + SMALL[n % 10] : "");
}

function numberNote(key: string): EnglishNote | undefined {
  const dice = /^(\d*)d(\d+)(s?)$/.exec(key);
  if (dice) {
    const [, count, sides, plural] = dice;
    const howMany = count || (plural ? "" : "1");
    return {
      definition: howMany === "1" ? "One die with " + sides + " sides." : (howMany ? "Roll " + readNumber(howMany) + " dice" : "Dice") + " with " + sides + " sides each.",
      note: "The number before “d” tells you how many dice to roll. The number after it gives the sides on each die.",
    };
  }
  if (/^\d+:\d+(am|pm)$/.test(key)) {
    return {definition: "A time on a 12-hour clock.", note: key.endsWith("am") ? "AM runs from midnight to just before noon." : "PM runs from noon to just before midnight."};
  }
  if (/^\d+(?:st|nd|rd|th)$/.test(key)) {
    const day = readNumber(key.slice(0, -2)).replace(/(one|two|three|five|eight|nine|twelve|y)$/, ending =>
      ({one: "first", two: "second", three: "third", five: "fifth", eight: "eighth", nine: "ninth", twelve: "twelfth", y: "ieth"})[ending]);
    const reading = /^(?:\d+)$/.test(day) ? key : /(?:first|second|third|th)$/.test(day) ? day : day + "th";
    return {definition: "Position in a sequence. Read “" + reading + ".”", note: "After a month, this tells you which day of the month."};
  }
  if (key.endsWith("%")) return {definition: "A share out of 100.", note: "Read % as “percent”. A discount of 20% saves you one fifth of the price."};
  if (/^\d/.test(key)) {
    const [whole, fraction] = key.split(".");
    const reading = readNumber(whole) + (fraction ? " point " + [...fraction].map(readNumber).join(" ") : "");
    return {definition: "Read “" + reading + ".”", note: fraction ? "In a dollar price, two digits after the point give the cents." : "A whole number can tell you how many things there are."};
  }
}

type ReadRows = (keys: string[]) => Promise<Array<Row | null>>;

function usage(word: string, row: Row): EnglishNote | undefined {
  if (row.note) return row.note;
  const [first] = row.senses;
  if (!first) return;
  const [part, definition, example] = first;
  if (example) return {definition, note: "“" + example + "”"};
  if (row.hint) return {definition, note: row.hint};
  const link = row.related?.find(item => !item.label.startsWith("without ") && !/^(prefix|suffix) /.test(item.label));
  if (link) return {definition, note: link.label.endsWith(" of")
    ? "“" + word + "” is the " + link.label + " “" + link.word + "”."
    : "The " + link.label + " is “" + link.word + "”."};
  const pattern = {
    adj: "An adjective describing a person, place or thing.",
    adv: "An adverb. Look for the action or quality it modifies.",
    noun: "A noun. Look for the words around it that tell you which one or how many.",
    verb: "A verb. The subject tells you who or what performs the action.",
  }[part];
  return {definition, note: pattern ?? "This is a historical use of “" + word + "”. Modern usage may differ."};
}

function forForm(lemma: Row, label: string): Row {
  // A verb form such as “shone” needs the verb sense of “shine”, ahead of
  // unrelated noun senses. Its example or hint must match that sense too.
  const part = /tense|participle|person|plural present/.test(label) ? "verb" :
    label.includes("plural") ? "noun" : "adj";
  const first = lemma.senses.findIndex(sense => sense[0] === part);
  if (first <= 0) return lemma;
  const senses = [...lemma.senses].sort((a, b) => Number(b[0] === part) - Number(a[0] === part));
  return {...lemma, hint: undefined, senses};
}

// Prefer definitions of the word itself. A spelling such as “saw” can be both
// an independent word and the past of “see”. Keep both paths available.
export async function resolveEnglish(key: string, read: ReadRows): Promise<EnglishEntry> {
  const plain = key.replace(/'s$/, "");
  const keys = [...new Set([key, plain, ...englishBaseForms(plain)])];
  const rows = await read(keys);
  const index = rows.findIndex(Boolean);
  if (index < 0) return {senses: []};
  const exact = rows[index]!;
  const bases = (exact.related ?? []).filter(item => item.label.endsWith(" of"));
  // “Does” is usually from “do”, even though it can be the plural of “doe”.
  const auxiliary = (word: string) => Number(/^(do|have|be)$/.test(word));
  bases.sort((a, b) => auxiliary(b.word) - auxiliary(a.word));
  const missing = bases.map(link => link.word).filter(word => !keys.includes(word));
  const lemmas = missing.length ? await read(missing) : [];
  const found = new Map([...keys, ...missing].map((word, i) => [word, i < rows.length ? rows[i] : lemmas[i - rows.length]]));
  const base = bases.find(link => found.get(link.word)?.senses.length || found.get(link.word)?.note);
  const lemma = base && forForm(found.get(base.word)!, base.label);
  const finiteVerb = base && /past tense|person|plural present/.test(base.label);
  const inherit = lemma && (!exact.senses.length || (!exact.note && lemma.source === "WordNet" &&
    (exact.source === "Webster" || finiteVerb)));
  const headword = inherit ? base.word : keys[index];
  const main = inherit ? lemma : exact;
  const related = [...bases, ...(exact.related ?? []).filter(item => !item.label.endsWith(" of"))];
  if (index > 0) related.unshift({word: keys[index], label: key.endsWith("'s") ? "possessive of" : "base form"});
  if (lemma) {
    for (const link of lemma.related ?? []) {
      if (!link.label.endsWith(" of") && link.word !== key && !related.some(item => item.word === link.word)) related.push(link);
    }
  }
  const senses = inherit && exact.source === main.source ? [...main.senses, ...exact.senses] : main.senses;
  const unchanged = exact.unchangedTenses ? {word: keys[index], label: exact.unchangedTenses}
    : lemma?.unchangedTenses ? {word: base.word, label: lemma.unchangedTenses} : undefined;
  return {
    headword, note: exact.note ?? usage(headword, main), source: main.source,
    senses, unchanged, related: related.filter(item => item.word !== key),
  };
}

export async function englishDefinition(word: string): Promise<EnglishEntry> {
  const key = englishKey(word);
  const numeric = numberNote(key);
  if (numeric) return {note: numeric, senses: []};
  if (!/^[a-z]/.test(key) || key.length > 128) return {senses: []};
  try {
    const pack = (await langpackStatus()).packs.find(item => item.id === "notes-en");
    if (!pack?.dir || pack.state === "missing") return {senses: [], packMissing: true};
    const path = [pack.dir, "language-assets", "notes-en", "dictionary.mtrpack"].join(pack.dir.includes("\\") ? "\\" : "/");
    const handle = await invoke<number>("table_open", {path});
    try {
      return await resolveEnglish(key, async keys => {
        const values = await invoke<(string | null)[]>("table_get_many", {handle, keys});
        return values.map(raw => raw ? JSON.parse(raw) : null);
      });
    } finally {
      await invoke("table_close", {handle});
    }
  } catch {
    return {senses: [], unavailable: true};
  }
}
