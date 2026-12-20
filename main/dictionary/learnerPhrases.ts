export {cantonesePhrases, japanesePhrases, mandarinPhrases} from "./studyPacks";

// Usually the core dictionary supplies the definition. Some productive
// combinations and verb endings are only searchable as separate parts.
export interface LearnerPhrase {
  /** Fallback for an exact search. Keep the natural token boundaries in speech. */
  definition?: string;
  /** Alternate examples keyed by the same bounded senses as subtitle hints. */
  usageExamples?: Record<string, {example: string; translation: string; traditionalExample?: string}>;
  traditionalExample?: string;
  surface: string;
  /** Traditional spelling of a Mandarin compound. */
  traditional?: string;
  /** Override a native single-token reading only for a reviewed pronunciation. */
  preferReading?: boolean;
  /** Reviewed Japanese word to offer before IPADIC chooses its best path. */
  nativeWord?: boolean;
  /** Alternative Japanese spellings sharing this phrase's reading and lesson. */
  spellings?: string[];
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
