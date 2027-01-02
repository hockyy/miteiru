/**
 * Builds main/dictionary/spoken/vi.json, what the Vietnamese tokenizer needs beyond VNEDict.
 *
 *   bun scripts/data/buildVietnameseWords.ts WIKTIONARY.jsonl TEXT…
 *
 * WIKTIONARY.jsonl holds the Vietnamese entries of the English Wiktionary as kaikki.org extracts them
 * (https://kaikki.org/dictionary/Vietnamese/, CC BY-SA 4.0). Each TEXT is a file of Vietnamese lines, .gz or plain.
 * The shipped file was made with the Vietnamese side of OpenSubtitles 2018 (https://opus.nlpl.eu/OpenSubtitles), from
 * which only counts are taken.
 *
 * - `words`: words of Wiktionary that VNEDict lacks and the texts use, with a short meaning.
 * - `own`: vietnameseWords.txt, chat abbreviations and slang written for Miteiru.
 * - `phrases`: vietnamesePhrases.txt, entries of VNEDict that are several words. The tokenizer never joins them.
 * - `levels`: how common each word is, as a power of two. They come from cutting the texts with the same algorithm
 *   that uses them, a few times over.
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import zlib from "node:zlib";
import {cheapestCut, otherSpellings} from "../../main/language/vietnamese";
import {root} from "../eval/engines";

const LINES = 700_000;
const WORD = /^[\p{Script=Latin}\p{M}\d]+(?:[ '-][\p{Script=Latin}\p{M}\d]+)*$/u;
const SKIPPED = new Set(["character", "romanization", "suffix", "prefix", "symbol", "punct", "combining_form"]);
/** Of the names only places, and of those not each commune. */
const PLACE = /\b(?:city|province|capital|country|river|island|islands|sea|mountain|town|region|peninsula|archipelago|state|ocean|bay|street|kingdom|continent)\b/i;
const NO_PLACE = /\b(?:commune|ward|village|township|surname|given name|district|hamlet|character|historical|former|ancient)\b/i;
const NO_MEANING = /^(?:Used other than figuratively|The name of the Latin|[Aa]lternative (?:form|spelling|letter)|[Tt]raditional tone placement|[Ee]ye dialect|[Oo]bsolete (?:form|spelling)|[Mm]isspelling|only used in )/;

/** Rare words that are spelled like a foreign name or sound: Dom, Min. */
const NAMES = new Set(["dom", "min", "nhi", "bon", "jun"]);

const plain = (text: string) => text.normalize("NFC").toLowerCase();
const list = (name: string) => fs.readFileSync(path.join(__dirname, name), "utf8").split(/\r?\n/).filter((line) => line && !line.startsWith("#"));

/** Two or three senses in few words, as VNEDict writes them. */
const meaningOf = (glosses: string[]): string => {
  const senses: string[] = [];
  for (const gloss of glosses) {
    if (NO_MEANING.test(gloss)) continue;
    // "short for phẫu thuật (“surgery”)" and "synonym of trò chơi điện tử (“a video game”)" explain themselves.
    const quoted = /^(?:short for|clipping of|synonym of|ellipsis of|abbreviation of|initialism of)\b.*?“(.+?)”/.exec(gloss)?.[1];
    const sense = (quoted ?? gloss).replace(/\s*\([^()]{25,}\)/g, "").replace(/\s*[;:,]?\s*compare .*$/i, "").replace(/\s+/g, " ").replace(/[.;:,\s]+$/, "").trim();
    if (!sense || sense.length > 70 || senses.includes(sense)) continue;
    if (senses.length && `${senses.join("; ")}; ${sense}`.length > 90) break;
    senses.push(sense);
    if (senses.length === 3) break;
  }
  return senses.join("; ");
};

const main = async () => {
  const [wiktionary, ...texts] = process.argv.slice(2);
  if (!texts.length) throw new Error("usage: bun scripts/data/buildVietnameseWords.ts WIKTIONARY.jsonl TEXT…");
  const known = new Set<string>();
  for (const line of fs.readFileSync(path.join(root, "renderer/public/language-assets/vietnamese/vietnamese/vnedict.txt"), "utf8").replace(/^\uFEFF/, "").split("\n")) {
    const at = line.indexOf(" : ");
    if (at > 0) known.add(plain(line.slice(0, at).trim()));
  }
  const listed = (term: string, words: {has(word: string): boolean}) => words.has(term) || otherSpellings(term).some((form) => words.has(form));
  const own = Object.fromEntries(list("vietnameseWords.txt").map((line) => {
    const at = line.indexOf(" : ");
    if (at < 0) throw new Error(`vietnameseWords.txt: ${line}`);
    return [line.slice(0, at).trim().normalize("NFC"), line.slice(at + 3).trim()];
  }));
  const phrases = list("vietnamesePhrases.txt").flatMap((line) => line.split(",")).map((term) => plain(term.trim())).filter(Boolean);

  const glosses = new Map<string, string[]>();
  for await (const line of readline.createInterface({input: fs.createReadStream(wiktionary)})) {
    const entry = JSON.parse(line);
    const word: string = entry.word.normalize("NFC");
    const name = entry.pos === "name";
    if (SKIPPED.has(entry.pos) || !WORD.test(word) || (word !== word.toLowerCase()) !== name || listed(plain(word), known)) continue;
    const senses = (entry.senses ?? []).filter((sense: any) => !sense.tags?.some((tag: string) => /^(obsolete|archaic|historical)$/.test(tag)));
    const given: string[] = senses.flatMap((sense: any) => (sense.glosses ?? []).slice(-1)).filter((gloss: string) => !name || PLACE.test(gloss) && !NO_PLACE.test(gloss));
    if (given.length) glosses.set(word, [...glosses.get(word) ?? [], ...given]);
  }

  const lines: string[][] = [];
  for (const file of texts) {
    const bytes = fs.readFileSync(file);
    const all = (file.endsWith(".gz") ? zlib.gunzipSync(bytes) : bytes).toString("utf8").split("\n");
    const step = Math.max(1, Math.floor(all.length / LINES));
    for (let at = 0; at < all.length; at += step) {
      for (const part of plain(all[at]).split(/[^\p{L}\p{M}\p{N}\s'-]+/u)) {
        const syllables = part.trim().split(/\s+/).filter(Boolean);
        if (syllables.length && syllables.length < 40) lines.push(syllables);
      }
    }
  }
  const spans = new Map<string, number>();
  const written = new Set([...glosses.keys()].map(plain));
  for (const syllables of lines) for (let from = 0; from < syllables.length; from++) for (let to = from + 1; to <= Math.min(syllables.length, from + 6); to++) {
    const term = syllables.slice(from, to).join(" ");
    if (written.has(term)) spans.set(term, (spans.get(term) ?? 0) + 1);
  }
  const words: Record<string, string> = {};
  for (const word of [...glosses.keys()].sort()) {
    const seen = spans.get(plain(word)) ?? 0;
    // A syllable of its own is often only part of a word that is listed whole, so it needs to be seen more.
    if (word in own || NAMES.has(word) || seen < (word.includes(" ") ? word === plain(word) ? 2 : 1 : 6)) continue;
    const meaning = meaningOf(glosses.get(word)!);
    if (meaning) words[word] = meaning;
  }

  const lexicon = new Set([...known, ...Object.keys(words).map(plain), ...Object.keys(own).map(plain)]);
  for (const phrase of phrases) lexicon.delete(phrase);
  const longest = 8;
  let counts = new Map<string, number>();
  for (let round = 0; round < 4; round++) {
    // Our own words are everyday ones that old films hardly say: trà sữa, tin nhắn.
    const next = new Map<string, number>(Object.keys(own).map((word) => [plain(word), 64]));
    const price = (term: string) => 24 - (counts.size ? Math.log2((counts.get(term) ?? 0) + 0.125) : 0);
    for (const syllables of lines) {
      let from = 0;
      for (const to of cheapestCut(syllables.length, longest, (start, end) => {
        const term = syllables.slice(start, end).join(" ");
        return lexicon.has(term) ? price(term) : end - start > 1 ? undefined : 30;
      })) {
        const term = syllables.slice(from, to).join(" ");
        next.set(term, (next.get(term) ?? 0) + 1);
        from = to;
      }
    }
    counts = next;
  }
  const levels: string[][] = [];
  for (const [term, seen] of counts) if (seen > 1 && lexicon.has(term)) (levels[Math.round(Math.log2(seen))] ??= []).push(term);
  const output = path.join(root, "main/dictionary/spoken/vi.json");
  fs.writeFileSync(output, `${JSON.stringify({words, own, phrases, levels: Array.from(levels, (level) => (level ?? []).sort().join("|"))}, null, 1)}\n`);
  console.log(`${Object.keys(words).length} words, ${Object.keys(own).length} of our own, ${phrases.length} phrases, ${levels.flat().length} levels, ${fs.statSync(output).size} bytes`);
};

main().catch((error) => { console.error(error); process.exitCode = 1; });
