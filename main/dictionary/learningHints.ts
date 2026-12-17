import {cantoneseVariant} from "../language/cantoneseUsage";
import {toHiragana} from "../language/wanakana";
import type {JmdictWord} from "./jmdictDb";
import {cantonesePhrases, japanesePhrases} from "./learnerPhrases";

// Subtitle-sized cues for exact dictionary matches. A single character gets
// seven letters by default. The dictionary panel still has all the senses.
const japanese = new Map(Object.entries({
  "大丈夫": "okay", "実は": "actually", "状況": "situation", "本物": "real", "偽物": "fake",
  "自信": "confidence", "優勝": "win the title", "決勝": "final", "視聴": "watch",
  "配信": "stream / send", "公開": "make public", "共有": "share", "勝負": "match",
  "一つ": "one", "自分": "oneself", "全力": "full effort", "無理": "impossible",
  "好き": "like", "嫌": "dislike", "違う": "differ / wrong", "できる": "can do",
  "わかる": "understand", "分かる": "understand", "やつ": "guy / thing", "ダメ": "no good",
  "すごい": "amazing", "凄い": "amazing", "やばい": "wild / risky", "ヤバい": "wild / risky",
  "めちゃくちゃ": "very / a mess", "マジ": "seriously", "マジで": "seriously",
  "ガチ": "for real", "ラグ": "lag", "ガチャ": "gacha draw", "スパム": "spam",
  "アイドル": "idol", "ボット": "bot", "サブスク": "subscription",
  "まあ": "well…", "さあ": "well / come on", "ない": "no / none", "そう": "so / that way"
}));

// Only these reviewed senses work with "was", "not" and "too". JMdict
// glosses can also be verbs, idioms or notes about usage.
const adjectives = new Map(Object.entries({
  "ラグい": "laggy", "キモい": "gross", "エモい": "moving", "メロい": "swoon-worthy",
  "エグい": "intense", "ウザい": "annoying", "ダサい": "uncool", "ヤバい": "wild", "やばい": "wild",
  "すごい": "amazing", "凄い": "amazing", "良い": "good", "よい": "good", "悪い": "bad",
  "楽しい": "fun", "面白い": "interesting", "おもしろい": "interesting", "怖い": "scary",
  "嬉しい": "happy", "難しい": "hard", "可愛い": "cute", "かわいい": "cute", "美味しい": "tasty",
  "近い": "close", "遠い": "far", "速い": "fast", "早い": "early", "強い": "strong", "弱い": "weak",
  "長い": "long", "短い": "short", "大きい": "big", "小さい": "small", "正しい": "correct",
  "ひどい": "awful", "恥ずかしい": "embarrassing", "低い": "low", "暗い": "dark"
}));

export function adjectiveHint(entry: JmdictWord, target: string, reading: string) {
  const adjective = adjectives.get(target);
  if (!adjective && target !== "欲しい" && target !== "多い") return;
  const suffix = reading.match(/くなかった$|くない$|くなくて?$|かった$|すぎ(?:る|た)?$/)?.[0];
  if (!suffix || !entry.sense.some(s => s.partOfSpeech.some(p => p === "adj-i" || p === "adj-ix"))) return;
  const base = reading.slice(0, -suffix.length) + "い";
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

const counters = new Map(Object.entries({
  "人": "people", "回": "times", "個": "items", "年": "years", "歳": "yrs old", "点": "points",
  "ヶ月": "months", "か月": "months", "日": "days", "枚": "sheets", "匹": "animals", "台": "units"
}));

export function japaneseSubtitleHint(target: string, reading: string, pos = "") {
  if (pos === "名詞-接尾-助数詞" && counters.has(target)) return counters.get(target);
  if (target === "目" && pos === "名詞-接尾-一般") return "ordinal";
  if (target === "第" && pos === "接頭詞-数接続") return "ordinal";
  if (target === "用" && pos === "名詞-接尾-一般") return "for";
  if ((target === "すごい" || target === "凄い") && reading === "すごく") return "really";
  if (target === "ない" && reading === "なかった") return "there was none";
  if ((target === "わかる" || target === "分かる") && reading === "わかった") return "got it";
  if (target === "うまい" && reading === "うまく") return "well";
  if (target === "エグい" && reading === "えぐい") return "intense";
  return japanesePhrases.get(target)?.hint ?? japanese.get(target);
}

const cantonese = new Map(Object.entries({
  "個": "counter", "啲": "some", "咗": "done", "緊": "-ing", "嘢": "thing", "佢": "he/she",
  "佢哋": "they", "你哋": "you all", "會": "will", "喺": "at / in", "喺度": "here / -ing",
  "呢": "this", "嗰": "that", "咩": "what?", "點": "how?", "幾": "how…?",
  "得": "can", "冇": "none", "啫": "only", "唔好": "don't / bad",
  "有啲": "a little", "好似": "seems like", "係咪": "is it?", "就": "then", "係": "is",
  "都": "also", "噉": "so", "最": "most", "次": "time", "第": "ordinal", "種": "kind",
  "人": "person", "聽": "listen", "睇": "watch", "搵": "seek",
  "諗": "think", "試": "try", "用": "use", "嚟": "come", "去": "go", "到": "arrive",
  "返": "return", "出": "go out", "出嚟": "come out", "入嚟": "come in", "走": "leave",
  "等": "wait", "等陣": "wait a bit", "幫": "help", "講": "say", "問": "ask", "叫": "call",
  "識": "know", "明": "get it", "驚": "scared", "靚": "pretty", "完": "finish",
  "大": "big", "勁": "strong", "畀": "give", "帶": "bring", "攞": "get",
  "直播": "livestream", "搞掂": "done", "跟住": "then / follow", "覺得": "feel / think",
  "好多": "a lot", "試吓": "give it a try", "唔該": "thanks", "成日": "often / daily",
  "住": "stay", "下": "down", "嗎": "yes/no?", "未": "not yet", "只有": "only",
  "將": "will", "小": "small", "哋": "plural", "在": "at", "零": "zero", "囉": "obvious",
  "件": "counter", "條": "counter", "隻": "counter", "首": "counter",
  "呀": "softens", "喇": "now", "咦": "huh?", "哦": "oh", "嗯": "mm", "淨係": "only",
  "換": "swap", "姐": "big sis", "妹": "lil sis", "貴": "pricey", "易": "easy", "難": "hard",
  "被": "passive", "比": "compare", "信": "believe", "邊": "which?", "送": "send",
  "放": "put", "入": "enter", "讀": "read", "晒": "all", "笑": "laugh", "按": "press",
  "寫": "write", "瞓": "sleep", "喊": "cry", "傾": "chat", "答": "answer", "嬲": "angry",
  "識得": "know how", "從來": "ever", "同時": "at once", "至少": "at least", "努力": "work hard",
  "以為": "thought", "參加": "take part", "嚟講": "speaking of", "做到": "manage to do"
}));

export const cantoneseSubtitleHint = (target: string, usage?: string, entryHint?: string) =>
  cantoneseVariant(target, usage)?.hint ?? entryHint ?? cantonesePhrases.get(target)?.hint ?? cantonese.get(target);
