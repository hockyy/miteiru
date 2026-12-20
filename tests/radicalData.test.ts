import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import type {CharacterData} from '../renderer/utils/radicals/data';
import {parseShape, shapeLeaves} from '../renderer/utils/radicals/ids';

const dir = path.join(__dirname, '../renderer/public/study-data/miteiru-radicals');
function readTier(prefix: string): CharacterData {
  const file = (name: string) => JSON.parse(fs.readFileSync(path.join(dir, prefix + name + '.json'), 'utf8'));
  return {index: file('index'), structures: file('structures')};
}

const common = readTier('');
const rare = readTier('rare-');
const {index, structures} = common;
const all = {...index.characters, ...rare.index.characters};
const reviewed = JSON.parse(fs.readFileSync(path.join(__dirname, '../scripts/data/radicals/reviewed.json'), 'utf8'));

test('the two tiers cover the Unicode 17 index with all radical heads and no duplicate rows', () => {
  assert.equal(Object.keys(all).length, 102998);
  assert.equal(Object.keys(index.characters).length + Object.keys(rare.index.characters).length, 102998);
  assert.equal(Object.keys(index.radicals).length, 214);
  assert.deepEqual(rare.index.radicals, index.radicals);
  for (let n = 1; n <= 214; n++) {
    const radical = index.radicals[n];
    assert.equal(index.characters[radical]?.[0], n, radical);
  }
  assert.equal(index.radicals[85], '水');
  assert.equal(index.characters['竜'][0], 117);
  assert.deepEqual(index.alternateRadicals['竜'], [212]);
  for (const tier of [common, rare]) {
    const data = tier.index;
    assert.equal(data.version, 1);
    assert.equal(tier.structures.version, 1);
    for (const [c, [number, strokes, variants]] of Object.entries(data.characters)) {
      assert.equal(Array.from(c).length, 1);
      assert.ok(data.radicals[number] && Number.isInteger(strokes) && strokes > 0, c);
      for (const variant of variants ?? '') {
        assert.ok(variant !== c && all[variant], c + variant);
        if (tier === common) assert.ok(index.characters[variant], c + variant);
      }
    }
    for (const [c, alternates] of Object.entries(data.alternateRadicals)) {
      assert.ok(alternates.every(n => data.radicals[n] && n !== data.characters[c][0]), c);
    }
  }
});

test('families can rank common words across all three languages without loading the rare tier', () => {
  const {zh, yue, ja} = index.familiar!;
  assert.deepEqual([zh, yue, ja].map(s => new Set(s).size), [5089, 2632, 2136]);
  for (const c of zh + yue + ja) assert.ok(index.characters[c], c);
  assert.ok(ja.includes('𠮟') && !ja.includes('叱'));
  assert.ok(index.scripts!.traditionalOnly.includes('語'));
  assert.ok(index.scripts!.simplifiedOnly.includes('语'));
  assert.ok(index.scripts!.japaneseForms!.includes('楽'));
  assert.ok(!index.scripts!.simplifiedOnly.includes('听'));
  assert.ok(!index.scripts!.simplifiedOnly.includes('发'));
  assert.match(index.characters['龍'][2]!, /竜/u);
  assert.match(index.characters['龍'][2]!, /龙/u);
  for (const c of '清語语聽听聴簡简間间学學楽樂乐國国𠺝𠵱嘅啲㗎嗰諗睇喺') assert.ok(index.characters[c], c);
  assert.deepEqual(index.characters['𠺝'].slice(0, 5), [30, 13, '', 'gē', 'gaak3']);
  assert.equal(index.characters['睇'][4]!.split(' ')[0], 'tai2');
  assert.equal(index.characters['諗'][4], 'nam2 sam2');
  assert.equal(index.characters['呢'][4]!.split(' ')[0], 'ni1');
  assert.equal(index.characters['喎'][4]!.split(' ')[0], 'wo3');
  assert.match(index.characters['学'][6]!, /ガク/u);
});

test('all regional diagrams parse with the renderer, including nested and supplementary components', () => {
  const check = (tier: CharacterData, c: string, ids: string) => {
    assert.ok(tier.index.characters[c], c);
    if (!ids) return;
    const shape = parseShape(ids);
    assert.ok(shape?.layout, c + ids);
    for (const child of shapeLeaves(shape)) {
      assert.notEqual(c, child);
      if (tier === common && child in all) assert.ok(index.characters[child], c + child);
    }
  };
  for (const tier of [common, rare]) {
    for (const [c, [ids]] of Object.entries(tier.structures.characters)) check(tier, c, ids);
    for (const region of Object.values(tier.structures.overrides)) {
      for (const [c, ids] of Object.entries(region)) check(tier, c, ids);
    }
  }
  assert.equal(structures.characters['𠺝'][0], '⿰口格');
  assert.equal(structures.characters['海'][0], '⿰氵每');
  assert.equal(structures.overrides.ja['海'], '⿰氵毎');
  assert.equal(structures.overrides.yue['腦'], '⿰⺼𡿺');
  assert.equal(structures.overrides.zhHant['腦'], '⿰⺼𡿺');
  assert.match(structures.characters['楽'][0], /^⿱.+白木$/u);
});

test('sound pairs are attested in the source or individually reviewed, never inferred from the radical', () => {
  for (const tier of [common, rare]) {
    for (const [c, [ids, meaning, sound, formation, tip]] of Object.entries(tier.structures.characters)) {
      if (tip) assert.equal(tip, reviewed.tips[c]);
      if (!meaning && !sound) continue;
      assert.equal(formation, 'pictophonetic', c);
      assert.ok(meaning && sound && meaning !== sound && ids.includes(meaning) && ids.includes(sound), c);
      if (reviewed.soundPairs[c]) {
        assert.equal(meaning + sound, reviewed.soundPairs[c]);
      } else {
        const history = tier.structures.historical[c];
        assert.equal(history?.[4], sound, c);
        assert.ok(history[2].includes(history[3]) && history[2].includes(sound + '聲'), c);
      }
    }
    for (const [c, [headword, id, quote]] of Object.entries(tier.structures.historical)) {
      assert.ok(tier.index.characters[c] && all[headword], c);
      assert.ok(Number.isInteger(id) && id > 0 && id <= 9833, c);
      assert.match(quote, /^[\p{Unified_Ideograph}。，、：]+$/u, c);
    }
  }
  assert.deepEqual(structures.historical['清'], ['清', 7165, '从水青聲。', '水', '青']);
  assert.deepEqual(structures.characters['清'].slice(0, 3), ['⿰氵青', '氵', '青']);
  assert.deepEqual(structures.characters['语'].slice(0, 3), ['⿰讠吾', '讠', '吾']);
  assert.deepEqual(structures.historical['明'], ['朙', 4304, '古文朙从日。', '', '']);
  assert.equal(structures.historical['學'][0], '斆');
  assert.equal(structures.historical['听'], undefined);
  assert.equal(structures.historical['发'], undefined);
  for (const c of '听读読国') assert.ok(!structures.characters[c][2], c);
  for (const c of ['読', '读']) assert.equal(structures.historical[c][0], '讀');
  for (const c of Object.keys(reviewed.tips)) assert.equal(structures.characters[c][4], reviewed.tips[c]);
});
