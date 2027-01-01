/**
 * Builds main/dictionary/spoken/yueWords.json: everyday words CantoDict has no entry for, such as 物種, 函數 and 新冠肺炎,
 * with the meaning CC-CEDICT gives them (CC BY-SA 4.0, credited in README.md) and the reading of
 * Miteiru's own engine.
 *
 *   bun scripts/data/buildCantoneseMeanings.ts FREQUENCIES TEXT…
 *
 * A word goes in when the Cantonese tokenizer keeps it whole, and the texts have it or it is a common Chinese word. A
 * single character has to be both.
 * FREQUENCIES are lines of a simplified word, a tab and its wordfreq centibels (100 · −log10 of its share). Each TEXT
 * holds Cantonese sentences, the last tab-separated field of a line. The shipped file was made with wordfreq 3.1.1
 * and the Cantonese sentences of Tatoeba and CTCPC (CC0). Needs the addon and the staged dictionaries.
 */
import fs from "node:fs";
import path from "node:path";
import {exactChineseEntries} from "../../main/handler/languages/learningGlosses";
import {normalizeChineseEntry} from "../../main/language/chineseEntries";
import {createLanguageDeps} from "../../main/mcp/languageDeps";
import {cantoneseWords} from "../../main/dictionary/studyPacks";
import {openLanguage, root} from "../eval/engines";

const COMMON = 600;
const WORD = /^\p{Script=Han}{1,8}$/u;
/** Characters that mostly spell a name, where "Buddhist nun" for the 尼 of 占尼 would mislead, or stand for another word. */
const SOUNDS = /^[姆尼瑪迪帕萊曼撒莎努瑟坎摩佐什茨扎喬韋朗珀奎滕紐迦奈茵芙珊訶霆斐廷勳岡蔻涅喀劼妮士津莫桑柏燕典楚昌碩禄奧弗諾菲蘭娜蒂蒙洛馬格爾斯克德倫漢于儿几么伽剌咔喔漸玲恁訓姚坤彬炳熙琛瑤璐彥奕旭妍婭嫻娥棠楠昭淑淳睦圭豫釐厥丶]$/u;
/** Senses of a single character that name a place or a family. */
const PLACE = /\b(?:River|river|Mt|Province|province|Dynasty|ethnic group|short name|place name|ancient|family name|used in names|phonetic|phonetically|Laos|Chiang|Myanmar|radical)\b/;

/** Mandarin of Taiwan or the mainland that nobody says or writes in Cantonese. */
const ELSEWHERE = /\((?:Tw|PRC|Beijing dialect|dialect|old|archaic|literary)\)|\b(?:variant|kokuji)\b|^(?:used in|surname) |\(mus\. instr\.\)/;

/** Means something else in Cantonese: 正正 is "exactly", not "neat". */
const DIFFERENT = new Set(["正正", "老老", "點著", "頭路", "小龍", "水雞"]);

const main = async () => {
  const [frequencies, ...texts] = process.argv.slice(2);
  if (!frequencies || !texts.length) throw new Error("usage: bun scripts/data/buildCantoneseMeanings.ts FREQUENCIES TEXT…");
  const engine = await openLanguage("yue");
  // The words of the last build would count as known.
  cantoneseWords.clear();
  const db = await createLanguageDeps({appDataDirectory: path.join(root, "dist"), learnerLanguage: async () => "yue"}).chineseDictionary("yue");
  const common = new Set(fs.readFileSync(frequencies, "utf8").split(/\r?\n/).map((line) => line.split("\t")).filter(([, value]) => Number(value) <= COMMON).map(([word]) => word));

  const candidates = new Map<string, {meaning: string; common: boolean}>();
  const entries = (JSON.parse(fs.readFileSync(path.join(root, "renderer/public/language-assets/mandarin/chinese/chinese.json"), "utf8")).words as unknown[]).flatMap((word) => normalizeChineseEntry(word) ?? []);
  for (const entry of entries) {
    const single = entry.traditional.length === 1;
    const senses = entry.senses.filter((sense) => !ELSEWHERE.test(sense) && !(single && PLACE.test(sense)));
    // 阿倫 is somebody's Alan and not a town in Germany, and 小野 is how people type 小嘢.
    if (entry.surname || !senses.length || entry.properNoun && /^[阿小老]/u.test(entry.traditional)) continue;
    for (const form of entry.traditionalForms) {
      if (!WORD.test(form) || SOUNDS.test(form) || DIFFERENT.has(form) || candidates.has(form) || (await exactChineseEntries(db!, form, "yue")).length) continue;
      candidates.set(form, {meaning: senses.slice(0, 3).join("; ").replace(/\s*\(CL:[^)]*\)/g, "").replace(/\|[^\s)\]]+/g, ""), common: entry.simplifiedForms.some((simplified) => common.has(simplified))});
    }
  }

  const said = new Map<string, number>();
  const lines = texts.flatMap((file) => fs.readFileSync(file, "utf8").split(/\r?\n/).map((line) => line.slice(line.lastIndexOf("\t") + 1)).filter(Boolean));
  for (let at = 0; at < lines.length; at += 500) {
    for (const tokens of await Promise.all(lines.slice(at, at + 500).map((line) => engine.tokens(line)))) for (const {origin} of tokens) if (candidates.has(origin)) said.set(origin, (said.get(origin) ?? 0) + 1);
  }

  const words: Record<string, string> = {};
  for (const [word, {meaning, common: usual}] of [...candidates].sort(([a], [b]) => a < b ? -1 : 1)) {
    // A rare character is mostly a piece of a name.
    if (word.length === 1 ? !usual || (said.get(word) ?? 0) < 2 : !usual && !said.has(word)) continue;
    const tokens = await engine.tokens(word);
    if (tokens.length === 1 && tokens[0].jyutping) words[word] = `${tokens[0].jyutping.trim()}|${meaning}`;
  }
  const rows = Object.entries(words).map(([word, text]) => `  ${JSON.stringify(word)}: ${JSON.stringify(text)}`);
  fs.writeFileSync(path.join(root, "main/dictionary/spoken/yueWords.json"), `{\n${rows.join(",\n")}\n}\n`);
  console.log(`${candidates.size} words CantoDict lacks, ${said.size} of them in ${lines.length} sentences, ${rows.length} go in`);
};

main().catch((error) => { console.error(error); process.exitCode = 1; });
