import assert from 'node:assert/strict';
import {test} from 'node:test';
import {referenceInk} from '../renderer/utils/radicals/inkModel';
import {chooseInk, outsideInk, splitInk, type InkLayer} from '../renderer/utils/radicals/silhouette';
import type {Layout} from '../renderer/utils/radicals/ids';

// Small, reproducible masks with no OS font dependency. Each rectangle
// specifies x, y, width, height. Use real references in the splitting path.
const size = 100;
type Rect = [number, number, number, number];
const mask = (...rects: Rect[]) => {
  const pixels = new Uint8Array(size * size);
  for (const [x, y, w, h] of rects) {
    for (let row = y; row < y + h; row++) pixels.fill(255, row * size + x, row * size + x + w);
  }
  return pixels;
};
const merge = (...layers: Uint8Array[]) => mask().map((_, i) => Math.max(...layers.map(layer => layer[i])));
const part = (glyph: string, pixels: Uint8Array, strokes?: number) =>
  ({glyph, strokes, reference: referenceInk(pixels, size)});

function verify(layout: Layout, names: string, layers: Uint8Array[]) {
  const refs = Array.from(names, (name, i) => part(name, layers[i]));
  const owners = splitInk(merge(...layers), size, layout, refs);
  assert.ok(owners, names);
  assert.equal(owners[0], outsideInk);
  assert.equal(owners.at(-1), outsideInk);
  for (const [i, layer] of layers.entries()) {
    for (let p = 0; p < layer.length; p++) if (layer[p]) assert.equal(owners[p], i, names + ' at ' + p);
  }
  return owners;
}

test('the two strokes of 刂 stay together even when the gap between them is the widest', () => {
  const grain = mask([8, 24, 43, 6], [26, 7, 6, 85], [10, 58, 44, 5]);
  const blade = mask([58, 24, 5, 43], [85, 8, 5, 84], [77, 87, 10, 5]);
  const map = verify('⿰', '禾刂', [grain, blade]);
  assert.equal(map[43 * size + 59], 1);
  assert.equal(map[43 * size + 56], 1, 'soft edge tolerance');
  assert.equal(map[43 * size + 74], outsideInk, 'wide gaps are not click targets');
  const joined = merge(grain, blade, mask([54, 59, 4, 2]));
  assert.equal(splitInk(joined, size, '⿰', [part('禾', grain, 5), part('刂', blade, 2)]), null);
});

test('local shape comparison keeps both detached groups with the correct side', () => {
  const tree = mask([6, 26, 38, 5], [22, 8, 6, 83], [11, 56, 33, 4]);
  const marks = mask([47, 36, 5, 49], [62, 22, 5, 49], [85, 9, 5, 49]);
  verify('⿰', '木彡', [tree, marks]);
  const box = mask([7, 26, 25, 4], [7, 63, 25, 4], [7, 27, 4, 37], [28, 27, 4, 37]);
  const other = mask([37, 30, 23, 6], [48, 11, 6, 74], [68, 28, 20, 45]);
  verify('⿰', '口加', [box, other]);
  const leaves = mask([8, 17, 84, 6], [23, 7, 6, 22], [69, 7, 6, 22]);
  const heart = mask([9, 55, 7, 26], [29, 57, 7, 34], [30, 85, 39, 6], [47, 33, 7, 16], [79, 55, 9, 22]);
  verify('⿱', '艹心', [leaves, heart]);
});

test('repeated components, triples and offset overlapping bounds preserve every owner', () => {
  const left = mask([8, 12, 4, 77], [8, 15, 44, 6]);
  const right = mask([87, 12, 4, 77], [46, 80, 45, 6]);
  verify('⿰', '木木', [left, right]);
  verify('⿲', '木木木', [9, 41, 74].map(x => mask([x, 12, 16, 76])));
  verify('⿳', '一一一', [9, 41, 74].map(y => mask([9, y, 80, 5])));
});

test('a joined line cannot be awarded to the wrong box, even with a large gap below it', () => {
  const sun = mask([10, 8, 80, 5], [10, 22, 80, 5], [10, 36, 80, 5], [10, 9, 5, 30], [85, 9, 5, 30]);
  const top = mask([48, 41, 5, 6], [10, 46, 80, 4]);
  const lower = mask([13, 61, 74, 7], [13, 82, 74, 7], [47, 62, 6, 25]);
  const refs = [part('日', sun), part('高', merge(top, lower))];
  assert.equal(splitInk(merge(sun, top, lower), size, '⿱', refs), null);
});

test('a lower set of four dots cannot borrow an upper mark or a fused mark from its neighbour', () => {
  const body = mask([11, 10, 35, 53]);
  const marks = mask([8, 70, 5, 15], [19, 70, 5, 14], [29, 70, 5, 14]);
  const fish = merge(body, marks, mask([40, 70, 5, 15]));
  const capital = mask([58, 10, 33, 53], [56, 70, 5, 15], [70, 70, 5, 15], [84, 70, 5, 15]);
  verify('⿰', '魚京', [fish, capital]);
  const parts = [part('魚', fish), part('京', capital)];
  const joined = merge(fish, capital, mask([45, 72, 11, 5]));
  assert.equal(splitInk(joined, size, '⿰', parts), null);
  const displaced = merge(body, marks, capital, mask([48, 11, 6, 7]));
  assert.equal(splitInk(displaced, size, '⿰', parts), null);
});

test('four connected pieces must still be separate dots on the same line', () => {
  const body = mask([11, 9, 77, 48]);
  const three = mask([8, 70, 5, 18], [33, 70, 5, 18], [57, 70, 5, 18]);
  const last = mask([81, 70, 5, 18]);
  verify('⿱', '日灬', [body, merge(three, last)]);
  const fork = mask([75, 70, 4, 18], [85, 70, 4, 18], [77, 85, 10, 3]);
  const stray = mask([81, 59, 5, 9]);
  const leftward = mask(...Array.from({length: 18}, (_, y): Rect => [88 - Math.floor(y / 2), 70 + y, 5, 1]));
  for (const wrong of [fork, stray, leftward]) {
    const dots = merge(three, wrong);
    assert.equal(splitInk(merge(body, dots), size, '⿱', [part('日', body), part('灬', dots)]), null);
  }
});

test('credible alternatives, missing references, touching diagonals and noise fail closed', () => {
  const a = mask([5, 12, 22, 76]);
  const b = mask([34, 12, 22, 76]);
  const c = mask([63, 12, 22, 76]);
  const refs = [part('木', a), part('林', b)];
  assert.equal(splitInk(merge(a, b, c), size, '⿰', refs), null);
  assert.equal(splitInk(merge(a, b), size, '⿰', [part('木', a), {glyph: '林'}]), null);
  assert.equal(splitInk(merge(a, b), size, '⿰', [{}, {}]), null);
  assert.equal(splitInk(merge(a, b), size, '⿰', [part('木', a)]), null);
  assert.equal(splitInk(merge(a, b), size, '⿲', refs), null);
  assert.equal(splitInk(a, 80, '⿰', refs), null);
  assert.equal(splitInk(mask([6, 7, 44, 43], [50, 50, 42, 42]), size, '⿰', refs), null);
  const dots = mask(...Array.from({length: 64}, (_, i): Rect => [5 + i % 8 * 11, 5 + Math.floor(i / 8) * 11, 2, 2]));
  assert.equal(splitInk(dots, size, '⿰', refs), null);
  assert.equal(referenceInk(mask(), size), undefined);
});

test('the enclosure owns only the frame, and broken or fused walls are rejected', () => {
  const walls = mask([6, 6, 5, 88], [89, 6, 5, 88], [6, 89, 88, 5]);
  const full = merge(walls, mask([6, 6, 88, 5]));
  const inside = mask([36, 33, 27, 5], [47, 22, 5, 52], [32, 72, 35, 5]);
  const owner = verify('⿴', '囗玉', [full, inside]);
  assert.equal(owner[18 * size + 19], outsideInk);
  const split = (enclosure: Uint8Array) =>
    splitInk(merge(enclosure, inside), size, '⿴', [{glyph: '囗'}, {glyph: '玉'}]);
  assert.equal(split(merge(walls, mask([6, 6, 7, 5], [16, 6, 78, 5]))), null);
  assert.equal(split(merge(walls, mask([6, 6, 17, 5], [27, 6, 67, 5]))), null);
  assert.equal(split(merge(full, mask([47, 11, 5, 11]))), null);
  assert.equal(split(merge(full, mask([47, 11, 5, 11], [65, 47, 5, 5]))), null);
  assert.equal(splitInk(merge(full, inside), size, '⿴', [{glyph: '口'}, {glyph: '玉'}]), null);
});

test('font weights must agree on the ownership of shared solid ink', () => {
  const draw = (weight: number, wrong = false, offset = false): InkLayer => ({
    weight, alpha: new Uint8Array(offset ? [0, 0, 255, 255] : [255, 255, 0, 0]),
    owner: new Uint8Array(wrong ? [1, 0, 1, 0] : [0, 1, 0, 1]),
  });
  assert.equal(chooseInk(w => draw(w))?.weight, 620);
  assert.equal(chooseInk(w => draw(w, w === 620))?.weight, 400);
  assert.equal(chooseInk(w => w === 620 || w === 280 ? draw(w, w === 620) : null), null);
  assert.equal(chooseInk(w => w === 620 || w === 280 ? draw(w, false, w === 280) : null), null);
  assert.equal(chooseInk(w => w === 340 ? draw(w) : null)?.weight, 340);
  assert.equal(chooseInk(() => null), null);
});
