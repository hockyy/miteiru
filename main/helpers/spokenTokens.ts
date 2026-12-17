import {cantoneseSpoken, japaneseSpoken, type SpokenEntry} from "../dictionary/spoken";
import {cantonesePhrases, japanesePhrases, type LearnerPhrase} from "../dictionary/learnerPhrases";
import type {JyutpingResult} from "../handler/chinese";
import {splitOkuriganaCompact, type MiteiruJapaneseWordWithSeparations} from "../handler/languages/japaneseAnalysis";
import {formatJyutpingReading} from "../handler/pinyinTones";
import {cantoneseUsage, cantoneseVariant, modifiesThing} from "../language/cantoneseUsage";

// Match at native token boundaries only. Prefer the longest entry (風呂キャンセル界隈
// over 風呂キャン), and never consume a learner's custom word or split a longer word.
type Match = Pick<LearnerPhrase, "surface" | "reading" | "pos">;

function joiner<T extends {origin: string}>(
  entries: ReadonlyMap<string, SpokenEntry>,
  phrases: ReadonlyMap<string, LearnerPhrase>,
  tokenFor: (row: Match, toneType: string) => T
) {
  const prefixes = new Set<string>();
  for (const surface of [...entries.keys(), ...phrases.keys()]) {
    for (let i = 1; i < surface.length; i++) prefixes.add(surface.slice(0, i));
  }
  return (tokens: T[], toneType = "num"): T[] => {
    const result: T[] = [];
    for (let i = 0; i < tokens.length; i++) {
      let surface = "";
      let best: Match | undefined;
      let end = i;
      for (let j = i; j < tokens.length; j++) {
        const token = tokens[j];
        if ("userDictionaryId" in token || "userDictionarySource" in token || "counterReading" in token || !token.origin) break;
        surface += token.origin;
        const row = entries.get(surface);
        // Keep native single-character readings unless explicitly overridden
        // (e.g. 嗨 as a greeting instead of the first syllable of 嗨喲).
        if (row && (row.preferReading || Array.from(surface).length > 1)
            && canJoin(surface, tokens[j + 1]?.origin, tokens[i - 1]?.origin)) {
          best = row;
          end = j;
        } else {
          // Preserve native single-token analyses except for an isolated
          // exclamation (IPADIC calls うわっ！ a conjugation of 植わる).
          const phrase = phrases.get(surface);
          const next = tokens[j + 1]?.origin;
          if (phrase && !phrase.parts && canJoin(surface, next)
              && (j > i || (phrase.pos === "感動詞" && (!next || /^[\p{P}\s]/u.test(next))))) {
            best = phrase;
            end = j;
          }
        }
        if (!prefixes.has(surface)) break;
      }
      if (!best) result.push(tokens[i]);
      else {
        const token = tokenFor(best, toneType);
        result.push(i === end ? {...tokens[i], ...token} : token);
      }
      i = end;
    }
    return result;
  };
}

function canJoin(surface: string, next = "", previous = "") {
  // 唔係喎 is a correction, not 唔 followed by the reaction 係喎 "oh, right!".
  if (previous === "唔" && /^(係喎|係嘞|係囉)$/.test(surface)) return false;
  // Leave 下 "next" for the following time or ordinal expression.
  if (surface === "等下" && /^([一個場局次輪班集首位節年]|星期|禮拜)/.test(next)) return false;
  // えっ + quotation particle と, as in えっと言った.
  if (surface === "えっと" && /^(言|い[っうわ]|聞|思|驚|叫)/.test(next)) return false;
  return true;
}

export const joinJapaneseSpoken = joiner<MiteiruJapaneseWordWithSeparations>(japaneseSpoken, japanesePhrases,
  ({surface, reading, pos = "その他"}) => ({
    origin: surface, hiragana: reading, basicForm: surface, pos,
    separation: splitOkuriganaCompact(surface, reading)
  }));

const joinCantonese = joiner<JyutpingResult>(cantoneseSpoken, cantonesePhrases, ({surface, reading}, toneType) => {
  const syllables = reading.split(" ").map(s => formatJyutpingReading(s, toneType));
  return {
    origin: surface, jyutping: syllables.join(" "),
    separation: Array.from(surface, (main, i) => ({main, jyutping: syllables[i]}))
  };
});

// The word 嘅嘢 ge2 je5 has a derogatory sense. In 我買嘅嘢 "what I bought"
// the native reading ge3 marks the modifier 嘅. Keep 嘢 clickable as "thing".
function separateModifier(tokens: JyutpingResult[], toneType: string) {
  if (!tokens.some(t => t.origin === "嘅嘢")) return tokens;
  return tokens.flatMap((token, i) => {
    const previous = tokens[i - 1];
    if (token.origin !== "嘅嘢" || !previous || !modifiesThing(previous.origin, previous.part)
        || "userDictionaryId" in token || "userDictionarySource" in token
        || token.jyutping !== formatJyutpingReading("ge3", toneType) + " " + formatJyutpingReading("je5", toneType)
        || token.separation.length !== 2) return [token];
    return token.separation.map((syllable, j) => ({
      origin: syllable.main, part: j ? "n" : "k", jyutping: syllable.jyutping!, separation: [syllable]
    }));
  });
}

export function joinCantoneseSpoken(tokens: JyutpingResult[], toneType = "num") {
  const words = separateModifier(joinCantonese(tokens, toneType), toneType);
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (word.origin.length !== 1 || "userDictionaryId" in word || "userDictionarySource" in word) continue;
    const usage = cantoneseUsage(words, i);
    const reading = cantoneseVariant(word.origin, usage)?.reading;
    if (!reading) continue;
    const jyutping = formatJyutpingReading(reading, toneType)!;
    words[i] = {...word, jyutping, separation: [{main: word.origin, jyutping}]};
  }
  return words;
}
