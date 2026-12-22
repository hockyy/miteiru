/** One source phrase in reading order. Concatenating text fields preserves the original sentence. */
export interface AnalysisPhrase {
  text: string;
  role: string;
  gloss: string;
  reading?: string;
  /** A quote from the English translation, which can be in a different order. */
  match?: string;
  why?: string;
  contrast?: { text: string; gloss: string };
}

export interface GrammarPoint {
  pattern: string;
  explanation: string;
}

export interface VocabularyItem {
  word: string;
  reading?: string;
  meaning: string;
  note?: string;
}

export interface SentenceAnalysis {
  /** Natural English translation of the analyzed sentence. */
  translation: string;
  phrases: AnalysisPhrase[];
  /** Older replies include separate sections instead of phrase-level explanations. */
  summary: string;
  grammar: GrammarPoint[];
  vocabulary: VocabularyItem[];
  culturalNotes: string[];
  learningTips: string[];
}

export const emptySentenceAnalysis = (): SentenceAnalysis => ({
  translation: '',
  phrases: [],
  summary: '',
  grammar: [],
  vocabulary: [],
  culturalNotes: [],
  learningTips: [],
});
