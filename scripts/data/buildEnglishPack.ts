import {createHash} from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {writeTable} from "./writeTable";
import type {BuiltPack} from "./buildLanguagePacks";
import {addWebster, englishSource, wordNet, type Lexeme} from "./englishSources";
import {englishInflections} from "./englishInflections";
import {extraEnglishForms} from "./englishExtraForms";
import {englishDerivations} from "./englishDerivations";

const notesDir = path.resolve(__dirname, "../../main/dictionary/english-notes");
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const id = "notes-en";
const file = "Miteiru-language-notes-en.mtrpack";

export function addEnglishNotes(entries: Map<string, Lexeme>) {
  let count = 0;
  for (const filename of fs.readdirSync(notesDir).sort()) {
    if (!filename.endsWith(".txt") || filename === "NOTICE.txt") continue;
    const lines = fs.readFileSync(path.join(notesDir, filename), "utf8").trim().split(/\r?\n/);
    for (const line of lines) {
      const [key, definition, note, extra] = line.split("|");
      if (!/^[a-z]+(?:['-][a-z]+)*$/.test(key) || !definition?.trim() || !note?.trim() || extra !== undefined || entries.get(key)?.note) {
        throw new Error("Invalid or duplicate English note in " + filename + " for " + key);
      }
      const entry = entries.get(key) ?? {senses: []};
      entry.note = {definition, note};
      entries.set(key, entry);
      count++;
    }
  }
  return count;
}

function wordTypes(entries: Map<string, Lexeme>, additions: string) {
  const types = new Map<string, string[]>();
  for (const [key, entry] of entries) types.set(key, [...new Set(entry.senses.map(sense => sense[0]))]);
  for (const modal of ["can", "will", "may", "shall"]) {
    if (types.has(modal)) types.get(modal)!.push("verb");
  }
  for (const line of additions.trim().split(/\r?\n/)) {
    const [term, part] = line.split(",");
    if (!types.has(term)) throw new Error("Missing lemma for English inflections: " + term);
    if (!types.get(term)!.includes(part)) types.get(term)!.push(part);
  }
  return types;
}

export function englishEntries() {
  const {entries, relations} = wordNet();
  const wordNetCount = entries.size;
  addWebster(entries, englishSource("webster"));
  const websterCount = entries.size - wordNetCount;
  const notes = addEnglishNotes(entries);
  const additions = fs.readFileSync(path.join(notesDir, "forms.csv"), "utf8");
  const types = wordTypes(entries, additions);
  const primary = englishSource("inflections") + "\n" + additions;
  const extra = extraEnglishForms(englishSource("spellings"), primary);
  const inflections = englishInflections(primary + "\n" + extra, types, (lemma, tenses) => {
    entries.get(lemma)!.unchangedTenses = tenses;
  });
  // Historical spellings are useful lookups, but mixing them into modern
  // word families can give learners spurious forms such as run → runer.
  const modern = new Map([...types].filter(([key]) => entries.get(key)?.source !== "Webster"));
  const derived = englishDerivations(modern, relations);
  for (const [term, links] of inflections) {
    if (!entries.has(term)) entries.set(term, {senses: []});
    entries.get(term)!.related = links;
  }
  for (const [term, links] of derived) {
    const row = entries.get(term)!;
    row.related = (row.related ?? []).concat(links);
  }
  console.log("[english]", wordNetCount, "WordNet headwords +", websterCount, "historical headwords,", notes,
    "edited notes,", entries.size, "entries including forms");
  return entries;
}

// The standard file pack installer extracts one indexed table. A lookup reads
// only the compressed blocks for the selected word and its possible lemmas.
export function buildEnglishPack(output: string): BuiltPack {
  const entries = englishEntries();
  if (entries.size < 100_000) throw new Error("Incomplete English dictionary");
  return writeEnglishPack(entries, output);
}

export function writeEnglishPack(entries: ReadonlyMap<string, Lexeme>, output: string): BuiltPack {
  const notice = fs.readFileSync(path.join(notesDir, "NOTICE.txt"));
  const source = {
    name: "English definitions, usage notes and word families",
    url: "https://github.com/hockyy/miteiru/tree/main/main/dictionary/english-notes",
    license: notice.toString("utf8")
  };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "miteiru-english-"));
  try {
    const table = path.join(tmp, "dictionary.mtrpack");
    writeTable(table, {dataset: "english/definitions", version: "1", codec: "text", source},
      [...entries].map(([key, value]) => [key, Buffer.from(JSON.stringify(value))]),
      {blockBytes: 64 * 1024, level: 9});
    const data = fs.readFileSync(table);
    fs.mkdirSync(output, {recursive: true});
    const target = path.join(output, file);
    const {schema} = writeTable(target, {
      dataset: "language-pack/" + id, version: hash(data).slice(0, 12), codec: "file", source
    }, [["notes-en/dictionary.mtrpack", data], ["notes-en/NOTICE.txt", notice]], {level: 1});
    const bytes = fs.readFileSync(target);
    return {id, ...schema, title: "English dictionary and notes", file, bytes: bytes.length, sha256: hash(bytes),
      plugins: [], languages: [], terms: entries.size};
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
}

if (require.main === module) {
  console.log(buildEnglishPack(path.resolve(process.argv[2] || "dist/language-packs")));
}
