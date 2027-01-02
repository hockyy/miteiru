/**
 * Looks for words Miteiru misreads, cuts wrongly or has no meaning for, before anyone meets them.
 * docs/LANGUAGE_GAPS.md explains the routine.
 *
 *   bun scripts/eval/languageGaps.ts sweep LANGUAGE [--out FILE] [--limit N]
 *       reads every dictionary word on its own and lists those whose reading the dictionary doesn't have
 *   bun scripts/eval/languageGaps.ts next LANGUAGE [--from N] [--count N]
 *       the next words with more than one reading to write sentences for, the most common first
 *   bun scripts/eval/languageGaps.ts edges zh-Hans|yue [--from N] [--count N]
 *       common words that lose a character beside a common short word: 好 before 感人 is cut 好感/人
 *   bun scripts/eval/languageGaps.ts read LANGUAGE FILE... [--sample N]
 *       how Miteiru cuts and reads each line of a text, with the first meaning of each word
 *   bun scripts/eval/languageGaps.ts scan LANGUAGE FILE... [--from N] [--count N] [--sample N]
 *       the words of a text without a meaning, and the first meanings of its most common words. No lines.
 *   bun scripts/eval/languageGaps.ts see LANGUAGE FILE... --out FILE [--sample N]
 *       writes what a learner sees of each word: its cut, reading, first meaning and subtitle hint
 *   bun scripts/eval/languageGaps.ts compare OLD NEW cut|reading|meaning|hint [--from N] [--count N]
 *       what changed between two such files, one written by each build, the most frequent first
 *   bun scripts/eval/languageGaps.ts check FILE... [--all]
 *       runs sentence batches (tests/fixtures/language-gaps) and prints every difference
 *   bun scripts/eval/languageGaps.ts scores
 *       Miteiru's own test sets on this build. Of the held-out halves it prints totals only.
 *
 * LANGUAGE is ja, zh-Hans, zh-Hant, yue or vi. Everything runs on this checkout's own build.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import {TOOL_LANGUAGES, type ToolLanguage} from "../../main/language/languages";
import {comparableJyutping, comparablePinyin, pinyinNumbered} from "../../main/language/readings";
import {evaluate, loadFixtures, VARIANTS} from "../evalTokenizers";
import {compareLine, HAN, parseBatch, plainKana} from "./gapBatch";
import {ASPECTS, buildChanges, seenLines, type Aspect, type SeenLine} from "./gapCompare";
import {brokenEdges} from "./gapEdges";
import {listedWords, openWords} from "./gapWords";
import {openLanguage, type FullToken} from "./engines";
import {loadGold, scoreAll} from "./japaneseReadings";

const option = (name: string, fallback: string) => {
  const at = process.argv.indexOf(name);
  return at > 0 ? process.argv[at + 1] : fallback;
};

const inParts = async <T, R>(items: T[], size: number, run: (part: T[]) => Promise<R[]>): Promise<R[]> => {
  const results: R[] = [];
  for (let at = 0; at < items.length; at += size) results.push(...await run(items.slice(at, at + size)));
  return results;
};

const readingOf = ({reading}: FullToken) => reading?.jyutping ?? reading?.pinyin_num ?? reading?.kana ?? "";
const firstMeaning = (token: FullToken, length = 32) => token.gloss ? (token.gloss.en[0] ?? "").slice(0, length) : "-";

// ---- Batches ------------------------------------------------------------------------------------------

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

// ---- Dictionary words ---------------------------------------------------------------------------------

const sweep = async (language: ToolLanguage) => {
  if (language === "vi") throw new Error("Vietnamese has no readings to sweep");
  const engine = await openLanguage(language);
  const words = listedWords(language).filter(({readings}) => readings.size);
  const answers = await inParts(words, 2000, (part) => Promise.all(part.map(({word}) => engine.tokens(word))));
  const gaps = words.flatMap(({word, readings, count, name}, index) => {
    const tokens = answers[index];
    const got = language === "ja" ? tokens.map((token) => plainKana(token.hiragana || token.origin)).join("")
      : language === "yue" ? comparableJyutping(tokens.map((token) => token.jyutping).join(" "))
        : comparablePinyin(tokens.map((token) => String(token.pinyin).split(" ").map(pinyinNumbered).join(" ")).join(" "));
    return readings.has(got) ? [] : [{word, got, cut: tokens.map((token) => token.origin).join("/"), listed: [...readings.keys()], count, name}];
  });
  const out = option("--out", "");
  if (out) fs.writeFileSync(out, gaps.map((gap) => JSON.stringify(gap)).join("\n") + "\n");
  for (const gap of gaps.slice(0, Number(option("--limit", "60")))) console.log(`${gap.cut}\t${gap.got}\t${gap.listed.join(" | ")}\t${gap.count}${gap.name ? "\tname" : ""}`);
  console.log(`== ${language}: ${gaps.length} words read against the dictionary, ${gaps.filter((gap) => gap.count).length} of them common, ${gaps.filter((gap) => gap.name).length} names`);
};

const next = async (language: ToolLanguage) => {
  const engine = await openLanguage(language);
  const words = openWords(language);
  const from = Number(option("--from", "0"));
  const rows = words.slice(from, from + Number(option("--count", "20")));
  const answers = await engine.full(rows.flatMap(({word}) => language === "vi" ? [word, ...word.split(" ")] : [word]));
  const said = new Map(answers.map(({text, tokens}) => [text, tokens]));
  for (const [index, {word, readings}] of rows.entries()) {
    const alone = said.get(word)!;
    const listed = language === "vi" ? word.split(" ").map((syllable) => `${syllable}: ${said.get(syllable)!.map((token) => firstMeaning(token)).join(" + ")}`)
      : [...readings].filter(([, {common}]) => common).map(([reading, {meanings}]) => `${reading}: ${meanings.slice(0, 2).map((meaning) => meaning.slice(0, 40)).join("; ")}`);
    console.log(`${from + index}  ${word}  ${listed.join("  |  ")}  =>  ${alone.map((token) => `${readingOf(token)} ${firstMeaning(token)}`.trim()).join(" + ")}`);
  }
  console.log(`== ${language}: ${words.length} words with ${language === "vi" ? "syllables that are words too" : "more than one reading"}. Go on with --from ${from + rows.length}`);
};

const edges = async (language: "zh-Hans" | "yue") => {
  const engine = await openLanguage(language);
  const words = listedWords(language).filter(({word, count, name}) => count > 0 && !name && word.length > 1 && word.length < 5).map(({word}) => word);
  const from = Number(option("--from", "0"));
  const part = words.slice(from, from + Number(option("--count", "1000")));
  for (const {cut, frame} of await brokenEdges(engine, language, part)) console.log(`${cut}\t${frame}`);
  console.log(`== ${language}: words ${from} to ${from + part.length} of ${words.length}. Many of these never meet in a sentence. Go on with --from ${from + part.length}`);
};

// ---- Texts --------------------------------------------------------------------------------------------

/** The different lines of text files, .gz or plain. Of a table it takes the last column, and with --sample N lines from all over it. */
const textLines = (files: string[]): string[] => {
  const lines = [...new Set(files.flatMap((file) => {
    const bytes = fs.readFileSync(file);
    return (file.endsWith(".gz") ? zlib.gunzipSync(bytes) : bytes).toString("utf8").replace(/^\uFEFF/, "").split(/\r?\n/);
  }).map((line) => line.slice(line.lastIndexOf("\t") + 1).trim()).filter(Boolean))];
  const step = Math.max(1, lines.length / Number(option("--sample", String(lines.length))));
  return Array.from({length: Math.floor(lines.length / step)}, (_, index) => lines[Math.floor(index * step)]);
};

const readLines = async (language: ToolLanguage, files: string[]) => {
  const engine = await openLanguage(language);
  for (const {tokens} of await inParts(textLines(files), 200, engine.full)) {
    console.log(tokens.map((token) => token.word ? `${token.s}[${[readingOf(token), firstMeaning(token, 24)].filter(Boolean).join(" ")}]` : token.s.trim()).filter(Boolean).join(" "));
  }
};

const scan = async (language: ToolLanguage, files: string[]) => {
  const engine = await openLanguage(language);
  const lines = textLines(files);
  const own = language === "vi" ? /\p{L}/u : /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
  const unexplained = new Map<string, number>();
  const meanings = new Map<string, {count: number; first: Map<string, number>}>();
  let words = 0;
  for (const {tokens} of await inParts(lines, 200, engine.full)) {
    for (const token of tokens) {
      if (!token.word || !own.test(token.s) || token.pos === "proper_noun" || token.pos === "numeral") continue;
      words++;
      if (!token.gloss) {
        unexplained.set(token.s, (unexplained.get(token.s) ?? 0) + 1);
        continue;
      }
      const key = language === "ja" ? `${token.base ?? token.s} (${token.pos})` : token.s.toLowerCase();
      const entry = meanings.get(key) ?? {count: 0, first: new Map<string, number>()};
      entry.count++;
      entry.first.set(firstMeaning(token), (entry.first.get(firstMeaning(token)) ?? 0) + 1);
      meanings.set(key, entry);
    }
  }
  const from = Number(option("--from", "0"));
  const count = Number(option("--count", "60"));
  const ranked = <T,>(map: Map<string, T>, size: (value: T) => number) => [...map].sort((a, b) => size(b[1]) - size(a[1]));
  const missing = [...unexplained.values()].reduce((sum, n) => sum + n, 0);
  console.log(`First meanings of the most common words, from ${from}:`);
  for (const [word, {count: seen, first}] of ranked(meanings, (entry) => entry.count).slice(from, from + count)) {
    console.log(`  ${word} ${seen}  ${ranked(first, (n) => n).slice(0, 4).map(([meaning, n]) => first.size > 1 ? `${meaning} (${n})` : meaning).join("  |  ")}`);
  }
  console.log(`Without a meaning: ${ranked(unexplained, (n) => n).slice(0, 4 * count).map(([word, n]) => n > 1 ? `${word} ${n}` : word).join(", ") || "none"}`);
  console.log(`== ${language}: ${lines.length} lines, ${words} words, ${missing} without a meaning (${(100 * missing / Math.max(words, 1)).toFixed(2)} %)`);
};

// ---- Two builds ---------------------------------------------------------------------------------------

const see = async (language: ToolLanguage, files: string[]) => {
  const out = option("--out", "");
  if (!out) throw new Error("see needs --out FILE");
  const engine = await openLanguage(language);
  const lines = await inParts(textLines(files), 200, (part) => seenLines(engine, language, part));
  fs.writeFileSync(out, lines.map((line) => JSON.stringify(line)).join("\n") + "\n");
  console.log(`== ${language}: ${lines.length} lines in ${out}`);
};

const compare = (before: string, after: string, aspect: Aspect) => {
  const [old, now] = [before, after].map((file) => fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as SeenLine));
  const changes = buildChanges(old, now, aspect);
  const from = Number(option("--from", "0"));
  for (const {what, count, example} of changes.slice(from, from + Number(option("--count", "100")))) console.log(`${String(count).padStart(5)}  ${what}   ${example}`);
  console.log(`== ${aspect}: ${changes.length} kinds of changes in ${now.length} lines, ${changes.reduce((sum, {count}) => sum + count, 0)} places`);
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
  const [language, ...files] = rest.filter((arg, index) => !arg.startsWith("--") && !(rest[index - 1]?.startsWith("--") && rest[index - 1] !== "--all"));
  if (command === "check" && language) return check([language, ...files], rest.includes("--all"));
  if (command === "scores") return scores();
  if (command === "compare" && files.length === 2 && (ASPECTS as readonly string[]).includes(files[1])) return compare(language, files[0], files[1] as Aspect);
  if ((TOOL_LANGUAGES as readonly string[]).includes(language)) {
    const chosen = language as ToolLanguage;
    if (command === "sweep") return sweep(chosen);
    if (command === "next") return next(chosen);
    if (command === "edges" && (chosen === "zh-Hans" || chosen === "yue")) return edges(chosen);
    if (command === "read" && files.length) return readLines(chosen, files);
    if (command === "scan" && files.length) return scan(chosen, files);
    if (command === "see" && files.length) return see(chosen, files);
  }
  throw new Error("Usage: bun scripts/eval/languageGaps.ts sweep LANGUAGE | next LANGUAGE | edges LANGUAGE | read LANGUAGE FILE... | scan LANGUAGE FILE... | see LANGUAGE FILE... --out FILE | compare OLD NEW cut|reading|meaning|hint | check FILE... | scores");
};

main().catch((error) => { console.error(error); process.exitCode = 1; });
