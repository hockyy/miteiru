import type {Region} from './data';
import type {CharacterAnalysis} from './tree';

// Names used when describing a written character aloud. A name belongs to a
// form in a particular position, not to every character under that number.
// See docs/RADICAL_DATA.md for the conventions and reference dictionaries.
function part(
  number: number, forms: string, position: 'Left' | 'Right' | 'Bottom' | 'Top' | 'Outside', example: string,
  zh: string, zhHant: string, pinyin: string, yue: string, jyutping: string, ja: string, romaji: string, aliases: string,
  japaneseTerm = ja,
) {
  return {
    number, forms: Array.from(forms), position, example,
    labels: {zh, zhHant, yue, ja}, readings: {zh: pinyin, zhHant: pinyin, yue: jyutping, ja: romaji},
    aliases: aliases.split(' '), japaneseTerm,
  };
}
export type PartName = ReturnType<typeof part>;

export const partNames: readonly PartName[] = [
  part(9, '亻', 'Left', '休',
    '单人旁', '單人旁', 'dān rén páng', '單人旁', 'daan1 jan4 pong4', 'にんべん', 'ninben', '人偏 单立人 單立人 單企人 企人邊 人字旁'),
  part(14, '冖', 'Top', '冠',
    '秃宝盖', '禿寶蓋', 'tū bǎo gài', '禿寶蓋', 'tuk1 bou2 goi3', 'ワかんむり', 'wakanmuri', 'ワ冠 冧宮頭 平宝盖 平寶蓋', 'ワ冠'),
  part(15, '冫', 'Left', '冷',
    '两点水', '兩點水', 'liǎng diǎn shuǐ', '兩點水', 'loeng5 dim2 seoi2', 'にすい', 'nisui', '二水 冰字旁'),
  part(17, '凵', 'Outside', '凶',
    '凶字框', '凶字框', 'xiōng zì kuàng', '凶字框', 'hung1 zi6 kwaang1', 'かんにょう', 'kannyou', 'うけばこ ukebako'),
  part(18, '刂', 'Right', '利',
    '立刀旁', '立刀旁', 'lì dāo páng', '刀字邊', 'dou1 zi6 bin1', 'りっとう', 'rittou', '立刀 利刀邊 侧刀旁 側刀旁 ritto', '立刀'),
  part(20, '勹', 'Outside', '包',
    '包字头', '包字頭', 'bāo zì tóu', '包字頭', 'baau1 zi6 tau4', 'つつみがまえ', 'tsutsumigamae', '包み構え'),
  part(22, '匚', 'Outside', '匠',
    '三框栏', '三框欄', 'sān kuàng lán', '匡字框', 'hong1 zi6 kwaang1', 'はこがまえ', 'hakogamae', '区字框 區字框 匚構え'),
  part(27, '厂', 'Outside', '原',
    '厂字头', '厂字頭', 'chǎng zì tóu', '雁字頭', 'ngaan6 zi6 tau4', 'がんだれ', 'gandare', '厂字旁 雁垂れ'),
  part(30, '口', 'Left', '唱',
    '口字旁', '口字旁', 'kǒu zì páng', '口字邊', 'hau2 zi6 bin1', 'くちへん', 'kuchihen', '口偏'),
  part(31, '囗', 'Outside', '國',
    '国字框', '國字框', 'guó zì kuàng', '國字框', 'gwok3 zi6 kwaang1', 'くにがまえ', 'kunigamae', '大口框 国構え 國構え'),
  part(32, '土', 'Left', '地',
    '提土旁', '提土旁', 'tí tǔ páng', '土字邊', 'tou2 zi6 bin1', 'つちへん', 'tsuchihen', '土偏 土字旁'),
  part(38, '女', 'Left', '好',
    '女字旁', '女字旁', 'nǚ zì páng', '女字邊', 'neoi5 zi6 bin1', 'おんなへん', 'onnahen', '女偏'),
  part(39, '子', 'Left', '孩',
    '子字旁', '子字旁', 'zǐ zì páng', '子字邊', 'zi2 zi6 bin1', 'こへん', 'kohen', '子偏', '子偏'),
  part(40, '宀', 'Top', '家',
    '宝盖头', '寶蓋頭', 'bǎo gài tóu', '寶蓋頭', 'bou2 goi3 tau2', 'ウかんむり', 'ukanmuri', 'ウ冠 冧篷頭 冧寶頭 宝盖 寶蓋 bou2goi3tau4', 'ウ冠'),
  part(46, '山', 'Left', '峰',
    '山字旁', '山字旁', 'shān zì páng', '山字邊', 'saan1 zi6 bin1', 'やまへん', 'yamahen', '山偏'),
  part(53, '广', 'Outside', '廣',
    '广字头', '廣字頭', 'guǎng zì tóu', '廣字頭', 'gwong2 zi6 tau4', 'まだれ', 'madare', '麻垂れ'),
  part(54, '廴', 'Outside', '建',
    '建之旁', '建之旁', 'jiàn zhī páng', '建字旁', 'gin3 zi6 pong4', 'えんにょう', 'ennyou', '建之底 艇字邊 いんにょう えんにゅう'),
  part(57, '弓', 'Left', '弦',
    '弓字旁', '弓字旁', 'gōng zì páng', '弓字邊', 'gung1 zi6 bin1', 'ゆみへん', 'yumihen', '弓偏'),
  part(59, '彡', 'Right', '彩',
    '三撇', '三撇', 'sān piě', '三撇', 'saam1 pit3', 'さんづくり', 'sanzukuri', '三撇儿 三撇兒 sandzukuri'),
  part(60, '彳', 'Left', '待',
    '双人旁', '雙人旁', 'shuāng rén páng', '雙人旁', 'soeng1 jan4 pong4', 'ぎょうにんべん', 'gyouninben', '行人偏 双立人 雙立人 雙企人 gyoninben'),
  part(61, '忄', 'Left', '情',
    '竖心旁', '豎心旁', 'shù xīn páng', '豎心邊', 'syu6 sam1 bin1', 'りっしんべん', 'risshinben', '立心偏 竪心旁'),
  part(61, '心', 'Bottom', '想',
    '心字底', '心字底', 'xīn zì dǐ', '心字底', 'sam1 zi6 dai2', 'したごころ', 'shitagokoro', '下心', '下心'),
  part(64, '扌', 'Left', '打',
    '提手旁', '提手旁', 'tí shǒu páng', '剔手邊', 'tik1 sau2 bin1', 'てへん', 'tehen', '手偏 扌旁 手字旁', '手偏'),
  part(66, '攵', 'Right', '教',
    '反文旁', '反文旁', 'fǎn wén páng', '反文邊', 'faan2 man4 bin1', 'のぶん', 'nobun', '反文 反文儿 反文兒 ぼくづくり'),
  part(72, '日', 'Left', '明',
    '日字旁', '日字旁', 'rì zì páng', '日字邊', 'jat6 zi6 bin1', 'にちへん', 'nichihen', '日偏 ひへん hihen', '日偏'),
  part(74, '月', 'Left', '朧',
    '月字旁', '月字旁', 'yuè zì páng', '月字邊', 'jyut6 zi6 bin1', 'つきへん', 'tsukihen', '月偏', '月偏'),
  part(75, '木', 'Left', '林',
    '木字旁', '木字旁', 'mù zì páng', '木字邊', 'muk6 zi6 bin1', 'きへん', 'kihen', '木偏', '木偏'),
  part(85, '氵', 'Left', '清',
    '三点水', '三點水', 'sān diǎn shuǐ', '三點水', 'saam1 dim2 seoi2', 'さんずい', 'sanzui', '三水'),
  part(86, '火', 'Left', '灯',
    '火字旁', '火字旁', 'huǒ zì páng', '火字邊', 'fo2 zi6 bin1', 'ひへん', 'hihen', '火偏', '火偏'),
  part(86, '灬', 'Bottom', '照',
    '四点底', '四點底', 'sì diǎn dǐ', '四點火', 'sei3 dim2 fo2', 'れっか', 'rekka', '四点火 れんが renga', '列火'),
  part(93, '牜', 'Left', '物',
    '牛字旁', '牛字旁', 'niú zì páng', '左旁牛', 'zo2 pong4 ngau4', 'うしへん', 'ushihen', '牛偏'),
  part(94, '犭', 'Left', '猫',
    '反犬旁', '反犬旁', 'fǎn quǎn páng', '狗爪邊', 'gau2 zaau2 bin1', 'けものへん', 'kemonohen', '獣偏 犬字旁'),
  part(96, '𤣩王', 'Left', '理',
    '王字旁', '王字旁', 'wáng zì páng', '王字邊', 'wong4 zi6 bin1', 'たまへん', 'tamahen', '玉偏 王偏 おうへん ouhen 斜玉旁 斜王旁 玉字旁 玉王邊 玉字邊'),
  part(104, '疒', 'Outside', '病',
    '病字头', '病字頭', 'bìng zì tóu', '病字頭', 'beng6 zi6 tau4', 'やまいだれ', 'yamaidare', '病垂れ 疾病頭 病字邊'),
  part(109, '目', 'Left', '眼',
    '目字旁', '目字旁', 'mù zì páng', '目字邊', 'muk6 zi6 bin1', 'めへん', 'mehen', '目偏'),
  part(112, '石', 'Left', '硬',
    '石字旁', '石字旁', 'shí zì páng', '石字邊', 'sek6 zi6 bin1', 'いしへん', 'ishihen', '石偏'),
  part(113, '礻', 'Left', '神',
    '示字旁', '示字旁', 'shì zì páng', '神字邊', 'san4 zi6 bin1', 'しめすへん', 'shimesuhen', '示偏'),
  part(115, '禾', 'Left', '秋',
    '禾木旁', '禾木旁', 'hé mù páng', '禾字邊', 'wo4 zi6 bin1', 'のぎへん', 'nogihen', '禾偏 禾字旁'),
  part(118, '𥫗竹', 'Top', '答',
    '竹字头', '竹字頭', 'zhú zì tóu', '竹字頭', 'zuk1 zi6 tau4', 'たけかんむり', 'takekanmuri', '竹冠 竹花頭'),
  part(119, '米', 'Left', '糖',
    '米字旁', '米字旁', 'mǐ zì páng', '米字邊', 'mai5 zi6 bin1', 'こめへん', 'komehen', '米偏'),
  part(120, '纟糹糸', 'Left', '紅',
    '绞丝旁', '絞絲旁', 'jiǎo sī páng', '絲字旁', 'si1 zi6 pong4', 'いとへん', 'itohen', '糸偏 絲字邊 繑絲邊'),
  part(122, '罒', 'Top', '罰',
    '四字头', '四字頭', 'sì zì tóu', '四字頭', 'sei3 zi6 tau4', 'あみがしら', 'amigashira', '網頭 网字头 網字頭'),
  part(130, '月⺼', 'Left', '肝',
    '肉月旁', '肉月旁', 'ròu yuè páng', '肉字邊', 'juk6 zi6 bin1', 'にくづき', 'nikuzuki', '肉月 肉字旁 nikudzuki', '肉月'),
  part(140, '艹', 'Top', '花',
    '草字头', '草字頭', 'cǎo zì tóu', '草字頭', 'cou2 zi6 tau4', 'くさかんむり', 'kusakanmuri', '草冠 草字头儿 草字頭兒 草花頭'),
  part(141, '虍', 'Outside', '虎',
    '虎字头', '虎字頭', 'hǔ zì tóu', '虎字頭', 'fu2 zi6 tau4', 'とらがしら', 'toragashira', 'とらかんむり 虎頭'),
  part(142, '虫', 'Left', '蛇',
    '虫字旁', '虫字旁', 'chóng zì páng', '虫字邊', 'cung4 zi6 bin1', 'むしへん', 'mushihen', '虫偏 蟲字旁'),
  part(145, '衤', 'Left', '被',
    '衣字旁', '衣字旁', 'yī zì páng', '衣字邊', 'ji1 zi6 bin1', 'ころもへん', 'koromohen', '衣偏 禮衣邊'),
  part(149, '讠訁', 'Left', '語',
    '言字旁', '言字旁', 'yán zì páng', '言字邊', 'jin4 zi6 bin1', 'ごんべん', 'gonben', '言偏'),
  part(154, '贝貝', 'Left', '財',
    '贝字旁', '貝字旁', 'bèi zì páng', '貝字邊', 'bui3 zi6 bin1', 'かいへん', 'kaihen', '貝偏', '貝偏'),
  part(157, '𧾷足', 'Left', '路',
    '足字旁', '足字旁', 'zú zì páng', '足字邊', 'zuk1 zi6 bin1', 'あしへん', 'ashihen', '足偏'),
  part(159, '车車', 'Left', '軒',
    '车字旁', '車字旁', 'chē zì páng', '車字邊', 'ce1 zi6 bin1', 'くるまへん', 'kurumahen', '車偏'),
  part(162, '辶', 'Outside', '道',
    '走之底', '走之底', 'zǒu zhī dǐ', '走之底', 'zau2 zi1 dai2', 'しんにょう', 'shinnyou', '走之旁 走之儿 走之兒 しんにゅう しにょう shinnyuu shinnyo'),
  part(163, '阝', 'Right', '都',
    '右耳旁', '右耳旁', 'yòu ěr páng', '右耳旁', 'jau6 ji5 pong4', 'おおざと', 'oozato', '右耳刀 おおざる ozato'),
  part(167, '钅釒金', 'Left', '銀',
    '金字旁', '金字旁', 'jīn zì páng', '金字邊', 'gam1 zi6 bin1', 'かねへん', 'kanehen', '金偏'),
  part(169, '门門', 'Outside', '間',
    '门字框', '門字框', 'mén zì kuàng', '門字框', 'mun4 zi6 kwaang1', 'もんがまえ', 'mongamae', '門構え 門構', '門構え'),
  part(170, '阝', 'Left', '院',
    '左耳旁', '左耳旁', 'zuǒ ěr páng', '左耳旁', 'zo2 ji5 pong4', 'こざとへん', 'kozatohen', '左耳刀 こざと 耳仔邊 斧頭邊'),
  part(173, '雨', 'Top', '雪',
    '雨字头', '雨字頭', 'yǔ zì tóu', '雨字頭', 'jyu5 zi6 tau4', 'あめかんむり', 'amekanmuri', '雨冠'),
  part(181, '页頁', 'Right', '頭',
    '页字旁', '頁字旁', 'yè zì páng', '頁字邊', 'jip6 zi6 bin1', 'おおがい', 'oogai', '頁旁 ogai'),
  part(184, '饣飠𩙿', 'Left', '飯',
    '食字旁', '食字旁', 'shí zì páng', '食字邊', 'sik6 zi6 bin1', 'しょくへん', 'shokuhen', '食偏'),
  part(187, '马馬', 'Left', '駅',
    '马字旁', '馬字旁', 'mǎ zì páng', '馬字邊', 'maa5 zi6 bin1', 'うまへん', 'umahen', '馬偏'),
  part(195, '鱼魚', 'Left', '鮭',
    '鱼字旁', '魚字旁', 'yú zì páng', '魚字邊', 'jyu4 zi6 bin1', 'うおへん', 'uohen', '魚偏 さかなへん sakanahen'),
];

export function partLabel(name: PartName, region: Region) {
  return name.labels[region] + ' · ' + name.readings[region];
}

// A spoken name such as きへん can be filed under its written form 木偏.
export function partHeadword(name: PartName, region: Region) {
  return region === 'ja' ? name.japaneseTerm : name.labels[region];
}

export function componentNames(analysis: CharacterAnalysis) {
  const {radical, fullRadical, parts} = analysis;
  if (!radical) return [];
  return partNames.filter(name => name.number === radical.number && (fullRadical === radical ||
    parts.some(p => p.radical === radical && p.position === name.position && name.forms.includes(p.glyph))));
}

// Permit tone-free Pinyin and Jyutping, long vowels, half-width kana and
// Japanese input in either syllabary. Keep kana voicing and ü distinct.
export function normalizeReading(input: string) {
  return input.normalize('NFKC').toLowerCase()
    .replace(/[ァ-ヶ]/gu, char => String.fromCodePoint(char.codePointAt(0) - 0x60))
    .normalize('NFD').replace(/[\u0300-\u0304\u030c]/gu, '').normalize('NFC')
    .replace(/[\s'’-]/gu, '').replace(/([a-zü])[1-6]/gu, '$1');
}

const nameIndex = new Map<string, PartName[]>();
for (const name of partNames) {
  const keys = [...Object.values(name.labels), ...Object.values(name.readings), ...name.aliases, name.japaneseTerm];
  for (const key of new Set(keys.map(normalizeReading))) {
    const matches = nameIndex.get(key);
    if (matches) matches.push(name);
    else nameIndex.set(key, [name]);
  }
}

export function namedParts(input: string): readonly PartName[] {
  return nameIndex.get(normalizeReading(input)) ?? [];
}

export function matchingNameIds(input: string) {
  const normalized = normalizeReading(input);
  const result = new Set<number>();
  if (!normalized) return result;
  // A single visible component should still find its exact shape. For longer
  // queries, show exact homophones first, then allow completion by prefix.
  if (/^\p{Unified_Ideograph}$/u.test(normalized)) return result;
  for (const [key, names] of nameIndex) {
    if (key.startsWith(normalized)) for (const name of names) result.add(name.number);
  }
  return result;
}
