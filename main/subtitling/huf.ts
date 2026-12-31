/** Languages a learner can subtitle a line in, by the codes HUF translations use (`id` is Indonesian). */
export const TRANSLATIONS = ["en", "id"] as const;
export type Translation = typeof TRANSLATIONS[number];

export interface HufWord {
  text: string;
  /** Kana or romaji given by the file. The first is what was said, the rest are accepted too. */
  readings: string[];
  /** Optional display spelling. The checker always uses kana when available. */
  romaji?: string;
  /**
   * Reviewed spellings of a name in Latin letters, exactly as its owner writes it: `Mizumiya Su` for 水宮枢. They count
   * as heard right whatever the usual romanization says.
   */
  aliases: string[];
  /** Milliseconds from the start of the line, only when the file really times its words. */
  at?: number;
}

export interface HufLine {
  id: string;
  startMs: number;
  endMs: number;
  text: string;
  words: HufWord[];
  translations: Partial<Record<Translation, string>>;
}

export interface HufClip {
  /** Japanese is the source unless the file explicitly requests a listening drill. */
  translationOnly: boolean;
  /** Optional. Keeps the learner's drafts when the files are renamed. */
  id?: string;
  title?: string;
  people: string[];
  lines: HufLine[];
}

const MAX_LINES = 2000;
const MAX_TEXT = 1000;
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const string = (value: unknown) => typeof value === "string" ? value.trim() : "";
const strings = (value: unknown) => (Array.isArray(value) ? value : [value]).map(string).filter(Boolean);
/** Sound descriptions in brackets, （笑） or [music], are not lines to write down. Quotes 「」 are speech. */
export const ASIDE = /（[^）]*）|\([^)]*\)|【[^】]*】|\[[^\]]*\]/g;
/** A run of w is laughter. */
const LAUGHTER = /(?<![\p{Script=Latin}])[wｗ]+(?![\p{Script=Latin}])/giu;
const isSpoken = (text: string) => /[\p{L}\p{N}]/u.test(text.replace(ASIDE, "").replace(LAUGHTER, ""));
/** HUF writes a ruby either as text or as `{content: text}`. */
const ruby = (value: unknown) => string(value) || string(record(value).content);

/** `readings` may be one reading, a list, or a map like the older `rubyMap`. */
function readingsOf(word: Record<string, unknown>): string[] {
  const found: string[] = [];
  for (const source of [word.readings, word.reading, word.rubyMap]) {
    if (typeof source === "string" || Array.isArray(source)) found.push(...(Array.isArray(source) ? source : [source]).map(ruby));
    else {
      const map = record(source);
      // Kana says more than romaji (おう and おお), so romaji only fills in for it.
      const kana = ["hiragana", "kana", "furigana", "katakana"].map(key => ruby(map[key])).find(Boolean);
      found.push(kana || ruby(map.romaji));
    }
  }
  return [...new Set(found.filter(Boolean))];
}

const aliasesOf = (value: unknown) => [...new Set((Array.isArray(value) ? value : []).map(string).filter(alias => alias && alias.length <= 80))].slice(0, 8);

function wordsOf(sentence: Record<string, unknown>, lineStart: number, duration: number): HufWord[] {
  const raw = Array.isArray(sentence.words) ? sentence.words.map(record) : [];
  const words = raw.map((word): HufWord => {
    // Newer files count from the start of the line. Older ones used the clip's own clock.
    const at = Number.isFinite(word.startAtMs) ? Number(word.startAtMs)
      : Number.isFinite(word.startMs) ? Number(word.startMs) - lineStart : NaN;
    const romaji = ruby(record(word.rubyMap).romaji);
    return {text: typeof word.content === "string" ? word.content : "", readings: readingsOf(word), aliases: aliasesOf(word.aliases), at,
      ...(/^[a-zāīūēō][a-zāīūēō' -]{0,99}$/i.test(romaji) ? {romaji} : {})};
  }).filter(word => word.text);
  // Speech recognition often gives several words one time, and even two times place a line better than a guess. One time
  // for the whole line, as in Miteiru's own exports, says nothing.
  const timed = words.every((word, i) => word.at! >= 0 && word.at! < duration && (!i || word.at! >= words[i - 1].at!))
    && new Set(words.map(word => word.at)).size > 1;
  return words.map(({at, ...word}) => timed ? {...word, at} : word);
}

/**
 * Reads a holokara-unified-format document. Lines come back in time order with `syncMs` applied.
 * A line without speech (♪, ｗｗｗ, a sound description) is left out, because there is nothing to write down.
 */
export function parseHuf(content: string): HufClip {
  let root: Record<string, unknown>;
  try { root = record(JSON.parse(content.replace(/^\uFEFF/, ""))); } catch { throw new Error("The .huf file is not valid JSON."); }
  if (root.format !== "holokara-unified-format") throw new Error("The .huf file is not in the holokara-unified-format.");
  const sync = Number.isFinite(root.syncMs) ? Number(root.syncMs) : 0;
  const sentences = Array.isArray(root.sentences) ? root.sentences : Array.isArray(root.contents) ? root.contents : [];
  if (sentences.length > MAX_LINES) throw new Error(`The .huf file has more than ${MAX_LINES} lines.`);
  const seen = new Set<string>();
  const lines = sentences.map(record).flatMap((sentence, index): HufLine[] => {
    const start = Number(sentence.startMs);
    const end = Number(sentence.endMs);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return [];
    const words = wordsOf(sentence, start, end - start);
    const text = words.map(word => word.text).join("");
    if (!isSpoken(text) || text.length > MAX_TEXT) return [];
    // Drafts are kept by line id, so two lines must never share one.
    let id = string(sentence.id) || `sentence-${String(index + 1).padStart(3, "0")}`;
    for (let copy = 2; seen.has(id); copy++) id = `${string(sentence.id) || "sentence"}-${index + 1}-${copy}`;
    seen.add(id);
    const given = {...record(sentence.translation), ...record(sentence.translations)};
    const translations = Object.fromEntries(TRANSLATIONS.map(lang => [lang, ruby(given[lang])]).filter(([, value]) => value));
    return [{id, startMs: Math.max(0, Math.trunc(start + sync)), endMs: Math.max(1, Math.trunc(end + sync)), text, words, translations}];
  }).filter(line => line.endMs > line.startMs).sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  return {
    ...(string(root.id) ? {id: string(root.id)} : {}), ...(string(root.title) ? {title: string(root.title)} : {}),
    translationOnly: root.practice !== "dictation", people: strings(root.singer), lines,
  };
}
