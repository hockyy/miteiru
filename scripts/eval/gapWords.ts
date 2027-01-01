/**
 * The words of the downloaded dictionaries for languageGaps.ts: each with its readings, what they mean and how
 * common the word is.
 */
import fs from "node:fs";
import path from "node:path";
import {vietnameseWords} from "../../main/dictionary/studyPacks";
import {normalizeChineseEntry} from "../../main/language/chineseEntries";
import type {ToolLanguage} from "../../main/language/languages";
import {comparableJyutping, comparablePinyin} from "../../main/language/readings";
import {root} from "./engines";
import {HAN, han, plainKana} from "./gapBatch";

const sources = path.join(root, "renderer/public/language-assets");
const readText = (file: string) => fs.readFileSync(path.join(sources, file), "utf8").replace(/^\uFEFF/, "");

export interface ListedReading {
  /** The first meaning of each entry with this reading. */
  meanings: string[];
  /** JMdict marks the readings in everyday use. Chinese dictionaries don't, so theirs all are. */
  common: boolean;
}

export interface ListedWord {
  word: string;
  /** Numbered pinyin or jyutping, or hiragana. Empty for Vietnamese. */
  readings: Map<string, ListedReading>;
  /** How common the word is among the words of its language. Only the order means something. */
  count: number;
  name: boolean;
}

type Words = Map<string, ListedWord>;

const entryOf = (words: Words, word: string, count: number): ListedWord => {
  const own = words.get(word) ?? {word, readings: new Map(), count, name: true};
  words.set(word, own);
  return own;
};

const addReading = (word: ListedWord, reading: string, meaning: string, common: boolean) => {
  const own = word.readings.get(reading) ?? {meanings: [], common: false};
  if (meaning && !own.meanings.includes(meaning)) own.meanings.push(meaning);
  own.common ||= common;
  word.readings.set(reading, own);
};

/** CC-CEDICT or CantoDict, with the counts of the tokenizer's own word list. */
const chineseWords = (language: "zh-Hans" | "zh-Hant" | "yue"): Words => {
  const cantonese = language === "yue";
  const counts = new Map(readText(cantonese ? "cantonese/cantonese/yue.jieba.txt" : "mandarin/chinese/zh.jieba.txt").split(/\r?\n/)
    .map((line) => line.split(" ")).map(([word, count]) => [word, Number(count) || 0]));
  const comparable = cantonese ? comparableJyutping : comparablePinyin;
  const words: Words = new Map();
  for (const raw of JSON.parse(readText(cantonese ? "cantonese/cantonese/cantodict.json" : "mandarin/chinese/chinese.json")).words) {
    const entry = normalizeChineseEntry(raw);
    if (!entry) continue;
    const name = entry.properNoun || entry.surname;
    for (const form of language === "zh-Hans" ? entry.simplifiedForms : entry.traditionalForms) {
      if (!form || han(form).length !== Array.from(form).length) continue;
      const own = entryOf(words, form, counts.get(form) ?? 0);
      own.name &&= name;
      for (const reading of cantonese ? entry.jyutping : entry.pinyin) {
        addReading(own, comparable(reading.replace(/ [-·,] /g, " ")), entry.senses[0] ?? entry.references[0] ?? "", !name && entry.senses.length > 0);
      }
    }
  }
  return words;
};

/** JMdict's words with kanji, with wordfreq's frequencies. */
const japaneseWords = (): Words => {
  const levels = JSON.parse(readText("../study-data/japanese-levels/words.json")) as {jlpt: Array<[number, number, string, string]>; frequency: Array<[number, string[]]>};
  const counts = new Map<string, number>();
  // wordfreq's list ends at 3 on its scale of 0 to 8. The words of the exam levels come after it, then JMdict's common ones.
  for (const [, level, kanji] of levels.jlpt) counts.set(kanji, 1 + level);
  for (const [centibels, words] of levels.frequency) for (const word of words) counts.set(word, 1000 - centibels);
  const words: Words = new Map();
  for (const entry of JSON.parse(readText("japanese/dict/jmdict.json")).words) {
    const meaning: string = entry.sense[0]?.gloss[0]?.text ?? "";
    for (const {text, tags, common} of entry.kanji) {
      if (!HAN.test(text) || tags?.some((tag: string) => /^(?:iK|oK|rK|sK)$/.test(tag))) continue;
      const own = entryOf(words, text, counts.get(text) ?? 0);
      own.count = Math.max(own.count, Number(common));
      own.name = false;
      for (const kana of entry.kana) {
        if (kana.appliesToKanji.includes("*") || kana.appliesToKanji.includes(text)) addReading(own, plainKana(kana.text), meaning, kana.common);
      }
    }
  }
  return words;
};

/** VNEDict and Miteiru's own words, with the levels the tokenizer cuts by. Needs the spoken pack (openLanguage). */
const vietnameseList = (): Words => {
  const words: Words = new Map();
  for (const line of readText("vietnamese/vietnamese/vnedict.txt").split(/\r?\n/)) {
    const at = line.indexOf(" : ");
    if (at > 0) entryOf(words, line.slice(0, at).trim().normalize("NFC").toLowerCase(), 0);
  }
  for (const word of vietnameseWords.meanings.keys()) entryOf(words, word.toLowerCase(), 0);
  for (const own of words.values()) own.count = vietnameseWords.levels.get(own.word) ?? 0;
  return words;
};

/** Every word the language's dictionary lists, the most common first. */
export const listedWords = (language: ToolLanguage): ListedWord[] => {
  const words = language === "ja" ? japaneseWords() : language === "vi" ? vietnameseList() : chineseWords(language);
  return [...words.values()].sort((a, b) => b.count - a.count);
};

/**
 * The words that need more than the dictionary, the most common first: those with several readings, and in Vietnamese
 * those whose syllables are words too, so that a line can mean either.
 */
export const openWords = (language: ToolLanguage): ListedWord[] => {
  const words = listedWords(language).filter(({count, name}) => count > 0 && (language === "vi" || !name));
  if (language !== "vi") return words.filter(({readings}) => [...readings.values()].filter(({common}) => common).length > 1);
  const known = new Set(words.map(({word}) => word));
  return words.filter(({word}) => word.includes(" ") && word.split(" ").every((syllable) => known.has(syllable)));
};
