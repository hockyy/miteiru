import fs from "node:fs";
import path from "node:path";
import {isStudyNote, studyNoteView, type NoteLanguage} from "../../main/dictionary/studyPacks";
import {noteExampleFocus} from "../../renderer/utils/noteExamples";
import {partHeadword, partNames} from "../../renderer/utils/radicals/partNames";
import {convertOpencc} from "../../main/headless/opencc";
import revisions from "../../main/dictionary/studyRevisions.json";
import {scan, tableHeader} from "../../main/helpers/dataTable";
import {MIN_STUDY_NOTES, noteEntries, STUDY_PACK_LIMIT} from "../data/buildStudyPacks";

type Entry = [string, Buffer];
type Token = {origin: string; basicForm?: string};
type Lookup = (term: string) => Promise<unknown>;
type Tokenize = (sentence: string) => Promise<Token[]>;
type ExampleReview = {term: string; sentence: string; reason: "substring" | "other form"; tokens: string[]};

/** Read the shipped blocks and compare every value with the author's source.
 * The caller supplies the same exact lookup and native tokenizer as the player. */
export async function checkNoteEntries(
  rows: Entry[], expected: Map<string, Buffer>,
  lookup: Lookup, tokenize: Tokenize,
  review?: (example: ExampleReview) => void, traditional = false
) {
  const seen = new Set<string>();
  const exampleOwners = new Map<string, string>();
  const failures: string[] = [];
  let examples = 0, links = 0, linkedNotes = 0, matched = 0, phrases = 0, substring = 0;
  const unmarked: string[] = [], shared: string[] = [];
  const lessonKeys = new Set(expected.keys());
  if (traditional) {
    for (const bytes of expected.values()) {
      const form = JSON.parse(bytes.toString("utf8")).traditional;
      if (form) lessonKeys.add(form.term);
    }
  }
  for (const [key, bytes] of rows) {
    if (seen.has(key) || !expected.get(key)?.equals(bytes)) {
      throw new Error(`Study pack differs from source for ${key}`);
    }
    seen.add(key);
    const raw: unknown = JSON.parse(bytes.toString("utf8"));
    if (!isStudyNote(raw)) throw new Error(`Malformed study note for ${key}`);
    const term = traditional && raw.traditional ? raw.traditional.term : key;
    const note = studyNoteView(raw, traditional);
    if (!await lookup(term)) failures.push(`Missing headword ${term}`);
    for (const target of note.relatedTerms) {
      links++;
      if (!await lookup(target)) failures.push(`Missing link ${term} → ${target}`);
      if (lessonKeys.has(target)) linkedNotes++;
    }
    const before = matched + phrases;
    for (const {sentence} of note.examples) {
      const owner = exampleOwners.get(sentence);
      if (owner) shared.push(owner + " / " + term);
      else exampleOwners.set(sentence, term);
      const tokens = await tokenize(sentence);
      if (tokens.map(t => t.origin).join("") !== sentence) {
        failures.push(`Example text changed for ${term} in ${sentence}`);
      }
      // Inflected, separable and multi-token expressions can still teach a
      // term without a standalone token. Report this metric separately.
      if (tokens.some(t => t.origin === term || t.basicForm === term)) matched++;
      else if (noteExampleFocus(term, tokens, note.relatedTerms).size) phrases++;
      else {
        const partial = sentence.includes(term);
        if (partial) substring++;
        review?.({term, sentence, reason: partial ? "substring" : "other form", tokens: tokens.map(t => t.origin)});
      }
      examples++;
    }
    if (before === matched + phrases) unmarked.push(term);
  }
  if (seen.size !== expected.size) throw new Error(`Expected ${expected.size} notes, found ${seen.size}`);
  if (failures.length) throw new Error(`${failures.length} study note errors\n${failures.slice(0, 30).join("\n")}`);
  return {notes: seen.size, examples, matched, phrases, substring, unmarkedNotes: unmarked.length,
    sharedExamples: shared.length, links, linkedNotes, unmarked, shared};
}

/** Follow the same links as the character explorer. The app tries the exact
 * key first, then converts Traditional Mandarin to its Simplified note key. */
export async function checkPartHeadwords(lang: NoteLanguage, notes: ReadonlySet<string>, lookup: Lookup) {
  const traditional = lang === "zh" ? partNames.map(name => partHeadword(name, "zhHant")) : [];
  const simplified = traditional.length ? convertOpencc("t2s", traditional) : [];
  for (const [i, name] of partNames.entries()) {
    const target = partHeadword(name, lang);
    if (!notes.has(target) || !await lookup(target)) throw new Error("Missing character component note or definition for " + target);
    if (lang === "zh" && traditional[i] !== target) {
      const alias = traditional[i];
      if (notes.has(alias) || simplified[i] !== target || !await lookup(alias)) {
        throw new Error("Broken Traditional component link " + alias + " → " + target);
      }
    }
  }
}

export async function checkNotePack(
  folder: string, lang: NoteLanguage, lookup: Lookup, tokenize: Tokenize, reviewFolder?: string
) {
  const file = path.join(folder, `Miteiru-language-notes-${lang}.mtrpack`);
  const source = path.resolve(__dirname, "../../main/dictionary/notes", lang + ".jsonl");
  const expected = new Map(noteEntries(fs.readFileSync(source, "utf8"), lang));
  const header = await tableHeader(file);
  if (header.dataset !== `language-pack/notes-${lang}` || header.codec !== "text" ||
      header.version !== "v1-r" + revisions[`notes-${lang}`] || header.entries !== expected.size ||
      expected.size < MIN_STUDY_NOTES || fs.statSync(file).size > STUDY_PACK_LIMIT) {
    throw new Error(`Check the study pack version, size and entry count in ${file}`);
  }
  await checkPartHeadwords(lang, new Set(expected.keys()), lookup);
  const rows = await scan(file);
  for (const script of lang === "zh" ? ["zh", "zh-Hant"] : [lang]) {
    const review: ExampleReview[] = [];
    const {unmarked, shared, ...report} = await checkNoteEntries(rows, expected, lookup, tokenize,
      reviewFolder ? row => review.push(row) : undefined, script === "zh-Hant");
    if (reviewFolder) {
      fs.mkdirSync(reviewFolder, {recursive: true});
      fs.writeFileSync(path.join(reviewFolder, script + ".review.jsonl"), review.map(row => JSON.stringify(row) + "\n").join(""));
    }
    console.log(script, "study notes", JSON.stringify(report));
    if (shared.length) console.warn(script, "examples used by multiple notes", shared.slice(0, 30).join(", "));
    // Alternative examples can legitimately use a different surface form. Flag
    // the note only when a learner cannot see the target in any of its examples.
    if (unmarked.length) throw new Error(script + " notes without a highlighted example: " + unmarked.slice(0, 30).join(", "));
  }
}
