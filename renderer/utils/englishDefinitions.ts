import {englishBaseForms} from "./englishLookup";

export type EnglishSelection = {text: string; start: number; end: number};
export type EnglishLookup = (word: EnglishSelection) => void;
export type EnglishNote = {definition: string; note: string};
type Sense = [part: string, meaning: string, example?: string];
type Index = Record<string, Sense[]>;
export type EnglishEntry = {note?: EnglishNote; headword?: string; senses: Sense[]; unavailable?: boolean};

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

export function parseEnglishNotes(source: string) {
  const notes = new Map<string, EnglishNote>();
  for (const line of source.split(/\r?\n/)) {
    const [key, definition, note] = line.split("|");
    if (key && definition && note) notes.set(key, {definition, note});
  }
  return notes;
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
    return {definition: "Read “" + reading + ".”", note: fraction ? "In a dollar price, two digits after the point give the cents." : "In a game, this can be your roll or the score you need to reach."};
  }
}

const notes = new Map<string, Promise<Map<string, EnglishNote>>>();
const dictionaries = new Map<string, Promise<Index>>();

async function localFile(path: string) {
  const response = await fetch(path);
  if (!response.ok) throw new Error("English dictionary file unavailable");
  return response;
}

function loadNotes(letter: string) {
  const group = letter <= "e" ? "a-e" : letter <= "m" ? "f-m" : letter <= "s" ? "n-s" : "t-z";
  if (!notes.has(group)) {
    notes.set(group, localFile("/english-notes/" + group + ".txt")
      .then(response => response.text()).then(parseEnglishNotes));
  }
  return notes.get(group)!.catch(() => { notes.delete(group); return null; });
}

function loadDictionary(letter: string) {
  if (!dictionaries.has(letter)) {
    // Keep only a few letters resident, even after a long viewing session.
    if (dictionaries.size >= 3) dictionaries.delete(dictionaries.keys().next().value);
    dictionaries.set(letter, localFile("/wordnet/" + letter + ".json")
      .then(response => response.json()).then(data => data.entries));
  }
  return dictionaries.get(letter)!.catch(() => { dictionaries.delete(letter); return null; });
}

export async function englishDefinition(word: string): Promise<EnglishEntry> {
  const key = englishKey(word);
  const numeric = numberNote(key);
  if (numeric) return {note: numeric, senses: []};
  if (!/^[a-z]/.test(key)) return {senses: []};
  const [glossary, dictionary] = await Promise.all([loadNotes(key[0]), loadDictionary(key[0])]);
  const candidates = [key, key.replace(/'s$/, ""), ...englishBaseForms(key)];
  const note = glossary?.get(key);
  for (const candidate of new Set(candidates)) {
    const index = candidate[0] === key[0] ? dictionary : await loadDictionary(candidate[0]);
    if (index && Object.hasOwn(index, candidate)) {
      return {note, headword: candidate, senses: index[candidate]};
    }
  }
  return {note, senses: [], unavailable: !dictionary || !glossary};
}
