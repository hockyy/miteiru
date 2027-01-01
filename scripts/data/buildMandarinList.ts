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
 *   grammar words: 批 / 作业, 长江 / 大桥, 看 / 了 / 看, and of the rare nouns and idioms 被 / 车 / 撞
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
 * Writes zh-cuts.bin and zh-added.txt.gz into native/rust/crates/miteiru-tokenizer/data. Rebuild the addon
 * afterwards. --review prints both instead.
 */
import fs from "node:fs";
import path from "node:path";
import {defaultAddonPath, loadAddon} from "../../main/headless/nativeAddon";
import {convertOpencc} from "../../main/headless/opencc";
import {normalizeChineseEntry} from "../../main/language/chineseEntries";
import {openLanguage, root} from "../eval/engines";
import {spokenSource} from "./spokenSource";
import {printRevision, readList, reviewedWords, shortenedList, wordParts, writeRevision} from "./wordListRevision";

const data = path.join(root, "renderer/public/language-assets/mandarin/chinese");
const han = /^[\p{Script=Han}〇]+$/u;
const numeral = /^[第零〇一二两兩三四五六七八九十百千万萬亿億几幾半多数數]+$/u;
const grammar = /[了着著过過的地得不一在是有个個上下里裡裏来來去这這那我你他她它们們就都也很太最更把被给給跟和与與没沒]/u;
/** What the list's rare nouns and set phrases hold when they were cut out of a sentence: 跟我来, 唱着歌, 一切都是. */
const clause = /[了着著的這这那我你您他她它们們被把給给跟都很太最某就又]/u;
const timeWord = /[年月日周週天夜晨晚朝春夏秋冬季時时代世旬節节午]/u;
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

async function main() {
  await openLanguage("zh-Hans");
  const known = headwords();
  const {wanted, unwanted} = reviewedWords("mandarinWords.txt");
  const rows = readList(path.join(data, "zh.jieba.txt"));
  const simplified = convertOpencc("t2s", rows.map(({word}) => word));
  const gone = rows.map(({word, tag, count}, index) => {
    const length = Array.from(word).length;
    if (unwanted.has(word) || unwanted.has(simplified[index])) return true;
    if (length < 2 || !han.test(word) || known.has(word) || known.has(simplified[index])) return false;
    if (/^nr/.test(tag) || numeral.test(word)) return false;
    // 十多年 is 十多 / 年 for main/helpers/chineseBoundaries.ts. Without it the lattice makes 十 / 多年.
    if (/^m/.test(tag) && /^[数數几幾零〇一二两兩三四五六七八九十百千万萬亿億]+多/u.test(word)) return false;
    // 前去 and 六期 are tagged as times, and 五年 is a number and its unit.
    if (length === 2) return /^t/.test(tag) ? !/^初/.test(word) && !timeWord.test(word) || numeral.test(word[0]) : !/^n[stz]/.test(tag);
    if (count <= 5 && clause.test(word)) return true;
    return !!wordParts(simplified[index], known) || !/^[nt]/.test(tag) && !/^i/.test(tag) && grammar.test(word) || /^[mq]/.test(tag);
  });

  const {kept, cut, enough} = await shortenedList(loadAddon(defaultAddonPath(root)), rows, gone, "zh-kept.txt");

  // 发 is 發 and 髮: only the character OpenCC writes for it has its count.
  const singles = [...new Set(entries.flatMap(({simplifiedForms}) => simplifiedForms.filter((form) => Array.from(form).length === 1)))];
  const usual = new Map(singles.map((char) => [char, new Set<string>()]));
  for (const mode of ["s2t", "s2tw", "s2hk"] as const) convertOpencc(mode, singles).forEach((form, index) => usual.get(singles[index])!.add(form));

  const added = new Map<string, {count: number; tag: string}>();
  const add = (word: string, count: number, tag: string, whole = true) => {
    if (Array.from(word).length < 2 || !han.test(word)) return;
    const pieces = cut(word);
    if (pieces.length === 1 || !whole && pieces.every((piece) => Array.from(piece).length > 1)) return;
    // A compound that ends in a noun is one: 右撇子, 黑历史.
    const last = pieces.at(-1)!;
    const noun = Array.from(last).length > 1 && kept.get(last)?.tag === "n" ? "n" : "";
    added.set(word, {count: Math.max(count, enough(pieces)), tag: kept.get(word)?.tag || tag || noun});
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
        && (length === 1 ? usual.get(plain)!.has(traditional) : cut(plain).length === 1)) {
        added.set(traditional, {count: listed.count, tag: kept.get(traditional)?.tag || listed.tag});
      }
    }
  }
  for (const [char, count] of wanted) if (Array.from(char).length === 1) added.set(char, {count, tag: kept.get(char)?.tag || kept.get(convertOpencc("t2s", [char])[0])?.tag || ""});
  const unknown = [...wanted.keys()].filter((word) => !known.has(word));
  if (unknown.length) throw new Error(`No dictionary has these words of mandarinWords.txt: ${unknown.join(" ")}`);

  console.error(`${gone.filter(Boolean).length} of ${rows.length} entries go, ${added.size} words are added`);
  if (process.argv.includes("--review")) printRevision(rows, gone, added, known);
  else writeRevision("zh", rows, gone, added);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
