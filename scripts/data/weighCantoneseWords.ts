/**
 * How often Cantonese really uses the words of the tokenizer's list:
 *
 *   bun scripts/data/weighCantoneseWords.ts FILE… > dist/weights.txt
 *
 * The pack's list counts few words well: 死火 1, 手信 7. Words that Miteiru adds weigh just enough to beat their own
 * pieces. So where two words want the same character the rarer one can win, and 車死火 became 車死/火. This reads
 * sentences (one a line, the last column of a table) and shares every line out over all the ways to cut it, weighed
 * by the counts so far, a few times over. It prints word, count in the list and estimated count, where the
 * estimate is higher. Words that lose a character to a rarer one go into cantoneseWords.txt as 手信=29. Giving
 * every word its estimate made about as many cuts worse as better.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import {usualCantonese} from "../../main/language/cantoneseSpelling";
import {root} from "../eval/engines";
import {readList, reviewedWords} from "./wordListRevision";

const ROUNDS = 5, LONGEST = 8;
/** Keeps the products of a long line in range. */
const LIFT = 50;

const {unwanted} = reviewedWords("cantoneseWords.txt");
const base = new Map(readList(path.join(root, "renderer/public/language-assets/cantonese/cantonese/yue.jieba.txt"))
  .filter(({word}) => word && !unwanted.has(word)).map(({word, count}) => [word, count]));
const list = new Map(base);
for (const line of zlib.gunzipSync(fs.readFileSync(path.join(root, "native/rust/crates/miteiru-tokenizer/data/yue-added.txt.gz"))).toString("utf8").split("\n")) {
  const [word, count] = line.split(" ");
  if (word && !list.has(word)) list.set(word, Number(count));
}

const lines = new Set(process.argv.slice(2).flatMap((file) => fs.readFileSync(file, "utf8").split(/\r?\n/)).map((line) => line.slice(line.lastIndexOf("\t") + 1).trim()).filter(Boolean));
const runs = [...lines].flatMap((line) => usualCantonese(line).match(/\p{Script=Han}+/gu) ?? []).map((run) => Array.from(run));
const sum = (counts: Map<string, number>) => [...counts.values()].reduce((total, count) => total + count, 0);

let weights = new Map(list);
for (let round = 0; round < ROUNDS; round++) {
  const total = sum(weights);
  const expected = new Map<string, number>();
  for (const run of runs) {
    const words = run.map((_, from) => {
      const found: Array<{to: number; word: string; odds: number}> = [];
      for (let to = from + 1, word = ""; to <= Math.min(run.length, from + LONGEST); to++) {
        word += run[to - 1];
        const weight = weights.get(word) ?? (to === from + 1 ? 0.5 : 0);
        if (weight) found.push({to, word, odds: weight / total * LIFT ** (to - from)});
      }
      return found;
    });
    const behind = new Float64Array(run.length + 1), before = new Float64Array(run.length + 1);
    behind[run.length] = before[0] = 1;
    for (let from = run.length - 1; from >= 0; from--) for (const {to, odds} of words[from]) behind[from] += odds * behind[to];
    for (let from = 0; from < run.length; from++) for (const {to, odds} of words[from]) before[to] += before[from] * odds;
    if (!(behind[0] > 0) || !Number.isFinite(behind[0])) continue;
    for (let from = 0; from < run.length; from++) for (const {to, word, odds} of words[from]) {
      const share = before[from] * odds * behind[to] / behind[0];
      if (share > 1e-4) expected.set(word, (expected.get(word) ?? 0) + share);
    }
  }
  const scale = sum(base) / sum(expected);
  weights = new Map([...list.keys()].map((word) => [word, 0.3 * (base.get(word) ?? 1) + scale * (expected.get(word) ?? 0)]));
}
for (const [word, count] of [...list].sort(([a], [b]) => weights.get(b)! - weights.get(a)!)) {
  const weight = Math.round(weights.get(word)!);
  if (weight > count && Array.from(word).length > 1) console.log(`${word}\t${count}\t${weight}`);
}
