/**
 * bun scripts/data/buildMandarinWords.ts [--list]
 *
 * Writes native/rust/crates/miteiru-pinyin/words.tsv.zst: how CC-CEDICT reads the words Miteiru's
 * Mandarin tokenizer keeps whole. The phrase list of pinyin-pro (dictionary.tsv.zst) is small. It lacks 局长 and
 * 心脏, and it finds its phrases anywhere in a line, so 店长叹气 got the cháng of 长叹.
 *
 * To keep the table small it holds just the words that can be read wrongly:
 * - read on its own, the word differs from its one reading in the dictionary
 * - a phrase of pinyin-pro can reach into it from the word beside it and read that part differently
 * - it ends in 一 or 不, whose tone would otherwise follow the next word (统一 is tǒngyī before 大 too)
 * - it contains a word of this table that is read differently there
 *
 * Words with several readings stay out. main/language/mandarinUsage.ts decides those by their context.
 * Needs the addon and the downloaded Mandarin data (bun scripts/miteiru-mcp.mjs --build).
 */
import fs from "node:fs";
import path from "node:path";
import {constants, zstdCompressSync, zstdDecompressSync} from "node:zlib";
import {defaultAddonPath, loadAddon} from "../../main/headless/nativeAddon";
import {convertOpencc} from "../../main/headless/opencc";
import {normalizeChineseEntry} from "../../main/language/chineseEntries";
import {convertPinyinBatch, pinyinReadingsBatch} from "../../main/language/pinyin";
import {comparablePinyin, pinyinToNumbers} from "../../main/language/readings";
import {openLanguage, root} from "../eval/engines";

const crate = path.join(root, "native/rust/crates/miteiru-pinyin");
const data = path.join(root, "renderer/public/language-assets/mandarin/chinese");

/** Words where the dictionary's one reading isn't the one to show. */
const left = new Set([
  // Another everyday word is written the same: 更深的理解, 几米远, 很美的, 一打就散, 一行字.
  "更深", "几米", "美的", "一打", "一行", "正着", "点着", "引着", "吸着",
  // The dictionary of 现代汉语词典 reads these as pinyin-pro does.
  "标识", "标识符", "空位", "绿荫", "一字不差",
  // Slips in the dictionary: jiàn shù, hǎi lù kōng, Shí gǔ and tuō zhuài. 梵高 is heard as Fàn Gāo.
  "件数", "海陆空", "石鼓", "石鼓区", "拖拽", "梵高",
  // Directions are light behind a verb and full on their own. The rules decide those in the sentence.
  ...[..."上下进出回过起开"].flatMap((first) => [first + "来", first + "去"])
]);
// In 看得见 and 过得去 the dictionary sometimes writes de2 for the light 得 of a possible result.
const possible = /^\p{Script=Han}得\p{Script=Han}{1,2}$/u;

const sandhi = (char: string) => char === "一" || char === "不";
const bare = (syllable: string) => syllable.replace(/[1-5]$/, "");

async function main() {
  await openLanguage("zh-Hans");
  const addon = loadAddon(defaultAddonPath(root));
  await addon.jiebaLoad("words", path.join(data, "zh.jieba.txt"), null);
  const readings = new Map<string, Set<string>>();
  const also = new Map<string, string>();
  const entries = (JSON.parse(fs.readFileSync(path.join(data, "chinese.json"), "utf8")).words as any[])
    .flatMap((raw) => { const entry = normalizeChineseEntry(raw); return entry ? [{raw, entry}] : []; });
  const whole = (form: string) => addon.jiebaCut("words", form, true).length === 1;
  // The reading engine looks words up in its own simplified copy of a line, which keeps the 著 of 隨著.
  const copies = convertOpencc("t2s", entries.map(({entry}) => entry.traditionalForms.join("，"))).map((line) => line.split("，"));
  for (const [index, {raw, entry}] of entries.entries()) {
    const forms = new Map<string, number>();
    // Words the tokenizer cuts get their reading piece by piece.
    entry.simplifiedForms.forEach((form, at) => { if (whole(form)) forms.set(form, at); });
    entry.traditionalForms.forEach((form, at) => { if (!forms.has(copies[index][at]) && whole(form)) forms.set(copies[index][at], at); });
    for (const [form, at] of forms) {
      if (!/^\p{Script=Han}{2,10}$/u.test(form)) continue;
      const own = readings.get(form) ?? new Set<string>();
      for (const reading of entry.pinyin) {
        // 有借有还，再借不难 lists both halves with one reading.
        const halves = reading.split(" , ");
        const half = halves.length === entry.simplifiedForms.length ? halves[at] : reading;
        const syllables = comparablePinyin(half.replace(/ [-·,] /g, " "));
        own.add(possible.test(form) ? syllables.replace(/^(\S+) de2 /, "$1 de5 ") : syllables);
      }
      readings.set(form, own);
      const other = /also pr\. \[([^\]]+)\]/.exec(entry.senses.join(" ") + entry.references.join(" ") + (raw.meaning ?? []).join(" "));
      if (other) also.set(form, comparablePinyin(other[1].replace(/([1-5])(?=[a-z])/gi, "$1 ")));
    }
  }
  const words = [...readings].filter(([word, own]) => own.size === 1 && !left.has(word))
    .map(([word, own]) => ({word, chars: Array.from(word), listed: [...own][0].split(" ")}))
    .filter(({chars, listed}) => chars.length === listed.length && listed.every((syllable) => /^[a-zü]+[1-5]$/.test(syllable)));
  const alone = await pinyinReadingsBatch(words.map(({word}) => word));

  // Phrases of pinyin-pro by their beginnings and endings.
  const starts = new Map<string, string[][]>();
  const ends = new Map<string, string[][]>();
  const file = (index: Map<string, string[][]>, key: string, reading: string[]) => index.set(key, [...index.get(key) ?? [], reading]);
  for (const line of zstdDecompressSync(fs.readFileSync(path.join(crate, "dictionary.tsv.zst"))).toString("utf8").split("\n")) {
    const [size, phrase, marked] = line.split("\t");
    if (!phrase || size === "1") continue;
    const chars = Array.from(phrase);
    const syllables = comparablePinyin(pinyinToNumbers(marked)).split(" ");
    for (let length = 1; length < chars.length; length++) {
      file(starts, chars.slice(0, length).join(""), syllables.slice(0, length));
      file(ends, chars.slice(-length).join(""), syllables.slice(-length));
    }
  }
  const same = (chars: string[], a: string[], b: string[]) => a.every((syllable, i) => syllable === b[i] || sandhi(chars[i]) && bare(syllable) === bare(b[i]));
  const reached = (chars: string[], listed: string[]) => chars.some((_, i) => i > 0 && (
    (starts.get(chars.slice(-i).join("")) ?? []).some((other) => !same(chars.slice(-i), other, listed.slice(-i)))
    || (ends.get(chars.slice(0, i).join("")) ?? []).some((other) => !same(chars.slice(0, i), other, listed.slice(0, i)))));

  const table = new Map<string, string[]>();
  const rest: Array<[string, string[], string[]]> = [];
  let differ = 0, reach = 0;
  for (const [index, {word, chars, listed}] of words.entries()) {
    const own = alone[index].map(comparablePinyin);
    // Keep the tones 一 and 不 take inside the word, and a reading the dictionary gives as another good one.
    const reading = also.get(word) === own.join(" ") ? own
      : listed.map((syllable, i) => sandhi(chars[i]) && i < chars.length - 1 && bare(own[i]) === bare(syllable) ? own[i] : syllable);
    if (reading.join(" ") !== own.join(" ")) differ++;
    else if (reached(chars, reading) || sandhi(chars.at(-1)!)) reach++;
    else {
      rest.push([word, chars, reading]);
      continue;
    }
    table.set(word, reading);
  }
  let around = 0;
  for (const [word, chars, reading] of rest) {
    const inner = chars.some((_, from) => chars.some((__, to) => {
      const part = to > from && to - from < chars.length - 1 ? table.get(chars.slice(from, to + 1).join("")) : undefined;
      return part && !same(chars.slice(from, to + 1), part, reading.slice(from, to + 1));
    }));
    if (inner) {
      around++;
      table.set(word, reading);
    }
  }
  const rows = [...table].sort(([a], [b]) => a < b ? -1 : 1);
  const marked = await convertPinyinBatch(rows.map(([, reading]) => reading.join(" ").replace(/5/g, "0")), "numToSymbol");
  const text = rows.map(([word], i) => `${Array.from(word).length}\t${word}\t${marked[i].replace(/0/g, "")}\n`).join("");
  const packed = zstdCompressSync(Buffer.from(text), {params: {[constants.ZSTD_c_compressionLevel]: 19}});
  if (process.argv.includes("--list")) process.stdout.write(text);
  else {
    fs.writeFileSync(path.join(crate, "words.tsv.zst"), packed);
    console.log(`${rows.length} words: ${differ} read differently on their own, ${reach} within reach of another phrase, ${around} around one of those; ${text.length} characters, ${packed.length} bytes compressed`);
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
