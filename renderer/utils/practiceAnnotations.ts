import { asString } from './parseJsonResponse';

/** Zero-based UTF-16 offsets into the corresponding line, with an exclusive end. */
export type PracticeSpan = { start: number; end: number };
const kinds = ['grammar', 'vocabulary', 'spelling', 'order', 'meaning', 'style'] as const;
export type PracticeKind = typeof kinds[number];

/** A string selects the first exact match. Occurrences count from 1, without overlap. */
type Selector = string | { text: string; occurrence: number } | PracticeSpan;
type Mapping = Selector | Selector[];

/** Agent JSON for a single note. Each line can have any number of matching passages. */
export type PracticeAnnotation = {
  source?: Mapping;
  original?: Mapping;
  replacement?: Mapping;
  kind?: PracticeKind;
  mark?: 'strike' | 'highlight' | 'underline';
  explanation: string;
  reading?: string;
  pattern?: string;
  example?: string;
  exampleMeaning?: string;
};

export type PracticeChange = Required<Omit<PracticeAnnotation, 'source' | 'original' | 'replacement'>> & {
  source: PracticeSpan[];
  original: PracticeSpan[];
  replacement: PracticeSpan[];
};

/** A dictionary entry links the sentence to the final translation, even for a correct attempt. */
export type PracticeWord = {
  source: PracticeSpan[];
  replacement: PracticeSpan[];
  gloss: string;
  reading: string;
};

function matchSpan(line: string, selector: unknown): PracticeSpan | null {
  if (typeof selector === 'string') selector = { text: selector, occurrence: 1 };
  if (!selector || typeof selector !== 'object') return null;
  if ('text' in selector && 'occurrence' in selector) {
    const { text, occurrence } = selector;
    if (typeof text !== 'string' || !text) return null;
    if (typeof occurrence !== 'number' || !Number.isInteger(occurrence) || occurrence < 1) return null;
    let end = 0;
    for (let i = 0; i < occurrence; i++) {
      const start = line.indexOf(text, end);
      if (start < 0) return null;
      end = start + text.length;
    }
    return { start: end - text.length, end };
  }
  if ('start' in selector && 'end' in selector) {
    const { start, end } = selector;
    if (typeof start === 'number' && typeof end === 'number' && start < end) return { start, end };
  }
  return null;
}

const graphemes = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('und', { granularity: 'grapheme' }) : null;
const wordSegmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('en', { granularity: 'word' }) : null;

export function wordSpans(line: string): PracticeSpan[] {
  if (!wordSegmenter) {
    return Array.from(line.matchAll(/[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}\p{N}]+)*/gu),
      match => ({ start: match.index, end: match.index + match[0].length }));
  }
  const words: PracticeSpan[] = [];
  for (const { isWordLike, index, segment } of wordSegmenter.segment(line)) {
    if (isWordLike) words.push({ start: index, end: index + segment.length });
  }
  return words;
}

function spansFor(line: string, preferWords = false) {
  // Membership also rejects negative, fractional and out-of-bounds offsets.
  const boundaries = new Set([line.length]);
  if (graphemes) {
    for (const part of graphemes.segment(line)) boundaries.add(part.index);
  } else {
    // At least keep surrogate pairs intact on older webviews.
    let index = 0;
    for (const character of line) {
      boundaries.add(index);
      index += character.length;
    }
  }
  // In the dictionary, prefer the article "a" over the same letter inside "warming".
  const wholeWords = new Map<string, PracticeSpan>();
  if (preferWords) {
    for (const span of wordSpans(line)) {
      const word = line.slice(span.start, span.end);
      if (!wholeWords.has(word)) wholeWords.set(word, span);
    }
  }
  return (mapping: unknown): PracticeSpan[] => {
    const spans = new Map<string, PracticeSpan>();
    for (const selector of Array.isArray(mapping) ? mapping : [mapping]) {
      const span = wholeWords.get(selector) ?? matchSpan(line, selector);
      if (span && boundaries.has(span.start) && boundaries.has(span.end)) {
        spans.set(`${span.start}-${span.end}`, span);
      }
    }
    return [...spans.values()].sort((a, b) => a.start - b.start || a.end - b.end);
  };
}

export function parseChanges(
  value: unknown, sentence: string, attempt: string, translation: string, correct: boolean,
): PracticeChange[] {
  if (!Array.isArray(value) || !value.length) return [];
  const inSource = spansFor(sentence);
  const inAttempt = spansFor(attempt);
  const inTranslation = spansFor(translation);
  const seen = new Set<string>();
  const changes: PracticeChange[] = [];
  for (const item of value) {
    const explanation = asString(item?.explanation);
    if (!explanation) continue;
    const source = inSource(item.source);
    const original = inAttempt(item.original);
    const replacement = inTranslation(item.replacement);
    if (!source.length && !original.length && !replacement.length) continue;
    const key = JSON.stringify([source, original, replacement, explanation]);
    if (seen.has(key)) continue;
    seen.add(key);
    const mark = item.mark === 'underline' || item.mark === 'highlight' ? item.mark : correct ? 'highlight' : 'strike';
    changes.push({
      source, original, replacement, explanation, mark,
      kind: kinds.includes(item.kind) ? item.kind : 'meaning',
      reading: asString(item.reading),
      pattern: asString(item.pattern),
      example: asString(item.example),
      exampleMeaning: asString(item.exampleMeaning),
    });
    if (changes.length === 12) break;
  }
  return changes;
}

export function parseWords(value: unknown, sentence: string, translation: string): PracticeWord[] {
  if (!Array.isArray(value) || !value.length) return [];
  const inSource = spansFor(sentence, true);
  const inTranslation = spansFor(translation, true);
  const words = new Map<string, PracticeWord>();
  for (const item of value) {
    const gloss = asString(item?.gloss);
    if (!gloss) continue;
    const source = inSource(item.source);
    const replacement = inTranslation(item.replacement);
    // A bad quote is a missing match, not evidence that a word is implicit.
    const quoted = (selector: unknown) => Array.isArray(selector) ? selector.length > 0 : !!selector;
    if ((!source.length && quoted(item.source)) || (!replacement.length && quoted(item.replacement))) continue;
    if (!source.length && !replacement.length) continue;
    const word = { source, replacement, gloss, reading: asString(item.reading) };
    words.set(JSON.stringify(word), word);
  }
  return [...words.values()];
}
