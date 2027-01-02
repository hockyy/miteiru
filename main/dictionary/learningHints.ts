import {japaneseHints, cantoneseHints, mandarinHints, mandarinPhrases, mandarinVariants, adjectives, counters} from "./studyPacks";
import {cantoneseVariant} from "../language/cantoneseUsage";
import {japaneseDayOrdinal} from "../language/japaneseNumbers";
import {toHiragana} from "../language/wanakana";
import type {JmdictWord} from "./jmdictDb";
import {cantonesePhrases, japanesePhrases} from "./learnerPhrases";

function adjectiveSense(target: string, reading: string, usage?: string) {
  if (target === "辛い" && /^(?:から|つら)/.test(reading)) {
    return japaneseHints.get(reading.startsWith("から") ? "辛い:spicy" : "辛い:painful");
  }
  if (target === "うまい" && usage === "taste") return japaneseHints.get("うまい:taste");
}

// Only reviewed senses work with "was", "not" and "too". JMdict
// glosses can also be verbs, idioms or notes about usage.
export function adjectiveHint(entry: JmdictWord, target: string, reading: string, usage?: string) {
  const adjective = adjectiveSense(target, reading, usage) ?? adjectives.get(target);
  if (!adjective && target !== "欲しい" && target !== "多い") return;
  if (adjective && target === "辛い" && reading.endsWith("そう")) return "looks " + adjective;
  const suffix = reading.match(/くなかった$|くない$|くなくて?$|かった$|すぎ(?:る|た)?$/)?.[0];
  if (!suffix || !entry.sense.some(s => s.partOfSpeech.some(p => p === "adj-i" || p === "adj-ix"))) return;
  let base = reading.slice(0, -suffix.length) + "い";
  // The compound changes いい to よ… in past and negative forms. JMdict
  // has かっこういい but only the shortened variant かっこよい.
  if (target === "格好いい" && base === "かっこうよい") base = "かっこういい";
  if (!entry.kana.some(k => toHiragana(k.text, {convertLongVowelMark: false}) === base)) return;
  const past = suffix === "くなかった" || suffix === "かった" || suffix === "すぎた";
  const negative = suffix.startsWith("くな");
  if (target === "欲しい") {
    if (negative) return past ? "didn't want" : "don't want";
    if (past && suffix === "かった") return "wanted";
    return;
  }
  if (target === "多い") {
    if (negative) return past ? "weren't many" : "not many";
    return suffix === "かった" ? "there were many" : "too many";
  }
  if (negative) return (past ? "wasn't " : "not ") + adjective;
  if (suffix === "かった") return "was " + adjective;
  return (past ? "was too " : "too ") + adjective;
}

export function japaneseSubtitleHint(target: string, reading: string, pos = "", usage?: string) {
  if (usage === "date") {
    const ordinal = japaneseDayOrdinal(target);
    if (ordinal) return ordinal;
  }
  if (target === "一月" && reading === "ひとつき") return japaneseHints.get("一月:duration");
  if (target === "辛さ" && reading === "からさ") return japaneseHints.get("辛さ:heat");
  if (target === "辛い") return adjectiveSense(target, reading);
  if (target === "空" && reading === "から") return japaneseHints.get("空:empty");
  if (target === "脅かす" && reading.startsWith("おど")) return japaneseHints.get("脅かす:scare");
  if (target === "脅かす" && reading.startsWith("おびや")) return japaneseHints.get("脅かす:threaten");
  if (target === "汚す" && reading.startsWith("よご")) return japaneseHints.get("汚す:soil");
  if (target === "汚す" && reading.startsWith("けが")) return japaneseHints.get("汚す:tarnish");
  if (target === "見物" && reading === "みもの") return japaneseHints.get("見物:spectacle");
  if ((target === "空く" && /^[あす][いかきくけこ]/.test(reading)) ||
      (target === "減る" && usage === "hungry" && reading.startsWith("へ"))) {
    const sense = reading.startsWith("あ") ? "available" : usage === "hungry" ? "hungry" : "quiet";
    const hint = japaneseHints.get(target + ":" + sense);
    if (hint && /(?:ない|なくて?|ないで|なかった|ません(?:でした)?)$/.test(reading)) {
      const past = /(?:かった|でした)$/.test(reading);
      if (sense === "quiet") return past ? "was still crowded" : "still crowded";
      return (past ? "wasn't " : "not ") + hint;
    }
    return hint;
  }
  if (target === "かも" && pos.startsWith("助詞")) return japaneseHints.get("かも:maybe");
  if (target === "行" && pos === "名詞-接尾-助数詞" && reading === "ぎょう") {
    return japaneseHints.get(usage === "one" ? "行:line" : "行:lines");
  }
  if (pos === "名詞-接尾-助数詞" && counters.has(target)) {
    return (usage ? japaneseHints.get(target + ":" + usage) : undefined) ?? counters.get(target);
  }
  if (target === "目" && pos === "名詞-接尾-一般") return "ordinal";
  if (target === "方" && reading === "がた") return japaneseHints.get("方:plural");
  if (target === "方" && reading === "かた") {
    return japaneseHints.get(pos.startsWith("名詞-接尾") ? "方:method" : "方:person");
  }
  if (target === "第" && pos === "接頭詞-数接続") return "ordinal";
  if (target === "用" && pos === "名詞-接尾-一般") return "for";
  if ((target === "すごい" || target === "凄い") && reading === "すごく") return "really";
  if (target === "ない" && reading === "なかった") return "there was none";
  if ((target === "わかる" || target === "分かる") && reading === "わかった") return "got it";
  if (target === "うまい" && reading === "うまく") return "well";
  if (target === "エグい" && reading === "えぐい") return "intense";
  return (usage ? japaneseHints.get(target + ":" + usage) : undefined) ?? japanesePhrases.get(target)?.hint ?? japaneseHints.get(target);
}

export const cantoneseSubtitleHint = (target: string, usage?: string, entryHint?: string) =>
  cantoneseVariant(target, usage)?.hint ?? entryHint ?? cantonesePhrases.get(target)?.hint ?? cantoneseHints.get(target);

/**
 * The hint that says which dictionary sense a line uses. Unlike under a subtitle, the word's usual hint comes before
 * that of Miteiru's own entry: 大腿 is a thigh until the line is about a game.
 */
export const mandarinSenseHint = (target: string, usage?: string, entryHint?: string) => {
  const term = mandarinVariants.get(target) ?? target;
  const specific = usage ? mandarinHints.get(target + ":" + usage) ?? mandarinHints.get(term + ":" + usage) : undefined;
  return {text: specific ?? mandarinHints.get(target) ?? mandarinHints.get(term) ?? mandarinPhrases.get(term)?.hint ?? entryHint, specific: specific !== undefined};
};

export const cantoneseSenseHint = (target: string, usage?: string, entryHint?: string) => {
  const specific = cantoneseVariant(target, usage)?.hint;
  return {text: specific ?? cantoneseSubtitleHint(target, usage, entryHint), specific: specific !== undefined};
};

export const mandarinSubtitleHint = (target: string, usage?: string, entryHint?: string) => {
  const term = mandarinVariants.get(target) ?? target;
  const specific = usage ? mandarinHints.get(target + ":" + usage) ?? mandarinHints.get(term + ":" + usage) : undefined;
  return specific ?? entryHint ?? mandarinPhrases.get(term)?.hint ?? mandarinHints.get(target) ?? mandarinHints.get(term);
};
