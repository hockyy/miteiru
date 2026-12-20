/** Work only on alpha masks drawn with the current local font. A connected
 * piece cannot change owners halfway through a stroke. It can contain
 * several strokes, and one component can contain several separate pieces. */
export interface Piece {
  left: number; right: number; top: number; bottom: number;
  from: number; to: number;
}

const threshold = 8;
const empty = (size: number, from: number): Piece =>
  ({left: size, right: -1, top: size, bottom: -1, from, to: from});

function include(box: Piece, x: number, y: number) {
  box.left = Math.min(box.left, x);
  box.right = Math.max(box.right, x);
  box.top = Math.min(box.top, y);
  box.bottom = Math.max(box.bottom, y);
}

export function inkPieces(pixels: Uint8Array, size: number) {
  const seen = new Uint8Array(pixels.length);
  const queue = new Uint32Array(pixels.length);
  const pieces: Piece[] = [];
  let end = 0;
  for (let i = 0; i < pixels.length; i++) {
    if (seen[i] || pixels[i] <= threshold) continue;
    const part = empty(size, end);
    queue[end++] = i;
    seen[i] = 1;
    for (let index = part.from; index < end; index++) {
      const at = queue[index];
      const x = at % size;
      const y = Math.floor(at / size);
      include(part, x, y);
      for (let row = Math.max(0, y - 1); row <= Math.min(size - 1, y + 1); row++) {
        for (let col = Math.max(0, x - 1); col <= Math.min(size - 1, x + 1); col++) {
          const next = row * size + col;
          if (seen[next] || pixels[next] <= threshold) continue;
          queue[end++] = next;
          seen[next] = 1;
        }
      }
    }
    part.to = end;
    // Tiny detached antialiasing specks are picked up by their nearest
    // stroke later. Bound work for noisy images and missing-font symbols.
    if (part.to - part.from >= size / 40) pieces.push(part);
    if (pieces.length > 48) return null;
  }
  return {pixels, size, queue, pieces};
}

export type Ink = NonNullable<ReturnType<typeof inkPieces>>;

/** One dot should have a single run of ink per row. Two neighbouring
 * dots joined at their tips form a fork, even though they are connected.
 * A negative drift means the stroke falls towards the left. */
export function dotDrift({queue, pixels, size}: Ink, dot: Piece) {
  const middle = (dot.top + dot.bottom) / 2;
  let upper = 0, lower = 0, above = 0, below = 0, runs = 0;
  for (let k = dot.from; k < dot.to; k++) {
    const at = queue[k];
    const x = at % size;
    if (!x || pixels[at - 1] <= threshold) runs++;
    if (Math.floor(at / size) <= middle) {
      upper += x;
      above++;
    } else {
      lower += x;
      below++;
    }
  }
  const height = dot.bottom - dot.top + 1;
  if (!above || !below || runs > height + 1) return;
  return (lower / below - upper / above) / height;
}

/** Compare the distribution of ink in the component's own bounding box.
 * Bilinear voting avoids jumps at cell edges. A second, coarser grid
 * allows for spacing changes when a component is compressed. */
const grid = 12;
export function describeInk({pixels, size, queue, pieces}: Ink, from: number, to: number) {
  const box = empty(size, 0);
  for (let i = from; i < to; i++) {
    const part = pieces[i];
    include(box, part.left, part.top);
    include(box, part.right, part.bottom);
  }
  const width = box.right - box.left + 1;
  const height = box.bottom - box.top + 1;
  const sx = (grid - 1) / width;
  const sy = (grid - 1) / height;
  const cells = new Float64Array(grid ** 2 + (grid / 2) ** 2);
  let mass = 0;
  let rows = 0;
  let columns = 0;
  for (let i = from; i < to; i++) {
    const part = pieces[i];
    for (let k = part.from; k < part.to; k++) {
      const at = queue[k];
      const x = (at % size - box.left + 0.5) * sx;
      const y = (Math.floor(at / size) - box.top + 0.5) * sy;
      const offset = Math.floor(x) + Math.floor(y) * grid;
      const dx = x - Math.floor(x);
      const dy = y - Math.floor(y);
      const alpha = pixels[at];
      // Count runs of ink on each scan line. Adjacent solid pixels are
      // always in the same piece, even when other pieces were excluded.
      // Ignore the soft fringe so it doesn't introduce extra runs.
      if (alpha > 32) {
        if (at % size === 0 || pixels[at - 1] <= 32) rows++;
        if (at < size || pixels[at - size] <= 32) columns++;
      }
      cells[offset] += alpha * (1 - dx) * (1 - dy);
      cells[offset + 1] += alpha * dx * (1 - dy);
      cells[offset + grid] += alpha * (1 - dx) * dy;
      cells[offset + grid + 1] += alpha * dx * dy;
      mass += alpha;
    }
  }
  for (let i = 0; i < grid ** 2; i++) {
    const block = Math.floor((i % grid) / 2) + Math.floor(i / (2 * grid)) * (grid / 2);
    cells[grid ** 2 + block] += cells[i];
  }
  // Normalize the two distributions together. Each sums to the same mass.
  for (let i = 0; i < cells.length; i++) cells[i] = Math.sqrt(cells[i] / (2 * mass));
  return {width, height, mass, cells, rowRuns: rows / height, columnRuns: columns / width};
}

export type InkModel = ReturnType<typeof describeInk>;

export function referenceInk(pixels: Uint8Array, size: number): InkModel | undefined {
  if (pixels.length !== size * size) return;
  const queue = new Uint32Array(pixels.length);
  const box = empty(size, 0);
  for (let i = 0; i < pixels.length; i++) {
    if (pixels[i] <= threshold) continue;
    include(box, i % size, Math.floor(i / size));
    queue[box.to++] = i;
  }
  if (box.to) return describeInk({pixels, size, queue, pieces: [box]}, 0, 1);
}

export function inkDistance(a: InkModel, b: InkModel) {
  let agreement = 0;
  for (let i = 0; i < a.cells.length; i++) agreement += a.cells[i] * b.cells[i];
  return Math.max(0, 1 - agreement);
}
