import {comparableJyutping, comparablePinyin, pinyinToNumbers} from "./readings";
import {jyutpingReadings} from "./jyutpingReading";
import {matchesCantoneseUsage} from "./cantoneseUsage";
import {mandarinSensePriority} from "../dictionary/spoken";

/**
 * CC-CEDICT (Mandarin) and CantoDict (Cantonese) entries as the language tools give them. The app's
 * Chinese dictionaries keep each source's own shape (docs/DATA_FORMAT.md):
 *
 *   CC-CEDICT        {content, simplified, pinyin: ["mei2 xiang3 dao4"], meaning: ["didn't expect"]}
 *   CantoDict words  {content, jyutping: "keoi5 dei6", meaning: [["they", " them", " ..."], ...]}
 *                    (each inner list is one sense, cut at its commas)
 *   CantoDict        {content, pinyin: ["qu3", "di4"], jyutping: ["keoi5", "dei6"],
 *                    meaning: ["them; they | Third-party plural pronoun | Std. Chin.: 他們 ..."]}
 *
 * The subtitle hint used to keep only a meaning of at most 10 characters, so 没想到 ("didn't expect"),
 * 玉皇大帝, 龙王, 飲茶 and 咗 got none; the senses here are whole.
 */
export interface ChineseEntryView {
  id: string;
  traditional: string;
  simplified: string;
  /** Every headword form: CC-CEDICT gives one of each script, CantoDict may list variants ("A，B"). */
  traditionalForms: string[];
  simplifiedForms: string[];
  /** Numbered pinyin, one string per reading the entry lists ("mei2 xiang3 dao4"). */
  pinyin: string[];
  /** Numbered jyutping, one string per reading ("keoi5 dei6"). */
  jyutping: string[];
  /** Each sense as one line, in the dictionary's order. */
  senses: string[];
  /** Measure words from CC-CEDICT's CL: notes, as written (simplified where it gives both). */
  measureWords: string[];
  /** "variant of 某", "see 某": senses that only point to another word. */
  references: string[];
  /** Structured targets only when every definition is a pointer. Keep the source’s display strings. */
  referenceTargets?: ReferenceTarget[];
  /** CantoDict's Std. Chin. note: the Standard Chinese word for it. */
  standardChinese?: string;
  notes: string[];
  /** Only a surname, or a name (capitalized pinyin). */
  surname: boolean;
  properNoun: boolean;
}

const asStrings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : typeof value === "string" ? [value] : []);

const cleanText = (text: string) => text.replace(/\s+/g, " ").trim();

/** CantoDict words' senses were cut at commas, and some at brackets ("(see ", "去飲", ")"): put them back. */
const nestedSenses = (meaning: unknown[]): string[] => {
  const senses: string[] = [];
  for (const item of meaning) {
    const text = cleanText(asStrings(item).map((piece) => piece.trim()).filter(Boolean).join(", "));
    if (!text) continue;
    const previous = senses.at(-1);
    const open = previous ? (previous.match(/\(/g)?.length ?? 0) - (previous.match(/\)/g)?.length ?? 0) : 0;
    if (previous !== undefined && (open > 0 || /^[)\]]/.test(text))) senses[senses.length - 1] = cleanText(`${previous}${/\($/.test(previous) ? "" : " "}${text}`).replace(/\s+\)/g, ")").replace(/\(\s+/g, "(");
    else senses.push(text);
  }
  return senses;
};

const MEASURE_WORD = /^CL:(.+)$/;
const REFERENCE = /^(?:(?:old |also written |erhua )?variant of|see (?:also )?|same as |abbr\. for )/i;

const RELATIONS = {
  "erhua variant of": "erhua", "variant of": "variant", "old variant of": "variant",
  "also written": "variant", "also written as": "variant", "also written variant of": "variant",
  "same as": "same_as", "see": "see", "see also": "see", "abbr. for": "abbreviation"
} as const;
type Relation = typeof RELATIONS[keyof typeof RELATIONS];
interface ReferenceTarget {
  traditional: string;
  simplified: string;
  relation: Relation;
  pinyin?: string;
  jyutping?: string;
}

// "see also" before "see", "also written as" before "also written".
const relationPrefixes = (Object.keys(RELATIONS) as Array<keyof typeof RELATIONS>).sort((a, b) => b.length - a.length);
const relationAtStart = (text: string) => {
  const lower = text.toLowerCase();
  return relationPrefixes.find((prefix) => lower === prefix || lower.startsWith(prefix + " "));
};

/** Read the original script pair and bracketed pinyin before the display formatter shortens them. */
const referenceTarget = (line: string, nested: boolean): ReferenceTarget | undefined => {
  const prefix = relationAtStart(line);
  if (!prefix) return;
  const body = line.slice(prefix.length).trim();
  const target = body.match(/^["“]?([\p{L}\p{N}·〇○-]+)(?:\|([\p{L}\p{N}·〇○-]+))?["”]?(?:\s*\[([^\]]+)\])?/u);
  if (!target) return;
  const tail = body.slice(target[0].length).trim();
  if (tail && !target[3] && !/\p{Script=Han}|[A-Z]/u.test(target[1])) return;
  let jyutping: string | undefined;
  if (tail && nested) {
    // CantoDict's word list puts an optional Jyutping reading in its own row, sometimes unspaced.
    const pronunciation = tail.match(/^\(?([a-z]+[1-6](?:\s*[a-z]+[1-6])*)\)?[、，。]?$/i);
    if (!pronunciation) return;
    jyutping = pronunciation[1].replace(/([1-6])(?=[a-z])/gi, "$1 ");
  } else if (tail && !target[3] && !/^[,，(（.。]/u.test(tail)) return;
  return {traditional: target[1], simplified: target[2] ?? target[1], relation: RELATIONS[prefix],
    ...(target[3] ? {pinyin: pinyinToNumbers(target[3])} : {}), ...(jyutping ? {jyutping} : {})};
};

const targetsOf = (lines: string[], nested: boolean): ReferenceTarget[] | undefined => {
  if (!lines.length) return;
  const definitions: string[] = [];
  for (const line of lines) {
    if (relationAtStart(line)) definitions.push(line);
    else if (nested && definitions.length) definitions[definitions.length - 1] += " " + line;
    else return;
  }
  const targets = definitions.flatMap((line) => {
    // CantoDict can put several targets under one "see" (做咩 points to
    // 做乜 and 做乜嘢). Keep their readings paired with their own spellings.
    const prefix = relationAtStart(line);
    if (!nested || !prefix || !line.includes("、")) return [referenceTarget(line, nested)];
    return line.split("、").map((part, i) => referenceTarget(i ? prefix + " " + part.trim() : part, true));
  });
  // A nested continuation can be a definition in its own right. Only consume it if it parsed.
  if (nested && targets.includes(undefined)) return;
  return targets.filter((target): target is ReferenceTarget => target !== undefined);
};

/** A CC-CEDICT word like 個|个[ge4]: the simplified form when it gives both. */
const measureWordsOf = (text: string): string[] => text.split(",").map((part) => {
  const word = part.trim().replace(/\[[^\]]*\]$/, "");
  return word.includes("|") ? word.split("|")[1] : word;
}).filter(Boolean);

/** Strips CC-CEDICT's pinyin after a word (葡萄[pu2 tao2] is 葡萄). */
const withoutBracketReadings = (text: string) => text.replace(/([\p{Script=Han}|]+)\[[a-zü:\d ]+\]/giu, (_, word: string) => word.includes("|") ? word.split("|")[1] : word);

/** CantoDict still has 273 entries whose whole meaning is its editors' note "DELETE", 癌症 and 儲物櫃 among them. */
export const removedEntry = (entry: {meaning?: unknown; [field: string]: unknown}) => /^(?:to )?DELETE\b/.test(asStrings([entry.meaning].flat(2))[0] ?? "");

export const normalizeChineseEntry = (raw: any): ChineseEntryView | null => {
  if (!raw || typeof raw !== "object" || typeof raw.content !== "string" || removedEntry(raw)) return null;
  const traditionalForms = raw.content.split(/，|, /).map((form: string) => form.trim()).filter(Boolean);
  const simplifiedForms = typeof raw.simplified === "string" && raw.simplified
    ? raw.simplified.split(/，|, /).map((form: string) => form.trim()).filter(Boolean) : traditionalForms;
  const traditional = traditionalForms[0] ?? raw.content;
  const simplified = simplifiedForms[0] ?? traditional;
  const meaning: unknown[] = Array.isArray(raw.meaning) ? raw.meaning : [];
  const nested = meaning.some(Array.isArray);
  let senses: string[] = [];
  const measureWords: string[] = [];
  const references: string[] = [];
  const definitions: string[] = [];
  let standardChinese: string | undefined;
  if (nested) {
    senses = nestedSenses(meaning);
  } else {
    for (const text of asStrings(meaning)) {
      // CantoDict joins an entry's gloss, explanation and Standard Chinese with " | ".
      for (const piece of text.split(/\s+\|\s+/).map(cleanText).filter(Boolean)) {
        const measure = piece.match(MEASURE_WORD);
        if (measure) {
          measureWords.push(...measureWordsOf(measure[1]));
          continue;
        }
        const standard = piece.match(/^Std\. Chin\.:\s*(.+)$/i);
        if (standard) {
          standardChinese = standard[1];
          continue;
        }
        definitions.push(piece);
        if (REFERENCE.test(piece)) references.push(withoutBracketReadings(piece));
        else senses.push(withoutBracketReadings(piece));
      }
    }
  }
  // CantoDict lists one syllable per item (as many as the word has characters); CC-CEDICT one reading per item.
  const length = Array.from(traditional).length;
  const readings = (value: unknown) => {
    const list = asStrings(value).filter(Boolean);
    return list.length > 1 && list.length === length && list.every((syllable) => !/\s/.test(syllable)) ? [list.join(" ")] : list;
  };
  const pinyin = readings(raw.pinyin);
  const jyutping = jyutpingReadings(asStrings(raw.jyutping).filter(Boolean), length);
  const allSenses = [...senses, ...references];
  const referenceTargets = targetsOf(nested ? senses : definitions, nested);
  return {
    id: String(raw.id ?? ""),
    traditional,
    simplified,
    traditionalForms,
    simplifiedForms,
    pinyin,
    jyutping,
    senses,
    measureWords,
    references,
    ...(referenceTargets ? {referenceTargets} : {}),
    ...(standardChinese ? {standardChinese} : {}),
    notes: asStrings(raw.notes).map(cleanText).filter(Boolean),
    surname: allSenses.length > 0 && allSenses.every((sense) => /^surname\b/i.test(sense)),
    properNoun: pinyin.length > 0 && pinyin.every((reading) => /^[A-Z]/.test(reading))
  };
};

export interface ChineseMatch {
  /** The word as it appears in the text. */
  word: string;
  /** zh-Hans words match simplified forms, zh-Hant and yue traditional ones; unknown matches either. */
  script?: "simplified" | "traditional";
  /** The tokenizer's reading: numbered pinyin (zh) or jyutping (yue), syllables separated by spaces. */
  reading?: string;
  cantonese?: boolean;
  usage?: string;
}

const headwordFits = (entry: ChineseEntryView, {word, script}: ChineseMatch) => (
  script === "simplified" ? entry.simplifiedForms.includes(word)
    : script === "traditional" ? entry.traditionalForms.includes(word) : anyHeadword(entry, word)
);

const anyHeadword = (entry: ChineseEntryView, word: string) => entry.simplifiedForms.includes(word) || entry.traditionalForms.includes(word);

/**
 * Whether the entry lists the reading. Dictionaries write 一 as yi1 and 不 as bu4 everywhere, and a line has the
 * tone they are said with: yi4 dian3 for 一点 and bu2 cuo4 for 不错 are the listed readings.
 */
export const entryHasReading = (entry: ChineseEntryView, reading: string, cantonese: boolean): boolean => {
  if (!reading) return false;
  if (cantonese) return entry.jyutping.some((candidate) => comparableJyutping(candidate) === comparableJyutping(reading));
  const chars = Array.from(entry.simplified);
  const spoken = comparablePinyin(reading).split(" ").map((syllable, i) =>
    chars[i] === "一" && /^yi[24]$/.test(syllable) ? "yi1" : chars[i] === "不" && syllable === "bu2" ? "bu4" : syllable).join(" ");
  return entry.pinyin.some((candidate) => comparablePinyin(candidate) === spoken || comparablePinyin(candidate) === comparablePinyin(reading));
};

// For these frequent spoken forms the longest CantoDict entry often starts
// with a rarer meaning (幫 "gang", 點 "to count"). Match a sense, not a pack
// row number. Unrecognized definitions keep their normal order.
const spokenSenses = new Map<string, RegExp>([
  ["幫", /^to help\b/i], ["等", /^to wait\b/i], ["點", /^how\b/i], ["聽", /^to listen\b/i],
  ["唔知", /^do not know\b/i], ["唔錯", /^not bad\b/i], ["唔緊要", /\bnever mind\b/i],
  ["唔好", /\bnegative command\b/i], ["嘅", /\bpossession\b/i],
  ["未", /^not yet\b/i], ["小", /^small\b/i], ["子", /^son\b/i], ["將", /^about to\b/i],
  ["傾", /^to talk\b/i], ["定係", /^or\b/i],
  ["車", /^car, automobile/i], ["架", /^for vehicles/i], ["班", /^measure word for a group/i],
  ["飛", /^to fly\b/i], ["信", /^to believe\b/i], ["張", /^measure word used for flat/i],
  ["間", /^measure word for a portion/i], ["打", /^to hit\b/i], ["中", /^centre\b/i],
  ["行街", /^to stroll around/i], ["重", /^heavy\b/i], ["魚", /^fish\b/i], ["隊", /^team\b/i],
  ["書", /^book\b/i], ["着", /^to wear\b/i], ["長", /^long\b/i], ["生", /^raw\b/i],
  ["飲湯", /to drink soup/i], ["覆", /^to reply\b/i], ["約", /^to make appointment/i],
  ["搭", /public transport/i], ["交", /^to hand in/i], ["影", /photo or video/i],
  ["點知", /unexpectedly/i], ["入口", /^entrance\b/i], ["出口", /^exit\b/i]
]);

export function cantoneseSensePriority(entry: ChineseEntryView | null, usage?: string) {
  if (!entry) return 0;
  if (entry.referenceTargets?.length) return -1;
  if (matchesCantoneseUsage(entry.traditional, usage, entry.senses)) return 2;
  return spokenSenses.get(entry.traditional)?.test(entry.senses[0] ?? "") ? 1 : 0;
}

/**
 * Entries that are the word, the likeliest meaning first: a headword in the text's script (else in
 * either script), read as the tokenizer read it, then not only a surname, a name or a pointer to
 * another word, then CantoDict's word list before its character-style entries, then the most senses.
 */
export const rankChineseEntries = (entries: ChineseEntryView[], match: ChineseMatch): ChineseEntryView[] => {
  const unique = [...new Map(entries.map((entry) => [entry.id, entry])).values()].filter((entry) => anyHeadword(entry, match.word));
  const reads = (entry: ChineseEntryView) => Boolean(match.reading) && entryHasReading(entry, match.reading!, Boolean(match.cantonese));
  // 看著 in Taiwan is read zhe, which CC-CEDICT lists under 着 only. There the reading says more than the script.
  const readingFirst = !match.cantonese && !unique.some((entry) => headwordFits(entry, match) && reads(entry)) && unique.some(reads);
  const score = (entry: ChineseEntryView): number[] => [
    readingFirst || headwordFits(entry, match) ? 1 : 0,
    reads(entry) ? 1 : 0,
    match.cantonese ? cantoneseSensePriority(entry, match.usage) : mandarinSensePriority(entry.id),
    entry.surname ? 0 : 1,
    entry.senses.length > 0 ? 1 : 0,
    entry.properNoun ? 0 : 1,
    // CantoDict's word list keeps jyutping as one string; its fuller entries list one syllable per item.
    match.cantonese && entry.jyutping.length === 1 && !entry.pinyin.length ? 1 : 0,
    entry.senses.length
  ];
  return unique
    .map((entry) => ({entry, score: score(entry)}))
    .sort((a, b) => {
      const key = a.score.findIndex((value, index) => value !== b.score[index]);
      return key < 0 ? 0 : b.score[key] - a.score[key];
    })
    .map(({entry}) => entry);
};

export interface ResolvedChineseReference {
  word: string;
  entry_id: string;
  senses: string[];
  relation: Relation;
}

/** Follow one exact, same-script reference to an entry with definitions of its own. */
export const resolveChineseReference = async (
  entry: ChineseEntryView, match: ChineseMatch, lookup: (word: string) => Promise<ChineseEntryView[]>
): Promise<ResolvedChineseReference | undefined> => {
  if (!entry.referenceTargets) return;
  const script = match.script ?? (entry.simplifiedForms.includes(match.word) ? "simplified" : "traditional");
  for (const target of entry.referenceTargets) {
    const word = target[script];
    if (headwordFits(entry, {word, script})) continue;
    const candidates = (await lookup(word)).filter((candidate) => candidate.id && candidate.id !== entry.id && candidate.senses.length
      && !candidate.referenceTargets && headwordFits(candidate, {word, script})
      && (!target.pinyin || entryHasReading(candidate, target.pinyin, false))
      && (!target.jyutping || entryHasReading(candidate, target.jyutping, true)));
    const [found] = rankChineseEntries(candidates, {word, script, cantonese: match.cantonese});
    if (found) return {word, entry_id: found.id, senses: found.senses, relation: target.relation};
  }
};

/** A sense short enough for a hint under a subtitle word: its first comma or semicolon part, notes dropped. */
export const shortSense = (sense: string): string => sense
  .replace(/\([^()]*\)/g, "")
  .replace(/\[[^\][]*]/g, "")
  .split(/[;,]/)
  .map((part) => part.trim())
  .find(Boolean) ?? "";
