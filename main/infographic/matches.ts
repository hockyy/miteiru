import {charBeginning} from "../dictionary/chineseDictionaryDb";
import {kanjiBeginning, readingBeginning} from "../dictionary/jmdictDb";
import {toPinyinToneMarks} from "../handler/pinyinTones";
import {normalizeChineseEntry} from "../language/chineseEntries";
import {kanaOf} from "../language/japaneseSenses";
import type {ToolLanguage} from "../language/languages";
import {isKana} from "../language/wanakana";
import type {LanguageToolDeps} from "../mcp/languageTools";
import type {InfographicCharacter, InfographicContent} from "./model";

type Dictionaries = Pick<LanguageToolDeps, "ensureLanguage" | "jmdict" | "kanjidic">
  & Partial<Pick<LanguageToolDeps, "chineseDictionary" | "vietnameseDictionary">>;
type Evidence = {readings: string[]};
type Match = (language: ToolLanguage, text: string, sense: string) => Promise<Evidence | undefined>;

// Reviewed expressions cover inflections and whole phrases absent from a headword index.
// Each record stands on its own. Never swap scripts, join character readings or transfer a
// pronunciation from another language. These are lexical facts, not copied definitions.
const expressions: [ToolLanguage, string, string, string?][] = [
  // JMdict 1499320, CC-CEDICT 43395, CantoDict 2726 and 10802, VNEDict.
  ["ja", "部屋", "room", "へや"],
  ["zh-Hans", "房间", "room", "fang2 jian1"], ["zh-Hant", "房間", "room", "fang2 jian1"],
  ["yue", "房", "room", "fong2"], ["yue", "房間", "room", "fong4 gaan1"],
  ["vi", "căn phòng", "room"],
  // Resulting state of 散らかる (JMdict 1303430). CC-CEDICT 39202/4444,
  // CantoDict 4950/28878 and the VNEDict expression lộn xộn.
  ["ja", "散らかっている", "is messy", "ちらかっている"],
  ["zh-Hans", "很乱", "is messy", "hen3 luan4"], ["zh-Hant", "很亂", "is messy", "hen3 luan4"],
  ["yue", "好亂", "is messy", "hou2 lyun6"], ["vi", "lộn xộn", "is messy"],
];

// Character evidence is deliberately separate. For example, 散 as a verb has a different
// tone from the adjective. A reading here says nothing about the equivalent of 部屋.
// CC-CEDICT 107304, 34722, 49878 and CantoDict 4197, 24704 and the 散 character record.
const characters: [string, string[], string, string][] = [
  ["部", ["part", "section"], "bu4", "bou6"],
  ["屋", ["house"], "wu1", "uk1"],
  ["散", ["scatter", "disperse"], "san4", "saan3"],
];

const senseKey = (value: string) => value.trim().toLowerCase();
const sameSense = (value: string, sense: string) => senseKey(value) === sense;
const permits = (forms: string[], key: string) => forms.includes("*") || forms.includes(key);

/** Verify only proposed links. A full gloss must match on both sides, including the
 * spelling and reading restrictions on that particular sense. No substring searches. */
function dictionaryMatches(deps: Dictionaries): Match {
  const loaded = new Map<ToolLanguage, Promise<void>>();
  const results = new Map<string, Promise<Evidence | undefined>>();
  async function lookup(language: ToolLanguage, text: string, sense: string): Promise<Evidence | undefined> {
    const engine = language === "zh-Hant" ? "zh-Hans" : language;
    if (!loaded.has(engine)) loaded.set(engine, deps.ensureLanguage(engine));
    await loaded.get(engine);
    if (language === "vi") {
      const meaning = deps.vietnameseDictionary?.()?.get(text.normalize("NFC"));
      if (meaning?.split(";").some(item => sameSense(item.replace(/^\s*\(\d+\)\s*/, ""), sense))) return {readings: []};
      return;
    }
    if (language === "ja") {
      const db = deps.jmdict();
      if (!db) return;
      const byKana = !/\p{Script=Han}/u.test(text);
      const rows = await (byKana ? readingBeginning : kanjiBeginning)(db, text + "-");
      const readings = rows.flatMap(row => {
        if (!/^\d+$/.test(row.id) || (!byKana && !row.kanji.some(form => form.text === text))) return [];
        return row.kana.filter(form => (byKana ? form.text === text : permits(form.appliesToKanji, text))
          && row.sense.some(item => permits(item.appliesToKanji, text) && permits(item.appliesToKana, form.text)
            && item.gloss.some(gloss => gloss.lang === "eng" && sameSense(gloss.text, sense)))).map(form => form.text);
      });
      if (readings.length) return {readings};
      return;
    }
    const db = deps.chineseDictionary?.(language === "yue" ? "yue" : "zh-CN");
    if (!db) return;
    const rows = (await charBeginning(db, text + "-")).map(normalizeChineseEntry).filter(row =>
      row && /^\d+$/.test(row.id) && !row.surname && !row.properNoun
      && (language === "zh-Hans" ? row.simplifiedForms : row.traditionalForms).includes(text)
      && row.senses.some(item => sameSense(item, sense)));
    if (rows.length) return {readings: rows.flatMap(row => language === "yue" ? row.jyutping : row.pinyin)};
  }
  return (language, text, sense) => {
    const key = JSON.stringify([language, text, sense]);
    if (!results.has(key)) results.set(key, lookup(language, text, sense).catch(() => undefined));
    return results.get(key);
  };
}

// A word may be written together, but any separators must be at known syllable boundaries.
function matchesSyllables(reading: string, syllables: string[], marked = false) {
  let offset = 0;
  for (const syllable of syllables) {
    if (offset) {
      const needsBreak = marked && /^[aeo]/.test(syllable.normalize("NFD"));
      const separator = reading[offset];
      if (separator === " " || separator === "-" || (needsBreak && (separator === "'" || separator === "’"))) offset++;
      else if (needsBreak) return false;
    }
    if (!reading.startsWith(syllable, offset)) return false;
    offset += syllable.length;
  }
  return offset === reading.length;
}

function attested(language: ToolLanguage, reading: string, evidence: Evidence) {
  const proposed = reading.normalize("NFC").toLowerCase();
  if (language === "ja") return isKana(proposed) && evidence.readings.some(item => kanaOf(item) === kanaOf(proposed));
  return evidence.readings.some(value => {
    if (language === "yue") return matchesSyllables(proposed, value.toLowerCase().split(/\s+/));
    if (!language.startsWith("zh-")) return false;
    const numbered = value.toLowerCase().replace(/u:|v/g, "ü").split(/\s+/);
    return matchesSyllables(proposed, numbered) || matchesSyllables(proposed, numbered.map(toPinyinToneMarks), true);
  });
}

type Sections = Pick<InfographicContent, "characters" | "comparisons">;
export type MatchedSheet<T extends Sections = InfographicContent> = {
  content: T;
  omitted: string[];
  characterSenses: Record<string, string>;
};

/** This projection is for the preview and its AVIF only. Keep all editable draft values intact. */
export async function matchInfographic<T extends Sections>(input: T, deps: Dictionaries): Promise<MatchedSheet<T>> {
  const content = structuredClone(input);
  const omitted: string[] = [];
  const characterSenses: Record<string, string> = {};
  const lookup = dictionaryMatches(deps);
  const word: Match = async (language, text, sense) => {
    const record = expressions.find(([lang, form, meaning]) => language === lang && meaning === sense
      && (lang === "vi" ? text.normalize("NFC") : text) === form);
    return record ? {readings: record[3] ? [record[3]] : []} : lookup(language, text, sense);
  };
  const check = async (item: {text: string; reading?: string}, path: string, language: ToolLanguage, sense: string) => {
    const evidence = await word(language, item.text, sense);
    if (!evidence) {
      omitted.push(path);
      return false;
    }
    if (item.reading && !attested(language, item.reading, evidence)) {
      omitted.push(path + "/reading");
      delete item.reading;
    }
    return true;
  };
  for (const [i, group] of (content.comparisons ?? []).entries()) {
    const path = `/comparisons/${i}`;
    const sense = senseKey(group.meaning);
    if (!await check(group, path, "ja", sense)) {
      group.entries = [];
      continue;
    }
    const kept = [];
    for (const [j, entry] of group.entries.entries()) {
      if (await check(entry, `${path}/entries/${j}`, entry.language, sense)) kept.push(entry);
    }
    group.entries = kept;
  }
  if (content.comparisons) content.comparisons = content.comparisons.filter(group => group.entries.length);
  for (const [i, row] of (content.characters ?? []).entries()) {
    if (!row.kun?.length && !row.on?.length && !row.mandarin?.length && !row.jyutping?.length) continue;
    const path = `/characters/${i}`;
    const keep = (field: "kun" | "on" | "mandarin" | "jyutping", supported: (text: string) => boolean) => {
      if (!row[field]) return;
      const values = row[field].filter((value, j) => {
        if (supported(value)) return true;
        omitted.push(`${path}/${field}/${j}`);
        return false;
      });
      if (values.length) row[field] = values;
      else delete row[field];
    };
    const facts = await japaneseCharacter(row, deps);
    keep("kun", value => facts.kun.includes(value));
    keep("on", value => facts.on.includes(value));
    if (!row.mandarin?.length && !row.jyutping?.length) continue;
    // Choose one attested sense, never collect readings from unrelated meanings.
    const senses = row.meaning.split(/[,;]/).map(senseKey).filter(value => facts.senses.includes(value));
    let matched = false;
    for (const sense of senses) {
      const known = characters.find(([text, glosses]) => text === row.text && glosses.includes(sense));
      const mandarin = known ? {readings: [known[2]]} : row.mandarin?.length && await lookup("zh-Hans", row.text, sense);
      const cantonese = known ? {readings: [known[3]]} : row.jyutping?.length && await lookup("yue", row.text, sense);
      const pinyin = (value: string) => !!mandarin && attested("zh-Hans", value, mandarin);
      const jyutping = (value: string) => !!cantonese && attested("yue", value, cantonese);
      if (!row.mandarin?.some(pinyin) && !row.jyutping?.some(jyutping)) continue;
      keep("mandarin", pinyin);
      keep("jyutping", jyutping);
      matched = true;
      if (sense !== senseKey(row.meaning)) characterSenses[i] = sense;
      break;
    }
    if (!matched) {
      keep("mandarin", () => false);
      keep("jyutping", () => false);
    }
  }
  return {content, omitted, characterSenses};
}

async function japaneseCharacter(row: InfographicCharacter, deps: Dictionaries) {
  const facts = {kun: [] as string[], on: [] as string[], senses: [] as string[]};
  try {
    const db = deps.kanjidic();
    const [raw] = db ? await db.getMany(["raw/characters/" + row.text]) : [];
    if (!raw) return facts;
    const data = JSON.parse(raw);
    if (data.literal !== row.text) return facts;
    for (const group of data.readingMeaning?.groups ?? []) {
      for (const item of group.readings ?? []) {
        if (item.type === "ja_kun") facts.kun.push(item.value);
        if (item.type === "ja_on") facts.on.push(item.value);
      }
      for (const item of group.meanings ?? []) if (item.lang === "en") facts.senses.push(senseKey(item.value));
    }
  } catch { /* No other character can fill in a missing dictionary entry. */ }
  return facts;
}
