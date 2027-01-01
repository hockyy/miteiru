/** What the builders of the Chinese word list corrections share (native/rust/crates/miteiru-tokenizer/src/chinese/revision.rs). */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import type {MiteiruAddon} from "../../main/headless/nativeAddon";
import {root} from "../eval/engines";

const output = path.join(root, "native/rust/crates/miteiru-tokenizer/data");
const BLOCK = 1024;
const ROW = 4 + BLOCK / 8;

export interface ListedWord {line: string; word: string; count: number; tag: string}

/** The rows of a tokenizer word list, with their line ends. */
export const readList = (file: string): ListedWord[] => fs.readFileSync(file, "utf8").split(/(?<=\n)/).map((line) => {
  const [word = "", count, tag = ""] = line.trim().split(/\s+/);
  return {line, word, count: Number(count) || 0, tag};
});

/** A file of reviewed words: some to add, with a count where one is given (微信=6300), and some to cut (-个旧). */
export function reviewedWords(file: string) {
  const written = fs.readFileSync(path.join(__dirname, file), "utf8").split(/\r?\n/)
    .filter((line) => !line.startsWith("#")).flatMap((line) => line.split(/\s+/).filter(Boolean));
  return {
    wanted: new Map(written.filter((word) => !word.startsWith("-")).map((word) => [word.split("=")[0], Number(word.split("=")[1] ?? 0)] as const)),
    unwanted: new Set(written.filter((word) => word.startsWith("-")).map((word) => word.slice(1)))
  };
}

/** The fewest headwords a word falls into, with at most one single character among them. */
export function wordParts(word: string, known: ReadonlySet<string>): string[] | undefined {
  const chars = Array.from(word);
  let best: string[] | undefined;
  const walk = (from: number, taken: string[], singles: number) => {
    if (best && taken.length >= best.length) return;
    if (from === chars.length) {
      best = taken;
      return;
    }
    for (let to = chars.length; to > from; to--) {
      if (from === 0 && to === chars.length) continue;
      const piece = chars.slice(from, to).join("");
      if (to - from === 1 ? singles === 0 : known.has(piece)) walk(to, [...taken, piece], singles + Number(to - from === 1));
    }
  };
  walk(0, [], 0);
  return best;
}

/** The list without the rows that go, as the tokenizer cuts with it: how its words fall apart, and what they weigh. */
export async function shortenedList(addon: MiteiruAddon, rows: ListedWord[], gone: boolean[], name: string) {
  const kept = new Map(rows.filter(({word}, index) => word && !gone[index]).map(({word, count, tag}) => [word, {count, tag}]));
  const total = [...kept.values()].reduce((sum, {count}) => sum + count, 0);
  // The name decides the language, and another content than the pack's keeps the last build's corrections out.
  const scratch = path.join(root, "dist", name);
  fs.writeFileSync(scratch, [...kept].map(([word, {count, tag}]) => `${word} ${count}${tag ? ` ${tag}` : ""}\n`).join(""));
  await addon.jiebaLoad(name, scratch, null);
  fs.rmSync(scratch);
  const cut = (word: string) => addon.jiebaCut(name, word, true);
  return {
    kept, cut,
    /** The count that beats the word's own pieces by 1.5, as for the headwords of an installed dictionary. */
    enough: (pieces: string[]) => Math.max(1, Math.ceil(1.5 * total * pieces.reduce((odds, piece) => odds * Math.max(1, kept.get(piece)?.count ?? 1) / total, 1)))
  };
}

const fnv1a = (bytes: Uint8Array) => {
  let hash = 0x811c9dc5;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193);
  return hash >>> 0;
};

/**
 * {language}-cuts.bin: for each 1,024 lines of the list an FNV-1a hash of their bytes, then a bit per line that
 * goes. {language}-added.txt.gz: lines of word, count and tag.
 */
export function writeRevision(language: "zh" | "yue", rows: ListedWord[], gone: boolean[], added: ReadonlyMap<string, {count: number; tag: string}>) {
  const blocks = Math.ceil(rows.length / BLOCK);
  const cuts = Buffer.alloc(blocks * ROW);
  for (let block = 0; block < blocks; block++) {
    const at = block * ROW;
    cuts.writeUInt32LE(fnv1a(Buffer.from(rows.slice(block * BLOCK, (block + 1) * BLOCK).map(({line}) => line).join(""))), at);
    for (let line = 0; line < BLOCK; line++) if (gone[block * BLOCK + line]) cuts[at + 4 + (line >> 3)] |= 1 << (line & 7);
  }
  fs.writeFileSync(path.join(output, `${language}-cuts.bin`), cuts);
  const body = [...added].sort(([a], [b]) => a < b ? -1 : 1).map(([word, {count, tag}]) => `${word} ${count}${tag ? ` ${tag}` : ""}\n`).join("");
  fs.writeFileSync(path.join(output, `${language}-added.txt.gz`), zlib.gzipSync(body, {level: 9}));
}

/** What changes, the most common first, for --review. */
export function printRevision(rows: ListedWord[], gone: boolean[], added: ReadonlyMap<string, {count: number; tag: string}>, known: ReadonlySet<string>) {
  for (const {word, count, tag} of rows.filter((_, index) => gone[index]).sort((a, b) => b.count - a.count)) console.log(`- ${word}\t${count}\t${tag}\t${wordParts(word, known)?.join("/") ?? ""}`);
  for (const [word, {count, tag}] of added) console.log(`+ ${word}\t${count}\t${tag}`);
}
