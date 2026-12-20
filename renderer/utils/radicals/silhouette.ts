import type {Layout} from './ids';

const slimLeft = '亻氵冫扌忄犭礻衤訁讠纟糹阝彳饣钅刂忄爿⺨丬';
const shortTop = '艹⺮宀冖亠⺌⺍穴爫罒𥫗';

/**
 * Find a continuous path of whitespace between parts of a rendered letter.
 * A fixed cut at 50% would slice across strokes (especially in 氵 and 辶).
 * Keep close to the expected split and prefer smooth, well-separated edges.
 * Reject the split if the ink is connected. This is a display aid only.
 */
function gutter(pixels: Uint8Array, size: number, vertical: boolean, expected: number, margin: number) {
  const target = Math.round(size * expected);
  const first = Math.max(2, target - Math.round(size * margin));
  const last = Math.min(size - 3, target + Math.round(size * margin));
  const from = new Int8Array(size * size);
  const scores = [new Float64Array(size), new Float64Array(size)];
  for (let y = 0; y < size; y++) {
    const prev = scores[1 - y % 2];
    const next = scores[y % 2];
    next.fill(Infinity);
    for (let x = first; x <= last; x++) {
      const offset = vertical ? y * size + x : x * size + y;
      if (pixels[offset] > 8) continue;
      let best = prev[x];
      let dx = 0;
      if (x > first && prev[x - 1] + 2 < best) {
        best = prev[x - 1] + 2;
        dx = -1;
      }
      if (x < last && prev[x + 1] + 2 < best) {
        best = prev[x + 1] + 2;
        dx = 1;
      }
      const stride = vertical ? 1 : size;
      const near = pixels[offset - stride] + pixels[offset + stride];
      next[x] = best + Math.abs(target - x) / size * 12 + near / 32;
      from[y * size + x] = dx;
    }
  }
  const scoresAtEnd = scores[(size - 1) % 2];
  let x = first;
  for (let i = first + 1; i <= last; i++) if (scoresAtEnd[i] < scoresAtEnd[x]) x = i;
  if (!Number.isFinite(scoresAtEnd[x])) return null;
  const cut = new Uint16Array(size);
  for (let y = size - 1; y >= 0; y--) {
    cut[y] = x;
    x += from[y * size + x];
  }
  return cut;
}

/** The closed enclosure in e.g. 國 can be colored only when the inside is
 * separated from the continuous outside frame by whitespace on all sides. */
function enclosure(pixels: Uint8Array, size: number) {
  const exterior = new Uint8Array(pixels.length);
  const queue = new Uint32Array(pixels.length);
  let end = 0;
  function enqueue(index: number) {
    if (exterior[index] || pixels[index] > 8) return;
    exterior[index] = 1;
    queue[end++] = index;
  }
  for (let i = 0; i < size; i++) {
    enqueue(i);
    enqueue(pixels.length - i - 1);
    enqueue(i * size);
    enqueue(i * size + size - 1);
  }
  for (let start = 0; start < end; start++) {
    const index = queue[start];
    if (index % size) enqueue(index - 1);
    if ((index + 1) % size) enqueue(index + 1);
    if (index >= size) enqueue(index - size);
    if (index < pixels.length - size) enqueue(index + size);
  }

  // Flood the wall from the exterior. Any inside strokes touching that wall
  // would make a partial highlight misleading. Such cases stay monochrome.
  const border = new Uint8Array(pixels.length);
  end = 0;
  const push = (k: number) => {
    if (pixels[k] > 8 && !border[k]) {
      border[k] = 1;
      queue[end++] = k;
    }
  };
  for (let k = 0; k < pixels.length; k++) {
    if (exterior[k]) {
      push(k - 1);
      push(k + 1);
      push(k - size);
      push(k + size);
    }
  }
  const result = new Uint8Array(pixels.length);
  for (let start = 0; start < end; start++) {
    const k = queue[start];
    const x = k % size;
    const y = Math.floor(k / size);
    if (Math.min(x, y, size - x, size - y) > size * 0.25) return null;
    push(k - 1);
    push(k + 1);
    push(k - size);
    push(k + size);
  }
  for (let i = 0; i < pixels.length; i++) result[i] = exterior[i] || border[i] ? 0 : 1;
  return result;
}

/** One component index per pixel, using only local font ink, never a historical
 * or stroke-order guess. Decline ambiguous, superimposed or cramped layouts. */
export function splitInk(pixels: Uint8Array, size: number, layout: Layout, parts: (string | undefined)[]) {
  if (pixels.length !== size * size || size < 24 || size > 512) return null;
  let groups: Uint8Array;
  if (layout === '⿴' && parts[0] === '囗') {
    groups = enclosure(pixels, size);
    if (!groups) return null;
  } else {
    if (!['⿰', '⿱', '⿲', '⿳'].includes(layout)) return null;
    const vertical = layout === '⿰' || layout === '⿲';
    let center = 0.5;
    if (vertical && parts[0] && slimLeft.includes(parts[0])) center = 0.35;
    if (vertical && parts[1] && '刂阝卩彡攵'.includes(parts[1])) center = 0.65;
    if (!vertical && parts[0] && shortTop.includes(parts[0])) center = 0.32;
    if (!vertical && parts[1] && '灬心皿土'.includes(parts[1])) center = 0.69;
    const cuts = parts.length === 3 ? [gutter(pixels, size, vertical, 0.34, 0.14), gutter(pixels, size, vertical, 0.66, 0.14)] :
      [gutter(pixels, size, vertical, center, 0.21)];
    if (cuts.some(cut => !cut)) return null;
    groups = new Uint8Array(pixels.length);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const pos = vertical ? x : y;
        const line = vertical ? y : x;
        groups[y * size + x] = Number(pos > cuts[0][line]) + Number(Boolean(cuts[1] && pos > cuts[1][line]));
      }
    }
  }
  const areas = parts.map(() => 0);
  for (let index = 0; index < pixels.length; index++) areas[groups[index]] += pixels[index];
  const total = areas.reduce((sum, area) => sum + area, 0);
  return areas.every(area => area > total * 0.038) ? groups : null;
}
