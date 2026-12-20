import type {JmdictWord} from "../../dictionary/jmdictDb";
import {kanaOf} from "../../language/japaneseSenses";
import {learnerVerbForm} from "./verbConjugation";

const prefixes = {
  request: "please",
  potential: "can", potentialPast: "could", potentialNegative: "can't", potentialPastNegative: "couldn't",
  desire: "want to", pastDesire: "wanted to",
  observedDesire: "wants to", observedNegative: "doesn't want to",
  negative: "don't", pastNegative: "didn't", desireNegative: "don't want to", pastDesireNegative: "didn't want to",
  continuousNegative: "don't", pastContinuousNegative: "didn't"
};

const abilityVerbs = new Map(Object.entries({
  "できる": "do", "出来る": "do", "見える": "see", "聞こえる": "hear", "言える": "say", "行ける": "go"
}));

const deruContinuous = new Map<string, [string, string]>([
  ["answer", ["not answering", "wasn't answering"]],
  ["attend", ["not attending", "wasn't attending"]],
  ["appear", ["not appearing", "wasn't appearing"]],
  ["compete", ["not competing", "wasn't competing"]]
]);

const continuous = new Map<string, [string, string]>([
  ["持つ", ["don't have", "didn't have"]], ["覚える", ["don't remember", "didn't remember"]],
  ["する", ["haven't done", "hadn't done"]], ["やる", ["haven't done", "hadn't done"]],
  ["見る", ["haven't seen", "hadn't seen"]], ["言う", ["didn't say", "hadn't said"]],
  ["終わる", ["not over", "wasn't over"]], ["酔う", ["not drunk", "wasn't drunk"]],
  ["食べる", ["haven't eaten", "hadn't eaten"]], ["飲む", ["haven't had any", "hadn't had any"]],
  ["読む", ["haven't read", "hadn't read"]], ["買う", ["haven't bought", "hadn't bought"]],
  ["行く", ["haven't gone", "hadn't gone"]], ["来る", ["hasn't come", "hadn't come"]],
  ["始まる", ["hasn't started", "hadn't started"]], ["決める", ["haven't decided", "hadn't decided"]],
  ["怒る", ["not angry", "wasn't angry"]], ["知る", ["don't know", "didn't know"]],
  ["寝る", ["not asleep", "wasn't asleep"]], ["起きる", ["not up yet", "wasn't up yet"]],
  ["使う", ["not using", "wasn't using"]], ["動く", ["not moving", "wasn't moving"]],
  ["届く", ["hasn't arrived", "hadn't arrived"]], ["出る", ["not out yet", "wasn't out yet"]],
  ["聞く", ["haven't heard", "hadn't heard"]]
]);

// The target stays the clickable dictionary form. Only the subtitle cue
// reflects the inflection. Don't guess a voice for られない or a request
// like 教えてくれない: show the grammatical polarity with the base sense.
export function inflectedVerbHint(entry: JmdictWord, target: string, reading: string, gloss: string) {
  if (target === "降る" && (gloss === "to rain" || gloss === "to snow")) {
    const word = gloss.slice(3);
    if (reading === "ふりそう") return "looks like " + word;
    if (/^ふってい?(?:る|ます)$/.test(reading)) return word + "ing";
    if (/^ふってい?(?:ない|ません)$/.test(reading)) return "not " + word + "ing";
    if (/^ふってい?(?:なかった|ませんでした)$/.test(reading)) return "wasn't " + word + "ing";
    if (/^ふ(?:らない|りません)$/.test(reading)) return "doesn't " + word;
    if (/^ふ(?:った|りました)$/.test(reading)) return word + "ed";
  }
  if (!reading || !gloss || !/(ない|なく|なくて|ないで|たい|ません|る|た|ます|ん|ください)$/.test(reading)) return;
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
    if (form === "request") {
      if (target === "休む") return "please rest";
      if (target === "座る") return "have a seat";
      if (target === "する") return "please do";
      if (target === "入る") return "come in";
      if (target === "見る") return "please look";
    }
    if (form === "continuousNegative" || form === "pastContinuousNegative") {
      const pair = (target === "出る" ? deruContinuous.get(action) : undefined) ?? continuous.get(target);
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
