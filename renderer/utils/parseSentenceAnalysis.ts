/** Parses AI analysis JSON. Prompt schema: utils/aiAnalysisPrompts.ts */
import {
  emptySentenceAnalysis,
  type AnalysisPhrase,
  GrammarPoint,
  SentenceAnalysis,
  VocabularyItem,
} from '../types/sentenceAnalysis';
import { asString, asStringArray, extractJsonString } from './parseJsonResponse';

/** Accepts a string or legacy { formal, neutral, casual } object from older prompts. */
function parseTranslation(value: unknown): string {
  if (typeof value === 'string') {
    return value.trim();
  }
  if (value && typeof value === 'object') {
    const data = value as { formal?: unknown; neutral?: unknown; casual?: unknown };
    return (
      asString(data.neutral) ||
      asString(data.formal) ||
      asString(data.casual)
    );
  }
  return '';
}

function parsePhrases(value: unknown): AnalysisPhrase[] {
  if (!Array.isArray(value)) return [];
  const phrases: AnalysisPhrase[] = [];
  let hasContrast = false;
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const { text, contrast } = item;
    const role = asString(item.role);
    const gloss = asString(item.gloss);
    // Keep spaces on the source side so even languages with word separators join exactly.
    if (!asString(text) || !role || !gloss) continue;
    const phrase: AnalysisPhrase = { text, role, gloss };
    const reading = asString(item.reading);
    const match = asString(item.match);
    const why = asString(item.why);
    if (reading) phrase.reading = reading;
    if (match) phrase.match = match;
    if (why) phrase.why = why;
    if (!hasContrast && contrast) {
      const alternative = asString(contrast.text);
      const meaning = asString(contrast.gloss);
      if (alternative && meaning && alternative !== text.trim()) {
        phrase.contrast = { text: alternative, gloss: meaning };
        hasContrast = true;
      }
    }
    phrases.push(phrase);
  }
  return phrases;
}

function parseGrammar(value: unknown): GrammarPoint[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .map((item) => {
      if (!item || typeof item !== 'object') {
        return null;
      }
      const pattern = asString((item as GrammarPoint).pattern);
      const explanation = asString((item as GrammarPoint).explanation);
      if (!pattern && !explanation) {
        return null;
      }
      return { pattern, explanation };
    })
    .filter((item): item is GrammarPoint => item !== null);
}

function parseVocabulary(value: unknown): VocabularyItem[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .map((item) => {
      if (!item || typeof item !== 'object') {
        return null;
      }
      const word = asString((item as VocabularyItem).word);
      const meaning = asString((item as VocabularyItem).meaning);
      if (!word && !meaning) {
        return null;
      }
      const reading = asString((item as VocabularyItem).reading);
      const note = asString((item as VocabularyItem).note);
      return {
        word,
        meaning,
        ...(reading ? { reading } : {}),
        ...(note ? { note } : {}),
      };
    })
    .filter((item): item is VocabularyItem => item !== null);
}

/** Shapes any (possibly half-streamed) object into a full SentenceAnalysis; null when it has no content. */
export function normalizeSentenceAnalysis(value: unknown): SentenceAnalysis | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const data = value as Partial<SentenceAnalysis>;
  const analysis = emptySentenceAnalysis();
  analysis.summary = asString(data.summary);
  analysis.translation = parseTranslation(data.translation);
  analysis.phrases = parsePhrases(data.phrases);
  analysis.grammar = parseGrammar(data.grammar);
  analysis.vocabulary = parseVocabulary(data.vocabulary);
  analysis.culturalNotes = asStringArray(data.culturalNotes);
  analysis.learningTips = asStringArray(data.learningTips);

  const hasContent =
    analysis.summary ||
    analysis.translation ||
    analysis.phrases.length > 0 ||
    analysis.grammar.length > 0 ||
    analysis.vocabulary.length > 0 ||
    analysis.culturalNotes.length > 0 ||
    analysis.learningTips.length > 0;

  return hasContent ? analysis : null; // reject empty JSON shells
}

export function parseSentenceAnalysis(raw: string): SentenceAnalysis | null {
  const jsonString = extractJsonString(raw);
  if (!jsonString) {
    return null;
  }

  try {
    return normalizeSentenceAnalysis(JSON.parse(jsonString));
  } catch {
    return null;
  }
}

/** While streaming: show the analysis once the summary or translation has started. */
export function normalizePartialSentenceAnalysis(value: unknown): SentenceAnalysis | null {
  const analysis = normalizeSentenceAnalysis(value);
  return analysis && (analysis.summary || analysis.translation) ? analysis : null;
}

export function isAnalysisErrorMessage(raw: string): boolean {
  const lower = raw.trim().toLowerCase();
  return (
    lower.startsWith('please set your openrouter') ||
    lower.startsWith('please enter a sentence') ||
    lower.startsWith('analysis failed:')
  );
}
