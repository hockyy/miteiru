import {cantonesePhrases, japanesePhrases, mandarinPhrases, type LearnerPhrase} from "../../../main/dictionary/learnerPhrases";
import {cantoneseHints, cantoneseSpellingAliases, japaneseHints, mandarinHints, phraseLinks, phraseIndex} from "../../../main/dictionary/studyPacks";
import {exampleLanguage} from "../../utils/mandarinScript";
import {mandarinUsage} from "../../../main/language/mandarinUsage";
import {cantoneseUsage, cantoneseVariant} from "../../../main/language/cantoneseUsage";
import {asUsual} from "../../../main/language/cantoneseSpelling";
import {japaneseUsage} from "../../../main/language/japaneseUsage";
export {phraseLinks};

const phraseLanguage = (lang: string) => lang === "zh-CN" || lang === "zh-Hant" || lang === "zh-TW"
  ? "zh" : lang === "ja" || lang === "yue" ? lang : null;

export type ConversationToken = {
  origin: string;
  part?: string;
  pos?: string;
  basicForm?: string;
  conjugatedType?: string;
  hiragana?: string;
  contextMeaning?: string;
  aiRetokenized?: boolean;
  userDictionaryMeaning?: string;
  userDictionaryId?: string;
  userDictionarySource?: string;
};

export function phraseAt(lang: string, written: readonly ConversationToken[], start: number) {
  const language = phraseLanguage(lang);
  if (!language) return;
  const tokens = language === "yue" ? asUsual(written) : written;
  const candidates = phraseIndex[language].get(tokens[start]?.origin);
  if (!candidates) return;
  for (const phrase of candidates) {
    const parts = phrase.parts!;
    if (start + parts.length > tokens.length) continue;
    if (!parts.every((part, i) => {
      const token = tokens[start + i];
      return token.origin === part && !token.userDictionaryId && !token.userDictionarySource;
    })) continue;
    // そうですか as a reply differs from the そう reporting what someone
    // heard in 降るそうですか. Keep embedded grammar clickable on its own.
    if (language === "ja" && parts[0] === "そう") {
      const before = tokens[start - 1]?.origin;
      if (tokens[start].pos?.includes("助動詞語幹") ||
          before && !/^(?:[\p{P}\s]+|あっ?|ああ|えっ?|へえ|うん|はい|なるほど|まあ|じゃあ|やっぱり)$/u.test(before)) continue;
      if (phrase.surface === "そうなの" && /^(?:に|で|は|か|が|なら|だ|です)$/.test(tokens[start + parts.length]?.origin ?? "")) continue;
    }
    // 再試過 means trying again. 好啦 after a predicate needn't be agreement.
    // 跳過舞 can refer to having danced, not skipping a part of a video.
    if (phrase.surface === "跳過" && !/^(?:$|[\p{P}\s]|佢|呢|嗰|個|條|段|廣告|片頭|第|咗|唔睇)/u.test(tokens[start + 2]?.origin ?? "")) continue;
    if (phrase.surface === "試過" && tokens[start - 1]?.origin === "再") continue;
    // A menu offers 單點. In 張單點計, 單 is a bill and 點 asks how.
    if (phrase.surface === "單點" && (/^(?:張|份|呢|嗰|埋|落|追|開|買)$/.test(tokens[start - 1]?.origin ?? "")
        || /^(?:計|分|解|處理|搞|算|睇|寫|填|收|付)/.test(tokens[start + 2]?.origin ?? ""))) continue;
    if ((phrase.surface === "草生える" || phrase.surface === "草しか生えない")
        && japaneseUsage(tokens, start, "草") !== "laugh") continue;
    if ((phrase.surface === "唔得" || phrase.surface === "唔係") && tokens[start - 1]?.origin === parts[1]) continue;
    if (phrase.surface === "好啦" && start > 0 && !/^[\p{P}\s]/u.test(tokens[start - 1].origin)) continue;
    if (parts[1] === "下" && /^(次|星期|禮拜|個月|年|場|局|輪)/.test(tokens[start + 2]?.origin ?? "")) continue;
    if (parts[1] === "下" && tokens[start + 2]?.origin === "個"
        && /^(星期|禮拜|月|年度|季度|站|路口|出口)$/.test(tokens[start + 3]?.origin ?? "")) continue;
    return phrase;
  }
}

/** Only group the meaning row of an analyzed line. Preserve the learner's
 * own meanings and fall back to word hints when a phrase won't fit. */
export function subtitlePhraseAt(lang: string, tokens: readonly ConversationToken[], start: number,
    meanings: readonly string[], limit: number) {
  // A completed line can have an empty hint for every part (じゃあ / ね).
  if (meanings.length !== tokens.length) return;
  const phrase = phraseAt(lang, tokens, start);
  if (!phrase || phrase.hint.length > limit * phrase.surface.length) return;
  for (let i = start; i < start + phrase.parts!.length; i++) {
    const token = tokens[i];
    if (token.aiRetokenized || token.contextMeaning !== undefined || token.userDictionaryMeaning !== undefined) return;
  }
  return phrase;
}

function contextualExample(row: LearnerPhrase, term: string, tokens: readonly ConversationToken[],
    lang: "zh" | "yue" | "ja", traditional = false) {
  let example: LearnerPhrase & {contextHint?: string} = row;
  if (row.usageExamples) {
    // A string-only click cannot disambiguate two occurrences of the same
    // word in different senses. Keep the dictionary and omit that example.
    const senses = new Set<string | undefined>();
    for (const [i, token] of tokens.entries()) {
      if (token.origin !== term && !(lang !== "zh" && token.basicForm === term)) continue;
      if (token.userDictionaryId || token.userDictionarySource || token.userDictionaryMeaning !== undefined
        || token.aiRetokenized || token.contextMeaning !== undefined) return;
      if (lang === "ja") {
        senses.add(japaneseUsage(tokens, i, term));
      } else {
        senses.add(lang === "zh" ? mandarinUsage(tokens, i) : cantoneseUsage(tokens, i));
      }
    }
    if (senses.size > 1) return;
    const [sense] = senses;
    if (sense && Object.hasOwn(row.usageExamples, sense)) {
      const usage = row.usageExamples[sense];
      const hints = lang === "ja" ? japaneseHints : lang === "zh" ? mandarinHints : cantoneseHints;
      const contextHint = lang === "yue" ? cantoneseVariant(row.surface, sense)?.hint : hints.get(row.surface + ":" + sense);
      example = {...row, ...usage, contextHint, traditionalExample: usage.traditionalExample};
    }
  }
  if ((term === row.traditional || traditional && !row.traditional) && example.traditionalExample) {
    return {...example, surface: term, example: example.traditionalExample};
  }
  return example;
}

export function conversationFor(lang: string, term: string, tokens: readonly ConversationToken[] = []) {
  const language = phraseLanguage(lang);
  if (!language) return;
  const phrases = language === "ja" ? japanesePhrases : language === "zh" ? mandarinPhrases : cantonesePhrases;
  const links: Record<string, string[]> = phraseLinks[language];
  const row = phrases.get(language === "yue" ? cantoneseSpellingAliases.get(term) ?? term : term);
  const display = exampleLanguage(lang, term, tokens);
  const traditional = display === "zh-Hant" || display === "zh-TW";
  const example = row && contextualExample(row, term, tokens, language, traditional);
  const related: {phrase: LearnerPhrase; inLine: boolean}[] = [];
  const add = (phrase: LearnerPhrase, inLine: boolean) => {
    if (related.length < 3 && !related.some(item => item.phrase === phrase ||
        (!inLine && item.phrase.surface.includes(phrase.surface)))) {
      related.push({phrase, inLine});
    }
  };
  // Suppress 唔得 inside 得唔得, but keep it when it occurs separately.
  let coveredUntil = 0;
  for (let i = 0; i < tokens.length && related.length < 3; i++) {
    const phrase = phraseAt(lang, tokens, i);
    if (!phrase) continue;
    const parts = phrase.parts!;
    const end = i + parts.length;
    if (end <= coveredUntil) continue;
    // A normal click opens a lemma (する), Shift-click the surface (しないで).
    if (!parts.some((part, j) => part === term || tokens[i + j].basicForm === term)) continue;
    add(phrase, true);
    coveredUntil = end;
  }
  if (Object.hasOwn(links, term)) {
    for (const surface of links[term]) {
      const phrase = phrases.get(surface);
      if (phrase) {
        if (traditional && phrase.traditional) {
          add(contextualExample(phrase, phrase.traditional, [], "zh") ?? phrase, false);
        } else add(phrase, false);
      }
    }
  }
  if (example || related.length) return {example, related};
}
