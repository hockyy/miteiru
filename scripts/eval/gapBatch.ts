/**
 * Sentence batches for languageGaps.ts: how they are written (docs/LANGUAGE_GAPS.md) and how Miteiru's answer is
 * compared with them.
 */
import {TOOL_LANGUAGES, type ToolLanguage} from "../../main/language/languages";
import {comparableJyutping, comparablePinyin, pinyinNumbered} from "../../main/language/readings";
import {toHiragana} from "../../main/language/wanakana";
import type {FullToken} from "./engines";

export const HAN = /\p{Script=Han}/u;
export const han = (text: string) => Array.from(text).filter((char) => HAN.test(char));

/** A word of a batch sentence. Readings hold one list of accepted syllables per Han character (one kana reading for Japanese). */
export interface BatchWord {
  s: string;
  readings: string[][];
  /** Written with a * behind it: a name or a word nobody expects in a dictionary. */
  name: boolean;
}

export interface BatchLine {
  language: ToolLanguage;
  text: string;
  words: BatchWord[];
  /** Words whose first meaning has to hold this text. */
  meanings: Array<{word: string; text: string}>;
}

/**
 * A batch is a text file. A line holding a language code starts its sentences:
 *
 *   zh-Hans
 *   他 转 了 三 圈 | ta1 zhuan4 le5 san1 quan1
 *   ja
 *   一晩 で 乾いた | ひとばん で かわいた
 *   vi
 *   Hôm_nay tôi đi chợ .
 *
 * Words stand between spaces, and _ is a space inside a word. Behind the bar come the readings: a syllable
 * for each Han character, or the kana of each Japanese word. shei2/shui2 accepts both, and a # starts a note.
 * A second bar can name what the first meaning of a word has to say here:
 *
 *   他 被 骂 了 | ta1 bei4 ma4 le5 | 被=passive
 */
export const parseBatch = (text: string, label = "batch"): BatchLine[] => {
  const lines: BatchLine[] = [];
  let language: ToolLanguage | undefined;
  for (const [index, raw] of text.replace(/^\uFEFF/, "").split(/\r?\n/).entries()) {
    const line = raw.replace(/\s+#.*$|^#.*$/, "").trim();
    if (!line) continue;
    if ((TOOL_LANGUAGES as readonly string[]).includes(line)) {
      language = line as ToolLanguage;
      continue;
    }
    const where = `${label}:${index + 1}`;
    if (!language) throw new Error(`${where}: the language comes first`);
    const [written, read = "", meant = ""] = line.split("|").map((part) => part.trim());
    const words = written.split(/\s+/).map((word) => ({
      s: word.replace(/\*$/, "").replace(/_/g, " "), readings: [] as string[][], name: word.length > 1 && word.endsWith("*")
    }));
    const given = read.split(/\s+/).filter(Boolean).map((part) => part.split("/"));
    if (language === "ja") {
      if (given.length !== words.length) throw new Error(`${where}: ${words.length} words, ${given.length} readings`);
      words.forEach((word, i) => { word.readings = [given[i]]; });
    } else if (language !== "vi") {
      const wanted = han(words.map((word) => word.s).join("")).length;
      if (given.length !== wanted) throw new Error(`${where}: ${wanted} characters, ${given.length} syllables`);
      let at = 0;
      for (const word of words) word.readings = han(word.s).map(() => given[at++]);
    }
    const meanings = meant.split(/\s+/).filter(Boolean).map((part) => {
      const [word, text] = part.replace(/_/g, " ").split("=");
      if (!text || !written.replace(/_/g, " ").includes(word)) throw new Error(`${where}: ${part} names no word and meaning of the sentence`);
      return {word, text};
    });
    lines.push({language, text: words.map((word) => word.s).join(language === "vi" ? " " : ""), words, meanings});
  }
  return lines;
};

const bareTone = (syllable: string) => syllable.replace(/[0-5]$/, "");
export const plainKana = (text: string) => toHiragana(text.normalize("NFKC"), {convertLongVowelMark: false}).replace(/[^ぁ-ゖー]/g, "");

export interface Difference {
  kind: "reading" | "light tone" | "boundary" | "meaning" | "sense";
  word: string;
  got: string;
  want: string;
}

const spansOf = <T extends {s: string}>(items: T[]) => {
  let at = 0;
  return items.map((item) => {
    const start = at;
    at += item.s.length;
    return {item, start, end: at};
  });
};

const readingOf = (token: FullToken) => token.reading?.jyutping ?? token.reading?.pinyin_num ?? "";

/** What Miteiru said against what the batch says. */
export const compareLine = (line: BatchLine, tokens: FullToken[]): Difference[] => {
  const found: Difference[] = [];
  const joined = tokens.map((token) => token.s).join("");
  if (joined !== line.text) throw new Error(`Tokens do not join to the text: ${line.text}`);
  const mine = spansOf(tokens);
  let words: BatchWord[] = line.words;
  if (line.language === "vi") words = line.words.flatMap((word, i) => i ? [{s: " ", readings: [], name: true}, word] : [word]);
  const gold = spansOf(words);

  // A token that holds the end of one word and the start of the next is a wrong cut. Finer or coarser cuts are not.
  for (const {item, start, end} of mine) {
    if (!item.word) continue;
    const over = gold.filter((span) => span.start < end && span.end > start);
    if (over.length < 2) continue;
    if (over.some((span) => span.start < start || span.end > end)) {
      found.push({kind: "boundary", word: item.s, got: item.s, want: over.map((span) => span.item.s).join(" / ")});
    }
  }

  if (line.language === "ja") {
    const edges = new Set(mine.flatMap(({start, end}) => [start, end]));
    let from = 0;
    for (const {end} of gold) {
      if (!edges.has(end)) continue;
      const inside = gold.filter((span) => span.start >= from && span.end <= end);
      const pieces = mine.filter((span) => span.start >= from && span.end <= end);
      from = end;
      if (!inside.some((span) => /[\p{Script=Han}々〆ヶ0-9０-９]/u.test(span.item.s))) continue;
      let wanted = [""];
      for (const {item} of inside) wanted = wanted.flatMap((prefix) => item.readings[0].map((reading) => prefix + plainKana(reading)));
      const got = pieces.map(({item}) => plainKana(item.reading?.kana || item.s)).join("");
      if (!wanted.includes(got)) {
        found.push({kind: "reading", word: inside.map((span) => span.item.s).join(""), got: pieces.map(({item}) => `${item.s} ${item.reading?.kana ?? ""}`.trim()).join(" + "), want: wanted[0]});
      }
    }
  } else if (line.language !== "vi") {
    const wanted = new Map<number, string[]>();
    for (const {item, start} of gold) {
      let at = start;
      let syllable = 0;
      for (const char of item.s) {
        if (HAN.test(char)) wanted.set(at, item.readings[syllable++]);
        at += char.length;
      }
    }
    const comparable = line.language === "yue" ? comparableJyutping : comparablePinyin;
    for (const {item, start} of mine) {
      const chars = han(item.s);
      if (!chars.length) continue;
      const read = readingOf(item).split(" ").filter(Boolean).map((syllable) => comparable(line.language === "yue" ? syllable : pinyinNumbered(syllable)));
      let at = start;
      let syllable = 0;
      for (const char of item.s) {
        const want = wanted.get(at);
        at += char.length;
        if (!HAN.test(char)) continue;
        const got = read.length === chars.length ? read[syllable] : "?";
        syllable++;
        if (!want || want.some((one) => comparable(one) === got)) continue;
        // Both 朋友 péng you and péng yǒu are heard, and 一 and 不 change before other tones.
        const light = line.language !== "yue" && want.some((one) => bareTone(comparable(one)) === bareTone(got)
          && ("一不".includes(char) || got.endsWith("5") || comparable(one).endsWith("5")));
        found.push({kind: light ? "light tone" : "reading", word: item.s === char ? char : `${char} in ${item.s}`, got, want: want.join("/")});
      }
    }
  }

  const unnamed = (start: number, end: number) => gold.some((span) => span.item.name && span.start < end && span.end > start);
  for (const {item, start, end} of mine) {
    if (!item.word || item.gloss || !/\p{L}/u.test(item.s) || /^[\p{Script=Latin}\d\s'.-]+$/u.test(item.s) && line.language !== "vi") continue;
    if (unnamed(start, end) || item.pos === "proper_noun" || item.pos === "numeral") continue;
    found.push({kind: "meaning", word: item.s, got: "no meaning", want: ""});
  }
  for (const {word, text} of line.meanings) {
    const first = tokens.filter((token) => token.s === word).map((token) => token.gloss?.en[0] ?? "no meaning");
    if (!first.some((meaning) => meaning.toLowerCase().includes(text.toLowerCase()))) found.push({kind: "sense", word, got: first.join(" + ") || "no such word", want: text});
  }
  return found;
};
