import type {SpokenEntry} from "./spoken";
import type {LearnerPhrase} from "./learnerPhrases";
import {validJyutpingAlignment} from "../language/jyutpingReading";
import {japaneseTournamentSpellings} from "../language/japaneseNumbers";

// Only data crosses the pack boundary. Matching rules stay in the app.
interface SpokenLanguage {
  entries: SpokenEntry[];
  phrases: LearnerPhrase[];
  links: Record<string, string[]>;
  hints: Record<string, string>;
}

// Whole Jieba spans whose internal boundaries need to move. Separate from
// Mandarin splits, which only apply to an individual fused token.
type ChineseBoundaries = {boundaries?: string[][]};

export interface SpokenPack {
  id: "spoken";
  format: 1;
  revision: number;
  ja: SpokenLanguage & {adjectives: Record<string, string>; counters: Record<string, string>};
  yue: SpokenLanguage & ChineseBoundaries & {
    /** Words CantoDict lacks: numbered Jyutping, a bar and the meaning CC-CEDICT gives. */
    words?: Record<string, string>;
  };
  zh?: Pick<SpokenLanguage, "entries"> & Partial<SpokenLanguage> & ChineseBoundaries & {
    splits?: string[][];
    /** Citation readings for existing whole words. These never join two tokens. */
    readings?: Record<string, string>;
    /** Reviewed alternative spellings, used only when exact lookup misses. */
    variants?: Record<string, string>;
  };
  vi?: VietnameseWords;
}

/** What the Vietnamese tokenizer needs beyond VNEDict. Terms are lowercase in lists, as written in `words` and `own`. */
export interface VietnameseWords {
  /** Words VNEDict lacks, with their meaning: from Wiktionary, and written for Miteiru. */
  words: Record<string, string>;
  own: Record<string, string>;
  /** Entries of VNEDict that are two words or more (của anh). */
  phrases: string[];
  /** Words by how common they are: the ones at index n were seen some 2^n times, with bars between them. */
  levels: string[];
}

export interface StudyNote {
  definition: string;
  usageNote: string;
  grammar: string;
  funFact?: string;
  examples: Array<{sentence: string; meaning: string}>;
  relatedTerms: string[];
  /** Some entries teach an exact Traditional spelling in its own right. */
  script?: "Hant";
  /** Alternative display of the same Mandarin lesson. Share English by
   * example index unless a translation quotes a different written form. */
  traditional?: {
    term: string;
    sentences: string[];
    meanings?: string[];
    relatedTerms: string[];
    grammar?: string;
    usageNote?: string;
    definition?: string;
  };
}

export const noteLanguages = ["ja", "yue", "zh"] as const;
export type NoteLanguage = typeof noteLanguages[number];
const text = (s: unknown): s is string => typeof s === "string" && !!s.trim() && s.length <= 2048;
const object = (value: unknown) => !!value && typeof value === "object" && !Array.isArray(value);
const strings = (list: unknown): list is string[] => Array.isArray(list) && list.every(text);
const label = (key: string) => text(key) && key.length <= 100 && !Object.hasOwn(Object.prototype, key);
export const validStudyTerm = (key: unknown): key is string =>
  text(key) && label(key) && key.trim() === key && !/[\p{Cc}<>]/u.test(key);

function validExample(row: SpokenEntry | LearnerPhrase, example: {example: string; traditionalExample?: string},
    language: NoteLanguage) {
  // 直播 has one spelling but its surrounding sentence still has two scripts.
  const traditional = row.traditional ?? (language === "zh" ? row.surface : undefined);
  return !!example && text(example.example) && example.example.includes(row.surface) &&
    (example.traditionalExample === undefined || (text(traditional) &&
      text(example.traditionalExample) && example.traditionalExample.includes(traditional)));
}

function validUsageExamples(phrase: LearnerPhrase, language: NoteLanguage) {
  const examples = phrase.usageExamples;
  return examples === undefined || (object(examples) && Object.entries(examples).every(([key, item]) =>
    label(key) && validExample(phrase, item, language) && text(item.translation)));
}

function validChineseSupplement(row: SpokenEntry | LearnerPhrase, language: NoteLanguage) {
  const reading = "additionalReading" in row && row.additionalReading;
  if (typeof reading !== "boolean") return false;
  if ("joinWhenSplit" in row && (typeof row.joinWhenSplit !== "boolean" ||
    !("senseKeywords" in row) || Array.from(row.surface).length < 2)) return false;
  if ("senseKeywords" in row) {
    const keys = row.senseKeywords;
    if (reading || !strings(keys) || !keys.length || keys.length > 12 || new Set(keys).size !== keys.length
        || keys.some(key => key.length > 64 || !/^[a-z]+(?: [a-z]+)*$/.test(key))) return false;
  } else if (!reading) return true;
  // Both Chinese dictionaries support extra senses. Only Cantonese
  // supplements can add another reading to an existing headword.
  const han = /^[㐀-䶿一-鿿\uf900-\ufaff\u{20000}-\u{323af}]+$/u;
  return (language === "yue" || language === "zh" && !reading)
    && "meaning" in row && !("translation" in row)
    && !row.preferReading && row.otherReadings === undefined
    && han.test(row.surface) && (row.traditional === undefined || han.test(row.traditional));
}

function validLanguage(data: SpokenLanguage, language: NoteLanguage) {
  if (!object(data) || !Array.isArray(data.entries) || !data.entries.length || !Array.isArray(data.phrases)
      || !object(data.links) || !object(data.hints)) return false;
  const words = new Set<string>();
  for (const row of [...data.entries, ...data.phrases]) {
    if (!row || !label(row.surface) || words.has(row.surface) || !text(row.reading) ||
        !validExample(row, row, language) || !text(row.hint) || !validChineseSupplement(row, language) ||
        (row.nativeWord !== undefined && typeof row.nativeWord !== "boolean") ||
        (row.nativeWord && (!/^[ぁ-ゖー]{1,100}$/u.test(row.reading) || Array.from(row.surface).length < 2 ||
          ("parts" in row && row.parts !== undefined) || ("definition" in row && row.definition !== undefined))) ||
        (row.pos !== undefined && !text(row.pos))) return false;
    if (language === "yue" && !validJyutpingAlignment(row.surface, row.reading)) return false;
    words.add(row.surface);
    if (row.spellings !== undefined) {
      if (language !== "ja" || !strings(row.spellings) || !row.spellings.length || row.spellings.length > 12 ||
          "parts" in row || "definition" in row) return false;
      for (const spelling of row.spellings) {
        if (!/^[ぁ-ゖァ-ヺー㐀-䶿一-鿿]{2,24}$/u.test(spelling) || words.has(spelling)) return false;
        words.add(spelling);
      }
    }
  }
  const phrases = new Set(data.phrases.map(p => p.surface));
  return data.entries.every(e => text(e.meaning) && [e.partOfSpeech, e.misc, e.otherReadings].every(v => v === undefined || strings(v))
      && (e.preferReading === undefined || typeof e.preferReading === "boolean"))
    && data.phrases.every(p => text(p.translation) && (p.definition === undefined || text(p.definition))
      && validUsageExamples(p, language) && (p.packReading === undefined || text(p.packReading))
      && (p.preferReading === undefined || typeof p.preferReading === "boolean")
      && (p.parts === undefined || (strings(p.parts) && p.parts.length > 1 && p.parts.join("") === p.surface)))
    && Object.entries(data.links).every(([key, list]) => label(key) && strings(list) && list.every(s => phrases.has(s)))
    && Object.values(data.hints).every(text);
}

function validLinks(links: unknown): links is string[] {
  return strings(links) && links.length <= 2 && links.every(validStudyTerm) && new Set(links).size === links.length;
}

function validTraditional(note: StudyNote) {
  const form = note.traditional;
  if (form === undefined) return true;
  return note.script === undefined && object(form) && validStudyTerm(form.term) &&
    [form.usageNote, form.grammar, form.definition].every(v => v === undefined || text(v)) &&
    validLinks(form.relatedTerms) && form.relatedTerms.length === note.relatedTerms.length &&
    !form.relatedTerms.includes(form.term) && strings(form.sentences) && form.sentences.length === note.examples.length &&
    new Set(form.sentences).size === form.sentences.length && form.sentences.some(s => s.includes(form.term)) &&
    (form.meanings === undefined || strings(form.meanings) && form.meanings.length === note.examples.length);
}

export function isStudyNote(value: unknown): value is StudyNote {
  const note = value as StudyNote;
  return object(note) && text(note.definition) && text(note.usageNote) && text(note.grammar) &&
    (note.funFact === undefined || text(note.funFact)) &&
    (note.script === undefined || note.script === "Hant") && validLinks(note.relatedTerms) &&
    Array.isArray(note.examples) && note.examples.length >= 2 && note.examples.length <= 6 &&
    note.examples.every(e => !!e && text(e.sentence) && text(e.meaning)) &&
    new Set(note.examples.map(e => e.sentence)).size === note.examples.length && validTraditional(note);
}

/** Apply only the authored display fields. No conversion is run on personal text. */
export function studyNoteView(note: StudyNote, traditional: boolean): StudyNote {
  const form = traditional && note.traditional;
  if (!form) return note;
  return {
    definition: form.definition ?? note.definition,
    usageNote: form.usageNote ?? note.usageNote,
    grammar: form.grammar ?? note.grammar,
    funFact: note.funFact,
    relatedTerms: form.relatedTerms,
    examples: form.sentences.map((sentence, i) => ({sentence, meaning: form.meanings?.[i] ?? note.examples[i].meaning})),
    script: "Hant"
  };
}

// Keep a Latin button label literal in mixed forms such as 横B. Never
// invent a Chinese syllable or count the label as a neutral tone.
function validMandarinReading(surface: string, syllables: string[]) {
  const chars = Array.from(surface);
  return chars.length === syllables.length && chars.some(c => !/^[A-Z]$/.test(c))
    && chars.every((char, i) => /^[A-Z]$/.test(char) ? syllables[i] === char : /^[a-zü]+[1-5]$/.test(syllables[i]));
}

function validBoundaries(rows: string[][] | undefined, forms: Set<string>, allowJoin = false) {
  if (rows === undefined) return true;
  if (!Array.isArray(rows)) return false;
  for (const parts of rows) {
    // One multi-character headword joins whole native tokens, e.g. 后 + 年.
    // A split never accepts a single part, which would expand to itself.
    if (!strings(parts) || !parts.length || parts.length > 5 ||
        (parts.length === 1 && (!allowJoin || Array.from(parts[0]).length < 2)) ||
        parts.some(part => !/^[〇㐀-䶿一-鿿\uf900-\ufaff\u{20000}-\u{323af}]{1,8}$/u.test(part))) return false;
    const surface = parts.join("");
    if (forms.has(surface)) return false;
    forms.add(surface);
  }
  return true;
}

function validMandarin(data: NonNullable<SpokenPack["zh"]>) {
  if (!data || !validLanguage({phrases: [], links: {}, hints: {}, ...data}, "zh")) return false;
  const rows = [...data.entries, ...data.phrases ?? []];
  const forms = new Set(rows.map(e => e.surface));
  for (const {surface, traditional, reading} of rows) {
    const syllables = reading.split(" ");
    if (!validMandarinReading(surface, syllables)) return false;
    if (traditional !== undefined) {
      if (!label(traditional) || forms.has(traditional) || !validMandarinReading(traditional, syllables)) return false;
      forms.add(traditional);
    }
  }
  if (data.readings !== undefined && (!object(data.readings) || !Object.entries(data.readings).every(([form, reading]) =>
    /^[㐀-䶿一-鿿]{2,12}$/.test(form) && !forms.has(form) && text(reading) && validMandarinReading(form, reading.split(" "))))) return false;
  if (!validBoundaries(data.splits, forms)) return false;
  if (data.variants !== undefined) {
    const variants = data.variants;
    const han = /^[㐀-䶿一-鿿]{2,12}$/;
    if (!object(variants) || !Object.entries(variants).every(([form, key]) =>
      han.test(form) && !forms.has(form) && text(key) && form.length === key.length &&
      han.test(key) && !Object.hasOwn(variants, key))) return false;
  }
  return validBoundaries(data.boundaries, forms, true);
}

const validCantoneseWords = (words: Record<string, string>) => object(words) && Object.entries(words).every(([word, entry]) => {
  const bar = text(entry) ? entry.indexOf("|") : -1;
  return /^[㐀-䶿一-鿿]{1,12}$/.test(word) && bar > 0 && Boolean(entry.slice(bar + 1).trim())
    && entry.slice(0, bar).split(" ").length === word.length && /^(?:[a-z]+[1-6] ?)+$/.test(entry.slice(0, bar));
});

function validVietnamese(data: VietnameseWords) {
  return object(data) && [data.words, data.own].every((words) => object(words) &&
      Object.entries(words).every(([word, meaning]) => validStudyTerm(word) && text(meaning)))
    && strings(data.phrases) && Array.isArray(data.levels) && data.levels.length <= 40
    && data.levels.every((list) => typeof list === "string");
}

export function readSpokenPack(raw: unknown): SpokenPack {
  const data = raw as SpokenPack;
  if (!data || data.format !== 1 || data.id !== "spoken" || !Number.isSafeInteger(data.revision) ||
      data.revision < 1 || data.revision > 0x7fffffff) throw new Error("Unsupported study pack");
  if (!validLanguage(data.ja, "ja") || !validLanguage(data.yue, "yue") || (data.zh !== undefined && !validMandarin(data.zh)) ||
      !validBoundaries(data.yue.boundaries, new Set([...data.yue.entries, ...data.yue.phrases].map(e => e.surface)), true) ||
      (data.yue.words !== undefined && !validCantoneseWords(data.yue.words)) || (data.vi !== undefined && !validVietnamese(data.vi)) ||
      ![data.ja.adjectives, data.ja.counters].every(index => object(index) && Object.values(index).every(text))) {
    throw new Error("Invalid spoken dictionary");
  }
  return data;
}

// The worker, the renderer and the headless server each initialize their own
// indexes before the first lookup. Keep references held by the token joiners.
export const japaneseSpoken = new Map<string, SpokenEntry>();
export const cantoneseSpoken = new Map<string, SpokenEntry>();
export const mandarinSpoken = new Map<string, SpokenEntry>();
/** Words CantoDict lacks, with the meaning of CC-CEDICT. */
export const cantoneseWords = new Map<string, {reading: string; meaning: string}>();
export const japanesePhrases = new Map<string, LearnerPhrase>();
export const japaneseSpellingAliases = new Map<string, string>();
export const cantoneseSpellingAliases = new Map<string, string>();
export const cantonesePhrases = new Map<string, LearnerPhrase>();
export const mandarinPhrases = new Map<string, LearnerPhrase>();
export const japaneseHints = new Map<string, string>();
export const cantoneseHints = new Map<string, string>();
export const mandarinHints = new Map<string, string>();
export const mandarinSplits = new Map<string, readonly string[]>();
export const mandarinReadings = new Map<string, string>();
export const mandarinVariants = new Map<string, string>();
/** `meanings` holds both lists of words; `levels` how common a word is, as a power of two. */
export const vietnameseWords = {meanings: new Map<string, string>(), own: new Set<string>(), phrases: new Set<string>(), levels: new Map<string, number>()};
const boundaryIndex = () => ({words: new Map<string, readonly string[]>(), prefixes: new Set<string>()});
export const chineseBoundaries = {zh: boundaryIndex(), yue: boundaryIndex()};
export const adjectives = new Map<string, string>();
export const counters = new Map<string, string>();
export const phraseLinks: Record<NoteLanguage, Record<string, string[]>> = {ja: {}, yue: {}, zh: {}};
export const phraseIndex = {ja: new Map<string, LearnerPhrase[]>(), yue: new Map<string, LearnerPhrase[]>(), zh: new Map<string, LearnerPhrase[]>()};
const wordsByLang = {ja: japaneseSpoken, yue: cantoneseSpoken, zh: mandarinSpoken};
const phrasesByLang = {ja: japanesePhrases, yue: cantonesePhrases, zh: mandarinPhrases};
const hintsByLang = {ja: japaneseHints, yue: cantoneseHints, zh: mandarinHints};

/** Search can explain a whole construction even when the tokenizer must
 * preserve the verb it contains (食べている) or separate words (會 / 唔 / 會). */
export function spokenDefinition(lang: NoteLanguage, query: string): SpokenEntry | undefined {
  const entry = wordsByLang[lang].get(query);
  if (entry) return entry;
  const phrase = phrasesByLang[lang].get(query);
  if (!phrase?.definition) return;
  const {surface, reading, hint, example, traditional, traditionalExample} = phrase;
  return {surface, reading, hint, example, traditional, traditionalExample, meaning: phrase.definition};
}

export const prefixes = {ja: new Set<string>(), yue: new Set<string>(), zh: new Set<string>()};
let loadedRevision: number | undefined;
export const spokenRevision = () => loadedRevision;

function replace<K, V>(map: Map<K, V>, pairs: Iterable<[K, V]>) {
  map.clear();
  for (const [key, value] of pairs) map.set(key, value);
}

function indexPrefixes(prefix: Set<string>, surfaces: Iterable<string>) {
  prefix.clear();
  for (const surface of surfaces) {
    for (let i = 1; i < surface.length; i++) prefix.add(surface.slice(0, i));
  }
}

// The full-width spelling can be the dictionary form (有機ＥＬ).
// Only fold letter width for known labels. Case, kana and personal
// words must stay distinct, e.g. 空N and 空n.
function japaneseAliases(term: string) {
  if (term === "Ｔシャツ") return ["Tシャツ"];
  if (term === "有機ＥＬ") return ["有機EL", "有機EＬ", "有機ＥL"];
  if (/^(?:空N|(?:[上下横]|通常)B|FF外)$/.test(term)) {
    return [term.replace(/[A-Z]/g, c => String.fromCharCode(c.charCodeAt(0) + 0xfee0))];
  }
  return japaneseTournamentSpellings(term);
}

// A Latin word embedded in a Hong Kong expression often changes case
// between captions (爆seed, 爆Seed, 爆SEED). Avoid folding standalone
// English, arbitrary mixed case, or any exact spelling in the same pack.
function indexCantoneseAliases(surfaces: string[]) {
  cantoneseSpellingAliases.clear();
  const ambiguous = new Set<string>();
  for (const term of surfaces) {
    if (!/[a-z]/i.test(term) || !/\p{Script=Han}/u.test(term) || cantonesePhrases.get(term)?.parts) continue;
    const lower = term.toLowerCase();
    for (const form of [lower, term.toUpperCase(), lower.replace(/[a-z]/, c => c.toUpperCase())]) {
      if (cantoneseSpoken.has(form) || cantonesePhrases.has(form)) continue;
      const other = cantoneseSpellingAliases.get(form);
      if (other && other !== term) ambiguous.add(form);
      cantoneseSpellingAliases.set(form, term);
    }
  }
  for (const form of ambiguous) cantoneseSpellingAliases.delete(form);
  surfaces.push(...cantoneseSpellingAliases.keys());
}

// Mandarin aliases keep one character per syllable. Slice by character,
// retaining the subtitle script in the highlighted phrase and its example.
function traditionalPhrase(row: LearnerPhrase): LearnerPhrase {
  if (!row.traditional || !row.parts) return row;
  const chars = Array.from(row.traditional);
  let offset = 0;
  const parts = row.parts.map(word => {
    const start = offset;
    offset += Array.from(word).length;
    return chars.slice(start, offset).join("");
  });
  return {...row, surface: row.traditional, parts,
    example: row.traditionalExample ?? row.example.replaceAll(row.surface, row.traditional)};
}

export function loadSpokenPack(raw: unknown): SpokenPack {
  const data = readSpokenPack(raw);
  replace(mandarinReadings, Object.entries(data.zh?.readings ?? {}));
  replace(mandarinVariants, Object.entries(data.zh?.variants ?? {}));
  replace(mandarinSplits, (data.zh?.splits ?? []).map(parts => [parts.join(""), parts]));
  const phraseParts: Record<"zh" | "yue", Array<[string, string[]]>> = {zh: [], yue: []};
  for (const lang of noteLanguages) {
    const {entries = [], phrases = [], links = {}, hints = {}} = data[lang] ?? {};
    const words = wordsByLang[lang];
    const examples = phrasesByLang[lang];
    replace(words, entries.map(e => [e.surface, e]));
    replace(examples, phrases.map(p => [p.surface, p]));
    if (lang === "zh") {
      for (const row of entries) if (row.traditional) words.set(row.traditional, row);
      for (const row of phrases) if (row.traditional) examples.set(row.traditional, row);
    }
    replace(hintsByLang[lang], Object.entries(hints));
    phraseLinks[lang] = links;
    const surfaces = [...words.keys(), ...examples.keys()];
    if (lang === "ja") {
      japaneseSpellingAliases.clear();
      for (const term of surfaces) {
        if (examples.get(term)?.parts) continue;
        for (const alias of japaneseAliases(term)) {
          if (!words.has(alias) && !examples.has(alias)) japaneseSpellingAliases.set(alias, term);
        }
        const row = words.get(term) ?? examples.get(term);
        for (const spelling of row?.spellings ?? []) japaneseSpellingAliases.set(spelling, term);
      }
      surfaces.push(...japaneseSpellingAliases.keys());
    }
    if (lang === "yue") indexCantoneseAliases(surfaces);
    indexPrefixes(prefixes[lang], surfaces);
    const index = phraseIndex[lang];
    index.clear();
    for (const [form, row] of examples) {
      const phrase = form === row.surface ? row : traditionalPhrase(row);
      if (!phrase.parts) continue;
      // An exact expression can require moving a word boundary (电 / 竞选 /
      // 手 → 电竞 / 选手) as well as opening a single Jieba token like 别碰.
      // Keep the question in 好 / 唔 / 好睇 and 会 / 不 / 会 instead of
      // reading 唔好 as a prohibition or 不会 as a negative answer.
      if (lang !== "ja") {
        const question = phrase.parts.length === 3 && phrase.parts[1] === (lang === "zh" ? "不" : "唔")
          && phrase.parts[2].startsWith(phrase.parts[0]);
        // Leave result complements to the ordinary tokenizer. Forcing a
        // single 聽到 token here would interfere with both the changed tone
        // in 聽唔聽到我 and the time boundary in 聽唔聽到六點.
        const result = lang === "yue" && /^(?:睇|聽|搵)到$/.test(phrase.parts[2] ?? "");
        // A Mandarin phrase may point at an existing dictionary entry
        // while still specifying a split, e.g. 来得 / 及 → 来 / 得 / 及.
        // In paired lunar dates a numeric token can steal the last digit
        // of the first day, e.g. 初 / 一十五 rather than 初一 / 十五.
        const lunarDates = lang === "yue" && phrase.parts.length === 2 &&
          /^初[一二三四五六七八九十]$/.test(phrase.parts[0]) && /^十[一二三四五六七八九]$/.test(phrase.parts[1]);
        if (lang === "zh" || lunarDates || (question && !result)) phraseParts[lang].push([form, phrase.parts]);
      }
      const first = phrase.parts[0];
      const list = index.get(first) ?? [];
      list.push(phrase);
      index.set(first, list);
    }
    for (const list of index.values()) list.sort((a, b) => b.surface.length - a.surface.length);
  }
  for (const lang of ["yue", "zh"] as const) {
    const index = chineseBoundaries[lang];
    replace(index.words, (data[lang]?.boundaries ?? []).map(parts => [parts.join(""), parts]));
    for (const [form, parts] of phraseParts[lang]) index.words.set(form, parts);
    indexPrefixes(index.prefixes, index.words.keys());
  }
  replace(adjectives, Object.entries(data.ja.adjectives));
  replace(counters, Object.entries(data.ja.counters));
  replace(cantoneseWords, Object.entries(data.yue.words ?? {}).map(([word, entry]) => [word, {reading: entry.slice(0, entry.indexOf("|")), meaning: entry.slice(entry.indexOf("|") + 1)}]));
  const vi = data.vi ?? {words: {}, own: {}, phrases: [], levels: []};
  replace(vietnameseWords.meanings, [...Object.entries(vi.words), ...Object.entries(vi.own)]);
  vietnameseWords.own = new Set(Object.keys(vi.own));
  vietnameseWords.phrases = new Set(vi.phrases);
  replace(vietnameseWords.levels, vi.levels.flatMap((list, level) => list ? list.split("|").map((word) => [word, level] as [string, number]) : []));
  loadedRevision = data.revision;
  return data;
}

// Forward only inflection classes and the few reviewed lattice candidates.
// All other matches stay in the whole-token joiner.
export const spokenLemmas = () => JSON.stringify([...japaneseSpoken.values(), ...japanesePhrases.values()]
  .filter(row => row.nativeWord || ("partOfSpeech" in row && row.partOfSpeech?.length))
  .flatMap(row => [row.surface, ...(row.spellings ?? [])].map(surface => ({
    surface, partOfSpeech: "partOfSpeech" in row ? row.partOfSpeech : undefined,
    reading: row.nativeWord ? row.reading : undefined
  }))));
