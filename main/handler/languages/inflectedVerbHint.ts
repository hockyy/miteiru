import type {JmdictWord} from "../../dictionary/jmdictDb";
import {kanaOf} from "../../language/japaneseSenses";
import {learnerVerbForm} from "./verbConjugation";

const prefixes = {
  potential: "can", potentialPast: "could", potentialNegative: "can't", potentialPastNegative: "couldn't",
  desire: "want to", pastDesire: "wanted to",
  negative: "don't", pastNegative: "didn't", desireNegative: "don't want to", pastDesireNegative: "didn't want to",
  continuousNegative: "don't", pastContinuousNegative: "didn't"
};

const abilityVerbs = new Map(Object.entries({
  "できる": "do", "出来る": "do", "見える": "see", "聞こえる": "hear", "言える": "say", "行ける": "go"
}));

const continuous = new Map<string, [string, string]>([
  ["持つ", ["don't have", "didn't have"]], ["覚える", ["don't remember", "didn't remember"]],
  ["する", ["haven't done", "hadn't done"]], ["やる", ["haven't done", "hadn't done"]],
  ["見る", ["haven't seen", "hadn't seen"]], ["言う", ["didn't say", "hadn't said"]],
  ["終わる", ["not over", "wasn't over"]], ["酔う", ["not drunk", "wasn't drunk"]],
  ["聞く", ["haven't heard", "hadn't heard"]]
]);

// The target stays the clickable dictionary form. Only the subtitle cue
// reflects the inflection. Don't guess a voice for られない or a request
// like 教えてくれない: show the grammatical polarity with the base sense.
export function inflectedVerbHint(entry: JmdictWord, target: string, reading: string, gloss: string) {
  if (!reading || !gloss || !/(ない|なく|なくて|ないで|たい|ません|る|た|ます|ん)$/.test(reading)) return;
  if (target === "いける" && reading === "いけない") return "not OK";
  if (target === "いる" && reading === "いらない") return "don't need";
  if (target === "信じる" && reading === "しんじられない") return "can't believe";
  if ((target === "する" || target === "やる") && /^(して|やって)みたい$/.test(reading)) return "want to try it";
  if (target === "見る" && reading === "みてみたい") return "want to see";
  if ((target === "できる" || target === "出来る") && reading === "できた") return "did it";
  const godan = entry.sense.some(s => s.partOfSpeech.some(pos => pos.startsWith("v5")));
  const action = gloss.replace(/^to /, "");
  for (const kana of entry.kana) {
    const form = learnerVerbForm(kanaOf(kana.text), reading, godan);
    if (!form) continue;
    if (form === "continuousNegative" || form === "pastContinuousNegative") {
      const pair = continuous.get(target);
      if (pair) return pair[form === "continuousNegative" ? 0 : 1];
    }
    if (form === "negative" || form === "pastNegative") {
      const past = form === "pastNegative";
      if (target === "わかる" || target === "分かる") return past ? "didn't get it" : "don't get it";
      if (target === "足りる") return past ? "wasn't enough" : "not enough";
      if (target === "いる" || target === "居る") return past ? "wasn't there" : "not there";
      if (target === "合う") return past ? "didn't match" : "doesn't match";
      const ability = abilityVerbs.get(target) ?? action.match(/^be able to (.+)$/)?.[1];
      if (ability) return (past ? "couldn't " : "can't ") + ability;
      if (/^be\b/.test(action)) return (past ? "wasn't" : "not") + action.slice(2);
    }
    if (gloss.startsWith("to ")) return prefixes[form] + " " + action;
  }
  if (/(ない|なかった|ません|ませんでした)$/.test(reading)) return action + " (negative)";
}
