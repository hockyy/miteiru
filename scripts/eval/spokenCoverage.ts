/**
 * bun scripts/eval/spokenCoverage.ts translations.jsonl dist/coverage
 * bun scripts/eval/spokenCoverage.ts --examples
 * bun scripts/eval/spokenCoverage.ts --notes [dist/study-packs] [review-folder]
 *
 * Each row has a string id and one or more translations (ja, yue, zh). Use a separate output folder
 * per revision. Compare <language>.tokens.jsonl by id and review <language>.json.
 * Counts describe exact dictionary forms and how many subtitle hints fit the default
 * size limit. Inspect the gloss and the segmentation separately for accuracy.
 * Both the input and the reports can contain private dialogue. Keep them local.
 */
import fs from "node:fs";
import path from "node:path";
import {setStoreFactory} from "../../main/handler/common/storeHandlers";
import Japanese from "../../main/handler/japanese";
import {cantoneseEngine, mandarinEngine} from "../../main/handler/chinese";
import {grammarLessons} from "../../renderer/utils/jpGrammarLessons";
import {practiceLessons} from "../../renderer/utils/jpGrammarPractice";
import {matchGrammarInTokens} from "../../renderer/utils/jpGrammarMatcher";
import type {JpGrammarCatalog} from "../../renderer/types/jpGrammar";
import {analyzeText} from "../../main/handler/languages/analyzer";
import {cantoneseSpoken, japaneseSpoken, mandarinSpoken} from "../../main/dictionary/spoken";
import {japaneseHints, loadSpokenPack, mandarinHints, mandarinReadings, mandarinSplits, mandarinVariants} from "../../main/dictionary/studyPacks";
import {convertOpencc} from "../../main/headless/opencc";
import {get} from "../../main/helpers/dataTable";
import {spokenSource} from "../data/spokenSource";
import {checkNotePack} from "./studyNotes";
import {cantonesePhrases, japanesePhrases, mandarinPhrases} from "../../main/dictionary/learnerPhrases";
import {entryHasReading, normalizeChineseEntry} from "../../main/language/chineseEntries";
import {jyutpingBatch} from "../../main/language/jyutping";
import {getSubtitleLanguageSupport} from "../../renderer/components/Subtitle/subtitleLanguageSupport";
import {conversationFor, subtitlePhraseAt} from "../../renderer/components/Meaning/relatedPhrases";
import {cantoneseVariant} from "../../main/language/cantoneseUsage";
import {defaultLearningStyling} from "../../renderer/utils/CJKStyling";
import {
  chineseLearningGloss, exactChineseEntries, exactJapaneseMatches, japaneseLearningGloss, queryChineseDictionary,
  sameKanaReading, searchJapanese, type LearningGlossRequest
} from "../../main/handler/languages/learningGlosses";
import {KvStore} from "../../main/headless/kvStore";
import {defaultAddonPath, loadAddon} from "../../main/headless/nativeAddon";
import {createNodeSys} from "../../main/headless/nodeSys";
import {changedTones} from "../../main/language/mandarinTones";
import {Jieba} from "../../renderer/platform/backend/shims/jieba";
import {openReadOnlyTable} from "../../renderer/platform/backend/shims/level";
import {setSys} from "../../renderer/platform/backend/sys";

const languages = ["ja", "yue", "zh"] as const;
type Language = typeof languages[number];
const appLanguage = (lang: Language) => lang === "zh" ? "zh-CN" : lang;
const tokenizerModes = {ja: "kuromoji", yue: "cantonese", zh: "jieba"} as const;
type Line = {id: string; text: string};
type Token = {origin: string; basicForm?: string; pos?: string; part?: string; hiragana?: string};
type Hit = "base" | "spoken" | null;
type Lookup = (word: string) => Promise<Hit>;
type Gloss = (request: LearningGlossRequest) => Promise<string>;
const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
type Sample = {id: string; context: string};
type Count = {count: number; samples: Sample[]};
type Table = Map<string, Count>;

export function readTranslations(file: string) {
  const lines: Record<Language, Line[]> = {ja: [], yue: [], zh: []};
  const seen = {ja: new Set<string>(), yue: new Set<string>(), zh: new Set<string>()};
  fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/).forEach((line, index) => {
    if (!line.trim()) return;
    const label = file + ":" + (index + 1);
    let row;
    try { row = JSON.parse(line); } catch { throw new Error(label + ": invalid JSONL"); }
    if (typeof row?.id !== "string" || !row.id.trim() || !languages.some(lang => row[lang] != null)) {
      throw new Error(label + ": expected a string id and ja, yue or zh text");
    }
    for (const lang of languages) {
      if (row[lang] == null) continue;
      if (typeof row[lang] !== "string" || !row[lang].trim() || !row[lang].isWellFormed()) {
        throw new Error(label + ": invalid " + lang + " text");
      }
      if (seen[lang].has(row.id)) throw new Error(label + ": duplicate " + lang + " id " + row.id);
      seen[lang].add(row.id);
      lines[lang].push({id: row.id, text: row[lang].normalize("NFC")});
    }
  });
  if (!languages.some(lang => lines[lang].length)) throw new Error("No translations supplied");
  return lines;
}

// No installed pack, profile, saved words or external server participates in this audit.
async function openEngine(lang: Language, assets: string) {
  const folder = path.join(assets, {ja: "japanese/dict", yue: "cantonese/cantonese", zh: "mandarin/chinese"}[lang]);
  const db = await openReadOnlyTable(path.join(folder, {ja: "jmdict.pack", yue: "cantodict.pack", zh: "chinese.pack"}[lang]));
  if (lang === "ja") {
    Japanese.kuromojiDictPath = folder;
    Japanese.Dict.db = db;
  } else {
    const engine = lang === "yue" ? cantoneseEngine : mandarinEngine;
    engine.jieba = await Jieba.withDictFile(path.join(folder, lang + ".jieba.txt"));
    engine.Dict.db = db;
  }
  const cache = new Map<string, Hit>();
  const lookup: Lookup = async word => {
    if (cache.has(word)) return cache.get(word);
    const entries = lang === "ja" ? await exactJapaneseMatches(db, word) : await exactChineseEntries(db, word, appLanguage(lang));
    const hit: Hit = entries.some(entry => String(entry.id).startsWith("miteiru:")) ? "spoken" : entries.length ? "base" : null;
    cache.set(word, hit);
    return hit;
  };
  return {lookup, db};
}

export async function classify(lang: Language, token: Token, lookup: Lookup) {
  const s = token.origin;
  if (!/\p{L}/u.test(s)) return "nonword";
  if (!cjk.test(s)) return "foreign";
  const lemma = token.basicForm;
  if (lang === "ja" && lemma && lemma !== "*" && lemma !== s && await lookup(lemma)) return "inflection";
  const match = await lookup(s);
  if (match) return match;
  if (lang === "ja") {
    if (token.pos?.includes("固有名詞")) return "name";
    if (/^(助詞|助動詞|接頭詞|記号)|-接尾/.test(token.pos ?? "")) return "grammar";
    if (lemma && lemma !== "*" && lemma !== s) return "unresolvedForm";
  } else {
    if (/^n[rszt]/.test(token.part ?? "")) return "name";
    if (/^(u|y|p|r)$/.test(token.part ?? "")) return "grammar";
  }
  return "missing";
}

function add(table: Table, term: string, line: Line, start: number, end: number) {
  const item = table.get(term) ?? {count: 0, samples: []};
  item.count++;
  if (item.samples.length < 2 && !item.samples.some(sample => sample.id === line.id)) {
    const context = line.text.slice(Math.max(0, start - 20), end + 20).toWellFormed();
    item.samples.push({id: line.id, context});
  }
  table.set(term, item);
}

const ranked = (table: Table) => Array.from(table, ([surface, item]) => ({surface, ...item}))
  .sort((a, b) => b.count - a.count || a.surface.localeCompare(b.surface));

// Replay the renderer's lookup rules with local packs. The subtitle length
// budget uses JS string length, including any non-CJK part of a mixed word.
function measureHints(lang: Language, gloss: Gloss) {
  const support = getSubtitleLanguageSupport(appLanguage(lang));
  const budget = defaultLearningStyling.maximalMeaningLengthPerCharacter!;
  const cache = new Map<string, string>();
  const counts = {budget, words: 0, skipped: 0, blank: 0, tooLong: 0, fits: 0,
    shared: 0, displayed: 0, linesWithHint: 0};
  return {counts, async addLine(tokens: Token[]) {
    const before = counts.displayed;
    const meanings: string[] = Array(tokens.length).fill("");
    for (const [i, token] of tokens.entries()) {
      if (!cjk.test(token.origin)) continue;
      counts.words++;
      const request = support.lookup(token, tokens, i);
      if (!request) {
        counts.skipped++;
        continue;
      }
      const key = JSON.stringify(request);
      let hint = cache.get(key);
      if (hint === undefined) {
        hint = await gloss(request);
        cache.set(key, hint);
      }
      meanings[i] = hint;
      if (!hint) counts.blank++;
      else if (hint.length > budget * token.origin.length) counts.tooLong++;
      else counts.fits++;
    }
    for (let i = 0; i < tokens.length; i++) {
      const phrase = subtitlePhraseAt(appLanguage(lang), tokens, i, meanings, budget);
      if (phrase) {
        counts.shared++;
        counts.displayed++;
        i += phrase.parts!.length - 1;
      } else if (meanings[i] && meanings[i].length <= budget * tokens[i].origin.length) counts.displayed++;
    }
    if (counts.displayed > before) counts.linesWithHint++;
  }};
}

export async function scan(lang: Language, lines: Line[], analyze: (text: string) => Promise<Token[]>,
  lookup: Lookup, emit: (line: string) => void, gloss?: Gloss) {
  const hints = gloss && measureHints(lang, gloss);
  const totals = {base: 0, spoken: 0, inflection: 0, missing: 0, unresolvedForm: 0, grammar: 0, name: 0, foreign: 0, nonword: 0};
  const singles = {missing: new Map(), name: new Map(), unresolvedForm: new Map(), spoken: new Map()};
  const pairs: Table = new Map();
  const frequency = new Map<string, number>();
  // JapaneseTokenizer batches concurrent requests. Process each batch in input order.
  for (let offset = 0; offset < lines.length; offset += 64) {
    const batch = lines.slice(offset, offset + 64);
    const results = await Promise.all(batch.map(line => analyze(line.text)));
    for (const [i, line] of batch.entries()) {
      const tokens = results[i];
      if (tokens.map(t => t.origin).join("") !== line.text) throw new Error(lang + " failed to reconstruct " + line.id);
      if (hints) await hints.addLine(tokens);
      const words = [];
      let start = 0;
      let previous = "";
      for (const token of tokens) {
        const s = token.origin;
        const end = start + s.length;
        const status = await classify(lang, token, lookup);
        words.push({s, status, ...(token.basicForm && token.basicForm !== "*" && token.basicForm !== s ? {lemma: token.basicForm} : {})});
        totals[status]++;
        if (status in singles) add(singles[status], s, line, start, end);
        // Two independently known tokens can hide a missing slang expression. Never
        // bridge punctuation, whitespace, names or unrelated Latin words.
        if (["foreign", "nonword", "name", "grammar", "inflection"].includes(status)
            || /^(助詞|助動詞|記号)/.test(token.pos ?? "")) {
          previous = "";
        } else {
          frequency.set(s, (frequency.get(s) ?? 0) + 1);
          if (previous && s.length + previous.length <= 12) {
            add(pairs, previous + "\0" + s, line, start - previous.length, end);
          }
          previous = s;
        }
        start = end;
      }
      emit(JSON.stringify({id: line.id, tokens: words}) + "\n");
    }
  }
  const compounds = [];
  const bigrams = [];
  for (const {surface, count, samples} of ranked(pairs)) {
    if (samples.length < 2) continue; // At least two distinct chunks, not one repeated shout.
    const [left, right] = surface.split("\0");
    const whole = left + right;
    const known = await lookup(whole);
    const dice = 2 * count / (frequency.get(left) + frequency.get(right));
    const row = {surface: whole, parts: [left, right], count, dice: Number(dice.toFixed(4)), samples};
    if (known) compounds.push({...row, source: known});
    else bigrams.push(row);
  }
  return {language: lang, lines: lines.length, totals, hints: hints?.counts, missing: ranked(singles.missing), names: ranked(singles.name),
    unresolvedForms: ranked(singles.unresolvedForm), spoken: ranked(singles.spoken), bigrams, compounds};
}

async function checkMandarin({db}: Awaited<ReturnType<typeof openEngine>>) {
  if (!mandarinSpoken.size) return;
  const failures: string[] = [];
  const simplified = convertOpencc("t2s", [...mandarinVariants.keys()]);
  // Hong Kong 枱 (as in 櫃枱) is not always mapped back by t2s.
  const hongKong = convertOpencc("s2hk", [...mandarinVariants.values()]);
  const taiwan = convertOpencc("s2tw", [...mandarinVariants.values()]);
  for (const [index, [form, key]] of [...mandarinVariants].entries()) {
    const base = await exactChineseEntries(db, key, "zh-CN");
    const results = await exactChineseEntries(db, form, "zh-CN");
    const popup = await queryChineseDictionary(db, form, 5, "zh-CN");
    if ((simplified[index] !== key && hongKong[index] !== form && taiwan[index] !== form) ||
        !results.some(entry => entry.content === form && entry.simplified === key &&
        base.some(source => source.id === entry.id) && popup.some(item => item.id === entry.id))) {
      failures.push(form + " is not a verified spelling of " + key);
    }
  }
  for (const [form, reading] of mandarinReadings) {
    const entries = await exactChineseEntries(db, form, "zh-CN");
    if (!entries.some(row => {
      const entry = normalizeChineseEntry(row);
      return entry && entryHasReading(entry, reading, false);
    })) failures.push(form + " has no dictionary reading " + reading);
    const tokens = await analyzeText(form, {tokenizerMode: "jieba", toneType: "num"});
    if (tokens.length !== 1 || tokens[0].origin !== form || tokens[0].pinyin !== reading) {
      failures.push(form + " expected " + reading + ", got " + tokens.map(t => t.origin + " " + t.pinyin).join("/"));
    }
  }
  for (const [form, parts] of mandarinSplits) {
    if ((await exactChineseEntries(db, form, "zh-CN")).length) failures.push(form + " splits a real entry");
    for (const word of parts) {
      if (!(await exactChineseEntries(db, word, "zh-CN")).length) failures.push(form + " has an unknown part " + word);
    }
    const tokens = await analyzeText(form, {tokenizerMode: "jieba", toneType: "num"});
    if (tokens.length !== parts.length || tokens.some((token, i) => token.origin !== parts[i])) {
      failures.push(form + " expected " + parts.join("/") + ", got " + tokens.map(t => t.origin).join("/"));
    }
  }
  const examples = [...mandarinSpoken, ...mandarinPhrases].flatMap(([form, row]) => {
    const shared = !row.traditional && (row.traditionalExample ||
      ("usageExamples" in row && Object.values(row.usageExamples ?? {}).some(item => item.traditionalExample)));
    return (shared ? [false, true] : [form === row.traditional]).map(hant => ({form, row, hant}));
  });
  for (const {form, row, hant} of examples) {
    const text = hant && row.traditionalExample || row.example.replaceAll(row.surface, form);
    const tokens = await analyzeText(text, {tokenizerMode: "jieba", toneType: "num"});
    const token = tokens.find(t => t.origin === form);
    const popup = await queryChineseDictionary(db, form, 5, "zh-CN");
    const exact = await exactChineseEntries(db, form, "zh-CN");
    const index = token ? tokens.indexOf(token) : -1;
    const request = token && getSubtitleLanguageSupport("zh-CN").lookup(token, tokens, index);
    const id = "miteiru:zh:" + form;
    const spoken = "meaning" in row || !!row.definition;
    // An existing dictionary headword can be a question with separately
    // clickable words (会 / 不 / 会). Check its native entry as well as
    // the contextual phrase, without requiring a duplicate definition.
    if ("translation" in row && (row.definition || row.parts)) {
      if (row.parts) {
        const meanings = tokens.map(() => "");
        const idx = tokens.findIndex((_, i) => subtitlePhraseAt("zh-CN", tokens, i, meanings, 7)?.surface === form);
        if (idx < 0 || row.parts.some((_, j) => !conversationFor("zh-CN", tokens[idx + j].origin, tokens)
            ?.related.some(item => item.inLine && item.phrase.surface === form))) {
          failures.push(form + " missing contextual phrase in " + tokens.map(t => t.origin).join("/"));
        } else {
          // Dictionary 一 is yī. Sentence pinyin can apply sandhi in e.g.
          // 一局 (yì jú) and 一个 (yí gè) while the word stays selectable.
          const actual = tokens.slice(idx, idx + row.parts.length).flatMap(t => t.pinyin.split(" "));
          const expected = row.reading.split(" ");
          if (actual.length !== expected.length || expected.some((syllable, i) =>
            syllable !== actual[i] && !(form[i] === "一" && syllable === "yi1" && /^yi[24]$/.test(actual[i])))) {
            failures.push(form + " expected " + row.reading + ", got " + actual.join(" "));
          }
        }
      }
      const correctSource = row.definition ? popup[0]?.id === id && exact.some(e => e.id === id)
        : popup[0]?.id !== id && exact.some(e => {
          const entry = normalizeChineseEntry(e);
          return e.id === popup[0]?.id && entry && entryHasReading(entry, row.packReading || row.reading, false);
        });
      if (tokens.map(t => t.origin).join("") !== text || !text.includes(form) || !correctSource ||
          !row.hint || row.hint.length > Math.min(24, 7 * form.length) ||
          await chineseLearningGloss(db, {target: form}, "zh-CN") !== row.hint) {
        failures.push(form + " wrong phrase lookup or example");
      }
      continue;
    }
    const expected = request?.usage ? mandarinHints.get(form + ":" + request.usage) ?? row.hint : row.hint;
    if ("senseKeywords" in row && row.senseKeywords &&
        (exact.filter(e => e.id === id).length !== 1 || !exact.some(e => {
          const view = normalizeChineseEntry(e);
          return e.id !== id && view && entryHasReading(view, row.reading, false);
        }))) {
      failures.push(form + " must add a distinct sense to an existing Mandarin reading");
    }
    // 一 and 不 are said as in the line: 一键三连 is yí jiàn sān lián.
    if (!token || token.pinyin !== changedTones(form, row.reading.split(" ")).join(" ") || tokens.map(t => t.origin).join("") !== text) {
      failures.push(form + " incorrect segmentation or reading: " + tokens.map(t => t.origin).join("/") + " " + token?.pinyin);
    } else if (!exact.some(e => e.id === popup[0]?.id) || (popup[0]?.id === id) !== spoken) {
      failures.push(form + " missing or wrong dictionary source");
    } else if (!spoken && !exact.some(e => {
      const entry = normalizeChineseEntry(e);
      const sourceReading = "packReading" in row && row.packReading || row.reading;
      return entry && entryHasReading(entry, sourceReading, false);
    })) {
      failures.push(form + " has no matching Pinyin in the dictionary");
    } else if (!request || await chineseLearningGloss(db, request, "zh-CN") !== expected ||
        !expected || expected.length > Math.min(24, form.length * defaultLearningStyling.maximalMeaningLengthPerCharacter!)) {
      failures.push(form + " wrong or overlong hint");
    }
    if ("usageExamples" in row && row.usageExamples) {
      for (const [usage, example] of Object.entries(row.usageExamples)) {
        const line = hant && example.traditionalExample || example.example.replaceAll(row.surface, form);
        const words = await analyzeText(line, {tokenizerMode: "jieba", toneType: "num"});
        const i = words.findIndex(t => t.origin === form);
        const query = i < 0 ? undefined : getSubtitleLanguageSupport("zh-CN").lookup(words[i], words, i);
        const hint = mandarinHints.get(form + ":" + usage);
        if (query?.usage !== usage || !hint || hint.length > Math.min(24, 7 * form.length) ||
            words[i]?.pinyin !== row.reading || words.map(t => t.origin).join("") !== line ||
            await chineseLearningGloss(db, query, "zh-CN") !== hint ||
            conversationFor(hant ? "zh-Hant" : "zh-CN", form, words)?.example?.translation !== example.translation) {
          failures.push(form + " wrong context, hint or example for " + usage + " in " + words.map(t => t.origin).join("/"));
        }
      }
    }
  }
  if (failures.length) throw new Error(failures.join("\n"));
  console.log("zh", new Set(mandarinSpoken.values()).size, "spoken examples and",
    new Set(mandarinPhrases.values()).size, "pack phrases,", mandarinSpoken.size + mandarinPhrases.size, "spellings and", mandarinSplits.size, "word splits verified");
}

async function checkGrammarLessons(root: string) {
  const file = path.join(root, "renderer/public/language-assets/japanese/grammar/jp_grammar.json");
  const catalog: JpGrammarCatalog = JSON.parse(fs.readFileSync(file, "utf8"));
  if (Object.keys(practiceLessons).length !== catalog.entries.length) throw new Error("Grammar catalog and practice count differ");
  const failures: string[] = [];
  for (const {id} of catalog.entries) {
    const lesson = practiceLessons[id];
    if (!lesson) throw new Error("Missing practice lesson " + id);
    const tokens = await analyzeText(lesson.sentence, {tokenizerMode: "kuromoji"});
    const focus = lesson.sentence.slice(lesson.start, lesson.end);
    if (!focus.trim() || tokens.map(t => t.origin).join("") !== lesson.sentence) {
      throw new Error("Invalid practice line " + id + " in " + lesson.sentence);
    }
    // Ambiguous constructions can be studied with a known answer without
    // trying to infer that answer from an arbitrary subtitle.
    if (!Object.hasOwn(grammarLessons, id)) continue;
    const matched = matchGrammarInTokens(tokens, catalog.entries).some(match => {
      if (match.entry.id !== id) return false;
      const span = match.sentence.slice(match.start, match.end);
      // The drill blanks only the adverb in a discontinuous negative
      // construction. In the popup we also show the predicate it modifies.
      return span === focus || (["N5-28", "N4-3", "N4-51", "N4-130"].includes(id) && span.startsWith(focus));
    });
    if (!matched) failures.push("Could not match " + id + " (" + focus + ") in " + lesson.sentence + ": " + tokens.map(t => t.origin).join(" / "));
  }
  if (failures.length) throw new Error(failures.join("\n"));
  console.log("ja", catalog.entries.length, "grammar practice lines checked,", Object.keys(grammarLessons).length, "in-line matches verified");
}

// The native counter readings and the learner's calendar keys must agree.
// Check a full month, including the irregular dates, against real JMdict.
async function checkJapaneseDates({db, lookup}: Awaited<ReturnType<typeof openEngine>>) {
  const support = getSubtitleLanguageSupport("ja");
  const readings = ("ついたち ふつか みっか よっか いつか むいか なのか ようか ここのか とおか " +
    "じゅういちにち じゅうににち じゅうさんにち じゅうよっか じゅうごにち じゅうろくにち じゅうしちにち " +
    "じゅうはちにち じゅうくにち はつか にじゅういちにち にじゅうににち にじゅうさんにち にじゅうよっか " +
    "にじゅうごにち にじゅうろくにち にじゅうしちにち にじゅうはちにち にじゅうくにち さんじゅうにち さんじゅういちにち").split(" ");
  for (const [i, reading] of readings.entries()) {
    const date = i + 1;
    const text = `7月${date}日に会おう。`;
    const tokens = await analyzeText(text, {tokenizerMode: "kuromoji"});
    const day = tokens[1];
    const request = day && support.lookup(day, tokens, 1);
    const suffix = date >= 11 && date <= 13 ? "th" : ["th", "st", "nd", "rd"][date % 10] ?? "th";
    if (tokens.map(t => t.origin).join("") !== text || tokens[0].basicForm !== "七月"
        || day?.origin !== date + "日" || day.hiragana !== reading || !request
        || !await lookup(request.target) || await japaneseLearningGloss(db, request) !== date + suffix) {
      throw new Error("Calendar lookup or reading failed for " + text);
    }
  }
}

/** Run the bundled examples against actual native boundaries and the staged dictionary packs. */
async function checkExamples(lang: "ja" | "yue", {db, lookup}: Awaited<ReturnType<typeof openEngine>>) {
  const entries = lang === "ja" ? japaneseSpoken : cantoneseSpoken;
  const phrases = lang === "ja" ? japanesePhrases : cantonesePhrases;
  const tokenizerMode = lang === "ja" ? "kuromoji" : "cantonese";
  const support = getSubtitleLanguageSupport(lang);
  const check = async (row: NonNullable<ReturnType<typeof entries.get> | ReturnType<typeof phrases.get>>) => {
    const {surface, reading, example, hint} = row;
    // An alternative spelling must remain visible in the subtitle and
    // searchable directly, while the ordinary click opens the shared lesson.
    if (lang === "ja") for (const spelling of row.spellings ?? []) {
      if (!(await exactJapaneseMatches(db, spelling)).length) throw new Error(spelling + " has no dictionary match");
      for (const line of [spelling, example.replace(surface, spelling)]) {
        const words = await analyzeText(line, {tokenizerMode});
        const i = words.findIndex(t => t.origin === spelling);
        const query = i < 0 ? undefined : support.lookup(words[i], words, i);
        if (words.map(t => t.origin).join("") !== line || words[i]?.hiragana !== reading ||
            words[i]?.basicForm !== surface || query?.target !== surface ||
            (hint && await japaneseLearningGloss(db, query) !== hint)) {
          throw new Error(spelling + " failed to resolve to " + surface + " in " + line);
        }
      }
    }
    const tokens = await analyzeText(example, {tokenizerMode});
    const parts = "parts" in row && row.parts || [surface];
    const index = tokens.findIndex((_, i) => parts.every((part, j) => tokens[i + j]?.origin === part));
    const suffix = "definition" in row && row.definition && !row.parts;
    if ((index < 0 && !suffix) || tokens.map(t => t.origin).join("") !== example) {
      throw new Error(surface + " failed to tokenize in " + example);
    }
    const popup = lang === "ja" ? await searchJapanese(db, surface, 5) : await queryChineseDictionary(db, surface, 5, "yue");
    if ("senseKeywords" in row && row.senseKeywords) {
      const results = await exactChineseEntries(db, surface, "yue");
      const id = "miteiru:yue:" + surface;
      if (!results.some(e => e.id !== id && normalizeChineseEntry(e)?.jyutping.includes(reading))
        || results.filter(e => e.id === id).length !== 1 || !popup.some(e => e.id === id)) {
        throw new Error(surface + " must supplement an existing reading with a distinct sense");
      }
    } else if ("additionalReading" in row && row.additionalReading) {
      // An added pronunciation must coexist with the original dictionary.
      const results = await exactChineseEntries(db, surface, "yue");
      const extraId = "miteiru:yue:" + surface;
      if (!results.some(entry => !String(entry.id).startsWith("miteiru:"))
          || !popup.some(entry => entry.id === extraId)
          || results.filter(entry => normalizeChineseEntry(entry)?.jyutping.includes(reading)).length !== 1) {
        throw new Error(surface + " no longer needs a separate dictionary reading");
      }
    } else if ("meaning" in row || row.definition) {
      if (await lookup(surface) !== "spoken" || popup[0]?.id !== "miteiru:" + lang + ":" + surface) {
        throw new Error(surface + " is missing or already present in the upstream pack");
      }
      // A suffix can sit inside a conjugated verb. Check its own search result
      // independently without requiring the sentence to split at the ending.
      if (suffix) {
        const request = {target: surface, reading};
        const gloss = lang === "ja" ? await japaneseLearningGloss(db, request) : await chineseLearningGloss(db, request, "yue");
        if (gloss !== hint) throw new Error(surface + " missing search hint");
        return;
      }
    } else {
      const exact = lang === "ja" ? await exactJapaneseMatches(db, surface) : await exactChineseEntries(db, surface, "yue");
      if (await lookup(surface) !== "base" || !exact.some(entry => entry.id === popup[0]?.id)) {
        throw new Error(surface + " did not open a pack definition");
      }
      if (lang === "ja") {
        if (!exact.some(entry => entry.kana.some((form: {text: string}) => sameKanaReading(form.text, reading)))) {
          throw new Error(surface + " has no matching kana in JMdict");
        }
      } else {
        // CantoDict marks tone changes as dou3*2. For conflicting transcriptions
        // (e.g. 重播 cung4 bo3), also check the independent pronunciation trie.
        const matches = exact.some(entry => normalizeChineseEntry(entry)?.jyutping.includes(reading));
        if (!matches && (await jyutpingBatch([surface]))[0].map(([, jp]) => jp).join(" ") !== reading) {
          throw new Error(surface + " has no matching Jyutping");
        }
      }
    }
    if ("parts" in row && row.parts) {
      if (lang === "yue") {
        const actual = tokens.slice(index, index + row.parts.length).map(t => t.jyutping).join(" ");
        if (actual !== reading) throw new Error(surface + " expected " + reading + ", got " + actual);
      }
      const meanings = await Promise.all(tokens.map(async (token, i) => {
        const request = support.lookup(token, tokens, i);
        if (!request) return "";
        return lang === "ja" ? japaneseLearningGloss(db, request) : chineseLearningGloss(db, request, "yue");
      }));
      const shared = subtitlePhraseAt(lang, tokens, index, meanings, defaultLearningStyling.maximalMeaningLengthPerCharacter!);
      if (shared !== row) throw new Error(surface + " is missing its shared hint");
      // The player opens the dictionary form on click and the surface on Shift-click.
      for (const [i, part] of row.parts.entries()) {
        for (const target of new Set([part, tokens[index + i].basicForm || part])) {
          const links = conversationFor(lang, target, tokens)?.related;
          if (!links?.some(link => link.inLine && link.phrase === row)) {
            throw new Error(surface + " has no link from " + target);
          }
        }
      }
      return;
    }
    const token = tokens[index];
    const request = support.lookup(token, tokens, index);
    if (!request || request.target !== surface) throw new Error(surface + " was skipped in learning mode");
    const gloss = lang === "ja" ? await japaneseLearningGloss(db, request) : await chineseLearningGloss(db, request, "yue");
    if (!gloss || (hint && gloss !== hint) || gloss.length > surface.length * defaultLearningStyling.maximalMeaningLengthPerCharacter!) {
      throw new Error(surface + " got an incorrect or hidden hint: " + gloss);
    }
    const otherReadings = "otherReadings" in row ? row.otherReadings : undefined;
    if (![reading, ...otherReadings ?? []].includes(token.hiragana ?? token.jyutping)) {
      throw new Error(surface + " expected reading " + reading);
    }
    if ("usageExamples" in row && row.usageExamples) {
      for (const [usage, sample] of Object.entries(row.usageExamples)) {
        const words = await analyzeText(sample.example, {tokenizerMode, toneType: "num"});
        const i = words.findIndex(t => t.origin === surface);
        const query = i < 0 ? undefined : support.lookup(words[i], words, i);
        if (lang === "ja") {
          const expected = japaneseHints.get(surface + ":" + usage);
          if (!expected || query?.usage !== usage || query.target !== surface ||
              words.map(t => t.origin).join("") !== sample.example ||
              await japaneseLearningGloss(db, query) !== expected ||
              conversationFor(lang, surface, words)?.example?.translation !== sample.translation) {
            throw new Error(surface + " failed Japanese context " + usage + " in " + sample.example);
          }
          continue;
        }
        const variant = cantoneseVariant(surface, usage);
        if (!variant || query?.usage !== usage || words[i]?.jyutping !== (variant.reading ?? reading)
            || words.map(t => t.origin).join("") !== sample.example
            || await chineseLearningGloss(db, query, "yue") !== variant.hint
            || conversationFor("yue", surface, words)?.example?.translation !== sample.translation) {
          throw new Error(surface + " failed Cantonese context " + usage + " in " + sample.example);
        }
      }
    }
  };
  const failures: string[] = [];
  for (const row of [...entries.values(), ...phrases.values()]) await check(row).catch((error: Error) => failures.push(error.message));
  if (failures.length) throw new Error(failures.join("\n"));
  console.log(lang, entries.size, "spoken examples and", phrases.size, "pack phrases passed");
}

async function main() {
  const [input, output] = process.argv.slice(2);
  const notes = input === "--notes" ? path.resolve(output ?? "dist/study-packs") : null;
  const pack = notes ? path.join(notes, "Miteiru-language-spoken.mtrpack") : process.env.MITEIRU_SPOKEN_PACK;
  loadSpokenPack(pack ? JSON.parse((await get(pack, "spoken/data.json"))!.toString("utf8")) : spokenSource);
  const examples = input === "--examples" || !!notes;
  if (!examples && (!input || !output)) throw new Error("Usage: bun scripts/eval/spokenCoverage.ts INPUT.jsonl OUT_DIR | --examples | --notes [PACK_DIR]");
  const lines = examples ? null : readTranslations(input);
  const root = path.resolve(__dirname, "../..");
  const assets = path.join(root, "dist/headless/language-assets");
  const deny = () => { throw new Error("No profile access during coverage audit"); };
  setSys(createNodeSys(loadAddon(defaultAddonPath(root)), new KvStore(deny)));
  setStoreFactory(async () => ({get: (_, fallback) => fallback, set: deny}));
  if (lines) fs.mkdirSync(output, {recursive: true});
  for (const lang of languages) {
    if (lines && !lines[lang].length) continue;
    const {lookup, db} = await openEngine(lang, assets);
    const tokenizerMode = tokenizerModes[lang];
    let handle: number | undefined;
    try {
      if (!lines) {
        if (lang === "zh") await checkMandarin({lookup, db});
        else await checkExamples(lang, {lookup, db});
        if (lang === "ja") {
          await checkGrammarLessons(root);
          await checkJapaneseDates({lookup, db});
        }
        if (notes) await checkNotePack(notes, lang, lookup, text => analyzeText(text, {tokenizerMode}), process.argv[4]);
        continue;
      }
      handle = fs.openSync(path.join(output, lang + ".tokens.jsonl"), "w");
      const summary = await scan(lang, lines[lang], text => analyzeText(text, {tokenizerMode}), lookup,
        line => fs.writeSync(handle, line),
        request => lang === "ja" ? japaneseLearningGloss(db, request) : chineseLearningGloss(db, request, appLanguage(lang)));
      fs.writeFileSync(path.join(output, lang + ".json"), JSON.stringify(summary) + "\n");
      console.log(JSON.stringify({lang, lines: summary.lines, ...summary.totals, hints: summary.hints,
        bigrams: summary.bigrams.length, compounds: summary.compounds.length}));
    } finally {
      if (handle !== undefined) fs.closeSync(handle);
      await db.close();
    }
  }
}

if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
