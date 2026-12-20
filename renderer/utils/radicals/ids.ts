/** Unicode Ideographic Description Sequences are prefix trees. A layout says
 * where to look, never what its parts mean or how a character originated. */
export const layouts = {
  '⿰': ['Side by side', 'Left', 'Right'],
  '⿱': ['Top and bottom', 'Top', 'Bottom'],
  '⿲': ['Three across', 'Left', 'Middle', 'Right'],
  '⿳': ['Three down', 'Top', 'Middle', 'Bottom'],
  '⿴': ['Enclosed', 'Outside', 'Inside'],
  '⿵': ['Open below', 'Outside', 'Inside'],
  '⿶': ['Open above', 'Outside', 'Inside'],
  '⿷': ['Open on the right', 'Outside', 'Inside'],
  '⿸': ['Wrapped from top left', 'Outside', 'Inside'],
  '⿹': ['Wrapped from top right', 'Outside', 'Inside'],
  '⿺': ['Wrapped from bottom left', 'Outside', 'Inside'],
  '⿻': ['Overlapping', 'First shape', 'Second shape'],
  '⿼': ['Open on the left', 'Outside', 'Inside'],
  '⿽': ['Wrapped from bottom right', 'Outside', 'Inside'],
  '⿾': ['Reflected', 'Original shape'],
  '⿿': ['Rotated', 'Original shape'],
} as const;

export type Layout = keyof typeof layouts;
export type Shape = {glyph: string; layout?: never; parts?: never} |
  {glyph?: never; layout: Layout; parts: Shape[]};

export const isLayout = (value: string): value is Layout => Object.hasOwn(layouts, value);

// Include newer extensions even on a WebView whose Unicode tables predate them.
// Strokes and radical symbols can be leaves but are not ordinary dictionary words.
export const isIdeograph = (value: string) =>
  /^[\p{Unified_Ideograph}〇\uf900-\ufaff\u{2f800}-\u{2fa1f}\u{2ebf0}-\u{2ee5f}\u{31350}-\u{3347f}]$/u.test(value);
export const isPart = (value: string) =>
  isIdeograph(value) || /^[\u2e80-\u2ef3\u2f00-\u2fd5\u31c0-\u31e5]$/u.test(value);

export function parseShape(ids: string): Shape | null {
  if (!ids || ids.length > 128) return null;
  const symbols = Array.from(ids);
  let index = 0;

  const take = (depth: number): Shape | null => {
    if (depth > 12 || index >= symbols.length) return null;
    const symbol = symbols[index++];
    if (!isLayout(symbol)) return isPart(symbol) ? {glyph: symbol} : null;
    const parts: Shape[] = [];
    const count = layouts[symbol].length - 1;
    for (let i = 0; i < count; i++) {
      const part = take(depth + 1);
      if (!part) return null;
      parts.push(part);
    }
    return {layout: symbol, parts};
  };

  const result = take(0);
  return index === symbols.length ? result : null;
}

export function shapeLeaves(node: Shape): string[] {
  return node.layout ? node.parts.flatMap(shapeLeaves) : [node.glyph];
}

/** Keep order and spelling, including supplementary-plane Cantonese characters. */
export function charactersIn(text: string): string[] {
  return [...new Set(Array.from(text).filter(isIdeograph))];
}
