/**
 * Dictionaries often list a word's oldest sense first: 被 is a quilt before it marks the passive, and 太 is "highest"
 * before it is "too". The subtitle hints already follow the use in the line, so the sense a hint names goes in
 * front. The other senses keep the dictionary's order.
 */
import type {ChineseEntryView} from "./chineseEntries";

/** What a hint asks of a word in a line, and how Miteiru chose it. */
export interface SenseHint {
  /** The word, a Mandarin one in simplified characters. */
  word: string;
  text?: string;
  usage?: string;
  /** The hint is for this use, and not the word's usual one. */
  specific?: boolean;
  /** The entry is Miteiru's own, and says what the hint says at greater length. */
  ours?: boolean;
}

/** Hints that name a grammatical use, and how the dictionaries word it. */
const uses: Record<string, RegExp> = {
  counter: /\bclassifier\b|\bmeasure word\b|\bquantifier\b|^for vehicles\b/i,
  object: /\bobject\b/i,
  passive: /\bpassive\b/i,
  "-ing": /\b(?:in progress|progressive|continuous|aspect particle)\b/i,
  "can't": /^(?:cannot|can't|not able)\b/i,
  "won't": /^will not\b/i,
  "1,000": /^thousand\b/i,
  to: /^towards?\b/i,
  toward: /^towards?\b/i
};
/** The use of any other measure word, told by the number in front of it. It has no hint of its own. */
export const COUNTED = "counted";
const countUse = /^(?:count|counter|room|vehicle|largeStructures)$/;

/**
 * Words whose hint is worded unlike the sense it means, or whose entry opens with a sense nobody means today: 革命 "to
 * withdraw the mandate of heaven", 节食 "to save food". `null` keeps the dictionary's order.
 */
const chosen: Record<"zh" | "yue", ReadonlyMap<string, RegExp | null>> = {
  zh: new Map<string, RegExp | null>(Object.entries({
    挺: /^very\b/, 正: /^just \(at that time/, 由: /^by; via/, 若: /^if$/, 便: /equivalent to 就/, 酒店: /^hotel/, 之: /^\(possessive/,
    所: /relative clause/, 差: /^not up to standard/, 装: /^to load/, 粉丝: /^fan \(/, 不会: /^will not\b/, 游: /^to swim/, 老: /^old\b/,
    祝: /^to wish/, 表: /^watch\b/, 烂: /^rotten/, 修: /^to repair/, 交通: /^traffic/, 料理: /^cuisine/, 订: /^to order/, 棒: /^wonderful/,
    望: /^to gaze/, 单: /^single/, 糟: /^rotten/, 剪: /^to cut/, 沟通: /^to communicate/, 革命: /^revolution$/, 节食: /^to go on a diet/,
    谷子: /merchandise/, 弹幕: /^"bullet screen"/, "弹幕:barrage": /^barrage/, 一直: /^continuously/, 原来: /as it turns out/, "原来:original": /^original/,
    头像: /avatar/, 破防: /^to make sb feel upset/, 拍: /^to take \(a photo/, "拍:pat": /^to pat/, 外卖: /^takeout \(meal/, 领导: /^leader$/, 语音: /^voice$/, 满: /^full$/,
    本: /^\(bound form\) this/, 前任: /^ex \(spouse/, 刷: /^to scroll/, 心灵: /^heart/, 倒: /^to pour out/, 长: /^to grow|^long$/, 更新: /^to update/, 项目: /^project/, 番: /^classifier/, 接: null, 呢: null, "呢:whatAbout": null,
    "多:over": /^\(after a numeral/, "下:fall": /^to go down/, "给:give": /^to give/, "千万:insist": /\bmust\b/, 过: /^to cross/, "起来:up": /upward movement/, "当:as": /^to regard as/, "单:form": /\bbill\b/, "位:place": /^position/, "过:spend": /^to pass \(time/, "过:celebrate": /^to celebrate/, "度:degrees": /^degree \(angles/,
    "场:match": /sporting/, "块:price": /\bmoney\b/, "下去:continue": /^to go on/, "起来:start": /\bbeginning\b/
  })),
  yue: new Map<string, RegExp | null>(Object.entries({
    "過:before": /\bexperience\b/, 部: /\bclassifier\b/, 次: /^used to count/, 的: /possessive/, 識: /^to know how/, "識:knowPerson": /^to know someone/, 添: null, 毛: /^hair/, 手: /^hand, forelimb/, 都係: /^also is/, "啖:counted": /^mouthful/, 碟: /^(?:a )?plate/,
    嘟: /^a beeping sound/, "嘟:tapCard": /Octopus/
  }))
};

/** Words with no sense for their everyday use, so their usual hint comes first: CantoDict has 神 only as "out of order", 一刻 as a quarter and 湯 as medicine. */
const UNSAID: Record<"zh" | "yue", ReadonlySet<string>> = {zh: new Set(), yue: new Set(["就", "神", "一刻", "湯", "茶", "埋"])};

const clean = (text: string) => text.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
const bare = (text: string) => clean(text).replace(/^(?:to be|to|be|a|an|the) /, "").replace(/[\s!?.…]+$/, "");
const withoutNotes = (text: string) => text.replace(/\((?:[^()]|\([^()]*\))*\)/g, " ");
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** How well a sense says what the hint says: 4 in the same words, 3 within a part of it, 1 in a note, 0 not at all. */
export const hintMatch = (sense: string, hint: string): number => {
  const use = uses[hint];
  if (use) return use.test(sense) ? 4 : 0;
  // "and…?" and "yes/no?" describe a particle. No definition is worded like that.
  if (/…|\/no\b/.test(hint)) return 0;
  const parts = withoutNotes(sense).split(/[;,/]/).map(bare);
  let best = 0;
  for (const wanted of hint.split(/\s*[;,]\s+|\s\/\s/).map(bare).filter(Boolean)) {
    const word = new RegExp(`(?<![\\p{L}'])${escaped(wanted)}(?![\\p{L}'])`, "u");
    const score = parts.includes(wanted) || parts.includes(wanted.replace(/s$/, "")) ? 4
      : word.test(clean(withoutNotes(sense))) ? 3 : word.test(clean(sense)) ? 1 : 0;
    best = Math.max(best, score);
  }
  return best;
};

/** The ways to score a sense for a hint, the surest first. */
const scorers = ({word, text, usage}: SenseHint, lang: "zh" | "yue"): Array<(sense: string) => number> => {
  const byPattern = (pattern: RegExp) => (sense: string) => pattern.test(sense) ? 4 : 0;
  const exact = usage ? chosen[lang].get(`${word}:${usage}`) : undefined;
  if (exact === null) return [];
  const usual = usage && usage !== COUNTED ? undefined : chosen[lang].get(word);
  return [
    ...(exact ? [byPattern(exact)] : []),
    ...(usage && (usage === COUNTED || countUse.test(usage)) ? [byPattern(uses.counter)] : []),
    ...(usual === null ? [] : usual ? [byPattern(usual)] : text ? [(sense: string) => hintMatch(sense, text)] : [])
  ];
};

const first = (scores: number[]) => scores.indexOf(Math.max(...scores));
const moved = <T>(items: readonly T[], index: number) => index > 0 ? [items[index], ...items.slice(0, index), ...items.slice(index + 1)] : [...items];

/** Hints that label a word's job instead of saying what it means. */
const label = /[?/…]|^(?:counter|object|passive|-ing|links|done|now|result|ordinal|prefix|softens|urg(?:es|ing)|asks|affirms|notice|wonder|indeed|digit|before|after|complement|stress|insect)$/;

/**
 * The senses with the one the hint names in front. A use the dictionary doesn't describe comes first in Miteiru's
 * words: "a bit" for the 点 of 喝点水, which CC-CEDICT has as a dot, a point and a way to order food.
 */
export const sensesByHint = (senses: readonly string[], hint: SenseHint, lang: "zh" | "yue"): string[] => {
  if (senses.length > 1) {
    for (const score of scorers(hint, lang)) {
      const scores = senses.map(score);
      if (Math.max(...scores) > 0) return moved(senses, first(scores));
    }
  }
  const unsaid = UNSAID[lang].has(hint.word) || hint.specific && !senses.some((sense) => hintMatch(sense, hint.text ?? ""));
  return unsaid && !hint.ours && hint.text && !label.test(hint.text) ? [hint.text, ...senses] : [...senses];
};

/**
 * The entries with the one in front that has the hint's sense: 年 "year" rather than 秊 "grain". Only those that `same`
 * puts on a level with the first take part, such as the ones with its reading.
 */
export const entriesByHint = (entries: readonly ChineseEntryView[], hint: SenseHint, lang: "zh" | "yue",
  same: (entry: ChineseEntryView) => boolean, own?: {hint?: string; keywords?: readonly string[]}): ChineseEntryView[] => {
  if (entries.length < 2) return [...entries];
  // Miteiru's own sense of 大腿 (a strong teammate) is meant when the hint says so, and else the dictionary's.
  const text = bare(hint.text ?? "");
  const ours = (entry: ChineseEntryView) => !entry.id.startsWith("miteiru:") || !own ? undefined
    : hint.text === own.hint ? 5 : text && own.keywords?.some((keyword) => keyword.includes(text) || text.includes(keyword)) ? 3.5 : 0;
  let scores = entries.map(() => 0);
  for (const score of scorers(hint, lang)) {
    scores = entries.map((entry) => same(entry) ? ours(entry) ?? Math.max(0, ...entry.senses.map(score)) : -1);
    if (Math.max(...scores) > 0) break;
  }
  const best = first(scores);
  if (scores[best] > scores[0]) return moved(entries, best);
  // The line's use isn't ours, although no definition says it in the hint's words.
  const other = entries[0].id.startsWith("miteiru:") && own && scores[0] === 0 && hint.text ? entries.findIndex((entry, index) => index > 0 && same(entry)) : 0;
  return moved(entries, Math.max(0, other));
};
