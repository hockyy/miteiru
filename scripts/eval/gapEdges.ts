/**
 * Common words that lose a character when a common short word stands beside them, for languageGaps.ts. 感人 and 手機
 * are whole alone, but 好感人 was cut 好感/人 and 手機會 手/機會. Each word is put behind and before the short words
 * its kind often meets, and a line is a find when a token runs over the edge of the word.
 */
import type {openLanguage} from "./engines";

type Engine = Awaited<ReturnType<typeof openLanguage>>;
type Kind = "a" | "n" | "v";

const beside: Record<"zh-Hans" | "yue", Record<"left" | "right", Record<Kind, string>>> = {
  yue: {
    left: {a: "好 幾 咁 太 最 唔 都 仲 又 有啲", n: "個 啲 有 冇 買 嘅 係 同 呢個 喺 好多 我 佢 一個 用 搵 做 大 新", v: "我 佢 你 去 要 想 會 唔 就 都 先 又 再 可以 唔好 人"},
    right: {a: "人 嘅 呀 喇 啲 過 到", n: "好 係 有 冇 唔 都 同 嘅 會 話 壞咗 大 細 多 貴 上 入面", v: "咗 緊 過 到 晒 人 嘢 先 啦 得 返 埋 一 佢 我 好 唔"}
  },
  "zh-Hans": {
    left: {a: "很 太 最 更 不 好 真 都 又 有点", n: "个 这个 那个 有 没 买 的 是 和 在 我 他 一个 用 找 做 大 新 小", v: "我 他 你 去 要 想 会 不 就 都 先 又 再 可以 别 人"},
    right: {a: "的 了 吗 啊 人 过", n: "会 是 有 没 很 不 都 就 的 里 上 话 坏了 大 小 多 好", v: "了 着 过 到 人 的 我 他 完 好 不 一下 得 起来"}
  }
};

const kindOf = (part = ""): Kind | undefined => /^[ailz]/.test(part) ? "a" : part.startsWith("v") ? "v" : !part || /^[nstfj]/.test(part) ? "n" : undefined;

/** How each broken line is cut, with the word it should have kept. */
export const brokenEdges = async (engine: Engine, language: "zh-Hans" | "yue", words: readonly string[]) => {
  const alone = await Promise.all(words.map((word) => engine.tokens(word)));
  const lines = words.flatMap((word, index) => {
    const [token, ...rest] = alone[index] as Array<{origin: string; part?: string}>;
    const kind = rest.length ? undefined : kindOf(token?.part);
    if (!kind) return [];
    const {left, right} = beside[language];
    return [...left[kind].split(" ").map((short) => ({word, before: short, after: ""})), ...right[kind].split(" ").map((short) => ({word, before: "", after: short}))];
  });
  const cuts: Array<{word: string; cut: string; frame: string}> = [];
  for (let from = 0; from < lines.length; from += 4000) {
    const part = lines.slice(from, from + 4000);
    const answers = await Promise.all(part.map(({word, before, after}) => engine.tokens(before + word + after)));
    for (const [index, {word, before, after}] of part.entries()) {
      const start = before.length, end = start + word.length;
      let at = 0;
      const over = answers[index].some(({origin}) => {
        const [first, last] = [at, at += origin.length];
        return first < start && start < last && last < end || start < first && first < end && end < last;
      });
      if (over) cuts.push({word, cut: answers[index].map(({origin}) => origin).join("/"), frame: [before, word, after].filter(Boolean).join("/")});
    }
  }
  return cuts;
};
