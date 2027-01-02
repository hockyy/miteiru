import {convertOpencc} from "#miteiru/opencc";
import {isKana, isKanji, toHiragana, toKatakana} from "../../language/wanakana";
import {japaneseSearchCandidates, kanjiBeginning, readingBeginning, type JmdictWord} from "../../dictionary/jmdictDb";
import {chineseSearchCandidates, wordsForIds, type ChineseEntry} from "../../dictionary/chineseDictionaryDb";
import {otherForms} from "../../language/cantoneseVariants";
import {usualCantonese} from "../../language/cantoneseSpelling";
import {cantoneseSpellingAliases, japaneseSpellingAliases, mandarinVariants} from "../../dictionary/studyPacks";
import {mandarinSensePriority, spokenHint, withChineseSpoken, withJapaneseSpoken} from "../../dictionary/spoken";
import {adjectiveHint, cantoneseSubtitleHint, japaneseSubtitleHint, mandarinSubtitleHint} from "../../dictionary/learningHints";
import {valuesWithPrefix, type DictionaryDb} from "../../dictionary/levelDictionary";
import {cantoneseSensePriority, normalizeChineseEntry, rankChineseEntries, resolveChineseReference, shortSense, type ChineseEntryView, type ChineseMatch} from "../../language/chineseEntries";
import {rankJapaneseEntries, rankSenses, senseForUse, type SenseContext} from "../../language/japaneseSenses";
import {japaneseUse} from "../../language/japaneseUses";
import {katakanaHeadword, mimeticSpellings} from "../../language/katakanaWords";
import {doubledJyutping, doubledPinyin, undoubled} from "../../language/doubledWords";
import {inflectedVerbHint} from "./inflectedVerbHint";
import {kanjiNumeralHint} from "../../language/japaneseNumbers";

/** One word to gloss under a learning-mode subtitle: its dictionary form and (Japanese) reading. */
export interface LearningGlossRequest {
  target: string;
  reading?: string;
  /** Lemma reading when the surface inflection has different okurigana. */
  baseReading?: string;
  /** Japanese: the token's part of speech (IPADIC, 名詞-接尾-人名), so the gloss fits its use. */
  pos?: string;
  /** A bounded cue such as "praise" for 好正 or "comments" for 发弹幕. */
  usage?: string;
  /** Japanese: which reviewed use the word has in its line (japaneseUseIndex). */
  use?: number;
}

// Token readings keep ー (こーひー) while JMdict may not, so compare both spelled out (こうひい).
export const sameKanaReading = (left: string, right: string): boolean =>
  toHiragana(toKatakana(left)) === toHiragana(toKatakana(right));

// Words used only attached to another: 人 read じん "-ian", 人 read にん (counter), 前 read ぜん "previous".
const AFFIX_POS = new Set(["pref", "suf", "ctr", "n-pref", "n-suf"]);
// Grammar uses that make a kana query mean this word: ている (居る), てくれる (呉れる), pronouns.
const GRAMMAR_POS = new Set(["pn", "aux", "aux-v", "aux-adj", "cop"]);

/**
 * Orders dictionary matches for a query, the word most likely meant first:
 * 1. spelled or read exactly as the query, 2. that exact spelling or reading is common,
 * 3. a standalone word rather than an affix or counter (人 → ひと, not じん "-ian"),
 * 4. the query is the word's main spelling (尤も "but then", not 最も "most" also spelled 尤も),
 * 5. any spelling or reading is common.
 * Then, for kana queries, words with a grammar use (いる → 居る, くれる → 呉れる) and the most
 * senses (とる → 取る, こと → 事); then the shorter headword (人形 before 人工知能); then JMdict
 * order, which lists the native word first (心 → こころ, 金 → かね). Duplicates are dropped.
 * Measured on 167 frequent lookups: scripts/evaluateJmdictRanking.ts.
 */
export const rankJapaneseMatches = (matches: JmdictWord[], query: string): JmdictWord[] => {
  const unique = new Map<string, JmdictWord>();
  for (const word of matches) unique.set(word.id, word);
  const kanaQuery = isKana(query);
  const score = (word: JmdictWord): number[] => {
    let exact = false;
    let commonExact = false;
    let common = false;
    let shortest = Infinity;
    for (const forms of [word.kanji, word.kana]) {
      for (const form of forms) {
        shortest = Math.min(shortest, form.text.length);
        if (form.common) common = true;
        if (form.text === query) {
          exact = true;
          if (form.common) commonExact = true;
        }
      }
    }
    const firstPos = word.sense[0]?.partOfSpeech ?? [];
    const affixOnly = firstPos.length > 0 && firstPos.every((pos) => AFFIX_POS.has(pos));
    const mainSpelling = (word.kanji[0] ?? word.kana[0])?.text === query || word.kana[0]?.text === query;
    const grammar = kanaQuery && word.sense.some((sense) => sense.partOfSpeech.some((pos) => GRAMMAR_POS.has(pos)));
    return [
      exact ? 1 : 0,
      commonExact ? 1 : 0,
      affixOnly ? 0 : 1,
      mainSpelling ? 1 : 0,
      common ? 1 : 0,
      grammar ? 1 : 0,
      kanaQuery ? word.sense.length : 0,
      -shortest,
      -Number(word.id)
    ];
  };
  const scored = Array.from(unique.values(), (word) => ({word, score: score(word)}));
  scored.sort((a, b) => {
    for (let i = 0; i < a.score.length; i++) {
      if (a.score[i] !== b.score[i]) return b.score[i] - a.score[i];
    }
    return 0;
  });
  return scored.map(({word}) => word);
};

// Index keys are <text>-<id>. A plain prefix read is capped and can miss
// exact matches (いい has eight archaic entries before the common one).
async function japaneseHeadwords(db: DictionaryDb, query: string) {
  const entries = (await Promise.all([readingBeginning(db, `${query}-`), kanjiBeginning(db, `${query}-`)])).flat();
  return withJapaneseSpoken(entries, query);
}

// Shift-click and manual search start with the actual subtitle text. Keep
// exact dictionary spellings first and try only one reviewed variant.
function japaneseAlias(query: string, entries: JmdictWord[]) {
  const alias = japaneseSpellingAliases.get(query);
  if (alias && !entries.some(e => e.kanji.some(k => k.text === query) || e.kana.some(k => k.text === query))) return alias;
}

export const exactJapaneseMatches = async (db: DictionaryDb, query: string) => {
  const entries = await japaneseHeadwords(db, query);
  const alias = japaneseAlias(query, entries);
  return alias ? japaneseHeadwords(db, alias) : entries;
};

const isHeadword = (word: JmdictWord, text: string) => word.kanji.some((form) => form.text === text) || word.kana.some((form) => form.text === text);
const kanjiOf = (text: string) => [...text].filter((character) => isKanji(character)).join("");

/** A word that JMdict files under another spelling. */
export interface OtherSpelling {
  word: string;
  entries: JmdictWord[];
  /** Written in katakana for effect, so the tokenizer's part of speech says nothing. */
  katakana?: boolean;
}

/**
 * The headword of a word that JMdict files under another spelling: オマエ for お前, お客 for 客, 差しのべる for 差し伸べる,
 * 何らかの for 何らか and ピタッ for ぴたっと. Any entry of its own stays, except for the katakana words in
 * katakanaWords.ts. Other katakana is mostly a name and finds nothing.
 */
export const otherJapaneseSpelling = async (db: DictionaryDb, word: string, reading: string, entries: JmdictWord[], pos = ""): Promise<OtherSpelling | undefined> => {
  const find = async (other: string, fits: (entry: JmdictWord) => boolean = () => true) => {
    if (other === word || !other) return;
    const found = (await exactJapaneseMatches(db, other)).filter((entry) => isHeadword(entry, other) && fits(entry));
    return found.length ? {word: other, entries: found} : undefined;
  };
  const headword = katakanaHeadword(word);
  if (headword) {
    const found = await find(headword, (entry) => isKana(headword) || entry.kana.some(({text}) => sameKanaReading(text, word))) ?? await find(headword);
    return found && {...found, katakana: true};
  }
  if (entries.length) return;
  if (isKana(word) && /^[ァ-ヺー]/u.test(word)) {
    for (const other of mimeticSpellings(word)) {
      const found = await find(other, (entry) => entry.sense[0].misc.includes("on-mim"));
      if (found) return {...found, katakana: true};
    }
    // ウレシイ and ムズカシイ. A name doesn't end like an adjective of four kana.
    const adjective = /^[ァ-ヺー]{3,}イ$/u.test(word) && await find(toHiragana(word), (entry) => entry.sense[0].partOfSpeech.includes("adj-i") && entry.kana.some((kana) => kana.common));
    return adjective ? {...adjective, katakana: true} : undefined;
  }
  const kanji = kanjiOf(word);
  if (kanji && reading.length > 2) {
    const found = await find(toHiragana(reading, {convertLongVowelMark: false}), (entry) => entry.kanji.some((form) => kanjiOf(form.text).startsWith(kanji)));
    if (found) return found;
  }
  // 何らかの and ちらりと, but にわたる is no 庭.
  const ending = pos.startsWith("助詞") ? undefined : /^(.{2,})(?:の|に|と)$/u.exec(word)?.[1] ?? /^(.*\p{Script=Han}.*)たる$/u.exec(word)?.[1];
  return ending && await find(ending) || (/^[おご御]./u.test(word) ? await find(word.slice(1), (entry) => entry.sense.some((sense) => sense.partOfSpeech.some((tag) => /^(?:n|vs|adj-na|adj-no)$/.test(tag)))) : undefined);
};

/**
 * Dictionary search results for `query`, best first: every word read exactly `query`, `limit` more
 * whose reading starts with it (all when negative), and every word whose spelling starts with it.
 */
export const searchJapanese = async (db: DictionaryDb, query: string, limit = -1) => {
  const entries = withJapaneseSpoken(await japaneseSearchCandidates(db, query, limit), query);
  const alias = japaneseAlias(query, entries);
  if (alias) return rankJapaneseMatches([...await japaneseHeadwords(db, alias), ...entries], alias);
  return rankJapaneseMatches(entries, query);
};

/**
 * The entry a learning word refers to: preferably one spelled `target` and read `reading` (数 read
 * かず is "number", not the 数 read しばしば), else the first spelled `target` or read `reading`.
 */
export const findJapaneseEntry = (entries: JmdictWord[], target: string, reading: string) => {
  const spelled = (word: JmdictWord) => word.kanji.some((kanji) => kanji.text === target);
  const read = (word: JmdictWord) => word.kana.some((kana) => sameKanaReading(kana.text, reading));
  // In a kana inflection やって the surface reading differs from the dictionary
  // form やる. Match the exact kana lemma too, even if it has no kanji spelling.
  return entries.find((word) => spelled(word) && read(word))
    ?? entries.find((word) => spelled(word) || read(word) || word.kana.some(form => form.text === target));
};

/** The first gloss of `entry`'s best sense in `context` (its first sense without one), without parenthesised notes. */
const firstGloss = (entry: JmdictWord | undefined, context?: SenseContext) => {
  if (!entry) return "";
  const hint = spokenHint(entry.id);
  if (hint) return hint;
  const sense = context ? rankSenses(entry, context)[0] : entry.sense[0];
  // Some notes contain a nested pair of parentheses (e.g. 犬's taxonomy).
  return (sense?.gloss[0]?.text ?? "").replace(/\((?:[^()]|\([^()]*\))*\)/g, "").replace(/\s+/g, " ").trim();
};

export const pickJapaneseGloss = (entries: JmdictWord[], target: string, reading: string): string =>
  firstGloss(findJapaneseEntry(entries, target, reading));

// Words read when nothing is spelled exactly `target` (成 read なる finds 成る); enough to reach the
// okurigana spellings, which sort before other kanji after `target`.
const SPELLING_PREFIX_FALLBACK = 200;

/**
 * Gloss for a Japanese learning word. Candidates are the words spelled or read exactly `target`;
 * only when none fits are words whose spelling starts with `target` read, and then a bounded number.
 * `queryJapanese` reads all of those (817 entries for 人), which only its search results need.
 */
export const japaneseLearningGloss = async (
  db: DictionaryDb,
  {target, reading = "", baseReading = reading, pos = "", usage, use}: LearningGlossRequest
): Promise<string> => {
  if (!target || target === "*") return "";
  if (pos === "名詞-数") {
    const number = kanjiNumeralHint(target);
    if (number) return number;
  }
  const own = await exactJapaneseMatches(db, target);
  target = japaneseAlias(target, own) ?? target;
  // The hints below go by the spelling in the line first: サビ is a chorus, and 錆 rust.
  const {word: headword, entries: exact, katakana} = await otherJapaneseSpelling(db, target, baseReading, own, pos) ?? {word: target, entries: own};
  const context: SenseContext | undefined = pos || katakana ? {pos, surface: headword, reading: baseReading, use, anyPos: katakana} : undefined;
  const elsewhere = context && await senseForUse(context, (word) => exactJapaneseMatches(db, word));
  // With the token's part of speech the entry that fits its use wins: さん the name suffix, not 酸 "acid".
  const ranked = context ? rankJapaneseEntries(exact, {base: headword, reading: baseReading, context}) : rankJapaneseMatches(exact, headword);
  const entry = elsewhere ?? findJapaneseEntry(ranked, headword, baseReading);
  const short = context && japaneseUse(context)?.hint;
  if (short) return /(?:な[いかくけ]|ませ|ぬ$|ず$|ん$)/.test(reading) ? short[1] ?? short[0] : short[0];
  if (entry) {
    if (pos.startsWith("形容詞-自立")) {
      const inflected = adjectiveHint(entry, target, reading, usage);
      if (inflected) return inflected;
    }
    const specific = spokenHint(entry.id) ?? japaneseSubtitleHint(target, reading, pos, usage) ?? (katakana ? japaneseSubtitleHint(headword, reading, pos, usage) : undefined);
    // Empty and hungry are state descriptions with their own negative forms.
    if (specific && (target === "空く" && !/^to open/.test(firstGloss(entry, context)) || (target === "減る" && usage === "hungry"))) return specific;
    const hint = specific ?? firstGloss(entry, context);
    return pos === "動詞-自立" ? inflectedVerbHint(entry, target, reading, hint) ?? hint : hint;
  }
  // Spellings start with kanji; a kana word (a name, slang) missing from JMdict has nothing to find.
  if (![...target].some((character) => isKanji(character))) return "";
  const prefixed = await kanjiBeginning(db, target, SPELLING_PREFIX_FALLBACK);
  return pickJapaneseGloss(rankJapaneseMatches([...exact, ...prefixed], target), target, reading);
};

/** Orders `queryChinese` results: duplicates removed, shortest headword first, then most meanings. */
export const rankChineseMatches = (matches: any[], cantoneseQuery?: string) => {
  // Distinct storage keys can still carry the same original dictionary ID.
  const seen = new Set();
  const priority = new Map<string, number>();
  const unique = [];
  for (let i = matches.length - 1; i >= 0; i--) {
    const entry = matches[i];
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    unique.push(entry);
    if (cantoneseQuery && entry.content === cantoneseQuery) {
      priority.set(entry.id, cantoneseSensePriority(normalizeChineseEntry(entry)));
    } else if (!cantoneseQuery && mandarinSensePriority(entry.id)) {
      priority.set(entry.id, 1);
    }
  }
  return unique.reverse().sort((a, b) => {
    if (a.content.length !== b.content.length) return a.content.length - b.content.length;
    const bySense = (priority.get(b.id) ?? 0) - (priority.get(a.id) ?? 0);
    if (bySense) return bySense;
    if (a.meaning.length !== b.meaning.length) return b.meaning.length - a.meaning.length;
    return a.content < b.content ? -1 : 1;
  });
};

async function exactRows(db: DictionaryDb, word: string) {
  const ids = await valuesWithPrefix(db, `indexes/${word}-`);
  return wordsForIds(db, [...new Set(ids)]);
}

// Some editions of CC-CEDICT index only one Traditional spelling, e.g.
// 心裡 but not 心裏. Prefer any exact entry, including a newer dictionary's.
// A reviewed spelling falls back to the same word in another script. So does
// any other word of two characters or more that isn't listed itself: 奇蹟 and
// 奇跡 are both 奇迹. A single character could be a different word there, and
// 三臺 (three of a machine) isn't the county of 三台.
/** 傾偈 for 傾計, and 唔係 for 唔系: a word typed with a character of the same sound. */
const usualSpelling = (query: string) => {
  const usual = usualCantonese(query);
  return usual === query ? undefined : usual;
};

async function includeChineseSupplements(db: DictionaryDb, entries: ChineseEntry[], query: string, language: string) {
  const results = withChineseSpoken(entries, query, language);
  const listed = results.some(entry => entry.content === query || entry.simplified === query);
  if (listed) return results;
  const reviewed = language === "yue" ? cantoneseSpellingAliases.get(query) : language === "zh-CN" ? mandarinVariants.get(query) : undefined;
  const key = reviewed ?? (language === "zh-CN" ? await simplifiedSpelling(query) : language === "yue" ? await otherCantoneseForm(db, query) ?? usualSpelling(query) : undefined);
  const base = undoubled(query);
  if (base) {
    const doubled = key && (await exactRows(db, key)).some(entry => entry.simplified === key) ? [] : await doubledEntries(db, query, base, language);
    if (doubled.length) return [...doubled, ...results];
  }
  if (!key) return results;
  const aliases = withChineseSpoken(await exactRows(db, key), key, language)
    .filter(entry => (entry.simplified === key || entry.content === key) && (reviewed || !normalizeChineseEntry(entry)?.properNoun))
    .map(entry => language === "yue" ? {...entry, content: query} : {...entry, content: query, simplified: entry.simplified ?? key});
  return [...aliases, ...results];
}

/** 开开心心 has the meaning of 开心, said with more feeling, and each of its syllables twice. */
async function doubledEntries(db: DictionaryDb, word: string, base: string, language: string): Promise<ChineseEntry[]> {
  const twice = (form: string) => Array.from(form, (char) => char + char).join("");
  const read = (reading: string) => {
    const syllables = reading.trim().split(/\s+/);
    if (syllables.length !== 2) return reading;
    const all = syllables.flatMap((syllable) => [syllable, syllable]);
    return ((language === "yue" ? doubledJyutping(word, all) : doubledPinyin(word, all)) ?? all).join(" ");
  };
  const entries = await includeChineseSupplements(db, await exactRows(db, base), base, language);
  return entries.filter((entry) => (entry.content === base || entry.simplified === base) && !normalizeChineseEntry(entry)?.properNoun)
    .map((entry) => {
      const view = normalizeChineseEntry(entry)!;
      return {
        ...entry, content: entry.content === base ? word : twice(view.traditional),
        ...(entry.simplified ? {simplified: entry.simplified === base ? word : twice(view.simplified)} : {}),
        ...(view.pinyin.length && language !== "yue" ? {pinyin: view.pinyin.map(read)} : {}),
        ...(view.jyutping.length ? {jyutping: view.jyutping.map(read)} : {})
      };
    });
}

async function simplifiedSpelling(word: string) {
  if (!/^\p{Script=Han}{2,}$/u.test(word)) return;
  const [simplified] = await convertOpencc("t2s", [word]);
  return simplified === word ? undefined : simplified;
}

/** 說 for 説 and 户口 for 戶口: the spelling that CantoDict or the spoken pack lists. */
async function otherCantoneseForm(db: DictionaryDb, word: string) {
  for (const form of otherForms(word)) {
    if (withChineseSpoken(await exactRows(db, form), form, "yue").some((entry) => entry.content === form)) return form;
  }
}

/** Chinese dictionary matches for `query`, as the meaning panel searches them. */
export const queryChineseDictionary = async (db: DictionaryDb, query: string, limit: number, languageCode = "zh-CN") =>
  rankChineseMatches(await includeChineseSupplements(db, await chineseSearchCandidates(db, query, limit), query, languageCode),
    languageCode === "yue" ? query : undefined);

/** The longest hint a subtitle word gets; a longer first meaning is cut at a word, with "…". */
export const CHINESE_HINT_LENGTH = 24;

/** A hint from an entry's senses: the first part of a sense that fits, else the first one cut short. */
export const chineseHint = (entry: Pick<ChineseEntryView, "senses">, cantonese = false): string => {
  // Nested CantoDict rows can contain a bare cross-reference (e.g. 天干地支)
  // or its Jyutping. Don't select that fragment just because it is short.
  const parts = entry.senses.map(shortSense).filter(part => part && (!cantonese ||
    (/[a-z]/i.test(part) && !/^(?:see(?: also)?|[a-z]+[1-6](?:\s*[a-z]+[1-6])*)[.、]?$/i.test(part))));
  const fitting = parts.find((part) => part.length <= CHINESE_HINT_LENGTH);
  if (fitting) return fitting;
  const first = parts[0] ?? "";
  if (!first) return "";
  const cut = first.slice(0, CHINESE_HINT_LENGTH);
  const space = cut.lastIndexOf(" ");
  return `${(space > 8 ? cut.slice(0, space) : cut).trim()}…`;
};

const chineseViews = (entries: any[]) => entries.map(normalizeChineseEntry).filter((entry): entry is ChineseEntryView => entry !== null);

/**
 * A short meaning of the entry that best matches `target` (rankChineseEntries: a headword that is
 * `target`, not only a surname, the most senses). It used to keep only meanings of at most 10
 * characters, so 没想到 ("didn't expect"), 玉皇大帝, 龙王, 飲茶 and 咗 got none.
 */
export const pickChineseGloss = (entries: any[], target: string, {cantonese = false}: {cantonese?: boolean} = {}): string => {
  for (const entry of rankChineseEntries(chineseViews(entries), {word: target, script: cantonese ? "traditional" : undefined, cantonese})) {
    const hint = spokenHint(entry.id) ?? chineseHint(entry, cantonese);
    if (hint) return hint;
  }
  return "";
};

/** Every entry whose headword (either form) is exactly `word`: index keys are `indexes/<form>-<id>`. */
export const exactChineseEntries = async (db: DictionaryDb, word: string, languageCode = "zh-CN"): Promise<any[]> => {
  if (!word) return [];
  return includeChineseSupplements(db, await exactRows(db, word), word, languageCode);
};

export const exactChineseViews = async (db: DictionaryDb, word: string, languageCode = "zh-CN") =>
  chineseViews(await exactChineseEntries(db, word, languageCode));

export const chineseLearningGloss = async (db: DictionaryDb, {target, usage}: LearningGlossRequest, languageCode = "zh-CN"): Promise<string> => {
  if (!target) return "";
  const cantonese = languageCode === "yue";
  const alias = cantonese && cantoneseSpellingAliases.get(target);
  // Current CantoDict spellings win. For a variant, use the canonical
  // expression for both the dictionary match and its short teaching hint.
  if (alias && !(await exactRows(db, target)).some(e => e.content === target || e.simplified === target)) target = alias;
  const match: ChineseMatch = {word: target, script: cantonese ? "traditional" : undefined, cantonese, usage};
  const lookup = (word: string) => exactChineseViews(db, word, languageCode);
  for (const entry of rankChineseEntries(await lookup(target), match)) {
    if (cantonese) {
      const hint = cantoneseSubtitleHint(target, usage, spokenHint(entry.id));
      if (hint) return hint;
    } else if (languageCode === "zh-CN") {
      const hint = mandarinSubtitleHint(target, usage, spokenHint(entry.id));
      if (hint) return hint;
    }
    const resolved = await resolveChineseReference(entry, match, lookup);
    const hint = spokenHint(resolved?.entry_id ?? entry.id) ?? chineseHint(resolved ?? entry, cantonese);
    if (hint) return hint;
  }
  return "";
};

/** The first part of a Vietnamese meaning that fits below a word (≤ 15 characters). The usual meaning comes first. */
export const pickVietnameseGloss = (meaning: string): string => {
  const cleaned = meaning.replace(/\([^)(]*\)/g, "").trim().replace(/\[[^\][]*]/g, "").trim();
  return cleaned.split(/[,;]/).map((part) => part.trim()).find((part) => part !== "" && part.length <= 15) ?? "";
};

/** Glosses for a batch of words; a failed lookup yields "" rather than failing the batch. */
export const glossAll = (
  requests: LearningGlossRequest[],
  gloss: (request: LearningGlossRequest) => Promise<string> | string
): Promise<string[]> => Promise.all((Array.isArray(requests) ? requests : []).map(async (request) => {
  try {
    return await gloss(request ?? {target: ""});
  } catch {
    // A lookup or its failure can contain a word from a private practice review.
    return "";
  }
}));
