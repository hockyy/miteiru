import {characterRow, description, readings, type RadicalData, type Region} from './data';
import {isLayout, isPart} from './ids';
import {characterTree, componentRoles, radicalForms, visibleParts, type CharacterAnalysis} from './tree';
import {kangxiRadicals} from './kangxi';
import {matchingNameIds, namedParts, normalizeReading, type PartName} from './partNames';

export type FamilyKind = 'sound' | 'part' | 'radical' | 'layout';
export interface CharacterFamily {
  kind: FamilyKind;
  label: string;
  anchor: string;
  members: string[];
}

const starters: Record<Region, string> = {
  zh: '清情晴请睛静精青猜轻亲语说话读听讲钟喝河海湖洗汽油汁流游江浪沙水泳汉字学爱休会明朋吃吗唱口叫问知回园国学校住你他作人书看眼木林森本树和心想快忙火灯手打找推拉金钱车龙马妈鱼猫鸟风门日月雨雪',
  zhHant: '清情晴請睛靜精青猜輕親語說話讀聽講鐘喝河海湖洗汽油汁流游江浪沙水泳漢字學愛休會明朋吃嗎唱口叫問知回園國學校住你他作人書看眼木林森本樹和心想快忙火燈手打找推拉金錢車龍馬媽魚貓鳥風門日月雨雪',
  yue: '睇嘅喺唔咩啦嘢咗呢呀嘥啱噉嗰咁哦㗎咯哋食飯飲茶講話聲聽讀語寫字學愛清情晴請睛靜精青猜輕親喝河海湖洗汽油汁流游江浪沙水泳漢明朋休會吃唱口叫問知回園國學校住你佢他作人書看眼木林森本樹和心想快忙火燈手打找推拉金錢車龍馬媽魚貓鳥風門日月雨雪',
  ja: '清情晴請精静青語話読聞言記海洗泳洋漢河湖汽油汁流遊江波砂水字学愛休会明友食飲歌口問知回園国校住作人書見目眼木林森本村桜和心思快忙火灯手打持探推引金銀車竜馬魚猫鳥風門日月雨雪駅電時道理間家好安世界音楽新体形部都院親白',
};

interface Relations {
  parts: Map<string, string[]>;
  sound: Map<string, string[]>;
  index: Map<number, string[]>;
  layout: Map<string, string[]>;
}
const relationsCache = new WeakMap<RadicalData, Partial<Record<Region, Relations>>>();

function add<T>(map: Map<T, string[]>, key: T, glyph: string) {
  const items = map.get(key);
  if (!items) map.set(key, [glyph]);
  else if (items.at(-1) !== glyph) items.push(glyph);
}

/** Invert the regional component graph once, only after someone opens the
 * family finder. The familiar sets are ranking aids, not proficiency levels. */
function relations(data: RadicalData, region: Region): Relations {
  const cache = relationsCache.get(data) ?? {};
  if (cache[region]) return cache[region];
  const result: Relations = {
    parts: new Map(), sound: new Map(), index: new Map(), layout: new Map(),
  };
  const familiar = data.index.familiar;
  const prefer = familiar?.[region === 'zhHant' ? 'zh' : region] ?? '';
  const scripts = data.index.scripts;
  const avoid = new Set(region === 'ja' ? '' :
    region === 'zh' ? scripts?.traditionalOnly : scripts?.simplifiedOnly);
  const known = new Set(prefer);
  if (region === 'zhHant') {
    for (const glyph of prefer) {
      for (const variant of characterRow(data, glyph)?.[2] ?? '') known.add(variant);
    }
  }
  const order = new Set(starters[region]);
  const grades: string[][] = [[], [], [], [], [], []];
  for (const source of data.rare ? [data.index, data.rare.index] : [data.index]) {
    for (const glyph of Object.keys(source.characters)) {
      if (order.has(glyph)) continue;
      const row = source.characters[glyph];
      const grade = avoid.has(glyph) ? 4 : known.has(glyph) ? 0 :
        row[region === 'ja' ? 6 : region === 'yue' ? 4 : 3] ? row[5] ? 1 : 2 : row[5] ? 3 : 5;
      grades[grade].push(glyph);
    }
  }
  for (const grade of grades) for (const glyph of grade) order.add(glyph);
  for (const glyph of order) {
    const row = characterRow(data, glyph);
    if (!row) continue;
    add(result.index, row[0], glyph);
    const ids = description(data, glyph, region);
    if (!ids) continue;
    add(result.layout, ids[0], glyph);
    for (const value of ids) if (isPart(value)) add(result.parts, value, glyph);
    const sound = componentRoles(data, glyph, region).sound;
    if (sound) add(result.sound, sound, glyph);
  }
  cache[region] = result;
  relationsCache.set(data, cache);
  return result;
}

export function characterFamilies(data: RadicalData, analysis: CharacterAnalysis, region: Region) {
  const {glyph, tree, radical, soundPart} = analysis;
  const {sound, parts, index, layout} = relations(data, region);
  const groups: CharacterFamily[] = [];

  function group(kind: FamilyKind, label: string, anchor: string, source?: string[]) {
    const members = source?.filter(item => item !== glyph);
    if (members?.length) groups.push({kind, label, anchor, members});
  }

  if (soundPart) group('sound', 'Sound family', soundPart.glyph, sound.get(soundPart.glyph));
  group('sound', 'Sound from', glyph, sound.get(glyph));
  group('part', 'Contains', glyph, parts.get(glyph));
  for (const part of new Set(analysis.parts.map(part => part.glyph))) {
    if (part !== glyph) group('part', 'Also contains', part, parts.get(part));
  }
  if (radical) group('radical', 'Radical', radical.character, index.get(radical.number));
  if (tree.layout) group('layout', 'Layout', tree.layout, layout.get(tree.layout));
  return groups;
}

type SearchPart = string | readonly PartName[];

/** Accept both 氵青 and a name followed by a shape, such as さんずい 青.
 * A three-syllable spoken name counts as one part. Unrecognized names
 * shouldn't silently drop out and return results for the remaining part. */
export function parsePartQuery(query: string): SearchPart[] {
  const terms: SearchPart[] = [];
  for (const group of query.trim().split(/[+＋,，、]+/u)) {
    const words = group.trim().split(/\s+/u);
    for (let start = 0; start < words.length;) {
      let end = Math.min(start + 4, words.length);
      while (end > start) {
        const names = namedParts(words.slice(start, end).join(' '));
        if (names.length) {
          terms.push(names);
          break;
        }
        end--;
      }
      if (end > start) start = end;
      else {
        for (const char of words[start++]) {
          if (isPart(char)) terms.push(char);
          else if (!isLayout(char)) return [];
        }
      }
    }
  }
  return terms;
}

function namedMatches(data: RadicalData, region: Region, glyph: string, terms: SearchPart[]) {
  const parts = visibleParts(characterTree(data, glyph, region, {levels: 1, splitRadical: true}));
  if (parts.length < terms.length) return false;
  const options = terms.map(term => parts.filter(p => typeof term === 'string' ? term === p.glyph :
    term.some(name => name.position === p.position && name.forms.includes(p.glyph) &&
      (p.glyph !== '月' || name.number === p.radical?.number))));
  // Consume each visible occurrence once, even for e.g. 木 木字旁. Assign the
  // most constrained term first so it can claim the left occurrence in 林.
  options.sort((a, b) => a.length - b.length);
  const used = new Set();
  function assign(index: number): boolean {
    if (index === options.length) return true;
    for (const part of options[index]) {
      if (used.has(part)) continue;
      used.add(part);
      if (assign(index + 1)) return true;
      used.delete(part);
    }
    return false;
  }
  return assign(0);
}

export function findByParts(data: RadicalData, region: Region, query: string) {
  const terms = parsePartQuery(query);
  if (!terms.length || terms.length > 6) return [];
  const {parts} = relations(data, region);
  if (!terms.every((term): term is string => typeof term === 'string')) {
    const candidates = terms.map(term => typeof term === 'string' ? parts.get(term) ?? [] :
      [...new Set(term.flatMap(name => name.forms.flatMap(form => parts.get(form) ?? [])))]);
    const shortest = candidates.sort((a, b) => a.length - b.length)[0];
    return shortest.filter(glyph => namedMatches(data, region, glyph, terms));
  }
  const unique = new Set(terms);
  const candidates = [...unique].map(key => parts.get(key) ?? []).sort((a, b) => a.length - b.length);
  if (terms.length === 1) return candidates[0];
  const counts = [...unique].map(key => [key, terms.filter(t => t === key).length] as const);
  return candidates[0].filter(glyph => {
    const ids = description(data, glyph, region);
    return counts.every(([key, count]) => ids.split(key).length > count);
  });
}

export function findRadicals(data: RadicalData, region: Region, input: string) {
  const query = input.trim().toLowerCase().replace(/^#/, '');
  if (!query) return kangxiRadicals;
  if (/^\d{1,3}$/.test(query)) return kangxiRadicals.filter(r => r.number === Number(query));
  const exact = namedParts(query);
  if (exact.length) return kangxiRadicals.filter(r => exact.some(name => name.number === r.number));
  const names = matchingNameIds(query);
  const normalized = normalizeReading(query);
  return kangxiRadicals.filter(radical => {
    if (names.has(radical.number)) return true;
    if (radicalForms(radical).includes(query) || radical.meaning.toLowerCase().includes(query)) return true;
    const values = readings(characterRow(data, radical.character), region);
    return !!normalized && values.some(value => normalizeReading(value).startsWith(normalized));
  });
}
