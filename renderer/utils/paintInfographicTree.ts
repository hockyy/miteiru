import type {InfographicCharacter} from '../../main/infographic/model';
import {deep, INK, MUTED, PAPER, type, type Block, type Pen} from './paintInfographicPen';
import type {RadicalData} from './radicals/data';
import {analyzeCharacter, type Branch} from './radicals/tree';

/** Use the explorer's Japanese IDS order and positional variants. No matching by
 * appearance alone (阝 on the left is different from 阝 on the right). */
export function breakdown(row: InfographicCharacter, data?: RadicalData) {
  if (!data || !(row.radical || row.components?.length)) return;
  const {parts, radical, tree, alternateRadicals} = analyzeCharacter(data, row.text, 'ja', {
    levels: 1, splitRadical: !!row.components?.length,
  });
  const verified = row.radical ? [radical, ...alternateRadicals].find(r => r?.character === row.radical)?.character
    : radical?.character;
  // An older sheet can have just a radical. Fill in its attested parts for display
  // without changing the saved candidate. Never override a different authored list.
  const complete = parts.length >= 2 && parts.length <= 8 && (row.components
    ? row.components.length === parts.length && row.components.every((part, i) => part === parts[i].glyph)
    : !!verified);
  const glyphs = complete ? parts.map(part => part.glyph) : [];
  const matches = verified ? parts.filter(part => part.radical?.character === verified) : [];
  // In 林 the index is 木, but no source chooses which occurrence to mark.
  const marked = complete && matches.length === 1 && verified !== row.text ? parts.indexOf(matches[0]) : -1;
  return {glyphs, marked, radical: verified, tree};
}

type Breakdown = NonNullable<ReturnType<typeof breakdown>>;
const tile = 96;
const accent = deep[0];
const soft = '#edf2fc';

/** Locate each fork between its children in IDS order. A group like the
 * left half of 散 has no single character, so it gets a fork, never a glyph. */
function branches(tree: Branch) {
  const forks: {level: number; from: number; to: number}[] = [];
  const levels: number[] = [];
  function walk(node: Branch, level: number): number {
    if (!node.children.length) return levels.push(level) - 1;
    const children = node.children.map(child => walk(child, level + 1));
    const from = children[0];
    const to = children.at(-1);
    forks.push({level, from, to});
    return (from + to) / 2;
  }
  walk(tree, 0);
  return {forks, levels, depth: Math.max(...levels)};
}

/** Keep the same type size in half-width cards. Turn long sets sideways instead
 * of shrinking the glyphs or wrapping a row across unrelated branches. */
export function characterTreeBlock(pen: Pen, {glyphs, marked, radical, tree}: Breakdown, width: number): Block {
  const whole = pen.glyph(tree.glyph, 86, INK);
  const leaves = glyphs.map((text, i) => pen.glyph(text, 68, i === marked ? PAPER : INK));
  const caption = radical && pen.text('Radical', type(42, 800, 56), marked < 0 ? MUTED : accent, width);
  const full = radical && radical !== glyphs[marked] && pen.glyph(radical, 48, marked < 0 ? INK : accent);
  const span = caption ? caption.width + (full ? 12 + full.width : 0) : 0;
  const centered = (block: Block, x: number, y: number) => block.draw(x - block.width / 2, y - block.height / 2);
  const label = (x: number, y: number) => {
    if (!caption) return;
    caption.draw(x - span / 2, y - 28);
    if (full) centered(full, x + (span - full.width) / 2, y);
  };
  const leaf = (i: number, x: number, y: number) => {
    pen.box(x - tile / 2, y - tile / 2, tile, tile, i === marked ? accent : soft, 20);
    centered(leaves[i], x, y);
  };
  const n = leaves.length;
  const {forks, levels, depth} = branches(tree);
  const sideways = n > 3;
  const reach = sideways ? (tile + 14) * (n - 1) / 2 : Math.min(150 * (n - 1), width / 2 - 86);
  const gap = Math.min(56 + 40 * (depth - 1), width - 220);
  const base = 108 + gap;
  const height = sideways ? n * (tile + 14) : base + tile;
  return {
    width, height: height + (caption ? 78 : 16),
    draw(x, y) {
      const mid = x + width / 2;
      const point = (slot: number, distance: number): [number, number] => {
        const offset = reach * (2 * slot / (n - 1) - 1);
        return sideways ? [mid - (base + tile) / 2 + distance, y + height / 2 + offset] : [mid + offset, y + distance];
      };
      const cross = (level: number) => 108 + gap * (level + .5) / depth;
      const middle = (n - 1) / 2;
      centered(whole, ...point(middle, 56));
      for (const {level, from, to} of forks) {
        const parent = level ? (from + to) / 2 : middle;
        pen.path([point(parent, level ? cross(level - 1) : 108), point(parent, cross(level))], MUTED, 6);
        pen.path([point(Math.min(parent, from), cross(level)), point(Math.max(parent, to), cross(level))], MUTED, 6);
      }
      levels.forEach((level, i) => {
        pen.path([point(i, cross(level - 1)), point(i, base)], MUTED, 6);
        leaf(i, ...point(i, base + tile / 2));
      });
      const cx = marked < 0 || sideways ? mid : point(marked, base)[0];
      label(Math.max(x + span / 2, Math.min(x + width - span / 2, cx)), y + height + 36);
    },
  };
}
