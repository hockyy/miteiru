/** 高高兴兴 and 乾乾淨淨 say each character of a word twice. */
const doubled = /^(\p{Script=Han})\1(\p{Script=Han})\2$/u;

/** The word a doubled one is made of: 高兴 for 高高兴兴. */
export const undoubled = (word: string) => {
  const parts = word.length === 4 ? doubled.exec(word) : null;
  return parts && parts[1] !== parts[2] ? parts[1] + parts[2] : undefined;
};

// Light in 漂亮 and 清楚, and in their own tone in 漂漂亮亮 and 清清楚楚.
const ownTone: Record<string, string> = {
  亮: "liang4", 服: "fu2", 楚: "chu3", 闹: "nao4", 鬧: "nao4", 白: "bai2", 实: "shi2", 實: "shi2", 气: "qi4", 氣: "qi4",
  落: "luo4", 当: "dang1", 當: "dang1", 快: "kuai4", 和: "huo2", 蹭: "ceng4", 净: "jing4", 淨: "jing4", 静: "jing4", 靜: "jing4"
};
const light = (syllable: string) => /5$|^[^0-9āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]+$/u.test(syllable);

/** The syllables of a doubled word, from those of its four characters. The second half is never light. */
export function doubledPinyin(word: string, syllables: readonly string[]): string[] | undefined {
  const base = undoubled(word);
  if (!base || syllables.length !== 4) return;
  const ending = base === "暖和" ? "huo2" : [syllables[2], syllables[3]].find((syllable) => !light(syllable)) ?? ownTone[base[1]];
  if (!ending || syllables[2] === ending && syllables[3] === ending) return;
  return [syllables[0], syllables[1], ending, ending];
}

/** 高高興興 is gou1 gou1 hing3 hing3, and the changed tone of 靜靜 doesn't reach 安安靜靜. */
export function doubledJyutping(word: string, syllables: readonly string[]): string[] | undefined {
  if (!undoubled(word) || syllables.length !== 4 || syllables[2] === syllables[3] || word.endsWith("婆")) return;
  return [syllables[0], syllables[1], syllables[2], syllables[2]];
}
