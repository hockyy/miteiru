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
  if ((glyph === '月' || glyph === '⺼') && radical.number === 130) return true;
  return radical.character === glyph || radical.variants.includes(glyph);
}

export type PartRole = 'meaning' | 'sound' | 'shape';
export interface Branch {
  /** The exact drawn component when it has a code point. Anonymous subgroups have none. */
  glyph?: string;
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
  if (part.radical) return part.radical.meaning;
  return quickGloss(data, part.glyph);
}

/** A visual match alone is insufficient evidence for a historical sound or
 * meaning cue. Require a unique component in this region's actual layout. */
export function componentRoles(data: RadicalData, glyph: string, region: Region) {
  const [, meaning, sound] = structureRow(data, glyph) ?? [];
  const ids = description(data, glyph, region);
  const unique = (part?: string) => part && ids.indexOf(part) !== -1 && ids.indexOf(part) === ids.lastIndexOf(part);
  return {
    meaning: meaning !== sound && unique(meaning) ? meaning : undefined,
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
    const shape = parseShape(description(data, key, region));
    if (!shape?.layout || shapeLeaves(shape).includes(key)) return;
    const radical = radicalByNumber(characterRow(data, key)?.[0]);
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
      const matched = matchesRadical(radical, value, position) ? radical : undefined;
      const role = value === roles.meaning ? 'meaning' : value === roles.sound ? 'sound' : 'shape';
      const child: Branch = {
        glyph: value, children: [], position, role, radical: matched,
        target: matched?.character ?? (isIdeograph(value) ? value : undefined),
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
