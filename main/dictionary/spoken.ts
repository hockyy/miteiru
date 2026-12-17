import type {ChineseEntry} from "./chineseDictionaryDb";
import type {JmdictWord} from "./jmdictDb";
import ja from "./spoken/ja.json";
import yue from "./spoken/yue.json";

export interface SpokenEntry {
  surface: string;
  reading: string;
  otherReadings?: string[];
  preferReading?: boolean;
  /** IPADIC token category and JMdict sense tags for inflecting Japanese words. */
  pos?: string;
  partOfSpeech?: string[];
  misc?: string[];
  meaning: string;
  example: string;
  hint?: string;
}

const bySurface = (rows: SpokenEntry[]) => new Map(rows.map((row) => [row.surface, row]));
export const japaneseSpoken = bySurface(ja);
export const cantoneseSpoken = bySurface(yue);

const JA_PREFIX = "miteiru:ja:";
const YUE_PREFIX = "miteiru:yue:";

export const spokenHint = (id: string) => {
  if (typeof id !== "string") return;
  if (id.startsWith(JA_PREFIX)) return japaneseSpoken.get(id.slice(JA_PREFIX.length))?.hint;
  if (id.startsWith(YUE_PREFIX)) return cantoneseSpoken.get(id.slice(YUE_PREFIX.length))?.hint;
};

// Use exact spellings only. Don't turn a common reading into a slang match or
// shadow a headword when a newer upstream dictionary adds it.
export const withJapaneseSpoken = (entries: JmdictWord[], query: string): JmdictWord[] => {
  const row = japaneseSpoken.get(query);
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

export const withCantoneseSpoken = (entries: ChineseEntry[], query: string, languageCode: string): ChineseEntry[] => {
  const row = languageCode === "yue" && cantoneseSpoken.get(query);
  if (!row || entries.some((entry) => entry.content === query || entry.simplified === query)) return entries;
  return [...entries, {
    id: YUE_PREFIX + query,
    content: query, jyutping: row.otherReadings ? [row.reading, ...row.otherReadings] : row.reading, meaning: [row.meaning],
    notes: [row.example], comments: row.example
  }];
};
