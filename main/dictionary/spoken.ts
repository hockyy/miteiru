import type {ChineseEntry} from "./chineseDictionaryDb";
import type {JmdictWord} from "./jmdictDb";
import {cantoneseWords, spokenDefinition} from "./studyPacks";
import {jyutpingReadings} from "../language/jyutpingReading";
import {comparablePinyin} from "../language/readings";
export {cantoneseSpoken, japaneseSpoken, mandarinSpoken} from "./studyPacks";

export interface SpokenEntry {
  surface: string;
  /** Traditional form of a Mandarin headword, when different. */
  traditional?: string;
  traditionalExample?: string;
  reading: string;
  otherReadings?: string[];
  /** A missing Cantonese reading. Keep any other dictionary readings. */
  additionalReading?: boolean;
  /** Add a sense of an existing Chinese reading until a base definition
   * contains one of these literal English phrases. */
  senseKeywords?: string[];
  /** Opt a same-reading sense into joining separate tokens only. */
  joinWhenSplit?: boolean;
  preferReading?: boolean;
  /** Reviewed Japanese word to offer before IPADIC chooses its best path. */
  nativeWord?: boolean;
  /** Alternative Japanese spellings sharing this entry's reading and lesson. */
  spellings?: string[];
  /** IPADIC token category and JMdict sense tags for inflecting Japanese words. */
  pos?: string;
  partOfSpeech?: string[];
  misc?: string[];
  meaning: string;
  example: string;
  hint?: string;
}

const JA_PREFIX = "miteiru:ja:";
const YUE_PREFIX = "miteiru:yue:";
const ZH_PREFIX = "miteiru:zh:";
/** A Cantonese word that only CC-CEDICT explains. */
export const CEDICT_PREFIX = "cedict:yue:";

// A reviewed everyday sense can share a reading with several uncommon
// senses. Keep it ahead of those even if the base entry has more glosses.
export const mandarinSensePriority = (id: string) =>
  typeof id === "string" && id.startsWith(ZH_PREFIX)
    && spokenDefinition("zh", id.slice(ZH_PREFIX.length))?.senseKeywords ? 1 : 0;

export const spokenHint = (id: string) => {
  if (typeof id !== "string") return;
  if (id.startsWith(JA_PREFIX)) return spokenDefinition("ja", id.slice(JA_PREFIX.length))?.hint;
  if (id.startsWith(YUE_PREFIX)) return spokenDefinition("yue", id.slice(YUE_PREFIX.length))?.hint;
  if (id.startsWith(ZH_PREFIX)) return spokenDefinition("zh", id.slice(ZH_PREFIX.length))?.hint;
};

// Use exact spellings only. Don't turn a common reading into a slang match or
// shadow a headword when a newer upstream dictionary adds it.
export const withJapaneseSpoken = (entries: JmdictWord[], query: string): JmdictWord[] => {
  const row = spokenDefinition("ja", query);
  if (!row || entries.some((entry) => entry.kanji.some((form) => form.text === query) ||
    entry.kana.some((form) => form.text === query))) return entries;
  return [...entries, {
    id: JA_PREFIX + query,
    kanji: [{text: query, common: false, tags: []}],
    kana: [{text: row.reading, common: false, tags: [], appliesToKanji: ["*"]}],
    sense: [{
      partOfSpeech: row.partOfSpeech ?? [], appliesToKanji: ["*"], appliesToKana: ["*"], related: [], antonym: [],
      field: [], dialect: [], misc: row.misc ?? ["col"], info: [row.example], languageSource: [],
      gloss: [{lang: "eng", text: row.meaning, type: null}]
    }]
  }];
};

function missingChineseSense(entries: ChineseEntry[], row: SpokenEntry, keywords: string[], cantonese: boolean) {
  let foundReading = false;
  for (const entry of entries) {
    if (String(entry.id).startsWith(cantonese ? YUE_PREFIX : ZH_PREFIX) || !Array.isArray(entry.meaning)) return false;
    const raw = cantonese ? entry.jyutping : entry.pinyin;
    const readings = Array.isArray(raw) ? raw : [raw];
    if (!readings.length || readings.some(s => typeof s !== "string" || !s.trim())) return false;
    const matches = cantonese ? jyutpingReadings(readings, Array.from(row.surface).length).includes(row.reading)
      : readings.some(s => comparablePinyin(s) === comparablePinyin(row.reading));
    if (!matches) continue;
    foundReading = true;
    // Use word boundaries so "to" won't be found inside "tofu". Treat
    // punctuation in CantoDict's nested gloss fragments like a space.
    for (const meaning of entry.meaning) {
      const words = " " + (Array.isArray(meaning) ? meaning.join(" ") : String(meaning))
        .toLowerCase().replace(/[^a-z]+/g, " ") + " ";
      if (keywords.some(term => words.includes(" " + term + " "))) return false;
    }
  }
  return foundReading;
}

export const withChineseSpoken = (entries: ChineseEntry[], query: string, languageCode: string): ChineseEntry[] => {
  const cantonese = languageCode === "yue";
  const row = cantonese ? spokenDefinition("yue", query) : languageCode === "zh-CN" && spokenDefinition("zh", query);
  if (!row) {
    const word = cantonese && !entries.some(entry => entry.content === query || entry.simplified === query) ? cantoneseWords.get(query) : undefined;
    return word ? [...entries, {id: CEDICT_PREFIX + query, content: query, jyutping: word.reading, meaning: word.meaning.split("; ")}] : entries;
  }
  const exact = entries.filter(entry => entry.content === query || entry.simplified === query);
  if (exact.length && row.senseKeywords) {
    if (!missingChineseSense(exact, row, row.senseKeywords, cantonese)) return entries;
  } else if (exact.length) {
    if (!cantonese || !row.additionalReading) return entries;
    // A future CantoDict may supply this reading. Defer to it and also
    // leave entries with an unknown pronunciation alone.
    if (exact.some(entry => {
      const raw = entry.jyutping;
      const list = Array.isArray(raw) ? raw : [raw];
      if (!list.length || list.some(value => typeof value !== "string" || !value.trim())) return true;
      return jyutpingReadings(list, Array.from(query).length).some(s => s.trim().toLowerCase() === row.reading);
    })) return entries;
  }
  if (!cantonese) {
    const example = query === row.traditional && row.traditionalExample || row.example;
    // Put the everyday sense first when the base dictionary only has a
    // specialized one, e.g. 幾號 as a question about dates and numbers.
    const word = {
      id: ZH_PREFIX + query, content: row.traditional ?? row.surface, simplified: row.surface,
      pinyin: [row.reading], meaning: [row.meaning], notes: [example], comments: example
    };
    return row.senseKeywords ? [word, ...entries] : [...entries, word];
  }
  return [...entries, {
    id: YUE_PREFIX + query,
    content: query, jyutping: row.otherReadings ? [row.reading, ...row.otherReadings] : row.reading, meaning: [row.meaning],
    notes: [row.example], comments: row.example
  }];
};
