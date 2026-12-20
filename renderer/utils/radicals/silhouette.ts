import type {Layout} from './ids';
import {describeInk, dotDrift, inkDistance, inkPieces, type Ink, type InkModel, type Piece} from './inkModel';

export const outsideInk = 255;

export interface InkPart {
  glyph?: string;
  strokes?: number;
  reference?: InkModel;
}

interface Candidate {
  boundaries: number[];
  score: number;
}

/** Check every scan line when two bounding boxes overlap. A putative
 * left component cannot reach through the right one, even at a dot. */
function possibleCuts({size, pieces, queue}: Ink, across: boolean) {
  const start = (b: Piece) => across ? b.left : b.top;
  const end = (b: Piece) => across ? b.right : b.bottom;
  pieces.sort((a, b) => start(a) + end(a) - start(b) - end(b));
  const cuts: {index: number; overlap: number}[] = [];
  for (let i = 1; i < pieces.length; i++) {
    const high = Math.max(...pieces.slice(0, i).map(end));
    const low = Math.min(...pieces.slice(i).map(start));
    const overlap = (high - low) / size;
    if (overlap > 0.18) continue;
    if (overlap >= 0) {
      const edge = new Int16Array(size).fill(-1);
      let crossed = false;
      for (let j = 0; j < pieces.length && !crossed; j++) {
        const piece = pieces[j];
        if (j < i ? end(piece) < low : start(piece) > high) continue;
        for (let k = piece.from; k < piece.to; k++) {
          const x = queue[k] % size;
          const y = Math.floor(queue[k] / size);
          const line = across ? y : x;
          const pos = across ? x : y;
          if (j < i) edge[line] = Math.max(edge[line], pos);
          else if (pos <= edge[line]) { crossed = true; break; }
        }
      }
      if (crossed) continue;
    }
    cuts.push({index: i, overlap});
  }
  return cuts;
}

/** In 忄, the inner gap can be wider than the gap to 青. Require the
 * stem and both side marks in the same group, even with a detached tick. */
function uprightHeart(ink: Ink, end: number) {
  const {size, pieces, queue} = ink;
  const mask = new Uint8Array(size * size);
  for (let i = 0; i < end; i++) {
    for (let j = pieces[i].from; j < pieces[i].to; j++) mask[queue[j]] = 1;
  }
  const run = (x: number, top: number, bottom: number, height: number) => {
    let length = 0;
    for (let y = Math.floor(top * size); y < bottom * size; y++) {
      length = mask[y * size + x] ? length + 1 : 0;
      if (length >= height * size) return true;
    }
    return false;
  };
  let left = Math.floor(size * 0.12);
  while (left < size * 0.34 && !run(left, 0, 1, 0.6)) left++;
  if (left >= size * 0.34) return false;
  let right = left;
  while (right < size * 0.34 && run(right + 1, 0, 1, 0.6)) right++;
  const offset = Math.ceil(size * 0.05);
  let dot = left - offset;
  while (dot >= 0 && !run(dot, 0.2, 0.55, 0.06)) dot--;
  if (dot < 0 || !run(right + offset, 0.2, 0.48, 0.02)) return false;
  for (let y = 0; y < size; y++) {
    const reach = y >= size * 0.15 && y <= size * 0.55 ? 0.17 : 0.02;
    for (let x = right + Math.ceil(size * reach); x < size; x++) {
      if (mask[y * size + x]) return false;
    }
  }
  return true;
}

/** A row of four separate marks. Only the first may sweep towards the
 * left. A second leftward stroke can belong to the next part (鷾, 𩽳). */
function fourDots(ink: Ink, dots: Piece[]) {
  if (dots.length !== 4 || Math.max(...dots.map(d => d.top)) > Math.min(...dots.map(d => d.bottom))) return false;
  return dots.sort((a, b) => a.left - b.left).every((dot, i) => {
    const drift = dotDrift(ink, dot);
    return drift !== undefined && (!i || drift >= -0.05);
  });
}

/** Four dots below a body. Checking the number alone misses a displaced
 * dot from a neighbour and a fused pair, e.g. between 魚 and 京 in 鯨. */
function dottedBase(ink: Ink, pieces: Piece[], hooked: boolean) {
  const body = pieces.reduce((a, b) => a.to - a.from > b.to - b.from ? a : b);
  const width = body.right - body.left + 1;
  const height = body.bottom - body.top + 1;
  const dots = pieces.filter(piece => piece.top > body.top + 0.55 * height);
  if (!fourDots(ink, dots) || dots.some(dot =>
    dot.right - dot.left > 0.4 * width || dot.bottom - dot.top > 0.47 * height)) return false;
  // On 鳥 and 馬 the final dot sits inside the long hook. On 魚 and
  // 黑 the marks reach all the way to the right edge.
  const last = Math.max(...dots.map(dot => (dot.left + dot.right) / 2));
  const reach = (last - body.left) / width;
  return hooked ? reach > 0.43 && reach < 0.8 : reach > 0.72 && reach < 1.15;
}

// These marks normally have distinct islands. If a font fuses one into
// its neighbour, retry a lighter weight instead of coloring a partial set.
function completeMarks(glyph: string | undefined, ink: Ink, from: number, to: number, across: boolean) {
  if (!glyph) return true;
  const count = to - from;
  if ('一丨丿口亻囗田日扌目皿工干土王山十〇西申由車千大龶女虫石阝犭'.includes(glyph)) return count === 1;
  // In stacked forms the two sloping strokes can detach.
  if (across && '木禾'.includes(glyph)) return count === 1;
  if ('冫刂讠'.includes(glyph)) return count === 2;
  if ('氵彡川小'.includes(glyph)) return count === 3;
  if ('心糹'.includes(glyph)) return count === 4;
  if (glyph === '灬') return fourDots(ink, ink.pieces.slice(from, to));
  if ('雨⻗'.includes(glyph)) return count === 5;
  if ('鳥烏馬魚黒黑'.includes(glyph)) {
    return count >= 5 && count <= (glyph === '黑' ? 7 : 5) && dottedBase(ink, ink.pieces.slice(from, to), '鳥烏馬'.includes(glyph));
  }
  if ('言訁'.includes(glyph)) return count === 4 || count === 5;
  if (glyph === '艹') return count <= 2;
  if ('𥫗⺮穴'.includes(glyph)) return count >= 2 && count <= 4;
  return true;
}

/** All ratios are relative to the drawn glyph. Leave room for compressed
 * forms, but reject implausibly thin slices and large unverified groups. */
function shapeCost(model: InkModel, part: InkPart, size: number, across: boolean, triple: boolean) {
  const length = (across ? model.width : model.height) / size;
  const span = (across ? model.height : model.width) / size;
  if (span < 0.25 || length < 0.025 || length > 0.8) return Infinity;
  const ref = part.reference;
  if (!ref) return !part.glyph && span > 0.4 && length >= 0.2 && length <= 0.72 ? 0.065 : Infinity;
  const along = length * size / (across ? ref.width : ref.height);
  const breadth = span * size / (across ? ref.height : ref.width);
  if (along < (triple ? 0.16 : 0.18) || along > 1.3 || breadth < 0.4 || along / breadth > 1.42) return Infinity;
  if (span < 0.37 && breadth < 0.6) return Infinity;
  const distance = inkDistance(model, ref);
  if (distance > 0.17 || (distance > 0.09 && breadth < 0.7)) return Infinity;
  // A sliver of a complex component can resemble the entire compressed
  // character (e.g. just 卩 for 即). Require stronger evidence for it.
  if (!triple && along < 0.3 && distance > ((part.strokes ?? 0) >= 5 ? 0.065 : 0.09)) return Infinity;
  if (!across && part.glyph) {
    // Upper components compress vertically. A tall match often includes
    // the first line(s) of the next part, especially below 雨 and 髟.
    if ('雨⻗𥫗艹'.includes(part.glyph) && length > 0.43) return Infinity;
    if ('髟穴宂'.includes(part.glyph) && length > 0.48) return Infinity;
  }
  return distance;
}

function partition(ink: Ink, across: boolean, parts: InkPart[], verify: boolean): Candidate | null {
  const cuts = possibleCuts(ink, across);
  const triple = parts.length === 3;
  const models = new Map<number, InkModel>();
  const strokes = parts.every(part => part.strokes) ? parts.reduce((n, p) => n + p.strokes!, 0) : 0;
  const anonymous = parts.filter(part => !part.glyph).length;
  if (anonymous > 1) return null;
  const runs = across ? 'rowRuns' : 'columnRuns';
  const ranked: Candidate[] = [];
  const consider = (boundaries: number[], overlap: number) => {
    const groups: InkModel[] = [];
    let total = 0;
    let worst = 0;
    let weak = 0;
    let mass = 0;
    let gained = 0;
    let lost = 0;
    for (let j = 0; j < parts.length; j++) {
      const from = boundaries[j];
      const to = boundaries[j + 1];
      const part = parts[j];
      if (verify && !completeMarks(part.glyph, ink, from, to, across)) return;
      if (across && j === 0 && part.glyph === '忄' && !uprightHeart(ink, to)) return;
      const key = from * 64 + to;
      const model = models.get(key) ?? describeInk(ink, from, to);
      models.set(key, model);
      const distance = verify ? shapeCost(model, part, ink.size, across, triple) : 0;
      if (!Number.isFinite(distance) || (anonymous && distance > 0.075)) return;
      if (part.reference) {
        const delta = model[runs] - part.reference[runs];
        gained = Math.max(gained, delta);
        lost = Math.max(lost, -delta);
      }
      groups.push(model);
      mass += model.mass;
      total += distance;
      if (distance > 0.09) weak++;
      worst = Math.max(worst, distance);
    }
    if (weak > 1) return;
    // Compression can close gaps, but should not add a whole extra bar.
    // In 曩 a font may join 日 to 亠, making one part gain a horizontal
    // stroke at the same time as the adjacent part loses one.
    if (gained > 0.65 || (gained > 0.35 && lost > 0.6)) return;
    for (let i = 0; i < parts.length; i++) {
      const share = groups[i].mass / mass;
      if (share < 0.035 || (!parts[i].glyph && share < 0.1)) return;
      // Stroke counts are a coarse sanity check. A long stroke or a
      // lighter local variant can carry a different amount of ink.
      if (strokes && worst > 0.045 && Math.abs(share - parts[i].strokes! / strokes) > (worst > 0.12 ? 0.15 : 0.21)) return;
    }
    const score = total + worst * 0.38 + Math.max(0, overlap - 0.04) * 0.8;
    ranked.push({boundaries, score});
  };
  const last = ink.pieces.length;
  for (const a of cuts) {
    if (!triple) consider([0, a.index, last], a.overlap);
    else for (const b of cuts) {
      if (b.index > a.index) consider([0, a.index, b.index, last], Math.max(a.overlap, b.overlap));
    }
  }
  ranked.sort((a, b) => a.score - b.score);
  const [best, next] = ranked;
  if (!best || best.score > 0.13 * parts.length) return null;
  if (next && (!verify || next.score - best.score < (anonymous ? 0.09 : 0.045))) return null;
  return best;
}

/** A 囗 frame must be one connected piece, surround every interior mark
 * and stay near the outer edges. A broken or fused wall is ambiguous. */
function frame({pieces, queue, size}: Ink): Candidate | null {
  const wall = pieces[0];
  const cells = new Uint8Array(size * size);
  const margin = size * 0.16;
  if (wall.right - wall.left < size * 0.5 || wall.bottom - wall.top < size * 0.5) return null;
  for (let i = wall.from; i < wall.to; i++) {
    const x = queue[i] % size;
    const y = Math.floor(queue[i] / size);
    if (Math.min(x - wall.left, wall.right - x, y - wall.top, wall.bottom - y) >= margin) return null;
    cells[queue[i]] = 1;
  }
  // Flood the interior, including its ink. Even a small break near a
  // corner leaks to the outside. Use four neighbours for an 8-connected wall.
  const fill = new Uint32Array(cells.length);
  let end = 0;
  function visit(at: number) {
    if (cells[at]) return;
    cells[at] = 2;
    fill[end++] = at;
  }
  visit(queue[pieces[1].from]);
  for (let start = 0; start < end; start++) {
    const at = fill[start];
    const x = at % size;
    if (x === 0 || x === size - 1 || at < size || at >= cells.length - size) return null;
    visit(at - 1);
    visit(at + 1);
    visit(at - size);
    visit(at + size);
  }
  let inside = 0;
  for (let i = 1; i < pieces.length; i++) {
    for (let k = pieces[i].from; k < pieces[i].to; k++) {
      if (cells[queue[k]] !== 2) return null;
      inside++;
    }
  }
  return inside >= (wall.to - wall.from) * 0.04 ? {boundaries: [0, 1, pieces.length], score: 0} : null;
}

/** Grow the exact ownership mask a few pixels for soft edges and pointer
 * tolerance. Empty corners and the middle of large gaps stay inactive. */
function owners({size, pixels, queue, pieces}: Ink, {boundaries}: Candidate) {
  const map = new Uint8Array(pixels.length).fill(outsideInk);
  for (let j = 0; j < boundaries.length - 1; j++) {
    for (let i = boundaries[j]; i < boundaries[j + 1]; i++) {
      for (let k = pieces[i].from; k < pieces[i].to; k++) map[queue[k]] = j;
    }
  }
  let end = 0;
  for (let i = 0; i < map.length; i++) if (map[i] !== outsideInk) queue[end++] = i;
  function visit(index: number, value: number) {
    if (map[index] !== outsideInk) return;
    map[index] = value;
    queue[end++] = index;
  }
  let start = 0;
  for (let step = 0; step < size * 0.04; step++) {
    const last = end;
    while (start < last) {
      const at = queue[start++];
      const owner = map[at];
      if (at % size) visit(at - 1, owner);
      if ((at + 1) % size) visit(at + 1, owner);
      if (at >= size) visit(at - size, owner);
      if (at + size < map.length) visit(at + size, owner);
    }
  }
  for (let i = 0; i < pixels.length; i++) if (pixels[i] && map[i] === outsideInk) return null;
  return map;
}

/** Without comparison glyphs accept only a unique physical partition.
 * The renderer also requires agreement with the local component shapes. */
export function splitInk(pixels: Uint8Array, size: number, layout: Layout, input: (string | undefined)[] | InkPart[]) {
  if (!Number.isInteger(size) || size < 24 || size > 512 || pixels.length !== size * size) return null;
  const count = layout === '⿲' || layout === '⿳' ? 3 : 2;
  if (input.length !== count) return null;
  const verify = typeof input[0] === 'object';
  const parts = input.map(part => typeof part === 'object' ? part : {glyph: part});
  const enclosed = layout === '⿴' && parts[0].glyph === '囗';
  if (!enclosed && !['⿰', '⿱', '⿲', '⿳'].includes(layout)) return null;
  const ink = inkPieces(pixels, size);
  if (!ink || ink.pieces.length < count) return null;
  const chosen = enclosed ? frame(ink) : partition(ink, layout === '⿰' || layout === '⿲', parts, verify);
  return chosen && owners(ink, chosen);
}

export interface InkLayer {
  alpha: Uint8Array;
  owner: Uint8Array;
  weight: number;
}

/** A dot touching its neighbour can make a misleading partition look
 * unique. Compare only solid ink shared by the two renderings. */
function sameStrokes(a: InkLayer, b: InkLayer) {
  if (a.alpha.length !== b.alpha.length) return false;
  let shared = 0;
  let present = 0;
  for (let i = 0; i < a.alpha.length; i++) {
    if (a.alpha[i] >= 128) present |= 1 << a.owner[i];
    if (b.alpha[i] >= 128) present |= 1 << b.owner[i];
    if (a.alpha[i] < 128 || b.alpha[i] < 128) continue;
    if (a.owner[i] !== b.owner[i]) return false;
    shared |= 1 << a.owner[i];
  }
  return shared !== 0 && shared === present;
}

export const inkWeights = [620, 400, 340, 280] as const;

/** Prefer the most legible weight consistent with the lighter drawing.
 * The common case needs just two passes. A single contradictory pair
 * without corroboration is insufficient to choose either split. */
export function chooseInk(render: (weight: number) => InkLayer | null) {
  const [heavy, normal, lighter, lightest] = inkWeights;
  const bold = render(heavy);
  const light = render(lightest);
  if (bold && light && sameStrokes(bold, light)) return bold;
  const regular = render(normal);
  const thin = render(lighter);
  const layers = [bold, regular, thin, light].filter((layer): layer is InkLayer => !!layer);
  if (layers.length < 2) return layers[0] ?? null;
  const last = layers.pop()!;
  return layers.find(layer => sameStrokes(layer, last)) ?? null;
}
