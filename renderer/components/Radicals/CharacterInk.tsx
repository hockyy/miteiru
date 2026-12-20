import React, {useEffect, useState} from 'react';
import {fontLanguages, type Region} from '../../utils/radicals/data';
import {referenceInk} from '../../utils/radicals/inkModel';
import {chooseInk, inkWeights, outsideInk, splitInk} from '../../utils/radicals/silhouette';
import type {Branch} from '../../utils/radicals/tree';

const size = 256;
const fonts = {
  ja: '"Noto Sans JP Variable", "Yu Gothic", "Noto Sans TC Variable", sans-serif',
  zh: '"Noto Sans SC Variable", "Microsoft YaHei", "Noto Sans TC Variable", sans-serif',
  zhHant: '"Noto Sans TC Variable", "Microsoft JhengHei", "Noto Sans SC Variable", sans-serif',
  yue: '"Noto Sans TC Variable", "Microsoft JhengHei", "Noto Sans SC Variable", sans-serif',
};

export function partColor(part: Branch, index: number) {
  if (part.role === 'meaning') return '#007863';
  if (part.role === 'sound') return '#6741b2';
  return ['#1a5eaa', '#b34737', '#007863'][index % 3];
}

interface Layers {
  owner: Uint8Array;
  images: string[];
  weight: number;
  tree: Branch;
  region: Region;
}

/** Keep a single authentic glyph. Color disjoint ink layers from its local
 * font rather than stretching standalone characters to fit the parent. */
export async function paintCharacter(tree: Branch, region: Region): Promise<Layers | null> {
  if (!tree.layout || !tree.glyph || !['⿰', '⿱', '⿲', '⿳', '⿴'].includes(tree.layout) || !document.fonts) return null;
  const frame = tree.layout === '⿴';
  if (frame && tree.children[0]?.glyph !== '囗') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  canvas.lang = fontLanguages[region];
  const context = canvas.getContext('2d', {willReadFrequently: true});
  if (!context) return null;
  const font = (weight: number) => weight + ' 224px ' + fonts[region];
  const letters = tree.glyph + (frame ? '' : tree.children.map(part => part.glyph).join(''));
  await Promise.all(inkWeights.map(weight => document.fonts.load(font(weight), letters)));
  context.textAlign = 'center';
  const draw = (glyph: string) => {
    context.clearRect(0, 0, size, size);
    const metrics = context.measureText(glyph);
    const baseline = (size + metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2;
    context.fillText(glyph, size / 2, Math.round(baseline));
    const source = context.getImageData(0, 0, size, size);
    const alpha = new Uint8Array(size * size);
    for (let i = 0; i < alpha.length; i++) alpha[i] = source.data[i * 4 + 3];
    return alpha;
  };
  const layer = chooseInk(weight => {
    context.font = font(weight);
    const alpha = draw(tree.glyph);
    const parts = tree.children.map(({glyph, strokes}) => ({
      glyph, strokes, reference: glyph && !frame ? referenceInk(draw(glyph), size) : undefined,
    }));
    const owner = splitInk(alpha, size, tree.layout, parts);
    return owner ? {owner, alpha, weight} : null;
  });
  if (!layer) return null;
  const {alpha, owner, weight} = layer;
  const images = colorLayers(context, tree, context.createImageData(size, size), alpha, owner);
  return {owner, images, weight, tree, region};
}

function colorLayers(context: CanvasRenderingContext2D, tree: Branch, source: ImageData, alpha: Uint8Array, owner: Uint8Array) {
  return tree.children.map((part, index) => {
    const color = parseInt(partColor(part, index).slice(1), 16);
    for (let i = 0; i < alpha.length; i++) {
      const p = i * 4;
      source.data[p] = color >> 16;
      source.data[p + 1] = (color >> 8) & 255;
      source.data[p + 2] = color & 255;
      source.data[p + 3] = owner[i] === index ? alpha[i] : 0;
    }
    context.putImageData(source, 0, 0);
    return context.canvas.toDataURL('image/png');
  });
}

interface InkProps {
  tree: Branch;
  region: Region;
  highlight: number | null;
  onHighlight: (index: number | null) => void;
  onChoose: (part: Branch) => void;
}

export function CharacterInk({tree, region, highlight, onHighlight, onChoose}: InkProps) {
  const [painted, setPainted] = useState<Layers | null>(null);
  useEffect(() => {
    let live = true;
    paintCharacter(tree, region).then(value => {
      if (live) setPainted(value);
    }).catch(() => {
      if (live) setPainted(null);
    });
    return () => { live = false; };
  }, [tree, region]);
  const layers = painted?.tree === tree && painted.region === region ? painted : null;
  const interactive = Boolean(layers && highlight !== null && tree.children[highlight]?.target);
  const at = (event: React.MouseEvent) => {
    if (!layers) return null;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const x = Math.floor((event.clientX - rect.left) * size / rect.width);
    const y = Math.floor((event.clientY - rect.top) * size / rect.height);
    if (x < 0 || x >= size || y < 0 || y >= size) return null;
    const owner = layers.owner[y * size + x];
    return owner === outsideInk ? null : owner ?? null;
  };

  // The tree immediately below supplies the identical keyboard actions and labels.
  return <div className="mt-ink" aria-hidden="true" data-split={Boolean(layers)}
    data-interactive={interactive}
    onMouseMove={event => onHighlight(at(event))} onMouseLeave={() => onHighlight(null)}
    onClick={event => {
      const index = at(event);
      if (index !== null && tree.children[index]?.target) onChoose(tree.children[index]);
    }}>
    {layers ? layers.images.map((url, index) => (
      <span key={index} data-lit={highlight === null ? 'idle' : highlight === index ? 'on' : 'off'}
        style={{backgroundImage: 'url(' + url + ')'}} />
    )) : <span className="mt-glyph" style={{fontFamily: fonts[region]}}>{tree.glyph}</span>}
  </div>;
}
