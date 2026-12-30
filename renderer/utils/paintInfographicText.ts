/** Line breaks, furigana and phrase matching for the study sheet. Nothing here needs a canvas. */
import type {InfographicContent, InfographicReview, InfographicWord} from '../../main/infographic/model';

/** UTF-16 offsets with an exclusive end. */
export interface Span { start: number; end: number }
export interface Ruby extends Span { text: string }
export interface PlacedWord extends Span { number: number; word: InfographicWord }
export interface Link extends Span { number: number }
export interface Cut { at: number; cost: number }

/** Taken only when a line could not fit otherwise. */
const NEVER = 60;
/** A cut above this splits a word or strands a particle. An extra line costs 1. */
export const CLEAN = 1;

// Older webviews lack a segmenter. Whole code points still keep every character intact there.
const segmenter = (granularity: 'grapheme' | 'word') =>
  typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('ja', {granularity}) : undefined;
const graphemes = segmenter('grapheme');
const vocabulary = segmenter('word');
function split(text: string, by: Intl.Segmenter | undefined) {
  if (by) return Array.from(by.segment(text), ({index, segment}) => ({index, segment}));
  let index = 0;
  return Array.from(text, segment => ({index: (index += segment.length) - segment.length, segment}));
}
export const clusters = (text: string) => split(text, graphemes);

const letter = /[\p{L}\p{N}]/u;
const japanese = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー「」『』（）【】〈〉《》]/u;
const cannotStart = /^[\s\p{Pe}\p{Pf}、。，．・：；？！ー々ゝゞヽヾぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶ゛゜…‥〜～,.:;!?%]/u;
const cannotEnd = /[\p{Ps}\p{Pi}]$/u;

function cutCost(before: string, after: string, wordStart: boolean) {
  if (cannotStart.test(after) || cannotEnd.test(before)) return NEVER;
  if (/[\s、。！？・…]$/u.test(before)) return 0;
  const left = japanese.test(before);
  const right = japanese.test(after);
  if (left && right) return !wordStart ? 3 : /^[ぁ-ゖ]/u.test(after) ? 1.2 : .35;
  if (left || right) return letter.test(left ? after : before) ? .6 : NEVER;
  return /[-–—/]$/u.test(before) && letter.test(after) ? .4 : NEVER;
}

/** Every place a line may end, with how much it hurts to end it there. */
export function lineCuts(text: string, adjust = (_at: number, cost: number) => cost): Cut[] {
  const starts = new Set(split(text, vocabulary).map(part => part.index));
  const parts = clusters(text);
  // A line of nothing but kana gives the segmenter little to go on. Its punctuation is the better guide.
  const kanaOnly = !/[^ぁ-ゔァ-ヴー\s\p{P}]/u.test(text);
  // Credits read as a list, so end a line at a separator before splitting a licence name.
  const listed = text.includes(' · ');
  return parts.slice(1).map(({index: at, segment}, i) => {
    let cost = cutCost(parts[i].segment, segment, starts.has(at));
    if (listed && !cost && parts[i - 1]?.segment !== '·') cost = .5;
    if (kanaOnly && cost > 0 && cost < NEVER) cost = 2;
    return {at, cost: cost === NEVER ? NEVER : adjust(at, cost)};
  });
}

/** Fewest lines first, then the most even ones, so no word is left alone at the end. */
export function breakLines(text: string, cuts: Cut[], width: (from: number, to: number) => number, max: number) {
  const at = [0, ...cuts.map(cut => cut.at), text.length];
  const cost = [0, ...cuts.map(cut => cut.cost), 0];
  const trimmed = (from: number, to: number) => from + text.slice(from, to).trimEnd().length;
  const best = at.map((_, i) => i ? Infinity : 0);
  const previous = at.map(() => 0);
  for (let to = 1; to < at.length; to++) {
    for (let from = to - 1; from >= 0; from--) {
      const room = max - width(at[from], trimmed(at[from], at[to]));
      if (room < 0 && from < to - 1) break;
      const slack = Math.max(0, room) / max;
      const total = best[from] + 1 + slack * slack * .8 + cost[to];
      if (total < best[to]) {
        best[to] = total;
        previous[to] = from;
      }
    }
  }
  const lines: Span[] = [];
  let worst = 0;
  for (let to = at.length - 1; to > 0; to = previous[to]) {
    lines.unshift({start: at[previous[to]], end: trimmed(at[previous[to]], at[to])});
    worst = Math.max(worst, cost[to]);
  }
  return {lines, worst};
}

/** Join letters typed apart from their marks (u and ¯, か and ゛). Kanji variants stay exactly as written. */
export const compose = (text: string) =>
  text.replace(/[\p{Script=Latin}\p{Script=Hiragana}\p{Script=Katakana}]\p{M}+/gu, letter => letter.normalize('NFC'));

// Compare readings as full-width hiragana. ヵ and ヶ are read か or こ, so they count as needing a reading.
const hiragana = (text: string) => text.normalize('NFKC').replace(/[ァ-ヴ]/gu, kana =>
  String.fromCharCode(kana.charCodeAt(0) - 0x60));
const spoken = /[ぁ-ゔー]/u;
const readingRuns = /([ぁ-ゔァ-ヴーゝゞヽヾｦ-ﾟ]+)|([\p{P}\p{S}\p{Z}]+)|[^ぁ-ゔァ-ヴーゝゞヽヾｦ-ﾟ\p{P}\p{S}\p{Z}]+/gu;

/**
 * Splits a reading over the kanji it belongs to. Written kana anchor the split. When they leave more
 * than one way to divide it (母は花が, read ははははなが), there is no answer: a wrong furigana teaches a mistake.
 */
export function alignReading(text: string, reading: string): Ruby[] | undefined {
  const read = hiragana(reading).replace(/\s/gu, '');
  const runs = Array.from(text.matchAll(readingRuns), ([run, kana, mark], i) => ({i, run, written: hiragana(run), kana, mark}));
  const seen = runs.map((): number[] => []);
  const next = ({written, kana, mark}: typeof runs[number], at: number) =>
    read.startsWith(written, at) && (kana || mark) ? at + written.length : mark ? at : -1;
  const ways = (i: number, at: number): number => {
    if (i === runs.length) return Number(at === read.length);
    if (seen[i][at] !== undefined) return seen[i][at];
    let found = 0;
    if (runs[i].kana || runs[i].mark) {
      const end = next(runs[i], at);
      if (end >= 0) found = ways(i + 1, end);
    } else for (let end = at + 1; end <= read.length && found < 2 && spoken.test(read[end - 1]); end++) found += ways(i + 1, end);
    return seen[i][at] = found;
  };
  if (ways(0, 0) !== 1) return undefined;
  const rubies: Ruby[] = [];
  let start = 0;
  let at = 0;
  for (const run of runs) {
    let end = next(run, at);
    if (!run.kana && !run.mark) {
      end = at + 1;
      while (!ways(run.i + 1, end)) end++;
      if (read.slice(at, end) !== run.written) rubies.push({start, end: start + run.run.length, text: read.slice(at, end)});
    }
    start += run.run.length;
    at = end;
  }
  return rubies;
}

/** Words are literal excerpts in source order, so each one starts after the last. */
export function placeWords(source: string, words: InfographicWord[] = []): PlacedWord[] {
  let from = 0;
  return words.flatMap((word, i) => {
    const start = source.indexOf(word.text, from);
    if (start < 0) return [];
    from = start + word.text.length;
    return [{start, end: from, number: i + 1, word}];
  });
}

const overlaps = (a: Span, b: Span) => a.start < b.end && b.start < a.end;

/** Word readings win. The full reading only fills kanji that no word covers, and never by guessing. */
export function furigana({source, reading}: Pick<InfographicContent, 'source' | 'reading'>, words: PlacedWord[]) {
  const rubies = words.flatMap(({start, word}) => !word.reading ? [] :
    (alignReading(word.text, word.reading) ?? [{start: 0, end: word.text.length, text: hiragana(word.reading)}])
      .map(ruby => ({...ruby, start: start + ruby.start, end: start + ruby.end})));
  for (const ruby of reading ? alignReading(source, reading) ?? [] : []) {
    if (!rubies.some(other => overlaps(other, ruby))) rubies.push(ruby);
  }
  const complete = Array.from(source.matchAll(/\p{Script=Han}/gu)).every(({index}) =>
    rubies.some(ruby => ruby.start <= index && ruby.end > index));
  return {rubies: rubies.sort((a, b) => a.start - b.start), complete};
}

/** Break a sentence between its words. Keep furigana over its kanji and particles behind their nouns. */
export const sentenceCuts = (text: string, words: PlacedWord[], rubies: Ruby[], keep: Span[] = []) =>
  lineCuts(text, (at, cost) => {
    const inside = (span: Span) => span.start < at && at < span.end;
    if (rubies.some(inside)) return NEVER;
    if (words.some(inside) || keep.some(inside)) return Math.max(3, cost);
    const word = words.find(({start}) => start === at)?.word;
    // ので or けど belongs to what it follows, whatever role the author gave it.
    return !word ? cost : /particle|auxiliary|copula|suffix/i.test(word.role ?? '') || /^[ぁ-ゖー]{1,3}$/u.test(word.text) ? 1.2 : 0;
  });

/** Underline a meaning only when the translation says it once and a single word claims it. */
export function linkMeanings(translation: string, words: PlacedWord[]): Link[] {
  const edge = '[\\p{L}\\p{N}\\p{M}\'’-]';
  const found = words.flatMap(({number, word}) => {
    const meaning = word.meaning.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const matches = [...translation.matchAll(new RegExp(`(?<!${edge})${meaning}(?!${edge})`, 'giu'))];
    return matches.length === 1 ? [{start: matches[0].index, end: matches[0].index + matches[0][0].length, number}] : [];
  });
  return found.filter(link => !found.some(other => other !== link && overlaps(other, link) &&
    other.end - other.start >= link.end - link.start)).sort((a, b) => a.start - b.start);
}

/** Characters outside the longest shared sequence, for both sentences. */
function differences(a: string, b: string) {
  const shared = Array.from({length: a.length + 1}, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      shared[i][j] = a[i] === b[j] ? shared[i + 1][j + 1] + 1 : Math.max(shared[i + 1][j], shared[i][j + 1]);
    }
  }
  const changed: [Set<number>, Set<number>] = [new Set(), new Set()];
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    if (i < a.length && j < b.length && a[i] === b[j]) { i++; j++; }
    else if (j >= b.length || (i < a.length && shared[i + 1][j] >= shared[i][j + 1])) changed[0].add(i++);
    else changed[1].add(j++);
  }
  return changed;
}

function findPhrase(text: string, phrase: string | undefined, changed: Set<number>, taken: Span[] = []): Span[] {
  if (!phrase) return [];
  const found: Span[] = [];
  for (let start = text.indexOf(phrase); start >= 0; start = text.indexOf(phrase, start + 1)) {
    found.push({start, end: start + phrase.length});
  }
  if (found.length > 1) {
    const touched = found.filter(span => !taken.some(other => overlaps(other, span)) &&
      [...changed].some(at => at >= span.start && at < span.end));
    return touched.length === 1 ? touched : [];
  }
  // Practice joins separate passages with an ellipsis.
  const pieces = phrase.split(/\s*…\s*/u).filter(Boolean);
  if (found.length || pieces.length < 2) return found;
  const spans = pieces.flatMap(piece => findPhrase(text, piece, changed, taken));
  return spans.length === pieces.length && spans.every((span, i) => !i || span.start >= spans[i - 1].end) ? spans : [];
}

/**
 * Both sides of every edit. A repeated phrase is marked only when one of its places differs between the
 * sentences and no other edit claims that place. Otherwise only the list of changes shows it.
 */
export function placeEdits({attempt, edits}: InfographicReview, source: string) {
  const [removed, added] = differences(attempt, source);
  const side = (text: string, phrases: (string | undefined)[], changed: Set<number>) => {
    const certain = phrases.map(phrase => findPhrase(text, phrase, changed));
    return certain.map((spans, i) => spans.length ? spans : findPhrase(text, phrases[i], changed, certain.flat()));
  };
  const before = side(attempt, edits.map(edit => edit.before), removed);
  const after = side(source, edits.map(edit => edit.after), added);
  return edits.map((_, i) => ({before: before[i], after: after[i]}));
}
