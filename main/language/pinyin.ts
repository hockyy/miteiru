import {sys} from "#miteiru/reading-sys";
import {nativeReadingText} from "./nativeReadingText";

export interface PinyinItem {
  origin: string; pinyin: string; initial: string; final: string; first: string;
  finalHead: string; finalBody: string; finalTail: string; num: number;
  isZh: boolean; polyphonic: string[]; inZhRange: boolean; result: string;
}

type OriginalReading = Pick<PinyinItem, "origin" | "pinyin">;

export function fullPinyinBatch(texts: string[]): Promise<PinyinItem[][]>;
export function fullPinyinBatch(texts: string[], simplify: true): Promise<OriginalReading[][]>;
export async function fullPinyinBatch(texts: string[], simplify = false): Promise<OriginalReading[][]> {
  const safe = texts.map(nativeReadingText);
  const rows: Array<Array<PinyinItem | OriginalReading>> = await sys("pinyin_batch", {texts: safe, simplify});
  for (let i = 0; i < texts.length; i++) {
    if (safe[i] === texts[i]) continue;
    const chars = Array.from(texts[i]);
    for (const [j, item] of rows[i].entries()) {
      if (item.origin !== chars[j]) {
        item.origin = chars[j];
        if ("result" in item) item.first = item.result = chars[j];
      }
    }
  }
  return rows;
}

/** One native call for all lines. For subtitles, align each line's t2s copy inside that call. */
export async function pinyinReadingsBatch(texts: string[], toneType: "symbol" | "num" = "num", simplify = false): Promise<string[][]> {
  const rows: string[] = await sys("pinyin_readings_batch", {texts: texts.map(nativeReadingText), symbols: toneType === "symbol", simplify});
  return rows.map((row, i) => texts[i] ? row.split(" ") : []);
}

/** How the characters of a line are read together, and how the dictionary reads the words in it. */
export interface LinePinyin {
  readings: string[];
  /** The line's characters in simplified form, one for one. */
  simplified: string[];
  /**
   * The dictionary's syllables for a word of the line, by where it starts and its length in characters.
   * Undefined where the line's own readings stand, and for a word the dictionary doesn't have, unless a
   * word inside it is read another way (打麻将 takes its jiàng from 麻将).
   */
  word(start: number, length: number): string[] | undefined;
}

/** One line for subtitles, read through its simplified copy. Its tokens then ask for their words. */
export async function linePinyin(text: string, toneType: "symbol" | "num" = "num"): Promise<LinePinyin> {
  const [row]: string[] = await sys("pinyin_readings_batch", {texts: [nativeReadingText(text)], symbols: toneType === "symbol", simplify: true, words: true});
  const copy = row.indexOf("\t=");
  const [line, ...listed] = (copy < 0 ? row : row.slice(0, copy)).split("\t");
  const readings = line.split(" ");
  const words = new Map<number, Map<number, string[]>>();
  for (const item of listed) {
    const [start, length, ...syllables] = item.split(" ");
    const here = words.get(Number(start)) ?? new Map<number, string[]>();
    words.set(Number(start), here.set(Number(length), syllables));
  }
  return {
    readings,
    simplified: Array.from(copy < 0 ? text : row.slice(copy + 2)),
    word(start, length) {
      if (!words.size) return;
      const own = words.get(start)?.get(length);
      if (own) return own.length ? own : undefined;
      let found: string[] | undefined;
      for (let at = start; at < start + length;) {
        const longest = Math.max(0, ...[...words.get(at)?.keys() ?? []].filter((size) => at + size <= start + length));
        const syllables = words.get(at)?.get(longest);
        if (syllables?.length) {
          found ??= readings.slice(start, start + length);
          found.splice(at - start, longest, ...syllables);
        }
        at += longest || 1;
      }
      return found;
    }
  };
}

export async function convertPinyinBatch(texts: string[], format: "numToSymbol" | "symbolToNum"): Promise<string[]> {
  if (!texts.length) return [];
  const safe = texts.map(nativeReadingText);
  const converted: string[] = await sys("convert_pinyin_batch", {texts: safe, toSymbols: format === "numToSymbol"});
  return converted.map((text, i) => {
    if (texts[i] === safe[i]) return text;
    const originals = texts[i].match(/[\uD800-\uDFFF\uFFFD]/gu)!;
    let index = 0;
    return text.replace(/\uFFFD/g, () => originals[index++]);
  });
}
