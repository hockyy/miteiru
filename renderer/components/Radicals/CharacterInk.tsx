import React, {useEffect, useState} from 'react';
import type {Region} from '../../utils/radicals/data';
import {splitInk} from '../../utils/radicals/silhouette';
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
  tree: Branch;
  region: Region;
}

/** Keep a single authentic glyph. Color disjoint ink layers from its local
 * font rather than stretching standalone characters to fit the parent. */
async function paint(tree: Branch, region: Region): Promise<Layers | null> {
  if (!tree.layout || !['⿰', '⿱', '⿲', '⿳', '⿴'].includes(tree.layout) || !document.fonts) return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d', {willReadFrequently: true});
  if (!context) return null;
  const font = '620 224px ' + fonts[region];
  await document.fonts.load(font, tree.glyph);
  context.font = font;
  context.textAlign = 'center';
  const metrics = context.measureText(tree.glyph);
  const baseline = (size + metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2;
  context.fillText(tree.glyph, size / 2, Math.round(baseline));
  const alpha = new Uint8Array(size * size);
  const source = context.getImageData(0, 0, size, size);
  for (let i = 0; i < alpha.length; i++) alpha[i] = source.data[i * 4 + 3];
  const owner = splitInk(alpha, size, tree.layout, tree.children.map(child => child.glyph));
  if (!owner) return null;
  const images = tree.children.map((part, index) => {
    const color = parseInt(partColor(part, index).slice(1), 16);
    for (let i = 0; i < alpha.length; i++) {
      const p = i * 4;
      source.data[p] = color >> 16;
      source.data[p + 1] = (color >> 8) & 255;
      source.data[p + 2] = color & 255;
      source.data[p + 3] = owner[i] === index ? alpha[i] : 0;
    }
    context.putImageData(source, 0, 0);
    return canvas.toDataURL('image/png');
  });
  return {owner, images, tree, region};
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
    paint(tree, region).then(value => {
      if (live) setPainted(value);
    }).catch(() => {
      if (live) setPainted(null);
    });
    return () => { live = false; };
  }, [tree, region]);
  const layers = painted?.tree === tree && painted.region === region ? painted : null;
  const at = (event: React.MouseEvent) => {
    if (!layers) return null;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.floor((event.clientX - rect.left) * size / rect.width);
    const y = Math.floor((event.clientY - rect.top) * size / rect.height);
    return layers.owner[y * size + x] ?? null;
  };

  // The tree immediately below supplies the identical keyboard actions and labels.
  return <div className="mt-ink" aria-hidden="true" data-split={Boolean(layers)}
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
