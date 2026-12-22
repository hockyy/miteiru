import type {AnalysisPhrase} from '../types/sentenceAnalysis';

type Span = {start: number; end: number};

/** UTF-16 start offsets and exclusive ends for slicing the original strings. */
export type MappedPhrase = Span & {phrase: AnalysisPhrase; english?: Span};

// Keep Latin words, including contractions, intact. Japanese and Chinese
// phrases can start or end between adjacent characters without spaces.
function insideWord(text: string, index: number) {
  const letter = (i: number) => /[\p{Script=Latin}\p{M}\p{N}]/u.test(text[i] ?? '');
  const joiner = (i: number) => /['’‑-]/u.test(text[i] ?? '');
  return (letter(index - 1) || (joiner(index - 1) && letter(index - 2)))
    && (letter(index) || (joiner(index) && letter(index + 1)));
}

function locate(line: string, excerpt: string, kind: 'source' | 'match' | 'gloss', from = 0): Span | undefined {
  const quote = excerpt.trim();
  if (quote.length > line.length - from || !/[\p{L}\p{N}]/u.test(quote)) return;
  // A lookahead counts even overlapping occurrences ("very very very").
  // Only glosses can differ in case, e.g. an English sentence's first word.
  const escaped = quote.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&');
  const pattern = new RegExp('(?=' + escaped + ')', kind === 'gloss' ? 'giu' : 'gu');
  pattern.lastIndex = from;
  let only: Span | undefined;
  for (const hit of line.matchAll(pattern)) {
    const start = hit.index;
    const end = start + quote.length;
    if (insideWord(line, start) || insideWord(line, end)) continue;
    if (kind === 'source') return {start, end};
    if (only) return; // English can reorder, so the next occurrence isn't necessarily the right one.
    only = {start, end};
  }
  return only;
}

export function mapAnalysisPhrases(source: string, translation: string, phrases: AnalysisPhrase[]): MappedPhrase[] {
  const mapped: MappedPhrase[] = [];
  const candidates: {row: MappedPhrase; span: Span; explicit: boolean}[] = [];
  let cursor = 0;
  for (const phrase of phrases) {
    const anchor = locate(source, phrase.text, 'source', cursor);
    if (!anchor) continue;
    const row = {phrase, ...anchor};
    mapped.push(row);
    cursor = anchor.end;

    const match = phrase.match && locate(translation, phrase.match, 'match');
    const span = match || locate(translation, phrase.gloss, 'gloss');
    if (span) candidates.push({row, span, explicit: !!match});
  }

  // Reserve direct quotes before inferred glosses. If equally strong links
  // compete for the same text, leave that text unmarked instead of guessing.
  for (const candidate of candidates) {
    const {row, span, explicit} = candidate;
    const conflict = candidates.some(other => other !== candidate && (other.explicit || !explicit)
      && other.span.start < span.end && span.start < other.span.end);
    if (!conflict) row.english = span;
  }
  return mapped;
}
