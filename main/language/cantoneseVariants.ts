/**
 * Characters that Hong Kong writes in two ways. CantoDict has 說話 and 説明, 戶口 and 住户, and people type either, so a
 * word that isn't listed in one spelling is looked for in the other.
 */
const PAIRS = ("兌兑 囪囱 悅悦 戶户 搵揾 敘敍 棱稜 檯枱 溫温 濕溼 癡痴 秘祕 稅税 脫脱 臥卧 臺台 蔥葱 蘊藴 蛻蜕 眾衆 衛衞 說説 醞醖 缽鉢 鉤鈎 銳鋭 閱閲 為爲 偽僞 唇脣 粽糉 吃喫 "
  + "拐枴 灶竈 皂皁 煙菸 才纔 踴踊 核覈 裡裏 著着 線綫 麵麪 卻却 群羣 峰峯 床牀 啟啓 雞鷄 污汚 鋪舖 廁厠 歎嘆 艷豔 強强 匯滙 鑑鑒 捏揑 週周 跡迹 鏽銹 鹼礆").split(" ");

const other = new Map(PAIRS.flatMap((pair) => {
  const [usual, rare] = Array.from(pair);
  return [[usual, rare], [rare, usual]] as Array<[string, string]>;
}));

/** The word with one of its characters, and then with all of them, in the other spelling. */
export const otherForms = (word: string): string[] => {
  const characters = Array.from(word);
  const places = characters.flatMap((character, index) => other.has(character) ? [index] : []);
  if (!places.length || places.length > 4) return [];
  const swapped = (chosen: readonly number[]) => characters.map((character, index) => chosen.includes(index) ? other.get(character)! : character).join("");
  return [...places.map((place) => swapped([place])), ...(places.length > 1 ? [swapped(places)] : [])];
};
