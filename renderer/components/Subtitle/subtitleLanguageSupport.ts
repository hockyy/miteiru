import {isHiragana, isKatakana} from "../../../main/language/wanakana";
import {cantoneseUsage} from "../../../main/language/cantoneseUsage";
import {cantoneseLoanContext} from "../../../main/language/jyutpingReading";
import {japaneseBaseReading, japaneseUsage} from "../../../main/language/japaneseUsage";
import {besideWord, japaneseUseIndex} from "../../../main/language/japaneseUses";
import {katakanaHeadword} from "../../../main/language/katakanaWords";
import {mandarinUsage} from "../../../main/language/mandarinUsage";
import {languageCodes} from "../../languages/manifest";
import {escapeHtml} from "../../utils/html";
import type {Line, SubtitleContainer} from "./DataStructures";

export type TokenizeMiteiru = (text: string) => Promise<any[]>;

/** A word to gloss (main's LearningGlossRequest): dictionary form plus, for Japanese, its reading and part of speech. */
interface LearningLookup {
  target: string;
  reading?: string;
  baseReading?: string;
  pos?: string;
  usage?: string;
  use?: number;
}

interface SubtitleLanguageSupport {
  // IPC channel answering a batch of lookups with one short gloss each.
  glossChannel: string;
  // The word a token counts as in the subtitle's frequency table.
  frequencyKey: (token: any) => string;
  // What to look up for a token, or null for words that get no gloss.
  lookup: (token: any, tokens?: readonly {origin: string; part?: string}[], index?: number) => LearningLookup | null;
}

// Languages whose words are counted and looked up by their surface form.
const surfaceFormSupport = (glossChannel: string): SubtitleLanguageSupport => ({
  glossChannel,
  frequencyKey: (token) => token.origin,
  lookup: (token) => (token.origin ? {target: token.origin} : null)
});

const subtitleLanguageSupportByLang: Record<string, SubtitleLanguageSupport> = {
  [languageCodes.japanese]: {
    glossChannel: "learningGlossesJapanese",
    frequencyKey: (token) => token.basicForm,
    lookup: (token, tokens, index = 0) => {
      const target = token.basicForm;
      if (!target || target === "*") return null;
      // This short form of かもしれない can carry the whole predicate.
      if (target === "かも" && token.pos?.startsWith("助詞")) {
        return {target, reading: token.hiragana ?? target, pos: token.pos};
      }
      // The clipped ちょっと in ちょ、待って is a reaction, unlike
      // the suffix in 見せてちょ or a syllable in a longer word.
      if (target === "ちょ" && token.origin === target && tokens &&
          (!index || /^[、。！？…]$/.test(tokens[index - 1].origin)) &&
          /^(?:[、。！？…]|待|まって)/.test(tokens[index + 1]?.origin ?? "")) {
        return {target, reading: target, pos: "感動詞", usage: "wait"};
      }
      // Keep particles, suffixes and auxiliaries quiet. Short words also include
      // ゲーム, まじで and レイド, which have useful dictionary definitions.
      if (target.length <= 3 && (isHiragana(target) || isKatakana(target))) {
        // A clipped syllable such as ほ can be analyzed as ほる "to dig".
        if (token.origin?.length === 1 && (isHiragana(token.origin) || isKatakana(token.origin))) return null;
        const connector = token.pos === "接続詞" && (target === "てか" || target === "つまり");
        if (!connector && (target.length < 2 || !/^(その他|感動詞|副詞|名詞-(一般|サ変接続|形容動詞語幹|代名詞)|形容詞-自立|動詞-自立)(-|$)/.test(token.pos ?? ""))) return null;
      }
      // The part of speech picks the entry and sense that fit the line's use of the word.
      const sense = tokens && japaneseUsage(tokens, index, target);
      // Cache one and several separately, including contextual counters
      // such as 一枚 of bread (slice) and 二枚 of tickets (tickets).
      const usage = token.pos === "名詞-接尾-助数詞" && /^[一1１]$/.test(tokens?.[index - 1]?.origin ?? "")
        ? (sense ? sense + "One" : "one") : sense;
      const baseReading = target !== token.origin && japaneseBaseReading(token, target);
      const use = tokens && japaneseUseIndex({pos: token.pos, surface: katakanaHeadword(target) ?? target, written: token.origin,
        reading: token.hiragana ?? "", ...besideWord((at) => tokens[at]?.origin, index)});
      return {
        target, reading: token.hiragana ?? "",
        ...(baseReading ? {baseReading} : {}),
        ...(typeof token.pos === "string" && token.pos ? {pos: token.pos} : {}),
        ...(usage ? {usage} : {}),
        ...(use === undefined ? {} : {use})
      };
    }
  },
  [languageCodes.mandarin]: {
    ...surfaceFormSupport("learningGlossesChinese"),
    lookup: ({origin}, tokens, index = 0) => {
      if (!origin) return null;
      const usage = tokens && mandarinUsage(tokens, index);
      return usage ? {target: origin, usage} : {target: origin};
    }
  },
  [languageCodes.cantonese]: {
    ...surfaceFormSupport("learningGlossesChinese"),
    frequencyKey: (token) => token.basicForm || token.origin,
    // 左 typed for 咗 is looked up as 咗.
    lookup: ({origin, basicForm}, tokens, index = 0) => {
      const target = basicForm || origin;
      if (!target) return null;
      if (tokens?.[index] && /^[A-Za-z]+$/.test(target) && !cantoneseLoanContext(tokens, index)) return null;
      const usage = tokens && cantoneseUsage(tokens, index);
      return usage ? {target, usage} : {target};
    }
  },
  [languageCodes.vietnamese]: surfaceFormSupport("learningGlossesVietnamese")
};

export const getSubtitleLanguageSupport = (language: string) => subtitleLanguageSupportByLang[language];

/** Whether a word is saved as Learning or Known, by the class its level gives it. */
export const hasLevel = (word: string, getLearningStateClass?: (word: string) => string) => /^state[12]$/.test(getLearningStateClass?.(word) ?? "");

export const isLearningSubtitleLanguage = (language: string) => Boolean(getSubtitleLanguageSupport(language));

// Glosses already fetched during one subtitle's processing, by target and reading.
type GlossCache = Map<string, string>;

// Cache a word's uses separately (好正 "awesome" vs. 正喺度 "currently").
const glossKey = ({target, reading, baseReading, pos = "", usage, use}: LearningLookup) => {
  let key = reading === undefined ? target : `${target}\u0000${reading}\u0000${pos}`;
  if (baseReading) key += `\u0000base=${baseReading}`;
  if (use !== undefined) key += `\u0000use=${use}`;
  return usage ? `${key}\u0000${usage}` : key;
};

// A dictionary refresh invalidates older work before its replacement is ready. All learning paths
// share this guard, including an initial subtitle analysis that is still running in the background.
const lineRevisions = new WeakMap<Line, number>();
// Keep only the keys contributed by a line, including repeats. A separate hash table per cue
// would duplicate the subtitle's frequency index for the entire lifetime of the video.
const countedLines = new WeakMap<Map<string, number>, WeakMap<Line, string[]>>();

export interface AiSubtitleRetokenization {
  from: number;
  to: number;
  text: string;
  tokens: any[];
}

type AiLineAnalysis = {fingerprint: string; tokens: any[]};
const aiLineAnalysis = new WeakMap<Line, AiLineAnalysis>();
const comparableText = (text: string) => text.normalize('NFC').replace(/\s+/gu, '');
const copyTokens = (tokens: readonly any[]) => tokens.map((token) => ({...token,
  ...(Array.isArray(token.separation) ? {separation: token.separation.map((part) => ({...part}))} : {})}));

/** Manual definitions win; contextual AI glosses otherwise describe this occurrence of the word. */
const suppliedMeaning = (token: any): string | undefined => {
  if (token.userDictionarySource === 'manual' && typeof token.userDictionaryMeaning === 'string') return token.userDictionaryMeaning;
  if (typeof token.contextMeaning === 'string') return token.contextMeaning;
  if (typeof token.userDictionaryMeaning === 'string' && token.userDictionaryMeaning) return token.userDictionaryMeaning;
  return token.aiRetokenized ? '' : undefined;
};

/** Preserve AI boundaries while replacing stale dictionary provenance with the current overlay. */
const withCurrentDictionary = (tokens: readonly any[], current: readonly any[], removeStale = false) => {
  const overrides = new Map(current.filter((token) => token?.userDictionaryId || token?.userDictionaryMeaning)
    .map((token) => [token.origin, token]));
  return copyTokens(tokens).map((token) => {
    const custom = overrides.get(token.origin);
    if (removeStale) for (const key of Object.keys(token)) if (key.startsWith('userDictionary')) delete token[key];
    return custom ? {...token, ...custom, contextMeaning: token.contextMeaning, aiRetokenized: true, origin: token.origin} : token;
  });
};

export const invalidateLearningLines = (lines: readonly Line[]) => {
  for (const line of lines) lineRevisions.set(line, (lineRevisions.get(line) ?? 0) + 1);
};

const subtractFrequency = (frequency: Map<string, number>, words: string[] | undefined) => {
  if (!words) return;
  for (const word of words) {
    const remaining = (frequency.get(word) ?? 0) - 1;
    if (remaining > 0) frequency.set(word, remaining);
    else frequency.delete(word);
  }
};

/** Drop cues replaced by newly merged transcription boundaries, including any work still in flight. */
export const releaseLearningLines = (lines: readonly Line[], frequency: Map<string, number>) => {
  invalidateLearningLines(lines);
  const counted = countedLines.get(frequency);
  for (const line of lines) {
    subtractFrequency(frequency, counted?.get(line));
    counted?.delete(line);
  }
};

const commitLineFrequency = (line: Line, tokens: any[], support: SubtitleLanguageSupport, frequency: Map<string, number>) => {
  let counted = countedLines.get(frequency);
  if (!counted) {
    counted = new WeakMap();
    countedLines.set(frequency, counted);
  }
  subtractFrequency(frequency, counted.get(line));
  const next = new Array<string>(tokens.length);
  for (let index = 0; index < tokens.length; index++) {
    const word = support.frequencyKey(tokens[index]);
    next[index] = word;
    frequency.set(word, (frequency.get(word) ?? 0) + 1);
  }
  counted.set(line, next);
};

/** Apply validated cue analyses together, without waiting on another tokenizer or gloss request. */
export const applyAiSubtitleRetokenizations = (subtitle: SubtitleContainer, analyses: readonly AiSubtitleRetokenization[]): number => {
  const support = getSubtitleLanguageSupport(subtitle.language);
  if (!support || !analyses.length || !subtitle.lines.length) return 0;
  // A line that crosses a context window comes back once per window, clipped differently and often
  // split differently. Keep one analysis per line: the one that saw the most of it, the later one on
  // a tie. Applying the same list twice then changes nothing. Applying both would make each pass
  // switch between them, and the change listener that applies analyses would recurse until the
  // stack overflows.
  const chosen = new Map<Line, AiSubtitleRetokenization>();
  for (const analysis of analyses) {
    if (!analysis || !Number.isFinite(analysis.from) || !Number.isFinite(analysis.to) || analysis.to <= analysis.from
      || typeof analysis.text !== 'string' || !Array.isArray(analysis.tokens) || !analysis.tokens.length || analysis.tokens.length > 500) continue;
    const text = comparableText(analysis.text);
    if (!text || analysis.tokens.some((token) => !token || typeof token.origin !== 'string')
      || comparableText(analysis.tokens.map((token) => token.origin).join('')) !== text) continue;
    // The forecast can clip a long cue to its context window. It still must belong to exactly
    // this live line, with identical text; a result from a replaced transcript cannot apply.
    let low = 0;
    let high = subtitle.lines.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (subtitle.lines[middle].timeStart <= analysis.from + 1) low = middle;
      else high = middle - 1;
    }
    const line = subtitle.lines[low];
    if (line.timeStart > analysis.from + 1 || line.timeEnd + 1 < analysis.to || comparableText(line.text) !== text) continue;
    const previous = chosen.get(line);
    if (!previous || analysis.to - analysis.from >= previous.to - previous.from) chosen.set(line, analysis);
  }
  let changed = 0;
  for (const [line, analysis] of chosen) {
    const fingerprint = JSON.stringify(analysis.tokens);
    if (aiLineAnalysis.get(line)?.fingerprint === fingerprint) continue;
    const tokens = withCurrentDictionary(analysis.tokens, Array.isArray(line.content) ? line.content : [])
      .map((token) => ({...token, aiRetokenized: true}));
    aiLineAnalysis.set(line, {fingerprint, tokens: copyTokens(analysis.tokens).map((token) => ({...token, aiRetokenized: true}))});
    invalidateLearningLines([line]);
    commitLineFrequency(line, tokens, support, subtitle.frequency);
    line.content = tokens;
    line.meaning = tokens.map((token) => suppliedMeaning(token) ?? '');
    changed++;
  }
  if (changed) subtitle.notifyChanged('analysis');
  return changed;
};

/** Turning the AI overlay off returns only its affected cues to ordinary analysis. */
export const clearAiSubtitleRetokenizations = (subtitle: SubtitleContainer): Line[] => {
  const affected = subtitle.lines.filter((line) => aiLineAnalysis.has(line));
  for (const line of affected) aiLineAnalysis.delete(line);
  invalidateLearningLines(affected);
  return affected;
};

/**
 * Fills draft lines' glosses with one IPC call for all words not
 * yet in `cache`. Subtitles repeat words constantly, so most chunks need few or no lookups.
 */
const fillLearningContent = async (
  lines: Line[],
  support: SubtitleLanguageSupport,
  cache: GlossCache
) => {
  const requests: LearningLookup[] = [];
  const requested = new Set<string>();
  // These lines are private drafts, published only after the batch is complete.
  const slots: { meaning: string[]; index: number; key: string }[] = [];

  for (const line of lines) {
    if (!Array.isArray(line.content)) continue;
    const meaning = Array(line.content.length).fill("");
    line.meaning = meaning;
    line.content.forEach((token, index, tokens) => {
      const supplied = suppliedMeaning(token);
      if (supplied !== undefined) {
        meaning[index] = supplied;
        return;
      }
      const lookup = support.lookup(token, tokens, index);
      if (!lookup) return;
      const key = glossKey(lookup);
      const known = cache.get(key);
      if (known !== undefined) {
        meaning[index] = known;
        return;
      }
      slots.push({meaning, index, key});
      if (requested.has(key)) return;
      requested.add(key);
      requests.push(lookup);
    });
  }

  if (requests.length > 0) {
    let glosses: unknown;
    try {
      glosses = await window.backend.invoke(support.glossChannel, requests);
    } catch (error) {
      console.error("[learning] gloss lookup failed:", error);
    }
    // A failed or empty reply (dictionary still opening) is not cached, so later chunks ask again.
    if (Array.isArray(glosses) && glosses.length === requests.length) {
      requests.forEach((lookup, index) => cache.set(glossKey(lookup), String(glosses[index] ?? "")));
    }
  }
  for (const {meaning, index, key} of slots) meaning[index] = cache.get(key) ?? "";
};

const fillLearningLines = async (
  lines: readonly Line[],
  support: SubtitleLanguageSupport,
  tokenizeMiteiru: TokenizeMiteiru,
  frequency: Map<string, number>,
  cache: GlossCache,
  shouldContinue: () => boolean,
  force: boolean,
  shouldIncludeLine: (line: Line) => boolean = () => true
) => {
  if (!shouldContinue()) return false;
  const work = lines.filter((line) => shouldIncludeLine(line) && (force || !Array.isArray(line.content))).map((line) => {
    const revision = (lineRevisions.get(line) ?? 0) + 1;
    lineRevisions.set(line, revision);
    // Retain old tokens/glosses until both parts of the replacement have completed. Preserve the
    // prototype for Line's tokenizer method (and structural test doubles), never mutate the source.
    const draft: Line = Object.assign(Object.create(Object.getPrototypeOf(line)), line);
    draft.content = typeof line.text === "string" ? line.text : line.content;
    return {line, draft, revision, ai: aiLineAnalysis.get(line)};
  });
  const tokenized = await Promise.allSettled(work.map(async ({draft, ai}) => {
    await draft.fillContentSeparations(tokenizeMiteiru);
    if (ai && Array.isArray(draft.content)) draft.content = withCurrentDictionary(ai.tokens, draft.content, true);
  }));
  if (!shouldContinue()) return false;
  const ready = work.filter(({line, draft, revision}, index) => {
    const result = tokenized[index];
    if (result.status === "rejected") console.error("[learning] could not tokenize:", line.text ?? line.content, result.reason);
    return result.status === "fulfilled" && Array.isArray(draft.content) && shouldIncludeLine(line) && lineRevisions.get(line) === revision;
  });
  if (!ready.length) return false;
  await fillLearningContent(ready.map(({draft}) => draft), support, cache);
  if (!shouldContinue()) return false;
  let changed = false;
  for (const {line, draft, revision} of ready) {
    if (lineRevisions.get(line) !== revision || !shouldIncludeLine(line)) continue;
    commitLineFrequency(line, draft.content as any[], support, frequency);
    line.content = draft.content;
    line.meaning = draft.meaning;
    changed = true;
  }
  return changed;
};

export const fillLineWithLearningContent = async (
  line: Line,
  language: string,
  tokenizeMiteiru: TokenizeMiteiru,
  frequency: Map<string, number>,
  shouldContinue: () => boolean = () => true
) => {
  const support = getSubtitleLanguageSupport(language);
  if (!support) return false;

  return fillLearningLines([line], support, tokenizeMiteiru, frequency, new Map(), shouldContinue, true);
};

// Lines tokenized together and glossed with one IPC call.
const LEARNING_CHUNK_LINES = 32;

export const fillSubtitleWithLearningContent = async (
  subtitle: SubtitleContainer,
  tokenizeMiteiru: TokenizeMiteiru,
  shouldContinue: () => boolean = () => true,
  getPriorityLineIndex: () => number = () => 0,
  shouldIncludeLine: (line: Line) => boolean = () => true
) => {
  const support = getSubtitleLanguageSupport(subtitle.language);
  if (!support) {
    subtitle.progress = "done";
    return false;
  }

  const cache: GlossCache = new Map();
  const chunks = Math.ceil(subtitle.lines.length / LEARNING_CHUNK_LINES);
  // A finished chunk links to the next available one, with `chunks` as an end marker. Compress
  // those links on each lookup so that a stationary playhead needn't rescan a growing prefix.
  const next = new Uint32Array(chunks + 1);
  const pendingFrom = (index: number) => {
    while (next[index]) {
      const following = next[index];
      next[index] = next[following] || following;
      index = next[index];
    }
    return index;
  };
  for (let remaining = chunks; remaining > 0 && shouldContinue(); remaining--) {
    // Resolved tokenizer/cache promises can otherwise chain thousands of microtasks without giving
    // playback, painting or input a turn. Also lets a seek change which chunk is needed next.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    if (!shouldContinue()) break;
    const priorityLine = getPriorityLineIndex();
    const priorityChunk = Number.isFinite(priorityLine)
      ? Math.min(chunks - 1, Math.floor(Math.max(0, priorityLine) / LEARNING_CHUNK_LINES))
      : 0;
    // From the playhead forward first, then whatever is left before it.
    const ahead = pendingFrom(priorityChunk);
    const chunkIndex = ahead < chunks ? ahead : pendingFrom(0);
    next[chunkIndex] = pendingFrom(chunkIndex + 1);
    const start = chunkIndex * LEARNING_CHUNK_LINES;
    const chunk = subtitle.lines.slice(start, start + LEARNING_CHUNK_LINES);
    if (await fillLearningLines(chunk, support, tokenizeMiteiru, subtitle.frequency, cache, shouldContinue, false, shouldIncludeLine)) {
      // Lets a shown line pick up its tokens now, even while the video is paused.
      subtitle.notifyChanged?.('analysis');
    }
  }
  subtitle.progress = "done";
  return true;
};

/** A surface-scoped refresh queue. Constructing it does no work; ordinary loading owns initial analysis. */
export class SubtitleRetokenizer {
  private readonly pending = new Set<Line>();
  private queue: Line[] = [];
  private active: Line[] = [];
  private work: Promise<void> | null = null;
  private disposed = false;
  private readonly cache: GlossCache = new Map();
  private knownLines: Line[] | null = null;
  private knownLineCount = 0;
  private presentLines = new Set<Line>();
  private readonly unsubscribe: () => void;

  constructor(private readonly options: {
    subtitle: SubtitleContainer;
    tokenizeMiteiru: TokenizeMiteiru;
    getPlaybackTimeMs: () => number;
    onChanged?: () => void;
  }) {
    this.unsubscribe = options.subtitle.onChange((change) => {
      if (change === 'cues') {
        // A transcription can replace cues in place without changing the length.
        this.knownLines = null;
        this.presentLines.clear();
      }
    });
  }

  refresh(surfaces: readonly string[]) {
    if (this.disposed) return;
    const words = [...new Set(surfaces.filter((surface) => typeof surface === "string" && surface.length > 0))];
    if (!words.length) return;
    this.refreshLines(this.options.subtitle.lines.filter((line) => words.some((surface) => line.text.includes(surface))));
  }

  refreshLines(lines: readonly Line[]) {
    if (this.disposed) return;
    const affected = lines.filter((line) => this.includesLine(line));
    if (!affected.length) return;
    invalidateLearningLines(affected);
    for (const line of affected) this.pending.add(line);
    const now = this.options.getPlaybackTimeMs();
    this.queue = [...this.pending].sort((left, right) => {
      const leftPast = left.timeEnd < now;
      const rightPast = right.timeEnd < now;
      return Number(leftPast) - Number(rightPast)
        || (leftPast ? right.timeEnd - left.timeEnd : left.timeStart - right.timeStart);
    }).reverse();
    this.start();
  }

  dispose() {
    this.disposed = true;
    this.unsubscribe();
    this.presentLines.clear();
    this.knownLines = null;
    invalidateLearningLines([...this.pending, ...this.active]);
    this.pending.clear();
    this.queue = [];
  }

  async whenIdle() {
    while (this.work) await this.work;
  }

  private includesLine(line: Line) {
    const lines = this.options.subtitle.lines;
    if (this.knownLines !== lines || this.knownLineCount !== lines.length) {
      this.knownLines = lines;
      this.knownLineCount = lines.length;
      this.presentLines = new Set(lines);
    }
    return this.presentLines.has(line);
  }

  private start() {
    if (this.work || this.disposed || !this.pending.size) return;
    this.work = Promise.resolve().then(() => this.drain()).finally(() => {
      this.work = null;
      this.start();
    });
  }

  private async drain() {
    const {subtitle} = this.options;
    const support = getSubtitleLanguageSupport(subtitle.language);
    if (!support) {
      this.pending.clear();
      return;
    }
    while (!this.disposed && this.pending.size) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      if (this.disposed) return;
      const chunk: Line[] = [];
      while (chunk.length < 8 && this.queue.length) {
        const line = this.queue.pop()!;
        if (this.pending.delete(line) && this.includesLine(line)) chunk.push(line);
      }
      if (!chunk.length) return;
      this.active = chunk;
      const analyses = new Map(chunk.map((line) => [line, aiLineAnalysis.get(line)]));
      try {
        if (await fillLearningLines(chunk, support, this.options.tokenizeMiteiru, subtitle.frequency, this.cache, () => !this.disposed, true, (line) => this.includesLine(line))) {
          subtitle.notifyChanged('analysis');
          this.options.onChanged?.();
        }
      } catch (error) {
        console.error("[user dictionary] could not refresh subtitle words", error);
      } finally {
        this.active = [];
        // An AI result arriving during a dictionary refresh invalidates its old draft. Retry
        // that local overlay refresh once against the new boundaries and current dictionary.
        const changedAnalyses = chunk.filter((line) => this.includesLine(line) && analyses.get(line) !== aiLineAnalysis.get(line));
        if (changedAnalyses.length) this.refreshLines(changedAnalyses);
      }
    }
  }
}

type SubtitleSentenceKind = "japanese" | "chinese";

interface SubtitleTokenPresentation {
  sentenceKind: SubtitleSentenceKind;
  // Written with spaces between words (Vietnamese): words keep a full space whatever the setting.
  spacedWords?: boolean;
  getRubyReading: (part: any) => string;
}

const subtitleTokenPresentations: Array<{
  matches: (token: any) => boolean;
  presentation: SubtitleTokenPresentation;
}> = [
  {
    matches: (token) => Boolean(token?.jyutping || token?.pinyin),
    presentation: {
      sentenceKind: "chinese",
      getRubyReading: (part) => part?.jyutping || part?.pinyin || ""
    }
  },
  {
    matches: (token) => token?.hiragana !== undefined,
    presentation: {
      sentenceKind: "japanese",
      getRubyReading: (part) => part?.hiragana || part?.romaji || ""
    }
  },
  {
    matches: (token) => Array.isArray(token?.separation),
    presentation: {
      sentenceKind: "chinese",
      spacedWords: true,
      getRubyReading: (part) => part?.meaning || ""
    }
  }
];

const defaultTokenPresentation: SubtitleTokenPresentation = {
  sentenceKind: "japanese",
  getRubyReading: () => ""
};

export const getSubtitleTokenPresentation = (token: any) => (
  subtitleTokenPresentations.find(({matches}) => matches(token))?.presentation ?? defaultTokenPresentation
);

/**
 * What goes between two words on screen: a full space in languages written with spaces, otherwise a
 * thin space ("Space between words" on) or a hair space (off), which only keeps rubies apart.
 */
export const wordSeparator = (token: any, showSpace: boolean) => (
  getSubtitleTokenPresentation(token).spacedWords ? " " : showSpace ? "\u2009" : "\u200a"
);

/** What goes between two words in copied or plain text: a space where the language or the setting wants one. */
export const textWordSeparator = (token: any, showSpace: boolean) => (
  getSubtitleTokenPresentation(token).spacedWords || showSpace ? " " : ""
);

/**
 * Ruby HTML of a tokenized line, as copied for Anki. Text and readings are escaped, and each token
 * gets the reading its language uses (furigana, pinyin, jyutping or a Vietnamese gloss).
 */
export const buildRubyCopyHtml = (tokens: any[], showSpace: boolean): string => tokens
  .map((token) => {
    const presentation = getSubtitleTokenPresentation(token);
    const ruby = (token?.separation ?? [])
      .map((part) => `<ruby>${escapeHtml(part.main)}<rt>${escapeHtml(presentation.getRubyReading(part))}</rt></ruby>`)
      .join('');
    return ruby || escapeHtml(token?.origin ?? '');
  })
  .map((html, index) => (index > 0 ? textWordSeparator(tokens[index - 1], showSpace) : '') + html)
  .join('');
