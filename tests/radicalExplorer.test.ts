import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {
  characterRow, createRadicalLoader, description, regionFor, type RadicalData, type Region,
} from '../renderer/utils/radicals/data';
import {charactersIn, parseShape, shapeLeaves} from '../renderer/utils/radicals/ids';
import {analyzeCharacter, characterTree, matchesRadical, partGloss, radicalByNumber} from '../renderer/utils/radicals/tree';
import {findByParts, findRadicals, characterFamilies, parsePartQuery} from '../renderer/utils/radicals/families';
import {componentNames, namedParts, partNames} from '../renderer/utils/radicals/partNames';
import {splitInk} from '../renderer/utils/radicals/silhouette';
import {guideWord} from '../renderer/utils/radicals/guideWords';
import {practiceSet} from '../renderer/utils/radicals/practice';
import {TreeDiagram} from '../renderer/components/Radicals/TreeDiagram';
import {CharacterGuide, shortReading} from '../renderer/components/Radicals/CharacterGuide';
import {Compare} from '../renderer/components/Radicals/Compare';
import {compareCharacters, compareSuggestions, contrastReadings, matchingLayer} from '../renderer/utils/radicals/compare';
import {CharacterSection, supportsCharacterTree} from '../renderer/components/Radicals/CharacterSection';
import {CharacterWords, combineWords, spokenWords} from '../renderer/components/Radicals/CharacterWords';
import './helpers/loadSpoken';

const dir = path.join(__dirname, '../renderer/public/study-data/miteiru-radicals');
const read = (file: string) => JSON.parse(fs.readFileSync(path.join(dir, file + '.json'), 'utf8'));
const data: RadicalData = {index: read('index'), structures: read('structures')};

test('character examples stay in the chosen script and work without optional notes or an active dictionary', () => {
  for (const [region, glyph] of [['zh', '学'], ['zhHant', '學'], ['yue', '睇'], ['ja', '読']] as const) {
    const words = spokenWords(data, region, glyph);
    assert.ok(words.length > 0 && words.length <= 3);
    assert.equal(new Set(words.map(w => w.term)).size, words.length);
    for (const {term, sentence, definition} of words) {
      assert.ok(term.includes(glyph) && term !== glyph && sentence.includes(term) && definition);
    }
    const html = renderToStaticMarkup(React.createElement(CharacterWords, {data, region, glyph}));
    assert.ok(html.includes('<mark>' + words[0].term + '</mark>'));
    assert.doesNotMatch(html, /Look up/);
  }
  assert.deepEqual(spokenWords(data, 'zhHant', '学'), []);
  for (const [glyph, term] of [['讚', '點讚'], ['乾', '白乾']]) {
    assert.ok(spokenWords(data, 'zhHant', glyph).some(word => word.term === term));
    assert.ok(!spokenWords(data, 'zh', glyph).some(word => word.term === term));
  }
  assert.ok(spokenWords(data, 'zh', '赞').some(word => word.term === '点赞'));
  assert.deepEqual(spokenWords(data, 'ja', '睇'), []);
  assert.match(renderToStaticMarkup(React.createElement(CharacterWords, {
    data, region: 'zhHant', glyph: '學', onLookup() {},
  })), /Look up [^"]*學/);
});

test('a slow notes read can enrich a selected word without displacing it', () => {
  const spoken = spokenWords(data, 'yue', '睇');
  assert.equal(spoken.length, 3);
  const notes = ['睇書', '睇波', '睇樓'].map(term => ({term, definition: 'test', sentence: term + '。'}));
  const selected = spoken[2].term;
  const current = combineWords(notes, spoken, selected);
  assert.ok(current.some(row => row.term === selected));
  assert.equal(new Set(current.map(r => r.term)).size, 3);
  assert.equal(combineWords([spoken[1]], spoken, '')[0], spoken[1]);
});

test('the opening pair illustrates the intended senses with and without optional lessons', () => {
  for (const [region, feeling, reading, clear, otherReading] of [
    ['zh', '心情', 'xīnqíng', '清楚', 'qīngchu'],
    ['zhHant', '心情', 'xīnqíng', '清楚', 'qīngchǔ'],
    ['yue', '心情', 'sam1 cing4', '清楚', 'cing1 co2'],
    ['ja', '感情', 'かんじょう', '清潔', 'せいけつ'],
  ] as const) {
    for (const [glyph, term, sound] of [['情', feeling, reading], ['清', clear, otherReading]]) {
      const guide = guideWord(glyph, region)!;
      const html = renderToStaticMarkup(React.createElement(CharacterWords, {data, region, glyph, onLookup() {}}));
      assert.ok(html.includes('<mark>' + term + '</mark>') && html.includes(sound));
      assert.ok(html.includes('Look up ' + term) && html.includes(guide.meaning!));
      const other = {term: glyph === '清' ? '清水' : '事情', sentence: '', definition: ''};
      const words = combineWords([other, {...guide}], spokenWords(data, region, glyph), '', guide);
      assert.equal(words[0], guide);
      assert.ok(words.includes(other));
      assert.equal(words.filter(item => item.term === term).length, 1);
    }
    const info = analyzeCharacter(data, '情', region);
    assert.deepEqual(info.parts.map(part => [part.glyph, part.target, part.role]),
      [['忄', '心', 'meaning'], ['青', '青', 'sound']]);
    assert.equal(info.radical.number, 61);
    assert.equal(info.historical[2], '从心青聲。');
    assert.equal(info.row[1], 11);
  }
  assert.equal(guideWord('語', 'ja'), undefined);
});

test('side by side comparisons separate sound, graphic resemblance and related spellings', () => {
  const pair = compareCharacters(data, 'zh', '清', '情');
  assert.equal(pair.sharedSound, '青');
  assert.match(pair.soundTip!, /different tones.*qīng.*qíng/);
  assert.match(compareCharacters(data, 'yue', '清', '情').soundTip!, /cing1.*cing4/);
  const japanese = compareCharacters(data, 'ja', '清', '情');
  assert.equal(japanese.soundTip, 'Compare on-readings · セイ / ジョウ');
  assert.match(japanese.detail!, /清潔.*せいけつ.*感情.*かんじょう/);
  assert.equal(contrastReadings('ja', ['セイ', 'ショウ'], ['セイ']), 'Shared on-reading · セイ');
  assert.match(compareCharacters(data, 'zhHant', '晴', '情').soundTip!, /Same reading.*qíng/);
  assert.equal(contrastReadings('zh', ['lù'], ['lǜ']), undefined);
  assert.equal(contrastReadings('ja', ['ひと'], ['ひと']), undefined);
  assert.equal(contrastReadings('yue', [], []), undefined);
  assert.equal(pair.sameIndex, false);
  assert.match(pair.tip, /氵.*忄/);
  assert.equal(matchingLayer(pair.first.tree, '青'), 1);
  assert.equal(matchingLayer(pair.second.tree, '氵'), null);
  assert.equal(matchingLayer(analyzeCharacter(data, '林', 'ja').tree, '木'), null);
  assert.deepEqual(compareCharacters(data, 'ja', '読', '讀').sharedSound, undefined);
  assert.equal(compareCharacters(data, 'ja', '読', '讀').related, true);
  const sides = compareCharacters(data, 'zhHant', '陽', '都');
  assert.match(sides.tip, /阜.*邑/);
  assert.equal(sides.sameIndex, false);
  assert.equal(sides.sharedSound, undefined);
  const tips = compareCharacters(data, 'zh', '未', '末');
  assert.match(tips.tip, /upper bar/);
  assert.match(tips.source!, /^https:/);
  assert.equal(tips.detail, undefined);
  const other = compareCharacters(data, 'zh', '未', '木');
  assert.doesNotMatch(other.tip, /upper bar/);
  assert.equal(other.source, undefined);
  assert.match(pair.detail!, /清 qīng.*情 qíng/);
  assert.match(pair.source!, /humanum/);
  assert.match(compareCharacters(data, 'yue', '係', '喺').detail!, /喺屋企/);
  assert.match(compareCharacters(data, 'ja', '読', '讀').detail!, /売.*賣/);
  assert.ok(compareSuggestions(data, 'zh', pair.first, ['清', '𰻞']).includes('情'));
  const traditional = compareCharacters(data, 'yue', '請', '请');
  assert.ok(traditional.related && traditional.sameIndex);
});

test('compare offers two readable, navigable characters, including in monochrome', () => {
  const focus = analyzeCharacter(data, '清', 'zh');
  const output = renderToStaticMarkup(React.createElement(Compare, {
    data, region: 'zh', focus, nearby: ['清'], onExplore() {}, onExpand() {},
  }));
  assert.equal(output.match(/<article /g)?.length, 2);
  for (const label of ['Open 清 tree', 'Shared sound clue', 'Pinyin', 'Jyutping', 'Japanese', 'qīng', 'cing1']) {
    assert.ok(output.includes(label), label);
  }
});

test('Compare distinguishes repeated parts and keeps unnamed subgroups on their own layer', () => {
  const {tree, parts} = analyzeCharacter(data, '林', 'ja');
  assert.deepEqual(parts.map(part => matchingLayer(tree, part)), [0, 1]);
  const village = analyzeCharacter(data, '村', 'ja');
  assert.equal(matchingLayer(village.tree, parts[1]), 0);
  assert.equal(matchingLayer(tree, village.parts[0]), null);
  const writing = analyzeCharacter(data, '書', 'zhHant');
  assert.deepEqual(writing.parts.map(part => matchingLayer(writing.tree, part)), [0, 0, 1]);
  assert.equal(matchingLayer(writing.tree, '一'), null, 'a partial match on the other card cannot light the entire group');
  const triple = analyzeCharacter(data, '班', 'zh');
  assert.deepEqual(triple.parts.map(part => matchingLayer(triple.tree, part)), [0, 1, 1, 2]);
  for (const focus of [analyzeCharacter(data, '林', 'zh'), triple]) {
    const html = renderToStaticMarkup(React.createElement(Compare, {
      data, region: 'zh', focus, nearby: [], onExplore() {}, onExpand() {},
    }));
    const labels = focus.glyph === '林' ? ['Left · 木', 'Right · 木'] : ['Middle · Left · 丶', 'Middle · Right · 丿'];
    for (const label of labels) assert.ok(html.includes('aria-label="' + label), label);
  }
});

test('prefix layouts preserve anonymous groups, repeated pieces and complete code points', () => {
  assert.deepEqual(charactersIn('見て、𠺝𠺝。見😊の語'), ['見', '𠺝', '語']);
  assert.deepEqual(shapeLeaves(parseShape('⿱木⿰木木')!), ['木', '木', '木']);
  assert.deepEqual(shapeLeaves(parseShape('⿲𠆢⿾木⿿口')!), ['𠆢', '木', '口']);
  assert.deepEqual(shapeLeaves(parseShape('⿴囗⿱一人')!), ['囗', '一', '人']);
  for (const invalid of ['', '⿰木', '⿱木？', '⿰木人乙', '⿾'.repeat(100) + '木', '⿺木x', '⿷木🔥', '㇯口心']) {
    assert.equal(parseShape(invalid), null, invalid);
  }
});

test('layout, index, historical evidence and word pronunciation stay distinct', () => {
  const clear = analyzeCharacter(data, '清', 'zh');
  assert.deepEqual(clear.parts.map(part => [part.glyph, part.position, part.role, part.target]),
    [['氵', 'Left', 'meaning', '水'], ['青', 'Right', 'sound', '青']]);
  assert.equal(clear.radical?.number, 85);
  assert.equal(clear.historical?.[2], '从水青聲。');
  assert.equal(clear.canSplit, true);
  assert.equal(clear.tree.children[1].children.length, 0, 'learn a radical as a unit by default');
  assert.deepEqual(characterTree(data, '清', 'zhHant', {splitRadical: true}).children[1].children.map(c => c.glyph), ['龶', '月']);
  assert.equal(characterTree(data, '木', 'ja').children.length, 0);
  assert.equal(analyzeCharacter(data, '読', 'ja').historical?.[0], '讀');
  assert.equal(analyzeCharacter(data, '読', 'ja').soundPart, undefined);
  assert.equal(analyzeCharacter(data, '听', 'zh').soundPart, undefined);
  assert.equal(analyzeCharacter(data, '𠺝', 'yue').readings[0], 'gaak3');
  assert.equal(analyzeCharacter(data, '𠺝', 'yue').soundPart.glyph, '格');
  assert.equal(shortReading(analyzeCharacter(data, '学', 'ja').readings, 'ja'), 'ガク · まなぶ');
  assert.equal(analyzeCharacter(data, '竜', 'ja').alternateRadicals[0].number, 212);
  assert.deepEqual(analyzeCharacter(data, '〇', 'zh').tree.children, []);
});

test('ambiguous shape aliases depend on the parent and on placement', () => {
  assert.equal(analyzeCharacter(data, '院', 'zh').radicalPart?.target, '阜');
  assert.equal(analyzeCharacter(data, '部', 'zhHant').radicalPart?.target, '邑');
  assert.equal(matchesRadical(radicalByNumber(170), '阝', 'Right'), false);
  assert.equal(analyzeCharacter(data, '肝', 'ja').radicalPart?.target, '肉');
  assert.equal(analyzeCharacter(data, '肝', 'yue').radicalPart?.glyph, '⺼');
  assert.equal(analyzeCharacter(data, '明', 'zh').parts[1].target, '月');
  assert.equal(analyzeCharacter(data, '明', 'zh').parts[1].radical, undefined);
  assert.equal(analyzeCharacter(data, '國', 'zhHant').radical?.character, '囗');
  assert.equal(analyzeCharacter(data, '睇', 'yue').radical?.character, '目');
  assert.equal(analyzeCharacter(data, '語', 'ja').radicalPart?.target, '言');
});

test('a filing radical never redirects an independently readable sound clue', () => {
  for (const [word, sound] of [['靖', '青'], ['靚', '青'], ['旣', '旡'], ['巸', '巳']]) {
    const {soundPart, radical} = analyzeCharacter(data, word, 'zh');
    assert.equal(soundPart?.glyph, sound);
    assert.notEqual(radical.character, sound);
    assert.equal(soundPart?.target, sound);
  }
  assert.equal(analyzeCharacter(data, '汪', 'zh').soundPart.target, '王');
  assert.equal(analyzeCharacter(data, '理', 'zh').meaningPart.target, '玉');
  assert.equal(analyzeCharacter(data, '玉', 'zh', {splitRadical: true}).parts[0].target, '王');
  assert.equal(analyzeCharacter(data, '晴', 'ja').parts[0].strokes, 4);
  for (const glyph of ['祁', '耶']) {
    const right = analyzeCharacter(data, glyph, 'zh').parts[1];
    assert.equal(right.radical, undefined);
    assert.equal(right.target, '邑');
    assert.equal(partGloss(data, right), radicalByNumber(163).meaning);
  }
  const mixed: RadicalData = {...data, structures: {...data.structures, characters: {
    甲: ['⿲阝阝阝'], 心: ['⿰忄口'],
  }}};
  const parts = analyzeCharacter(mixed, '甲', 'zh').parts;
  assert.deepEqual(parts.map(p => p.target), ['阜', undefined, '邑']);
  assert.equal(partGloss(mixed, parts[1]), '');
  assert.equal(characterTree(mixed, '心', 'zh', {splitRadical: true}).children[0].target, undefined);
});

test('local meaning forms require evidence from the layout, filing key and source', () => {
  for (const [glyph, region, form, target] of [
    ['肝', 'yue', '⺼', '肉'], ['腸', 'zhHant', '⺼', '肉'], ['紙', 'ja', '糸', '糸'],
    ['祀', 'ja', '示', '示'], ['飴', 'ja', '𩙿', '食'], ['空', 'zhHant', '宂', '穴'],
    ['究', 'yue', '宂', '穴'], ['空', 'ja', '宂', '穴'],
  ] as const) {
    const result = analyzeCharacter(data, glyph, region);
    assert.equal(result.meaningPart?.glyph, form, glyph);
    assert.equal(result.meaningPart?.target, target, glyph);
    assert.equal(result.meaningPart?.radical?.character, target, glyph);
    assert.equal(partGloss(data, result.meaningPart), result.radical.meaning);
  }
  assert.equal(analyzeCharacter(data, '窓', 'ja').radicalPart?.target, '穴');
  assert.equal(analyzeCharacter(data, '帘', 'ja').parts[0].radical, undefined);
  assert.equal(analyzeCharacter(data, '肺', 'ja').soundPart, undefined);
  assert.equal(analyzeCharacter(data, '肚', 'yue').meaningPart, undefined);
  const noSource = {...data, structures: {...data.structures, historical: {}}};
  assert.equal(analyzeCharacter(noSource, '肝', 'yue').meaningPart, undefined);
  assert.equal(analyzeCharacter(noSource, '空', 'ja').meaningPart, undefined);
});

test('region selection preserves spelling and suppresses absent sound shapes', () => {
  assert.equal(regionFor('zh-CN', '中國', data), 'zhHant');
  assert.equal(regionFor('zh-CN', '中国', data), 'zh');
  assert.equal(regionFor('yue', '国', data), 'yue');
  assert.equal(regionFor('ja', '國', data), 'ja');
  assert.equal(description(data, '海', 'zh'), '⿰氵每');
  assert.equal(description(data, '海', 'ja'), '⿰氵毎');
  assert.equal(analyzeCharacter(data, '海', 'ja').soundPart, undefined);
  const empty = Object.entries(data.structures.overrides.ja).find(([key, ids]) => !ids && data.structures.characters[key]?.[0]);
  if (empty) assert.equal(description(data, empty[0], 'ja'), '');
});

test('a cyclic character reference cannot run away or label duplicated shapes as evidence', () => {
  const changed: RadicalData = {...data, structures: {...data.structures, characters: {
    清: ['⿰快快', '快', '清'], 快: ['⿱清目'],
  }}};
  const {parts, meaningPart} = analyzeCharacter(changed, '清', 'zh', {levels: 100});
  assert.equal(parts.length, 2);
  assert.equal(parts[0].children[0].children.length, 0);
  assert.equal(meaningPart, undefined);
});

test('reverse lookup respects actual surface, multiplicity, indexing and language', () => {
  assert.ok(findByParts(data, 'zh', '氵 青').includes('清'));
  assert.ok(findByParts(data, 'zh', '木木').includes('林'));
  assert.ok(!findByParts(data, 'zh', '木木').includes('村'));
  assert.equal(findByParts(data, 'zh', '木'.repeat(7)).length, 0);
  assert.ok(findByParts(data, 'yue', '口格').includes('𠺝'));
  assert.ok(findByParts(data, 'ja', '氵毎').includes('海'));
  assert.ok(!findByParts(data, 'ja', '氵每').includes('海'));
  for (const query of ['#85', '水', '氵', 'water', 'shui']) {
    assert.ok(findRadicals(data, 'zh', query).some(r => r.number === 85), query);
  }
  assert.deepEqual(findRadicals(data, 'yue', '阝').map(r => r.number), [163, 170]);
  const family = characterFamilies(data, analyzeCharacter(data, '清', 'zh'), 'zh');
  assert.equal(family[0].kind, 'sound');
  for (const member of '情晴请') assert.ok(family[0].members.includes(member));
  for (const {members} of family) assert.ok(!members.includes('清') && new Set(members).size === members.length);
});

test('component names find the right radical across scripts, tones, and kana input modes', () => {
  const ids = (query: string) => findRadicals(data, 'ja', query).map(r => r.number);
  for (const query of ['さんずい', 'サンズイ', 'ｻﾝｽﾞｲ', 'sanzui', '三点水', '三點水',
    'san dian shui', 'sān diǎn shuǐ', 'san1dian3shui3', 'saam dim seoi', 'Saam1 dim2 seoi2']) {
    assert.deepEqual(ids(query), [85], query);
  }
  assert.deepEqual(ids('mù zì páng'), [75, 109]);
  assert.deepEqual(ids('木字邊'), [75]);
  assert.deepEqual(ids('目字邊'), [109]);
  assert.deepEqual(ids('ひへん'), [72, 86]);
  assert.deepEqual(ids('こざとへん'), [170]);
  assert.deepEqual(ids('右耳旁'), [163]);
  assert.deepEqual(ids('氵'), [85]);
  assert.deepEqual(ids('さんすい'), []);
  assert.deepEqual(ids('---'), []);
  assert.deepEqual(ids('0'), []);
  assert.equal(ids('サンズ').includes(85), true);
  for (const name of partNames) {
    for (const query of [...Object.values(name.labels), ...Object.values(name.readings), ...name.aliases]) {
      assert.ok(namedParts(query).includes(name), query);
    }
    for (const region of ['zh', 'zhHant', 'yue', 'ja'] as const) {
      const analysis = analyzeCharacter(data, name.example, region);
      assert.ok(componentNames(analysis).includes(name), name.example + region);
      assert.ok(componentNames(analyzeCharacter(data, radicalByNumber(name.number).character, region)).includes(name),
        'head ' + name.number + region);
    }
  }
});

test('named shape combinations enforce position, repetition and local forms', () => {
  const search = (query: string, region: Region = 'zh') => findByParts(data, region, query);
  assert.ok(search('saam1 dim2 seoi2 + 青', 'yue').includes('清'));
  assert.ok(search('さんずい 毎', 'ja').includes('海'));
  assert.ok(search('三點水 青', 'zhHant').includes('清'));
  assert.ok(search('三点水 每').includes('海'));
  assert.ok(search('ごんべん 吾', 'ja').includes('語'));
  assert.ok(search('言字旁 吾').includes('语'));
  assert.ok(search('言字邊 吾', 'yue').includes('語'));
  assert.ok(search('左耳旁 完').includes('院'));
  assert.ok(!search('右耳旁 完').includes('院'));
  assert.ok(search('おおざと 者', 'ja').includes('都'));
  assert.ok(!search('こざとへん 者', 'ja').includes('都'));
  assert.ok(search('にくづき 干', 'ja').includes('肝'));
  assert.ok(!search('つきへん 干', 'ja').includes('肝'));
  assert.ok(search('肉字邊 干', 'yue').includes('肝'));
  assert.ok(search('木 木字旁').includes('林'));
  assert.ok(!search('木字旁 木字旁').includes('林'));
  assert.equal(parsePartQuery('さんずい + ぎょうにんべん 木木').length, 4);
  assert.deepEqual(search('unknown 青'), []);
  assert.deepEqual(search('さんずい 木木木木木木'), []);
});

test('five question practice uses verified parts, distinct choices and no repeated prompt character', () => {
  for (const code of ['ja', 'zh', 'zhHant', 'yue'] as const) {
    for (let i = 1; i < 30; i++) {
      const questions = practiceSet(data, code, '清', () => i / 31);
      assert.equal(questions.length, 5);
      assert.equal(questions[0].glyph, '清');
      assert.equal(new Set(questions.map(q => q.glyph)).size, 5);
      for (const q of questions) {
        assert.ok(q.choices.length >= 2 && q.choices.includes(q.answer));
        assert.equal(new Set(q.choices).size, q.choices.length);
        if (q.prompt.includes('sound')) assert.equal(q.answer, analyzeCharacter(data, q.glyph, code).soundPart?.glyph);
      }
    }
  }
});

test('common and extended data are independently shared, offline, and retryable', async () => {
  const files: string[] = [];
  let missing = true;
  const load = createRadicalLoader(async path => {
    assert.match(path, /^\/study-data\/miteiru-radicals\/(rare-)?(index|structures)\.json$/);
    const file = path.split('/').pop()!.slice(0, -5);
    files.push(file);
    return {ok: !missing, json: async () => read(file)};
  });
  await assert.rejects(load('清'));
  missing = false;
  const [a, b] = await Promise.all([load('清'), load('𠺝')]);
  assert.equal(a, b);
  assert.equal(files.length, 4);
  const [e, f] = await Promise.all([load('', true), load('', true)]);
  assert.equal(e, f);
  const rare = Object.keys(e.rare!.index.characters).find(c => c.codePointAt(0)! > 0x20000)!;
  assert.ok(characterRow(e, rare));
  assert.equal(await load(rare), e);
  assert.equal(await load('国'), a);
  assert.equal(files.length, 6);
  const malformed = createRadicalLoader(async () => ({ok: true, json: async () => ({version: 5, characters: {}})}));
  await assert.rejects(malformed('読'));
});

test('stroke grouping separates disjoint ink only and declines unsupported layouts', () => {
  const size = 80;
  const ink = new Uint8Array(size * size);
  const fill = (x0: number, x1: number, y0: number, y1: number, value = 255) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) ink[y * size + x] = value;
  };
  fill(5, 25, 5, 75);
  fill(30, 72, 5, 75);
  const split = splitInk(ink, size, '⿰', ['氵', '青'])!;
  assert.equal(split[42 * size + 23], 0);
  assert.equal(split[42 * size + 31], 1);
  fill(25, 30, 32, 34);
  assert.equal(splitInk(ink, size, '⿰', ['氵', '青']), null);
  assert.equal(splitInk(ink, size, '⿻', ['十', '八']), null);
  fill(5, 75, 5, 75);
  fill(10, 70, 10, 70, 0);
  fill(25, 46, 26, 52);
  const frame = splitInk(ink, size, '⿴', ['囗', '或'])!;
  assert.equal(frame[6 * size + 14], 0);
  assert.equal(frame[32 * size + 33], 1);
  assert.equal(splitInk(new Uint8Array(size * size), size, '⿱', ['木', '林']), null);
});

test('情 keeps both dots and the upright in the 心 target or declines the entire split', () => {
  // Simplified masks of the regular and heavy font cases. A detached
  // left dot alone is large enough to pass a minimum-ink-area check.
  const size = 100;
  const ink = new Uint8Array(size * size);
  const fill = (x: number, y: number, w: number, h: number, value = 255) => {
    for (let row = y; row < y + h; row++) ink.fill(value, row * size + x, row * size + x + w);
  };
  const parts = analyzeCharacter(data, '情', 'zhHant').tree.children;
  const split = () => splitInk(ink, size, '⿰', parts.map(part => part.glyph));
  fill(9, 27, 9, 24); // left dot
  fill(22, 10, 6, 80); // upright
  fill(31, 23, 5, 9); // right dot, with a more tempting gap on its left
  fill(34, 29, 6, 8);
  fill(42, 15, 47, 6);
  fill(42, 27, 47, 6);
  fill(40, 40, 52, 5);
  fill(62, 10, 6, 35);
  fill(44, 50, 6, 40);
  fill(80, 50, 6, 40);
  fill(44, 50, 42, 5);
  const check = () => {
    const map = split();
    assert.ok(map);
    for (let i = 0; i < ink.length; i++) {
      if (ink[i]) assert.equal(parts[map[i]].target, i % size < 40 ? '心' : '青');
    }
  };
  check();
  fill(28, 24, 3, 5); // tick touching the upright is still part of 忄
  check();
  fill(40, 29, 2, 4); // touching 青 leaves only a misleading internal gap
  assert.equal(split(), null);
  fill(28, 24, 3, 5, 0); // the tick alone is now fused to 青
  assert.equal(split(), null);
  fill(31, 23, 11, 14, 0); // missing right dot
  assert.equal(split(), null);
  fill(31, 23, 5, 9);
  fill(9, 27, 9, 24, 0); // missing left dot
  assert.equal(split(), null);
  fill(9, 27, 9, 24);
  fill(22, 10, 6, 80, 0); // missing upright
  assert.equal(split(), null);
});

test('renders accessible controls without legacy radicals, API keys or word lookups', () => {
  const html = (glyph: string, region: Region) => {
    const props = {analysis: analyzeCharacter(data, glyph, region), region, data, onExplore: () => {}};
    return renderToStaticMarkup(React.createElement(React.Fragment, null,
      React.createElement(TreeDiagram, {...props, deep: false, onDeep: () => {}}),
      React.createElement(CharacterGuide, props)));
  };
  assert.match(html('清', 'zh'), /Left · 氵 · water · Meaning clue · Dictionary radical · Explore 水/);
  assert.match(html('清', 'zh'), /从水青聲。/);
  assert.match(html('清', 'zh'), /三点水 · sān diǎn shuǐ/);
  assert.match(html('清', 'ja'), /さんずい · sanzui/);
  assert.match(html('清', 'yue'), /三點水 · saam1 dim2 seoi2/);
  assert.match(html('清', 'zhHant'), /三點水 · sān diǎn shuǐ/);
  assert.doesNotMatch(html('森', 'ja'), /きへん/);
  assert.match(html('𠺝', 'yue'), /gaak3/);
  assert.match(html('読', 'ja'), /Related forms/);
  assert.doesNotMatch(html('語', 'ja'), /WaniKani|OpenRouter/);
  assert.ok(!supportsCharacterTree('vi'));
  const picker = (text: string, lang: string) => renderToStaticMarkup(
    React.createElement(CharacterSection, {text, lang, onLookup: () => {}}));
  assert.equal(picker('漢字', 'vi'), '');
  assert.equal(picker('きれい', 'ja'), '');
  assert.match(picker('日本語', 'ja'), /Explore 語/);
  assert.match(picker('さんずい', 'ja'), /See in 清/);
  assert.match(picker('三點水', 'yue'), /See in 清/);
  assert.match(picker('木字旁', 'zh-CN'), /See in 林/);
  assert.match(picker('竪心旁', 'zh-Hant'), /See in 情/);
  const guide = renderToStaticMarkup(React.createElement(CharacterGuide, {
    analysis: analyzeCharacter(data, '村', 'ja'), data, region: 'ja', onExplore() {}, onLookup() {},
  }));
  assert.match(guide, /Look up 木偏/);
  assert.doesNotMatch(html('村', 'ja'), /Look up 木偏/);
});
