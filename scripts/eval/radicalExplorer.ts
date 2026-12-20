/**
 * bun scripts/eval/radicalExplorer.ts
 *
 * Exercise the actual tree, Compare and bundled example selectors on both
 * tiers. Check direct links and representative shared-component pairs.
 * This verifies internal consistency. Font rendering needs a separate check.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {loadSpokenPack} from '../../main/dictionary/studyPacks';
import {shortReading} from '../../renderer/components/Radicals/CharacterGuide';
import {combineWords, spokenWords} from '../../renderer/components/Radicals/CharacterWords';
import {compareCharacters, matchingLayer} from '../../renderer/utils/radicals/compare';
import {characterRow, structureRow, type RadicalData, type Region} from '../../renderer/utils/radicals/data';
import {guideWord} from '../../renderer/utils/radicals/guideWords';
import {charactersIn, parseShape, shapeLeaves} from '../../renderer/utils/radicals/ids';
import {radicalInsights} from '../../renderer/utils/radicals/insights';
import {analyzeCharacter, characterTree, visibleParts, type Branch} from '../../renderer/utils/radicals/tree';
import {spokenSource} from '../data/spokenSource';

const folder = path.join(__dirname, '../../renderer/public/study-data/miteiru-radicals');
const read = (name: string) => JSON.parse(fs.readFileSync(path.join(folder, name + '.json'), 'utf8'));
const common: RadicalData = {index: read('index'), structures: read('structures')};
const expanded = {...common, rare: {index: read('rare-index'), structures: read('rare-structures')}};
const glyphs = Object.keys({...common.index.characters, ...expanded.rare.index.characters});

function checkPair(region: Region, a: string, b: string) {
  const {first, second, detail, soundTip, sharedSound} = compareCharacters(expanded, region, a, b);
  const label = [region, a, b].join(' ');
  assert.ok(first.row && second.row, label);
  if (detail) assert.ok(detail.includes(a) && detail.includes(b), label);
  if (sharedSound) {
    assert.equal(first.soundPart?.target, sharedSound, label);
    assert.equal(second.soundPart?.target, sharedSound, label);
  }
  if (soundTip) {
    const [left, right = left] = soundTip.split(' · ')[1].split(' / ');
    assert.ok(shortReading(first.readings, region).split(' · ').includes(left), label + ' ' + soundTip);
    assert.ok(shortReading(second.readings, region).split(' · ').includes(right), label + ' ' + soundTip);
  }
}

function checkTrees(region: Region) {
  const representatives = new Map<string, string>();
  const stats = {entries: glyphs.length, diagrams: 0, branches: 0, comparisons: 0, meaning: 0, sound: 0};
  for (const glyph of glyphs) {
    const data = common.index.characters[glyph] ? common : expanded;
    const {tree, ids, radical, parts, variants, meaningPart, soundPart, historical} = analyzeCharacter(data, glyph, region);
    const label = [region, glyph, ids].join(' ');
    const deep = characterTree(data, glyph, region, {splitRadical: true});
    assert.ok(radical, label);
    if (ids) {
      stats.diagrams++;
      const shape = parseShape(ids);
      assert.ok(shape?.layout, label);
      assert.equal(visibleParts(deep).map(p => p.glyph).join(''), shapeLeaves(shape).join(''), label);
    } else assert.equal(deep.children.length, 0, label);
    const compare = new Set([radical.character, ...variants, ...(radicalInsights[glyph]?.compare ?? [])]);
    const pairWithFirst = (key: string) => {
      const first = representatives.get(key);
      if (first) compare.add(first);
      else representatives.set(key, glyph);
    };
    const checkBranch = (node: Branch) => {
      stats.branches++;
      if (node.target) {
        assert.ok(characterRow(data, node.target), label + ' → ' + node.target);
        assert.notEqual(node.target, glyph, label);
      }
      if (node.role === 'sound') assert.equal(node.target, node.glyph, label);
      if (node.glyph === '阝') {
        assert.equal(node.target, node.position === 'Left' ? '阜' : node.position === 'Right' ? '邑' : undefined, label);
      }
      node.children.forEach(checkBranch);
    };
    deep.children.forEach(checkBranch);
    for (const part of parts) {
      const index = matchingLayer(tree, part);
      assert.notEqual(index, null, label);
      const layer = tree.children[index];
      assert.ok(layer === part || (!layer.glyph && visibleParts(layer).includes(part)), label);
      if (part.radical) assert.equal(part.radical.number, radical.number, label);
      if (part.target) compare.add(part.target);
      pairWithFirst(part.glyph);
    }
    if (soundPart) {
      stats.sound++;
      assert.equal(structureRow(data, glyph)?.[2], soundPart.glyph, label);
      pairWithFirst('sound ' + soundPart.glyph);
    }
    if (meaningPart) {
      stats.meaning++;
      if (structureRow(data, glyph)?.[1] !== meaningPart.glyph) {
        assert.equal(meaningPart.target, historical?.[3], label);
        assert.equal(meaningPart.radical?.number, radical.number, label);
      }
    }
    for (const other of compare) {
      if (other === glyph) continue;
      checkPair(region, glyph, other);
      stats.comparisons++;
    }
  }
  return stats;
}

function checkWords(region: Region) {
  const source = spokenSource[region === 'zhHant' ? 'zh' : region];
  const chars = new Set(glyphs.filter(c => guideWord(c, region)));
  for (const row of [...source.entries, ...source.phrases]) {
    for (const c of charactersIn(row.surface + (row.traditional ?? ''))) chars.add(c);
  }
  let examples = 0;
  for (const glyph of chars) {
    const cards = combineWords([], spokenWords(common, region, glyph), '', guideWord(glyph, region));
    assert.equal(new Set(cards.map(c => c.term)).size, cards.length, glyph);
    for (const {term, sentence, definition} of cards) {
      assert.ok(term !== glyph && term.includes(glyph) && sentence.includes(term) && definition.trim(), glyph + ' ' + term);
      examples++;
    }
  }
  return examples;
}

loadSpokenPack(spokenSource);
for (const region of ['zh', 'zhHant', 'yue', 'ja'] as const) {
  console.log(region, {...checkTrees(region), bundledExamples: checkWords(region)});
}
