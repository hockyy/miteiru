import type {MiteiruJapaneseWordWithSeparations} from '../../main/handler/languages/japaneseAnalysis';
import {japaneseRuby} from '../../main/language/japaneseRuby';
import {isHiragana, toHiragana, toRomaji} from '../../main/language/wanakana';
import {ASIDE} from '../../main/subtitling/huf';
import type {Answer} from '../../main/subtitling/types';
import {splitOkuriganaCompact} from './japaneseOkurigana';

type Token = MiteiruJapaneseWordWithSeparations & {romaji?: string};

/** Align by occurrence in the source. The analyzer can omit spaces and the answer can omit punctuation. */
function locate(source: string, surfaces: string[]) {
  let cursor = 0;
  const spans: {start: number; end: number}[] = [];
  for (const surface of surfaces) {
    if (!surface) return;
    const start = source.indexOf(surface, cursor);
    if (start < 0 || /[\p{L}\p{N}]/u.test(source.slice(cursor, start))) return;
    cursor = start + surface.length;
    spans.push({start, end: cursor});
  }
  if (!/[\p{L}\p{N}]/u.test(source.slice(cursor))) return spans;
}

/**
 * Give the dictionary buttons the same reading that was used to check this line. Keep the analyzer's
 * boundaries, base forms, gloss metadata and pronunciation of unchanged words (は read as wa, for example).
 */
export function withSubtitlingReadings<T extends Token>(tokens: T[], answer?: Answer): T[] {
  if (!answer?.words.length || !tokens.length) return tokens;
  const source = answer.text.replace(/\n/g, ' ');
  const positions = locate(source, tokens.map(token => token.origin));
  // The checker leaves out sound descriptions and laughter. Keep their offsets even if they repeat a spoken word.
  const spoken = source.replace(ASIDE, text => ' '.repeat(text.length))
    .replace(/(?<!\p{Script=Latin})[wｗ]+(?!\p{Script=Latin})/giu, text => ' '.repeat(text.length));
  const words = locate(spoken, answer.words.map(word => word.text.replace(/\n/g, ' ')));
  if (!positions || !words) return tokens;

  const starts = new Map(positions.map(({start}, i) => [start, i]));
  const ends = new Map(positions.map(({end}, i) => [end, i]));
  const readings = new Map<number, {end: number; kana: string}>();
  const spellings = new Map<number, string>();
  for (const [index, {text, reading, romaji}] of answer.words.entries()) {
    if (!isHiragana(reading)) continue;
    const button = starts.get(words[index].start);
    if (romaji && button !== undefined && positions[button].end === words[index].end) spellings.set(button, romaji);
    const parts = japaneseRuby(text, reading).map(({base, ruby}) => ({
      base, kana: ruby || toHiragana(base, {convertLongVowelMark: false}),
    }));
    if (parts.map(part => part.kana).join('') !== reading) continue;
    let offset = words[index].start;
    for (const part of parts) {
      let start = offset, end = start + part.base.length, kana = part.kana;
      offset = end;
      // A reviewed name can span several buttons. For 水宮 / 枢, the known みずみや leaves すう for 枢.
      // If the split is ambiguous, leave those buttons alone instead of guessing a reading for each kanji.
      let left = starts.get(start), right = ends.get(end);
      if (left !== undefined && right !== undefined) {
        const counter = tokens[right].counterReading;
        if (left + 1 === right && counter && toHiragana(counter.number + counter.counter) === kana) {
          readings.set(start, {end: positions[left].end, kana: toHiragana(counter.number)});
          readings.set(positions[right].start, {end, kana: toHiragana(counter.counter)});
          continue;
        }
        while (left < right && tokens[left].hiragana && kana.startsWith(tokens[left].hiragana)) {
          readings.set(start, {end: positions[left].end, kana: tokens[left].hiragana});
          kana = kana.slice(tokens[left].hiragana.length);
          start = positions[++left].start;
        }
        while (left < right && tokens[right].hiragana && kana.endsWith(tokens[right].hiragana)) {
          readings.set(positions[right].start, {end, kana: tokens[right].hiragana});
          kana = kana.slice(0, -tokens[right].hiragana.length);
          end = positions[--right].end;
        }
      }
      if (kana) readings.set(start, {end, kana});
    }
  }

  return tokens.map((token, index) => {
    const {start, end} = positions[index];
    let hiragana = '';
    for (let offset = start; offset < end;) {
      const part = readings.get(offset);
      if (!part || part.end > end) return token;
      hiragana += part.kana;
      offset = part.end;
    }
    // A っ at a button boundary gets its consonant from the next button. 一 / 回 reads ik / kai.
    const next = hiragana.endsWith('っ') && readings.get(end)?.kana[0];
    const consonant = next && toRomaji('っ' + next).slice(0, -toRomaji(next).length);
    const spelling = spellings.get(index);
    const same = hiragana === token.hiragana && !consonant;
    if (same && (!spelling || token.separation.length !== 1 || token.separation[0].romaji === spelling)) return token;
    const separation = same ? [{...token.separation[0]}] : splitOkuriganaCompact(token.origin, hiragana);
    if (separation.map(part => part.hiragana).join('') !== hiragana) return token;
    if (consonant) separation.at(-1)!.romaji += consonant;
    if (spelling && separation.length === 1) separation[0].romaji = spelling;
    return {...token, hiragana, separation, ...('romaji' in token ? {romaji: separation.map(part => part.romaji).join('')} : {})};
  });
}
