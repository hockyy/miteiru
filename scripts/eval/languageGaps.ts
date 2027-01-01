/**
 * Looks for words Miteiru misreads, cuts wrongly or has no meaning for, before anyone meets them.
 * docs/LANGUAGE_GAPS.md explains the routine.
 *
 *   bun scripts/eval/languageGaps.ts sweep LANGUAGE [--out FILE] [--limit N]
 *       reads every dictionary word on its own and lists those whose reading the dictionary doesn't have
 *   bun scripts/eval/languageGaps.ts next LANGUAGE [--from N] [--count N]
 *       the next words with more than one reading or meaning to write sentences for, the most common first
 *   bun scripts/eval/languageGaps.ts check FILE... [--all]
 *       runs sentence batches (tests/fixtures/language-gaps) and prints every difference
 *   bun scripts/eval/languageGaps.ts scores
 *       Miteiru's own test sets on this build. Of the held-out halves it prints totals only.
 *
 * LANGUAGE is ja, zh-Hans, zh-Hant, yue or vi. Everything runs on this checkout's own build.
 */
import fs from "node:fs";
import path from "node:path";
import {normalizeChineseEntry} from "../../main/language/chineseEntries";
import {TOOL_LANGUAGES, type ToolLanguage} from "../../main/language/languages";
import {comparableJyutping, comparablePinyin, pinyinNumbered} from "../../main/language/readings";
import {toHiragana} from "../../main/language/wanakana";
import {evaluate, loadFixtures, VARIANTS} from "../evalTokenizers";
import {loadGold, scoreAll} from "./japaneseReadings";
import {openLanguage, root, type FullToken} from "./engines";

const sources = path.join(root, "renderer/public/language-assets");
const HAN = /\p{Script=Han}/u;
const han = (text: string) => Array.from(text).filter((char) => HAN.test(char));
const readJson = (file: string) => JSON.parse(fs.readFileSync(path.join(sources, file), "utf8"));

// ---- Batches ------------------------------------------------------------------------------------------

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
const plainKana = (text: string) => toHiragana(text.normalize("NFKC"), {convertLongVowelMark: false}).replace(/[^ぁ-ゖー]/g, "");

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

const check = async (files: string[], all: boolean) => {
  const lines = files.flatMap((file) => parseBatch(fs.readFileSync(file, "utf8"), path.basename(file)));
  for (const language of TOOL_LANGUAGES) {
    const own = lines.filter((line) => line.language === language);
    if (!own.length) continue;
    const engine = await openLanguage(language);
    const results = await engine.full(own.map((line) => line.text));
    const counts: Record<string, number> = {};
    let clean = 0;
    for (const [index, line] of own.entries()) {
      const differences = compareLine(line, results[index].tokens).filter((one) => all || one.kind !== "light tone");
      if (!differences.length) clean++;
      for (const {kind} of differences) counts[kind] = (counts[kind] ?? 0) + 1;
      if (differences.length) {
        console.log(`  ${line.text}`);
        for (const {kind, word, got, want} of differences) console.log(`      ${kind}: ${word}${kind === "meaning" ? "" : `  ${got} -> ${want}`}`);
      }
    }
    const readings = own.reduce((sum, line) => sum + line.words.reduce((n, word) => n + (language === "ja" ? Number(HAN.test(word.s)) : word.readings.length), 0), 0);
    console.log(`== ${language}: ${clean} of ${own.length} sentences as written; ${Object.entries(counts).map(([kind, n]) => `${n} ${kind}`).join(", ") || "no differences"}${readings ? ` (${readings} readings)` : ""}`);
  }
};

// ---- Sweep --------------------------------------------------------------------------------------------

/** Words with how often the tokenizer's own word list saw them. */
const wordCounts = (file: string) => {
  const counts = new Map<string, number>();
  for (const line of fs.readFileSync(path.join(sources, file), "utf8").split(/\r?\n/)) {
    const [word, count] = line.split(" ");
    if (word) counts.set(word, Number(count) || 0);
  }
  return counts;
};

export interface Gap {
  word: string;
  got: string;
  cut: string;
  listed: string[];
  count: number;
  name: boolean;
}

const sweepChinese = async (language: "zh-Hans" | "zh-Hant" | "yue"): Promise<Gap[]> => {
  const cantonese = language === "yue";
  const counts = wordCounts(cantonese ? "cantonese/cantonese/yue.jieba.txt" : "mandarin/chinese/zh.jieba.txt");
  const listed = new Map<string, {readings: Set<string>; name: boolean}>();
  const comparable = cantonese ? comparableJyutping : comparablePinyin;
  for (const raw of readJson(cantonese ? "cantonese/cantonese/cantodict.json" : "mandarin/chinese/chinese.json").words) {
    const entry = normalizeChineseEntry(raw);
    if (!entry) continue;
    for (const form of language === "zh-Hans" ? entry.simplifiedForms : entry.traditionalForms) {
      if (!form || han(form).length !== Array.from(form).length) continue;
      const own = listed.get(form) ?? {readings: new Set<string>(), name: true};
      for (const reading of cantonese ? entry.jyutping : entry.pinyin) own.readings.add(comparable(reading.replace(/ [-·,] /g, " ")));
      own.name &&= entry.properNoun || entry.surname;
      listed.set(form, own);
    }
  }
  const engine = await openLanguage(language);
  const words = [...listed].filter(([, {readings}]) => readings.size);
  const gaps: Gap[] = [];
  for (let at = 0; at < words.length; at += 2000) {
    const part = words.slice(at, at + 2000);
    const results = await Promise.all(part.map(([word]) => engine.tokens(word)));
    for (const [index, [word, {readings, name}]] of part.entries()) {
      const tokens = results[index];
      const got = comparable(tokens.map((token) => cantonese ? token.jyutping : String(token.pinyin).split(" ").map(pinyinNumbered).join(" ")).join(" "));
      if (!readings.has(got)) gaps.push({word, got, cut: tokens.map((token) => token.origin).join("/"), listed: [...readings], count: counts.get(word) ?? 0, name});
    }
  }
  return gaps;
};

const sweepJapanese = async (): Promise<Gap[]> => {
  const listed = new Map<string, {readings: Set<string>; common: boolean; name: boolean}>();
  for (const word of readJson("japanese/dict/jmdict.json").words) {
    for (const spelling of word.kanji) {
      if (!HAN.test(spelling.text) || spelling.tags?.some((tag: string) => /^(?:iK|oK|rK|sK)$/.test(tag))) continue;
      const own = listed.get(spelling.text) ?? {readings: new Set<string>(), common: false, name: false};
      for (const reading of word.kana) {
        if (reading.appliesToKanji.includes("*") || reading.appliesToKanji.includes(spelling.text)) own.readings.add(plainKana(reading.text));
      }
      own.common ||= spelling.common;
      listed.set(spelling.text, own);
    }
  }
  const levels = readJson("../study-data/japanese-levels/words.json");
  const engine = await openLanguage("ja");
  const words = [...listed].filter(([, {readings}]) => readings.size);
  const gaps: Gap[] = [];
  for (let at = 0; at < words.length; at += 2000) {
    const part = words.slice(at, at + 2000);
    const results = await Promise.all(part.map(([word]) => engine.tokens(word)));
    for (const [index, [word, {readings, common}]] of part.entries()) {
      const got = results[index].map((token) => plainKana(token.hiragana || token.origin)).join("");
      if (!readings.has(got)) gaps.push({word, got, cut: results[index].map((token) => token.origin).join("/"), listed: [...readings], count: (common ? 1000 : 0) + (levels.words?.[word] ? 500 : 0), name: false});
    }
  }
  return gaps;
};

const option = (name: string, fallback: string) => {
  const at = process.argv.indexOf(name);
  return at > 0 ? process.argv[at + 1] : fallback;
};

const sweep = async (language: ToolLanguage) => {
  if (language === "vi") throw new Error("Vietnamese has no readings to sweep");
  const gaps = (language === "ja" ? await sweepJapanese() : await sweepChinese(language)).sort((a, b) => b.count - a.count);
  const out = option("--out", "");
  if (out) fs.writeFileSync(out, gaps.map((gap) => JSON.stringify(gap)).join("\n") + "\n");
  for (const gap of gaps.slice(0, Number(option("--limit", "60")))) console.log(`${gap.cut}\t${gap.got}\t${gap.listed.join(" | ")}\t${gap.count}${gap.name ? "\tname" : ""}`);
  console.log(`== ${language}: ${gaps.length} words read against the dictionary, ${gaps.filter((gap) => gap.count).length} of them common, ${gaps.filter((gap) => gap.name).length} names`);
};

// ---- Miteiru's own test sets --------------------------------------------------------------------------

const scores = async () => {
  const percent = (value: number) => `${(100 * value).toFixed(2)} %`;
  for (const variant of VARIANTS) {
    const engine = await openLanguage(variant);
    for (const split of ["dev", "test"] as const) {
      const fixtures = loadFixtures(undefined, [variant], [split]);
      const rows = await Promise.all(fixtures.map(async ({id, text}) => ({id, tokens: (await engine.tokens(text)).map((token) => token.origin)})));
      const [{f1, exact, lines}] = evaluate(fixtures, rows, 0).groups;
      console.log(`word boundaries ${variant} ${split}: F1 ${percent(f1)}, ${exact} of ${lines} lines exact`);
    }
  }
  const japanese = await openLanguage("ja");
  const gold = loadGold();
  const read = await Promise.all(gold.map(async ({id, text}) => [id, (await japanese.tokens(text)).map((token) => ({s: token.origin, r: token.hiragana}))] as const));
  const {readings, counters, names} = scoreAll(gold, Object.fromEntries(read));
  console.log(`Japanese readings in context: ${readings.correct} of ${readings.total} words, ${counters.correct} of ${counters.total} counters, ${names.correct} of ${names.total} names`);
};

const main = async () => {
  const [command, ...rest] = process.argv.slice(2);
  const files = rest.filter((arg, index) => !arg.startsWith("--") && !rest[index - 1]?.startsWith("--"));
  if (command === "check" && files.length) return check(files, rest.includes("--all"));
  if (command === "scores") return scores();
  if (command === "sweep" && (TOOL_LANGUAGES as readonly string[]).includes(files[0])) return sweep(files[0] as ToolLanguage);
  throw new Error("Usage: bun scripts/eval/languageGaps.ts sweep LANGUAGE | next LANGUAGE | check FILE... | scores");
};

if (require.main === module) main().catch((error) => { console.error(error); process.exitCode = 1; });
