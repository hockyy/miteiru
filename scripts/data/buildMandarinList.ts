/**
 * bun scripts/data/buildMandarinList.ts [--review]
 *
 * Corrects jieba's word list (zh.jieba.txt in the Mandarin pack) for the tokenizer, without a new pack.
 *
 * It has 584,000 entries, and no dictionary explains almost half of them: 批作业, 铺满, 长江大桥. As a token
 * such a clump has no meaning to show, and its characters get the wrong reading. These go:
 *
 * - two characters that aren't a headword: 铺 / 满
 * - longer entries that fall into headwords with at most one single character left over, or that hold
 *   grammar words: 批 / 作业, 长江 / 大桥, 看 / 了 / 看
 *
 * People's names stay, and so do numbers, idioms and terms that don't fall into headwords. Headwords are
 * those of CC-CEDICT and the spoken pack, in either script and in variant forms such as 這裏 and 羣衆.
 *
 * The list is from 2012 and mostly simplified, so CC-CEDICT words it cuts apart are added:
 *
 * - traditional forms of its simplified words, with their count: 群眾, 祕書. 為 and 這 get the counts of 为
 *   and 这 too, which are a thousand times higher: without them 命名為 is 命 / 名為
 * - idioms, and words of three to eight characters that leave a single character over: 黑历史, 标签页.
 *   政府债券 stays 政府 / 债券, and 买东西 stays 买 / 东西
 * - the reviewed words in mandarinWords.txt: 微信, 淡定, 受不了, and 当地 or 超过, which the tokenizer's
 *   particle rules would cut. The same file names words that do more harm than good
 *
 * Writes into native/rust/crates/miteiru-tokenizer/data, and rebuild the addon afterwards:
 *   zh-cuts.bin       for each 1,024 lines of the list an FNV-1a hash of their bytes, then a bit per line
 *                     that goes. The tokenizer leaves lines alone whose hash differs (another list).
 *   zh-added.txt.gz   lines of word, count and tag
 * --review prints both instead.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import {defaultAddonPath, loadAddon} from "../../main/headless/nativeAddon";
import {convertOpencc} from "../../main/headless/opencc";
import {normalizeChineseEntry} from "../../main/language/chineseEntries";
import {openLanguage, root} from "../eval/engines";
import {spokenSource} from "./spokenSource";

const data = path.join(root, "renderer/public/language-assets/mandarin/chinese");
const output = path.join(root, "native/rust/crates/miteiru-tokenizer/data");
const BLOCK = 1024;
const han = /^[\p{Script=Han}〇]+$/u;
const numeral = /^[第零〇一二两兩三四五六七八九十百千万萬亿億几幾半多数數]+$/u;
const grammar = /[了着著过過的地得不一在是有个個上下里裡裏来來去这這那我你他她它们們就都也很太最更把被给給跟和与與没沒]/u;
/** Longer headwords that are a phrase rather than a word: 早知道, 站起来, 怎么办. */
const phrase = /[未已了着著过過的地得不一在是有个個这這那我你他她它谁誰们們就都也很太最更把被给給没沒起来來去知怎什么麼哪]/u;

const entries = (JSON.parse(fs.readFileSync(path.join(data, "chinese.json"), "utf8")).words as unknown[])
  .flatMap((word) => normalizeChineseEntry(word) ?? []);

/** Headwords in traditional and simplified form. */
function headwords() {
  const found = new Set<string>();
  for (const {traditionalForms, simplifiedForms} of entries) for (const form of [...traditionalForms, ...simplifiedForms]) found.add(form);
  const {entries: words, phrases = [], variants = {}, splits = [], boundaries = []} = spokenSource.zh!;
  for (const row of [...words, ...phrases]) for (const form of [row.surface, row.traditional]) if (form) found.add(form);
  Object.keys(variants).forEach((form) => found.add(form));
  // A reviewed split still starts from the whole entry.
  for (const parts of splits) found.add(parts.join(""));
  for (const parts of boundaries) parts.forEach((part) => found.add(part));
  return found;
}

/** The fewest headwords a word falls into, with at most one single character among them. */
function parts(word: string, known: ReadonlySet<string>): string[] | undefined {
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

const fnv1a = (bytes: Uint8Array) => {
  let hash = 0x811c9dc5;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193);
  return hash >>> 0;
};

/** mandarinWords.txt: words to add, with a count where one is given (微信=6300), and words to cut (-个旧). */
function reviewed() {
  const written = fs.readFileSync(path.join(__dirname, "mandarinWords.txt"), "utf8").split(/\r?\n/)
    .filter((line) => !line.startsWith("#")).flatMap((line) => line.split(/\s+/).filter(Boolean));
  return {
    wanted: new Map(written.filter((word) => !word.startsWith("-")).map((word) => [word.split("=")[0], Number(word.split("=")[1] ?? 0)] as const)),
    unwanted: new Set(written.filter((word) => word.startsWith("-")).map((word) => word.slice(1)))
  };
}

async function main() {
  await openLanguage("zh-Hans");
  const known = headwords();
  const {wanted, unwanted} = reviewed();
  const text = fs.readFileSync(path.join(data, "zh.jieba.txt"), "utf8");
  const lines = text.split(/(?<=\n)/);
  const rows = lines.map((line) => {
    const [word, count, tag = ""] = line.trim().split(/\s+/);
    return {line, word, count: Number(count), tag};
  });
  const simplified = convertOpencc("t2s", rows.map(({word}) => word));
  const gone = rows.map(({word, tag}, index) => {
    const length = Array.from(word).length;
    if (unwanted.has(word) || unwanted.has(simplified[index])) return true;
    if (length < 2 || !han.test(word) || known.has(word) || known.has(simplified[index])) return false;
    if (/^nr/.test(tag) || numeral.test(word)) return false;
    // 十多年 is 十多 / 年 for main/helpers/chineseBoundaries.ts. Without it the lattice makes 十 / 多年.
    if (/^m/.test(tag) && /^[数數几幾零〇一二两兩三四五六七八九十百千万萬亿億]+多/u.test(word)) return false;
    if (length === 2) return !/^n[stz]|^t/.test(tag);
    return !!parts(simplified[index], known) || !/^[nt]/.test(tag) && !/^i/.test(tag) && grammar.test(word) || /^[mq]/.test(tag);
  });

  // What the shortened list makes of each headword, without the additions of the last build.
  const kept = new Map(rows.filter((_, index) => !gone[index]).map(({word, count, tag}) => [word, {count, tag}]));
  const total = [...kept.values()].reduce((sum, {count}) => sum + count, 0);
  const scratch = path.join(root, "dist", "zh-kept.txt");
  fs.writeFileSync(scratch, [...kept].map(([word, {count, tag}]) => `${word} ${count}${tag ? ` ${tag}` : ""}\n`).join(""));
  const addon = loadAddon(defaultAddonPath(root));
  await addon.jiebaLoad("kept", scratch, null);
  fs.rmSync(scratch);

  // 发 is 發 and 髮: only the character OpenCC writes for it has its count.
  const singles = [...new Set(entries.flatMap(({simplifiedForms}) => simplifiedForms.filter((form) => Array.from(form).length === 1)))];
  const usual = new Map(singles.map((char) => [char, new Set<string>()]));
  for (const mode of ["s2t", "s2tw", "s2hk"] as const) convertOpencc(mode, singles).forEach((form, index) => usual.get(singles[index])!.add(form));

  const added = new Map<string, {count: number; tag: string}>();
  const add = (word: string, count: number, tag: string, whole = true) => {
    if (Array.from(word).length < 2 || !han.test(word)) return;
    const pieces = addon.jiebaCut("kept", word, true);
    if (pieces.length === 1 || !whole && pieces.every((piece) => Array.from(piece).length > 1)) return;
    // At least enough to win against the pieces, as for the words of an installed dictionary.
    const odds = pieces.reduce((product, piece) => product * Math.max(1, kept.get(piece)?.count ?? 1) / total, 1);
    // A compound that ends in a noun is one: 右撇子, 黑历史.
    const last = pieces.at(-1)!;
    const noun = Array.from(last).length > 1 && kept.get(last)?.tag === "n" ? "n" : "";
    added.set(word, {count: Math.max(count, Math.ceil(1.5 * odds * total), 1), tag: kept.get(word)?.tag || tag || noun});
  };
  for (const entry of entries) {
    const senses = [...entry.senses, ...entry.references].join("; ");
    const tag = entry.properNoun || entry.surname ? "nz" : /\bidiom\b/.test(senses) ? "i" : /^(?:\([^)]*\) )?to /.test(senses) ? "v" : "";
    for (const [index, traditional] of entry.traditionalForms.entries()) {
      const plain = entry.simplifiedForms[index] ?? entry.simplifiedForms[0];
      const length = Array.from(plain).length;
      const listed = kept.get(plain);
      const idiom = length >= 4 && /\b(?:idiom|proverb|saying)\b/.test(senses);
      // 买东西 and 花时间 are verb and object. 炒鱿鱼 is more than that, and its entry says so.
      const object = tag === "v" && length === 3 && !/\b(?:fig|lit|slang|coll|euphemism)\b/.test(senses);
      const long = length >= 3 && length <= 8 && !phrase.test(plain) && !object && !entry.properNoun && !entry.surname;
      if (unwanted.has(plain)) continue;
      if (wanted.has(plain) || idiom || long) {
        for (const form of [plain, traditional]) add(form, wanted.get(plain) ?? 0, tag, wanted.has(plain) || idiom);
      } else if (listed && traditional !== plain && listed.count > (kept.get(traditional)?.count ?? 0)
        && (length === 1 ? usual.get(plain)!.has(traditional) : addon.jiebaCut("kept", plain, true).length === 1)) {
        added.set(traditional, {count: listed.count, tag: kept.get(traditional)?.tag || listed.tag});
      }
    }
  }
  for (const [char, count] of wanted) if (Array.from(char).length === 1) added.set(char, {count, tag: kept.get(char)?.tag || kept.get(convertOpencc("t2s", [char])[0])?.tag || ""});
  const unknown = [...wanted.keys()].filter((word) => !known.has(word));
  if (unknown.length) throw new Error(`No dictionary has these words of mandarinWords.txt: ${unknown.join(" ")}`);

  const dropped = rows.filter((_, index) => gone[index]);
  console.error(`${dropped.length} of ${rows.length} entries go, ${added.size} words are added`);
  if (process.argv.includes("--review")) {
    for (const {word, count, tag} of dropped.sort((a, b) => b.count - a.count)) console.log(`- ${word}\t${count}\t${tag}\t${parts(word, known)?.join("/") ?? ""}`);
    for (const [word, {count, tag}] of added) console.log(`+ ${word}\t${count}\t${tag}`);
    return;
  }
  const blocks = Math.ceil(lines.length / BLOCK);
  const cuts = Buffer.alloc(blocks * (4 + BLOCK / 8));
  for (let block = 0; block < blocks; block++) {
    const at = block * (4 + BLOCK / 8);
    cuts.writeUInt32LE(fnv1a(Buffer.from(lines.slice(block * BLOCK, (block + 1) * BLOCK).join(""))), at);
    for (let line = 0; line < BLOCK; line++) if (gone[block * BLOCK + line]) cuts[at + 4 + (line >> 3)] |= 1 << (line & 7);
  }
  fs.writeFileSync(path.join(output, "zh-cuts.bin"), cuts);
  const body = [...added].sort(([a], [b]) => a < b ? -1 : 1).map(([word, {count, tag}]) => `${word} ${count}${tag ? ` ${tag}` : ""}\n`).join("");
  fs.writeFileSync(path.join(output, "zh-added.txt.gz"), zlib.gzipSync(body, {level: 9}));
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
