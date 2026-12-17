import ja from "./spoken/jaPhrases.json";
import yue from "./spoken/yuePhrases.json";

// These spellings already have entries in the language packs. The extra data
// is for recognizing a split word and illustrating it, never a search result.
export interface LearnerPhrase {
  surface: string;
  reading: string;
  /** Only show a pronunciation correction while the upstream reading still matches. */
  packReading?: string;
  pos?: string;
  hint: string;
  example: string;
  translation: string;
  /** Productive grammar stays clickable by part. Offer the phrase in the dictionary instead. */
  parts?: string[];
}

const index = (rows: LearnerPhrase[]): ReadonlyMap<string, LearnerPhrase> =>
  new Map(rows.map(row => [row.surface, row]));

export const japanesePhrases = index(ja);
export const cantonesePhrases = index(yue);
