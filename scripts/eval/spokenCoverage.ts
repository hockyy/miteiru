/**
 * bun scripts/eval/spokenCoverage.ts translations.jsonl dist/coverage
 * bun scripts/eval/spokenCoverage.ts --examples
 *
 * Each row has a string id and a ja and/or yue translation. Use a separate output folder
 * per revision. Compare <language>.tokens.jsonl by id and review <language>.json.
 * Counts describe exact dictionary forms and how many subtitle hints fit the default
 * size limit. Inspect the gloss and the segmentation separately for accuracy.
 * Both the input and the reports can contain private dialogue. Keep them local.
 */
import fs from "node:fs";
import path from "node:path";
import {setStoreFactory} from "../../main/handler/common/storeHandlers";
import Japanese from "../../main/handler/japanese";
import {cantoneseEngine} from "../../main/handler/chinese";
import {analyzeText} from "../../main/handler/languages/analyzer";
import {cantoneseSpoken, japaneseSpoken} from "../../main/dictionary/spoken";
import {cantonesePhrases, japanesePhrases} from "../../main/dictionary/learnerPhrases";
import {normalizeChineseEntry} from "../../main/language/chineseEntries";
import {jyutpingBatch} from "../../main/language/jyutping";
import {getSubtitleLanguageSupport} from "../../renderer/components/Subtitle/subtitleLanguageSupport";
import {conversationFor, subtitlePhraseAt} from "../../renderer/components/Meaning/relatedPhrases";
import {defaultLearningStyling} from "../../renderer/utils/CJKStyling";
import {
  chineseLearningGloss, exactChineseEntries, exactJapaneseMatches, japaneseLearningGloss, queryChineseDictionary,
  sameKanaReading, searchJapanese, type LearningGlossRequest
} from "../../main/handler/languages/learningGlosses";
import {KvStore} from "../../main/headless/kvStore";
import {defaultAddonPath, loadAddon} from "../../main/headless/nativeAddon";
import {createNodeSys} from "../../main/headless/nodeSys";
import {Jieba} from "../../renderer/platform/backend/shims/jieba";
import {openReadOnlyTable} from "../../renderer/platform/backend/shims/level";
import {setSys} from "../../renderer/platform/backend/sys";

const languages = ["ja", "yue"] as const;
type Language = typeof languages[number];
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
  const lines: Record<Language, Line[]> = {ja: [], yue: []};
  const seen = {ja: new Set<string>(), yue: new Set<string>()};
  fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/).forEach((line, index) => {
    if (!line.trim()) return;
    const label = file + ":" + (index + 1);
    let row;
    try { row = JSON.parse(line); } catch { throw new Error(label + ": invalid JSONL"); }
    if (typeof row?.id !== "string" || !row.id.trim() || !languages.some(lang => row[lang] != null)) {
      throw new Error(label + ": expected a string id and ja or yue text");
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
  if (!lines.ja.length && !lines.yue.length) throw new Error("No translations supplied");
  return lines;
}

// No installed pack, profile, saved words or external server participates in this audit.
async function openEngine(lang: Language, assets: string) {
  const folder = path.join(assets, lang === "ja" ? "japanese/dict" : "cantonese/cantonese");
  const db = await openReadOnlyTable(path.join(folder, lang === "ja" ? "jmdict.pack" : "cantodict.pack"));
  if (lang === "ja") {
    Japanese.kuromojiDictPath = folder;
    Japanese.Dict.db = db;
  } else {
    cantoneseEngine.jieba = await Jieba.withDictFile(path.join(folder, "yue.jieba.txt"));
    cantoneseEngine.Dict.db = db;
  }
  const cache = new Map<string, Hit>();
  const lookup: Lookup = async word => {
    if (cache.has(word)) return cache.get(word);
    const entries = lang === "ja" ? await exactJapaneseMatches(db, word) : await exactChineseEntries(db, word, "yue");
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
  const support = getSubtitleLanguageSupport(lang);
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
      const phrase = subtitlePhraseAt(lang, tokens, i, meanings, budget);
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

/** Run the bundled examples against actual native boundaries and the staged dictionary packs. */
async function checkExamples(lang: Language, {db, lookup}: Awaited<ReturnType<typeof openEngine>>) {
  const entries = lang === "ja" ? japaneseSpoken : cantoneseSpoken;
  const phrases = lang === "ja" ? japanesePhrases : cantonesePhrases;
  const tokenizerMode = lang === "ja" ? "kuromoji" : "cantonese";
  const support = getSubtitleLanguageSupport(lang);
  for (const row of [...entries.values(), ...phrases.values()]) {
    const {surface, reading, example, hint} = row;
    const tokens = await analyzeText(example, {tokenizerMode});
    const parts = "parts" in row && row.parts || [surface];
    const index = tokens.findIndex((_, i) => parts.every((part, j) => tokens[i + j]?.origin === part));
    if (index < 0 || tokens.map(t => t.origin).join("") !== example) {
      throw new Error(surface + " failed to tokenize in " + example);
    }
    const popup = lang === "ja" ? await searchJapanese(db, surface, 5) : await queryChineseDictionary(db, surface, 5, "yue");
    if ("meaning" in row) {
      if (await lookup(surface) !== "spoken" || popup[0]?.id !== "miteiru:" + lang + ":" + surface) {
        throw new Error(surface + " is missing or already present in the upstream pack");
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
      if (row.parts) {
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
        continue;
      }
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
  }
  console.log(lang, entries.size, "spoken examples and", phrases.size, "pack phrases passed");
}

async function main() {
  const [input, output] = process.argv.slice(2);
  const examples = input === "--examples";
  if (!examples && (!input || !output)) throw new Error("Usage: bun scripts/eval/spokenCoverage.ts INPUT.jsonl OUT_DIR | --examples");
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
    const tokenizerMode = lang === "ja" ? "kuromoji" : "cantonese";
    let handle: number | undefined;
    try {
      if (!lines) {
        await checkExamples(lang, {lookup, db});
        continue;
      }
      handle = fs.openSync(path.join(output, lang + ".tokens.jsonl"), "w");
      const summary = await scan(lang, lines[lang], text => analyzeText(text, {tokenizerMode}), lookup,
        line => fs.writeSync(handle, line),
        request => lang === "ja" ? japaneseLearningGloss(db, request) : chineseLearningGloss(db, request, "yue"));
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
