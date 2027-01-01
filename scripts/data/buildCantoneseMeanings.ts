/**
 * Builds main/dictionary/spoken/yueWords.json: everyday words CantoDict has no entry for, such as 物種, 函數 and 新冠肺炎,
 * with the meaning CC-CEDICT gives them (CC BY-SA 4.0, credited in README.md) and the reading of
 * Miteiru's own engine.
 *
 *   bun scripts/data/buildCantoneseMeanings.ts FREQUENCIES TEXT…
 *
 * A word goes in when the Cantonese tokenizer keeps it whole, and the texts have it or it is a common Chinese word.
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

const COMMON = 560;
const WORD = /^\p{Script=Han}{2,8}$/u;
/** Mandarin of Taiwan or the mainland that nobody says or writes in Cantonese. */
const ELSEWHERE = /\((?:Tw|PRC|Beijing dialect|dialect|old|archaic|literary)\)|^(?:variant|old variant) of/;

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
    const senses = entry.senses.filter((sense) => !ELSEWHERE.test(sense));
    if (entry.properNoun || entry.surname || !senses.length) continue;
    for (const form of entry.traditionalForms) {
      if (!WORD.test(form) || DIFFERENT.has(form) || candidates.has(form) || (await exactChineseEntries(db!, form, "yue")).length) continue;
      candidates.set(form, {meaning: senses.slice(0, 3).join("; ").replace(/\s*\(CL:[^)]*\)/g, ""), common: entry.simplifiedForms.some((simplified) => common.has(simplified))});
    }
  }

  const said = new Set<string>();
  const lines = texts.flatMap((file) => fs.readFileSync(file, "utf8").split(/\r?\n/).map((line) => line.slice(line.lastIndexOf("\t") + 1)).filter(Boolean));
  for (let at = 0; at < lines.length; at += 500) {
    for (const tokens of await Promise.all(lines.slice(at, at + 500).map((line) => engine.tokens(line)))) for (const {origin} of tokens) if (candidates.has(origin)) said.add(origin);
  }

  const words: Record<string, string> = {};
  for (const [word, {meaning, common: usual}] of [...candidates].sort(([a], [b]) => a < b ? -1 : 1)) {
    if (!usual && !said.has(word)) continue;
    const tokens = await engine.tokens(word);
    if (tokens.length === 1 && tokens[0].jyutping) words[word] = `${tokens[0].jyutping.trim()}|${meaning}`;
  }
  const rows = Object.entries(words).map(([word, text]) => `  ${JSON.stringify(word)}: ${JSON.stringify(text)}`);
  fs.writeFileSync(path.join(root, "main/dictionary/spoken/yueWords.json"), `{\n${rows.join(",\n")}\n}\n`);
  console.log(`${candidates.size} words CantoDict lacks, ${said.size} of them in ${lines.length} sentences, ${rows.length} go in`);
};

main().catch((error) => { console.error(error); process.exitCode = 1; });
