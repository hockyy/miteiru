import {cantonesePhrases, japanesePhrases, type LearnerPhrase} from "../../../main/dictionary/learnerPhrases";

// A few good starting points when looking up an isolated word. Prefer common
// spoken uses, without offering arbitrary substrings of a longer spelling.
export const phraseLinks = {
  ja: {
    配信: ["ライブ配信", "配信者"], ライブ: ["ライブ配信"], コメント: ["コメント欄"],
    視聴: ["視聴者"], 登録: ["登録者"], 評価: ["高評価"], 写真: ["プロフィール写真"],
    スクリーン: ["スクリーンショット", "フルスクリーン"], ファン: ["ファンアート"],
    ゲーム: ["ビデオゲーム"], 放送: ["再放送"], 起動: ["再起動"], 収益: ["収益化"],
    審査: ["審査員"], 優勝: ["優勝者"], 参加: ["参加者"], 決勝: ["決勝戦"],
    対戦: ["対戦相手"], 負け: ["負け組"], 相手: ["対戦相手"], 誕生: ["誕生日"],
    今: ["今すぐ", "今のところ"], すぐ: ["すぐに", "今すぐ", "すぐそば"], そば: ["すぐそば"], 一緒: ["一緒に"],
    どう: ["どうやって", "どうでもいい"], どれ: ["どれくらい", "どれだけ"],
    いい: ["いい感じ", "どうでもいい"], 感じ: ["いい感じ", "良い感じ"],
    気: ["気がする", "気にしないで", "気になる"], 気持ち: ["気持ち悪い"],
    手: ["手に入れる", "手に入る"], わけ: ["わけじゃない"], また: ["またね"],
    じゃあ: ["じゃあね"], 絶対: ["絶対に"], いつも: ["いつも通り"]
  },
  yue: {
    睇: ["睇下", "睇到", "睇吓"], 聽: ["聽到"], 試: ["試下", "試過"], 搵: ["搵到"],
    等: ["等下", "等一陣", "等一下"], 傾: ["傾吓"], 講: ["講吓", "講嚟講去", "講嘢"],
    嚟: ["過嚟", "落嚟", "上嚟"], 到: ["睇到", "聽到", "搵到"], 做: ["做咩", "點做", "做乜"],
    我: ["我嘅"], 你: ["你嘅"], 佢: ["佢嘅"], 我哋: ["我哋嘅"], 你哋: ["你哋嘅"], 佢哋: ["佢哋嘅"],
    啦: ["好啦", "算啦"], 過: ["試過", "睇過", "不過"], 返: ["返嚟", "返去"], 邊: ["邊度"],
    唔該: ["唔該晒"], 多謝: ["多謝晒"], 食: ["食飯", "嘢食"], 打: ["打機", "打中"],
    諗: ["諗住"], 好耐: ["好耐冇見"], 算: ["算啦", "點算"], 咪: ["咪住"],
    好: ["好正", "好叻", "好勁"], 正: ["好正"], 勁: ["好勁"], 叻: ["好叻"],
    唔: ["唔係", "唔知", "唔使"], 係: ["唔係", "係唔係"], 得: ["唔得", "得唔得"],
    使: ["唔使"], 知: ["唔知"], 記得: ["唔記得"], 明: ["唔明"], 識: ["唔識"],
    快: ["快啲"], 啲: ["快啲", "遲啲"], 冇: ["冇辦法", "冇可能", "冇心機"],
    意思: ["唔好意思"], 緊要: ["唔緊要"], 重播: ["即時重播"], 表情: ["表情符號"],
    郵件: ["垃圾郵件"], 計時: ["計時器"], 輸: ["輸家"], 捐: ["捐錢"]
  }
};

export type ConversationToken = {
  origin: string;
  part?: string;
  basicForm?: string;
  contextMeaning?: string;
  aiRetokenized?: boolean;
  userDictionaryMeaning?: string;
  userDictionaryId?: string;
  userDictionarySource?: string;
};

// Index only phrases designed to remain split. A substring of an unrelated
// token (気になる inside 元気 / に / なる) does not count as an occurrence.
function indexByFirstPart(phrases: ReadonlyMap<string, LearnerPhrase>) {
  const index = new Map<string, LearnerPhrase[]>();
  for (const phrase of phrases.values()) {
    if (!phrase.parts) continue;
    const first = phrase.parts[0];
    const list = index.get(first) ?? [];
    list.push(phrase);
    index.set(first, list);
  }
  for (const list of index.values()) list.sort((a, b) => b.surface.length - a.surface.length);
  return index;
}

const byFirstPart = {ja: indexByFirstPart(japanesePhrases), yue: indexByFirstPart(cantonesePhrases)};

export function phraseAt(lang: string, tokens: readonly ConversationToken[], start: number) {
  if (lang !== "ja" && lang !== "yue") return;
  const candidates = byFirstPart[lang].get(tokens[start]?.origin);
  if (!candidates) return;
  for (const phrase of candidates) {
    const parts = phrase.parts!;
    if (start + parts.length > tokens.length) continue;
    if (!parts.every((part, i) => {
      const token = tokens[start + i];
      return token.origin === part && !token.userDictionaryId && !token.userDictionarySource;
    })) continue;
    // 再試過 means trying again. 好啦 after a predicate needn't be agreement.
    if (phrase.surface === "試過" && tokens[start - 1]?.origin === "再") continue;
    if ((phrase.surface === "唔得" || phrase.surface === "唔係") && tokens[start - 1]?.origin === parts[1]) continue;
    if (phrase.surface === "好啦" && start > 0 && !/^[\p{P}\s]/u.test(tokens[start - 1].origin)) continue;
    if (parts[1] === "下" && /^(次|星期|禮拜|個月|年|場|局|輪)/.test(tokens[start + 2]?.origin ?? "")) continue;
    if (parts[1] === "下" && tokens[start + 2]?.origin === "個"
        && /^(星期|禮拜|月|年度|季度)$/.test(tokens[start + 3]?.origin ?? "")) continue;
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

export function conversationFor(lang: string, term: string, tokens: readonly ConversationToken[] = []) {
  if (lang !== "ja" && lang !== "yue") return;
  const phrases = lang === "ja" ? japanesePhrases : cantonesePhrases;
  const links: Record<string, string[]> = phraseLinks[lang];
  const example = phrases.get(term);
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
      if (phrase) add(phrase, false);
    }
  }
  if (example || related.length) return {example, related};
}
