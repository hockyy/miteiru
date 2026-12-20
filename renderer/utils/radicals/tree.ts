import {
  alternateRadicals, characterRow, description, historyRow, readings, structureRow,
  type RadicalData, type Region,
} from './data';
import {isIdeograph, layouts, parseShape, shapeLeaves, type Layout, type Shape} from './ids';
import {kangxiRadicals, type KangxiRadical} from './kangxi';

export const radicalByNumber = (number: number | undefined) => kangxiRadicals[(number ?? 0) - 1];
const canonical = new Map(kangxiRadicals.map(radical => [radical.character, radical]));
export const radicalForms = (radical: KangxiRadical) => [radical.character, ...radical.variants];

export function matchesRadical(radical: KangxiRadical | undefined, glyph: string, position: string) {
  if (!radical) return false;
  // These shapes have multiple identities. Never infer the index from a shape alone.
  if (glyph === '阝') return (radical.number === 170 && position === 'Left') ||
    (radical.number === 163 && position === 'Right');
  if (glyph === '⺝') return radical.number === 74 || radical.number === 130;
  if (glyph === '⺼' && radical.number === 130) return true;
  return radical.character === glyph || radical.variants.includes(glyph);
}

export type PartRole = 'meaning' | 'sound' | 'shape';
export interface Branch {
  /** The exact drawn component when it has a code point. Anonymous subgroups have none. */
  glyph?: string;
  /** Count for the visible spelling, which can differ from the full radical. */
  strokes?: number;
  position: string;
  role: PartRole;
  /** Set only when this part represents the parent's verified dictionary radical. */
  radical?: KangxiRadical;
  layout?: Layout;
  children: Branch[];
  /** An independently explorable character or the full form of a bound radical. */
  target?: string;
}

export function quickGloss(data: RadicalData, glyph: string) {
  const gloss = canonical.get(glyph)?.meaning || characterRow(data, glyph)?.[5]?.split(/[,;()]/u)[0]?.trim() || '';
  return gloss === 'i' ? 'I' : gloss;
}

export function partGloss(data: RadicalData, part: Branch) {
  if (!part.glyph) return layouts[part.layout][0];
  if (part.glyph === '阝' && !part.target) return '';
  return quickGloss(data, part.target ?? part.glyph) || part.radical?.meaning || '';
}

// A dictionary filing key can be a different character from the one a
// learner selected (e.g. 巳 and 己). Expand only positional forms here.
const fullForms: Record<string, string> = {
  亻: '人', 刂: '刀', 忄: '心', 㣺: '心', 扌: '手', 氵: '水', 氺: '水',
  牜: '牛', 犭: '犬', 𤣩: '玉', 礻: '示', 𥫗: '竹', 糹: '糸', 纟: '糸',
  耂: '老', 肀: '聿', 艹: '艸', 衤: '衣', 訁: '言', 讠: '言', 𧾷: '足',
  辶: '辵', 釒: '金', 钅: '金', 飠: '食', 饣: '食', 𩙿: '食',
  '⺼': '肉', '⺝': '月', '⺮': '竹', '⻊': '足', '⻗': '雨',
};

function partTarget(glyph: string, position: string, role: PartRole, radical?: KangxiRadical) {
  if (role === 'sound' && isIdeograph(glyph)) return glyph;
  if (glyph === '阝') return position === 'Left' ? '阜' : position === 'Right' ? '邑' : undefined;
  if (radical && '月⺝灬罒爫攵𠆢𡭔𦍌宂'.includes(glyph)) return radical.character;
  return fullForms[glyph] ?? (isIdeograph(glyph) ? glyph : undefined);
}

// The regional IDS uses the outline of 宂 for the top of 空, 究, etc.
// The independent character 宂 has a different history and gloss.
function caveTop(radical: KangxiRadical | undefined, base: string, ids: string) {
  return radical?.number === 116 && (ids[0] === '⿱' || ids[0] === '⿳') && base?.[0] === ids[0] &&
    base[1] === '穴' && ids[1] === '宂';
}

/** Recover a regional form only at the same position, with the same
 * attested meaning and filing radical. Sound clues still require exact text. */
function regionalMeaning(data: RadicalData, glyph: string, base: string, ids: string, meaning: string) {
  const radical = radicalByNumber(characterRow(data, glyph)?.[0]);
  if (!radical || historyRow(data, glyph)?.[3] !== radical.character) return;
  if (meaning === '穴' && caveTop(radical, base, ids)) return '宂';
  if (base[0] !== '⿰' || ids[0] !== '⿰') return;
  const original = Array.from(base);
  const local = Array.from(ids);
  if (original.length !== 3 || local.length !== 3) return;
  const part = local[original.indexOf(meaning)];
  const full = (value: string) => value === '月' && radical.number === 130 ? '肉' : fullForms[value] ?? value;
  if (part && full(meaning) === radical.character && full(part) === radical.character) return part;
}

/** A visual match alone is insufficient evidence for a historical sound or
 * meaning cue. Require a unique component in this region's actual layout. */
export function componentRoles(data: RadicalData, glyph: string, region: Region) {
  const [base, meaning, sound] = structureRow(data, glyph) ?? [];
  const ids = description(data, glyph, region);
  const unique = (part?: string) => part && ids.indexOf(part) !== -1 && ids.indexOf(part) === ids.lastIndexOf(part);
  const local = meaning && !ids.includes(meaning) ? regionalMeaning(data, glyph, base, ids, meaning) : meaning;
  return {
    meaning: local !== sound && unique(local) ? local : undefined,
    sound: meaning !== sound && unique(sound) ? sound : undefined,
  };
}

interface ShapeOptions {
  /** Extra levels reached by looking up component characters in turn. */
  levels?: number;
  splitRadical?: boolean;
}

export function characterTree(data: RadicalData, glyph: string, region: Region, options: ShapeOptions = {}): Branch {
  const ancestors = new Set<string>();
  const max = Math.min(5, Math.max(1, options.levels ?? 2));
  // An IDS already contains every anonymous subgroup. Bound further recursive
  // lookups separately so a repeated/cyclic dataset cannot explode in the UI.
  let budget = 80;

  function expand(node: Branch, depth: number) {
    const key = node.glyph;
    if (!key || depth >= max || ancestors.has(key) || budget <= 0) return;
    if (!isIdeograph(key) || (!options.splitRadical && (canonical.has(key) || node.radical ||
        (depth && matchesRadical(radicalByNumber(characterRow(data, key)?.[0]), key, node.position))))) return;
    const ids = description(data, key, region);
    const shape = parseShape(ids);
    if (!shape?.layout || shapeLeaves(shape).includes(key)) return;
    const radical = radicalByNumber(characterRow(data, key)?.[0]);
    const cave = caveTop(radical, structureRow(data, key)?.[0], ids);
    const roles = componentRoles(data, key, region);
    ancestors.add(key);
    budget--;

    function build(part: Shape, position: string): Branch {
      if (part.layout) {
        const layout = part.layout;
        const children = part.parts.map((child, index) => build(child, layouts[layout][index + 1]));
        return {layout, children, position, role: 'shape'};
      }
      const value = part.glyph;
      const matched = matchesRadical(radical, value, position) || (cave && part === shape.parts[0]) ? radical : undefined;
      const role = value === roles.meaning ? 'meaning' : value === roles.sound ? 'sound' : 'shape';
      const target = partTarget(value, position, role, matched);
      const child: Branch = {
        glyph: value, strokes: characterRow(data, value)?.[1], children: [], position, role, radical: matched,
        target: ancestors.has(target) ? undefined : target,
      };
      expand(child, depth + 1);
      return child;
    }

    node.layout = shape.layout;
    node.children = shape.parts.map((part, index) => build(part, layouts[shape.layout][index + 1]));
    ancestors.delete(key);
  }

  const root: Branch = {glyph, target: glyph, position: '', role: 'shape', children: []};
  expand(root, 0);
  return root;
}

/** Flatten only the anonymous subgroups of a single character. */
export function visibleParts(tree: Branch): Branch[] {
  return tree.children.flatMap(child => child.glyph ? [child] : visibleParts(child));
}

export function analyzeCharacter(data: RadicalData, glyph: string, region: Region, options: ShapeOptions = {}) {
  const row = characterRow(data, glyph);
  const radical = radicalByNumber(row?.[0]) ?? canonical.get(glyph);
  const tree = characterTree(data, glyph, region, options);
  const parts = visibleParts(tree);
  const radicalPart = parts.find(part => part.radical);
  const ids = description(data, glyph, region);
  return {
    glyph, row, tree, parts, ids, radical, radicalPart,
    fullRadical: canonical.get(glyph),
    canSplit: Boolean((canonical.has(glyph) && parseShape(ids)?.layout) ||
      parts.some(part => isIdeograph(part.glyph) && parseShape(description(data, part.glyph, region))?.layout)),
    alternateRadicals: alternateRadicals(data, glyph).map(radicalByNumber).filter(Boolean),
    readings: readings(row, region),
    variants: Array.from(row?.[2] ?? '').filter(item => item !== glyph && isIdeograph(item)),
    historical: historyRow(data, glyph),
    tip: structureRow(data, glyph)?.[4],
    meaningPart: parts.find(part => part.role === 'meaning'),
    soundPart: parts.find(part => part.role === 'sound'),
  };
}

export type CharacterAnalysis = ReturnType<typeof analyzeCharacter>;
