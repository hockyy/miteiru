import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {isStudyNote, noteLanguages, validStudyTerm, type NoteLanguage} from "../../main/dictionary/studyPacks";
import revisions from "../../main/dictionary/studyRevisions.json";
import {spokenSource} from "./spokenSource";
import {writeTable} from "./writeTable";
import type {BuiltPack} from "./buildLanguagePacks";

export const STUDY_PACK_LIMIT = 10_000_000;
export const MIN_STUDY_NOTES = 6000;
const root = path.resolve(__dirname, "../..");
const noteRoot = path.join(root, "main", "dictionary", "notes");
const names = {ja: "Japanese", yue: "Cantonese", zh: "Mandarin"};
const sourceUrl = "https://github.com/hockyy/miteiru/blob/main/docs/STUDY_PACKS.md";

type StudyId = keyof typeof revisions;
type Entry = [string, Buffer];

export function noteEntries(source: string, lang: NoteLanguage): Entry[] {
  const seen = new Set<string>();
  const rows: Entry[] = [];
  for (const [i, line] of source.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    const location = `${lang}.jsonl:${i + 1}`;
    const {term, ...note} = JSON.parse(line);
    if (!validStudyTerm(term)) throw new Error(`${location} invalid term`);
    if (seen.has(term)) throw new Error(`${location} duplicate note for ${term}`);
    if (!isStudyNote(note) || (lang !== "zh" && (note.script || note.traditional)) || note.relatedTerms.includes(term) ||
        !note.examples.some(example => example.sentence.includes(term))) {
      throw new Error(`${location} invalid examples or fields for ${term}`);
    }
    const raw = Buffer.from(JSON.stringify(note));
    if (raw.length > 32 * 1024) throw new Error(`${location} study note exceeds 32 KiB`);
    seen.add(term);
    rows.push([term, raw]);
  }
  return rows;
}

/** Notes are directly indexed by term. The spoken supplement uses the normal file codec. */
function writeStudyPack(output: string, id: StudyId, title: string, entries: Entry[], terms: number): BuiltPack {
  const revision = revisions[id];
  if (!Number.isSafeInteger(revision) || revision <= 0 || revision > 0x7fffffff) throw new Error(`Invalid revision for ${id}`);
  const file = `Miteiru-language-${id}.mtrpack`;
  const target = path.join(output, file);
  const notes = id !== "spoken";
  const {schema} = writeTable(target, {
    dataset: "language-pack/" + id,
    version: `v1-r${revision}`,
    codec: notes ? "text" : "file",
    source: {
      name: `Miteiru • ${title}`,
      url: sourceUrl,
      license: notes ? "CC BY-SA 4.0. Original AI-assisted study notes. Credits and selection sources in STUDY_PACKS.md."
        : "CC BY-NC-SA 4.0. Miteiru contributors."
    }
  }, entries, {blockBytes: notes ? 32 * 1024 : 1024 * 1024});
  const bytes = fs.readFileSync(target);
  if (bytes.length > STUDY_PACK_LIMIT) {
    fs.unlinkSync(target);
    throw new Error(`${id} is over the ${STUDY_PACK_LIMIT} byte download limit`);
  }
  return {
    id, ...schema, title, file, bytes: bytes.length, sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
    revision, terms, plugins: [], languages: []
  };
}

export function buildStudyPacks(output: string, spokenOnly = false): BuiltPack[] {
  fs.mkdirSync(output, {recursive: true});
  const {ja, yue} = spokenSource;
  const count = ja.entries.length + ja.phrases.length + yue.entries.length + yue.phrases.length +
    (spokenSource.zh?.entries.length ?? 0) + (spokenSource.zh?.phrases?.length ?? 0);
  const built = [writeStudyPack(output, "spoken", "Spoken dictionary",
    [["spoken/data.json", Buffer.from(JSON.stringify(spokenSource))]], count)];
  if (!spokenOnly) {
    for (const lang of noteLanguages) {
      const rows = noteEntries(fs.readFileSync(path.join(noteRoot, lang + ".jsonl"), "utf8"), lang);
      if (rows.length < MIN_STUDY_NOTES) throw new Error(`${lang} has only ${rows.length} study notes`);
      built.push(writeStudyPack(output, `notes-${lang}`, names[lang] + " notes", rows, rows.length));
    }
  }
  return built;
}

if (require.main === module) {
  const output = path.resolve(process.argv.slice(2).find(arg => !arg.startsWith("--")) ?? path.join(root, "dist", "study-packs"));
  const packs = buildStudyPacks(output, process.argv.includes("--spoken-only"));
  fs.writeFileSync(path.join(output, "study-packs.json"), JSON.stringify({format: 1, packs}, null, 2) + "\n");
  for (const pack of packs) {
    console.log(`${pack.file} r${pack.revision}, ${pack.terms} terms, ${pack.bytes} bytes, SHA-256 ${pack.sha256}`);
  }
}
