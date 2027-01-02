/**
 * bun scripts/data/buildCantoneseList.ts [--review]
 *
 * Corrects the Cantonese word list (yue.jieba.txt in the Cantonese pack) for the tokenizer, without a new
 * pack. The list has 35,000 words, and CantoDict has 44,600 more that it cuts apart: 水果, 落班, 開學. Added are
 *
 * - words of two characters that Mandarin has too, so that 好食 (a phrase) stays apart and 水果 doesn't: the
 *   Mandarin list knows them, and no character in them works alone in most Cantonese sentences
 * - words of three to eight characters that leave a single character over: 缽仔糕, 藝術家. 金融中心 stays
 *   金融 / 中心
 * - each word in the other spelling Hong Kong has for it: 温習 and 溫習 (main/language/cantoneseVariants.ts)
 * - the reviewed words of cantoneseWords.txt, which also names entries of the list that are phrases: 就好, 講咩
 *
 * Words the spoken dictionary has are its business (main/helpers/spokenTokens.ts) and stay as they are.
 *
 * Writes yue-cuts.bin and yue-added.txt.gz into native/rust/crates/miteiru-tokenizer/data. Rebuild the addon
 * afterwards. --review prints both instead.
 */
import fs from "node:fs";
import path from "node:path";
import {defaultAddonPath, loadAddon} from "../../main/headless/nativeAddon";
import {otherForms} from "../../main/language/cantoneseVariants";
import {normalizeChineseEntry} from "../../main/language/chineseEntries";
import {openLanguage, root} from "../eval/engines";
import {spokenSource} from "./spokenSource";
import {printRevision, readList, reviewedWords, shortenedList, wordParts, writeRevision} from "./wordListRevision";

const packs = path.join(root, "renderer/public/language-assets");
const han = /^\p{Script=Han}+$/u;
/** Characters that are words of their own in Cantonese sentences. A pair with one of them needs a review. */
const alone = /[唔咗㗎喇嘅係啲個你我佢哋嗰呢咁噉咩呀吖囉啦喎喺不這那的一二三四五六七八九十兩幾每第半百千萬有冇也就都很人上下中來去到過得要會]/u;
const grammar = /[唔咗㗎喇嘅係啲你我佢哋嗰呢咁噉咩呀吖囉啦喎喺俾畀冇嚟啱仲個這那的了]/u;

/** What opens a phrase of its own with a listed word behind it. */
const opening = /^[有冇好都做去睇再只最多大小新舊高低想要會可落嘥企打講寫買賣一情自]$/u;

const entriesOf = (file: string) => (JSON.parse(fs.readFileSync(path.join(packs, file), "utf8")).words as unknown[])
  .flatMap((word) => normalizeChineseEntry(word) ?? []);

async function main() {
  await openLanguage("yue");
  const {wanted, unwanted} = reviewedWords("cantoneseWords.txt");
  const rows = readList(path.join(packs, "cantonese/cantonese/yue.jieba.txt"));
  // Longer entries no dictionary explains fall apart into words that have a meaning: 某/程度, 遊戲/規則. Places stay.
  const explained = new Set<string>([...spokenSource.yue.entries, ...spokenSource.yue.phrases].map(({surface}) => surface));
  for (const entry of [...entriesOf("cantonese/cantonese/cantodict.json"), ...entriesOf("mandarin/chinese/chinese.json")]) for (const form of entry.traditionalForms) for (const spelling of [form, ...otherForms(form)]) explained.add(spelling);
  const gone = rows.map(({word, tag}) => unwanted.has(word)
    || !wanted.has(word) && han.test(word) && Array.from(word).length > 2 && !explained.has(word) && !/^n[rst]/.test(tag) && !/[山灣圍島角涌埔坪洲環嶺坑邨]$/.test(word) && !!wordParts(word, explained));
  const {kept, cut, enough} = await shortenedList(loadAddon(defaultAddonPath(root)), rows, gone, "yue.jieba.kept.txt");

  const mandarin = new Map(readList(path.join(packs, "mandarin/chinese/zh.jieba.txt")).map(({word, count, tag}) => [word, {count, tag}]));
  const shared = new Set(entriesOf("mandarin/chinese/chinese.json").flatMap(({traditionalForms}) => traditionalForms));
  const spoken = new Set([...spokenSource.yue.entries, ...spokenSource.yue.phrases].map(({surface}) => surface));
  const known = new Set(spoken);
  const added = new Map<string, {count: number; tag: string}>();
  const add = (word: string) => {
    if (!han.test(word) || unwanted.has(word) || spoken.has(word)) return;
    const length = Array.from(word).length;
    if (length < 2 || length > 8) return;
    const pieces = cut(word);
    if (pieces.length === 1) return;
    const listed = mandarin.get(word);
    if (!wanted.has(word)) {
      if (length === 2 && (!listed || listed.count < 3 || !shared.has(word) || alone.test(word))) return;
      if (length === 3 && grammar.test(word) || /^(?:第|[上下今]個)/.test(word) || /[咗㗎喇嘅喺你我佢]/u.test(word)) return;
      if (length > 2 && pieces.every((piece) => Array.from(piece).length > 1)) return;
      // 有興趣 and 睇電視 are two words. 大使館 is in the other dictionary too.
      if (length === 3 && pieces.length === 2 && opening.test(pieces[0]) && !shared.has(word)) return;
    }
    added.set(word, {count: Math.max(wanted.get(word) ?? 0, enough(pieces)), tag: kept.get(word)?.tag || listed?.tag || ""});
  };
  for (const entry of entriesOf("cantonese/cantonese/cantodict.json")) for (const form of entry.traditionalForms) {
    known.add(form);
    add(form);
  }
  // The words that only have a meaning from CC-CEDICT: 及其, 新村.
  for (const word of Object.keys(JSON.parse(fs.readFileSync(path.join(root, "main/dictionary/spoken/yueWords.json"), "utf8")))) add(word);
  const unknown = [...wanted.keys()].filter((word) => !known.has(word) && !shared.has(word) && !(wanted.get(word) && kept.has(word)));
  if (unknown.length) throw new Error(`No dictionary has these words of cantoneseWords.txt: ${unknown.join(" ")}`);
  for (const [word, count] of wanted) {
    if (!added.has(word)) add(word);
    // A word the list has, with a better count.
    const entry = kept.get(word);
    if (entry && count > entry.count && !added.has(word)) added.set(word, {count, tag: entry.tag});
  }
  // 溫習 is as whole as 温習, and 户口 as 戶口.
  const listed = [...kept.keys(), ...added.keys()].filter((word) => han.test(word) && word.length > 1);
  for (const word of listed) for (const form of otherForms(word)) {
    if (kept.has(form) || added.has(form) || unwanted.has(form) || spoken.has(form)) continue;
    const pieces = cut(form);
    const entry = added.get(word) ?? kept.get(word);
    if (pieces.length > 1) added.set(form, {count: Math.max(enough(pieces), entry?.count ?? 0), tag: entry?.tag ?? ""});
  }

  console.error(`${gone.filter(Boolean).length} of ${rows.length} entries go, ${added.size} words are added`);
  if (process.argv.includes("--review")) printRevision(rows, gone, added, known);
  else writeRevision("yue", rows, gone, added);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
