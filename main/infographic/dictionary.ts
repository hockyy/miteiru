import type {Structures} from "../../renderer/utils/radicals/data";
import {charactersIn, isIdeograph, parseShape, shapeLeaves} from "../../renderer/utils/radicals/ids";
import {kangxiRadicals} from "../../renderer/utils/radicals/kangxi";
import {kanjiBeginning, readingBeginning} from "../dictionary/jmdictDb";
import type {DictionaryDb} from "../dictionary/levelDictionary";
import type {MiteiruJapaneseWord} from "../handler/languages/japaneseAnalysis";
import {toPinyinToneMarks} from "../handler/pinyinTones";
import {japaneseRuby} from "../language/japaneseRuby";
import {kanaOf, rankJapaneseEntries, rankSenses, senseFitsPos} from "../language/japaneseSenses";
import {japaneseBaseReading} from "../language/japaneseUsage";
import {jyutpingBatch} from "../language/jyutping";
import {alignTokens, type Piece} from "../language/tokenAlign";
import {japanesePos, type LanguageToolDeps} from "../mcp/languageTools";
import type {InfographicCharacter, InfographicContent, InfographicWord} from "./model";
import {validateInfographic} from "./validation";
import {infographicSchema} from "./validationSchema";

export {INFOGRAPHIC_DICTIONARY_CREDIT, INFOGRAPHIC_DICTIONARY_SOURCES} from "../../renderer/utils/infographicDictionary";

/** A worker can pass its existing LanguageToolDeps. No saved words, profile or language selectors. */
export type InfographicDictionaryDeps = Pick<LanguageToolDeps, "ensureLanguage" | "jmdict" | "kanjidic"> & {
  tokenizeJapanese?: (source: string) => Promise<MiteiruJapaneseWord[]>;
  structures?: () => Promise<Structures | undefined>;
  jyutping?: typeof jyutpingBatch;
};

const limits = infographicSchema.properties;
const wordLimits = limits.words.items.properties;
const characterLimits = limits.characters.items.properties;
const fits = (text: string, max: number) => text.length <= max * 2 && Array.from(text).length <= max;
const kana = /^[ぁ-ゖゝゞ][ぁ-ゖゝゞー]*$/u;
const gloss = (value: unknown): value is string => typeof value === "string" && !!value.trim()
  && fits(value, wordLimits.meaning.maxLength) && !/[\p{C}\p{Zl}\p{Zp}<>]|:\/\/|www\./iu.test(value);

// The normal subtitle analyzer applies private dictionary readings. An explicit empty overlay
// uses the same batched tokenizer without any learner-supplied readings or glosses.
async function tokenizeJapanese(source: string) {
  const {default: Japanese} = await import("../handler/japanese");
  const {parseJapaneseVerbs} = await import("../handler/languages/analyzer");
  const raw = await Japanese.tokenizeUsingKuromoji(source, []);
  // Negative ids are extra lattice candidates (including the NC spoken supplement).
  // Keep the boundary but omit that reading, even when an app word might also be in JMdict.
  const tokens = raw.map(token => token.word_id < 0 ? {...token, reading: undefined, pronunciation: undefined} : token);
  return parseJapaneseVerbs(Japanese.processKuromojinToSeparations(tokens), {learnerUnits: true});
}

// Only the Japanese layouts from the app's embedded common IDS asset. Relative paths here
// stay on the Tauri asset protocol. Never send study text or consult a remote origin.
let bundled: Promise<Structures | undefined> | undefined;
async function readStructures(): Promise<Structures | undefined> {
  if (typeof location === "undefined" || !(
    (location.protocol === "tauri:" && location.host === "localhost") ||
    (/^https?:$/.test(location.protocol) && location.host === "tauri.localhost")
  )) return;
  const response = await fetch("/study-data/miteiru-radicals/structures.json", {redirect: "error", mode: "same-origin"});
  if (!response.ok) return;
  const data = await response.json();
  if (data?.version === 1 && data.characters && data.overrides?.ja) return data;
}
const localStructures = () => bundled ??= readStructures().catch(() => undefined);

function components(data: Structures | undefined, glyph: string) {
  const ids = data?.overrides?.ja?.[glyph] ?? data?.characters?.[glyph]?.[0];
  const shape = typeof ids === "string" && parseShape(ids);
  if (!shape || !shape.layout) return;
  const parts = shapeLeaves(shape);
  // Do not truncate a decomposition, drop repeated parts or claim a part is the radical.
  if (parts.length >= 2 && parts.length <= characterLimits.components.maxItems && !parts.includes(glyph)) return parts;
}

type Kanji = {
  literal: string;
  radicals?: {type: string; value: number}[];
  readingMeaning?: {groups?: {
    readings?: {type: string; value: string}[];
    meanings?: {lang: string; value: string}[];
  }[]};
};

function kanjiFacts(raw: string, text: string): InfographicCharacter | undefined {
  const entry: Kanji = JSON.parse(raw);
  if (entry.literal !== text) return;
  const groups = entry.readingMeaning?.groups ?? [];
  const meanings = groups.flatMap(group => group.meanings ?? [])
    .filter(item => item.lang === "en" && gloss(item.value)).map(item => item.value);
  if (!meanings.length) return;
  let meaning = meanings[0];
  for (const next of [...new Set(meanings)].slice(1, 3)) {
    if (!fits(meaning + ", " + next, characterLimits.meaning.maxLength)) break;
    meaning += ", " + next;
  }
  const all = groups.flatMap(group => group.readings ?? []);
  const readings = (type: string, field: typeof characterLimits.kun) => {
    const pattern = new RegExp(field.items.pattern, "u");
    const values = all.filter(item => item.type === type && typeof item.value === "string").flatMap(item =>
      type === "pinyin" ? item.value.split(/\s+/).map(markMandarin) : [item.value]);
    return [...new Set(values.filter(value => fits(value, field.items.maxLength) && pattern.test(value)))].slice(0, field.maxItems);
  };
  const kun = readings("ja_kun", characterLimits.kun);
  const on = readings("ja_on", characterLimits.on);
  const mandarin = readings("pinyin", characterLimits.mandarin);
  const number = entry.radicals?.find(item => item.type === "classical")?.value;
  const radical = Number.isInteger(number) ? kangxiRadicals[number - 1]?.character : undefined;
  return {text, meaning, ...(kun.length && {kun}), ...(on.length && {on}),
    ...(mandarin.length && {mandarin}), ...(radical && {radical})};
}

// KANJIDIC2 writes 女 as nu:3 and sometimes packs multiple alternatives into one field.
// Keep the explicit number for a neutral tone. An absent tone is not evidence for tone 5.
function markMandarin(value: string) {
  const numbered = value.replace(/u:|v/g, "ü").replace("e^", "ê");
  if (!/^[a-züê]+[1-5]$/.test(numbered)) return "";
  return numbered.endsWith("5") || numbered.includes("ê") ? numbered : toPinyinToneMarks(numbered);
}

async function characterFacts(glyphs: string[], deps: InfographicDictionaryDeps) {
  if (!glyphs.length) return [];
  const db = deps.kanjidic();
  if (!db) return [];
  const raw = await db.getMany(glyphs.map(glyph => "raw/characters/" + glyph));
  const rows: InfographicCharacter[] = [];
  for (const [index, glyph] of glyphs.entries()) {
    if (!raw[index]) continue;
    try {
      const row = kanjiFacts(raw[index], glyph);
      if (row) rows.push(row);
    } catch { /* One damaged record must not discard the rest. */ }
  }
  if (!rows.length) return rows;
  const [structures, cantonese] = await Promise.all([
    (deps.structures ?? localStructures)().catch(() => undefined),
    (deps.jyutping ?? jyutpingBatch)(rows.map(row => row.text)).catch(() => [])
  ]);
  for (const [index, row] of rows.entries()) {
    const parts = components(structures, row.text);
    if (parts) row.components = parts;
    const pair = cantonese[index]?.[0];
    if (pair?.[0] === row.text && typeof pair[1] === "string" && /^[a-z]{1,8}[1-6]$/.test(pair[1])) row.jyutping = [pair[1]];
  }
  return rows;
}

// Read only the original JMdict index, without user entries, aliases or the separate spoken
// supplement. A surface inflection keeps its own furigana and borrows only the lemma's gloss.
async function wordFact(db: DictionaryDb, token: MiteiruJapaneseWord, sentenceEnd: boolean): Promise<InfographicWord | undefined> {
  const {origin: text, hiragana, pos, basicForm: base} = token;
  if (!base || base === "*" || !fits(text, wordLimits.text.maxLength) || !kana.test(hiragana)) return;
  const writtenKana = /^[ぁ-ゖァ-ヶゝゞヽヾー]+$/u.test(base);
  const reading = text === base ? hiragana : writtenKana ? kanaOf(base) : japaneseBaseReading(token, base);
  if (!reading) return;
  const entries = await (writtenKana ? readingBeginning : kanjiBeginning)(db, base + "-");
  const context = {pos, surface: base, sentenceEnd};
  const applies = (forms: string[], key: string) => forms.includes("*") || forms.includes(key);
  for (const entry of rankJapaneseEntries(entries, {base, reading, context})) {
    if (!/^\d+$/.test(entry.id) || (!writtenKana && !entry.kanji.some(form => form.text === base))) continue;
    const form = entry.kana.find(k => kanaOf(k.text) === reading &&
      (writtenKana ? k.text === base : applies(k.appliesToKanji, base)));
    if (!form) continue;
    const sense = rankSenses(entry, context).find(s => senseFitsPos(s, pos) !== false &&
      applies(s.appliesToKanji, base) && applies(s.appliesToKana, form.text));
    const meaning = sense?.gloss.find(item => item.lang === "eng" && gloss(item.text))?.text;
    if (!meaning) continue;
    const role = japanesePos(pos);
    return {text, meaning, ...(hiragana !== text && fits(hiragana, wordLimits.reading.maxLength) && {reading: hiragana}),
      ...(role !== "other" && {role})};
  }
}

type JapanesePiece = Piece<MiteiruJapaneseWord>;

function contextualReadings(pieces: JapanesePiece[], characters: InfographicCharacter[]) {
  const perCharacter = new Map<string, Set<string>>();
  const line: string[] = [];
  for (const piece of pieces) {
    if (piece.kind !== "word") {
      line.push(piece.s);
      continue;
    }
    const reading = piece.token?.hiragana ?? "";
    line.push(kana.test(reading) ? reading : "");
    // A run like 部屋/へや belongs to the word. Only a single kanji bounded by kana
    // (散/ち in 散らかっている) or by word boundaries has an unambiguous attribution.
    for (const part of japaneseRuby(piece.s, kana.test(reading) ? reading : "")) {
      for (const glyph of charactersIn(part.base)) {
        const values = perCharacter.get(glyph) ?? new Set<string>();
        values.add(part.base === glyph ? part.ruby : "");
        perCharacter.set(glyph, values);
      }
    }
  }
  for (const row of characters) {
    const values = perCharacter.get(row.text);
    if (values?.size !== 1) continue;
    const [reading] = values;
    if (reading && fits(reading, characterLimits.reading.maxLength)) row.reading = reading;
  }
  // Never present a partial reading as the reading of an entire sentence.
  if (line.length && !line.includes("")) return line.join("");
}

/** Add only facts the local data supports. Leave translation, grammar and memory cues to the author. */
export async function enrichInfographic(source: string, deps: InfographicDictionaryDeps): Promise<Partial<InfographicContent>> {
  if (typeof source !== "string" || !fits(source, limits.source.maxLength) ||
      validateInfographic({source}).some(issue => issue.path === "/source")) return {};
  const glyphs = charactersIn(source).slice(0, limits.characters.maxItems);
  try { await deps.ensureLanguage("ja"); } catch { return {}; }
  const single = isIdeograph(source.replace(/[\ufe00-\ufe0f\u{e0100}-\u{e01ef}]$/u, ""));
  const [characters, tokens] = await Promise.all([
    characterFacts(glyphs, deps).catch(() => []),
    single ? [] : (deps.tokenizeJapanese ?? tokenizeJapanese)(source).catch(() => [])
  ]);
  const facts: Partial<InfographicContent> = {};
  if (characters.length) facts.characters = characters;
  if (single) {
    if (characters.length) facts.meaning = characters[0].meaning;
    return facts;
  }
  if (!tokens.length) return facts;
  const pieces = alignTokens(source, tokens, token => token.origin);
  const reading = contextualReadings(pieces, characters);
  if (reading && reading !== source && fits(reading, limits.reading.maxLength)) facts.reading = reading;
  const db = deps.jmdict();
  if (!db) return facts;
  const words = pieces.filter(piece => piece.kind === "word");
  const rows = await Promise.all(words.slice(0, limits.words.maxItems).map((piece, index) =>
    piece.token && wordFact(db, piece.token, index === words.length - 1).catch(() => undefined)));
  const found = rows.filter((row): row is InfographicWord => !!row);
  if (found.length === 1 && found[0].text === source && words[0].token?.basicForm === source) {
    facts.meaning = found[0].meaning;
  } else if (found.length) facts.words = found;
  return facts;
}
