import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { lookupEnglish } from '../renderer/utils/englishLookup';
import { buildEnglishLookup, makeEnglishIndex } from '../scripts/data/buildEnglishLookup.mjs';

function entry(word: string, reading: string, gloss: string, misc: string[] = [], common = true) {
  return {
    id: word,
    kanji: word === reading ? [] : [{ text: word, common, tags: [] }],
    kana: [{ text: reading, common, tags: [], appliesToKanji: ['*'] }],
    sense: [{
      appliesToKana: ['*'], appliesToKanji: ['*'], misc, field: [], dialect: [], partOfSpeech: ['n'],
      gloss: [{ lang: 'eng', text: gloss, type: null }],
    }],
  };
}

const dict = {
  dictDate: 'test',
  words: [
    entry('ペンギン', 'ペンギン', 'penguin'), entry('死ぬ', 'しぬ', 'to die'),
    entry('地球温暖化', 'ちきゅうおんだんか', 'global warming'), entry('世界的', 'せかいてき', 'global'),
    entry('問題', 'もんだい', 'issue'), entry('大事', 'だいじ', 'important'),
    entry('走る', 'はしる', 'to run'), entry('泳ぐ', 'およぐ', 'to swim'),
    entry('書く', 'かく', 'to write'), entry('行く', 'いく', 'to go'),
    entry('猫', 'ねこ', 'cat (esp. the domestic cat, Felis catus)'), entry('キャッツ', 'キャッツ', 'Cats'),
    entry('勉強', 'べんきょう', 'study'), entry('子供', 'こども', 'child'),
    entry('男', 'おとこ', 'man'), entry('乗り込む', 'のりこむ', 'to man'),
  ],
};

test('exact JMdict glosses respect spelling and reading restrictions, usage, frequency and credits', () => {
  const restricted = entry('表', 'おもて', 'surface');
  restricted.kanji.push({ text: '面', common: true, tags: [] });
  restricted.kana[0].appliesToKanji = ['表'];
  restricted.kana.push({ text: 'めん', common: true, tags: [], appliesToKanji: ['面'] });
  restricted.sense[0].appliesToKanji = ['面'];
  const result = makeEnglishIndex({ ...dict, words: [
    restricted, entry('企鵝', 'きが', 'penguin', ['rare']), entry('古', 'いにしえ', 'ancient', ['arch']),
    entry('此処', 'ここ', 'here', ['uk']), entry('人鳥', 'じんちょう', 'penguin', [], false),
    entry('時計', 'とけい', 'watch'), entry('腕時計', 'うでどけい', 'watch'),
    ...dict.words,
  ] }, { frequency: [[340, ['腕時計', '人鳥']]] });
  assert.deepEqual(result.entries.surface, [['面', 'めん']]);
  assert.deepEqual(result.entries.here, [['ここ']]);
  assert.deepEqual(result.entries.penguin, [['ペンギン']]);
  assert.deepEqual(result.entries.watch[0], ['腕時計', 'うでどけい']);
  assert.deepEqual(result.entries.cat, [['猫', 'ねこ']]);
  assert.equal(result.entries.domestic, undefined);
  assert.equal(result.entries.ancient, undefined);
  assert.equal(result.entries.warming, undefined);
  assert.match(result.meta.source, /EDRDG/);
  assert.equal(result.meta.license, 'CC BY-SA 4.0');
});

test('builds skip absent dictionaries, accept a staged release index and prefer the raw local source', t => {
  const folder = mkdtempSync(join(tmpdir(), 'miteiru-english-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const source = join(folder, 'language-assets/japanese/dict/jmdict.json');
  const target = join(folder, 'english-ja.json');
  const packs = join(folder, 'packs');
  buildEnglishLookup(folder, folder, packs);
  assert.equal(existsSync(target), false);
  mkdirSync(packs);
  writeFileSync(join(packs, 'english-ja.json'), '{"entries":{"old":[]}}');
  buildEnglishLookup(folder, folder, packs);
  assert.ok(JSON.parse(readFileSync(target, 'utf8')).entries.old);
  mkdirSync(dirname(source), { recursive: true });
  writeFileSync(source, JSON.stringify(dict));
  buildEnglishLookup(folder, folder, packs);
  assert.deepEqual(JSON.parse(readFileSync(target, 'utf8')).entries.penguin, [['ペンギン']]);
});

test('offline sentence lookup preserves repeats, contractions and unmatched words, and retries an unavailable index', async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  let calls = 0;
  globalThis.fetch = (async url => {
    assert.equal(url, '/english-ja.json');
    if (++calls === 1) return new Response(null, {status: 404});
    return Response.json(makeEnglishIndex(dict));
  }) as typeof fetch;
  assert.deepEqual(await lookupEnglish('...'), []);
  const missing = await lookupEnglish('The penguin.');
  assert.match(missing[0].note!, /articles/);
  assert.match(missing[1].note!, /no English/);

  const sentence = 'The global warming is a really an important issue because penguins can die';
  const [rows, other] = await Promise.all([
    lookupEnglish(sentence),
    lookupEnglish('I’m running. Cats, cats! You can’t swim. Children went swimming, studied, wrote. Unlistedword.'),
  ]);
  assert.equal(calls, 2);
  assert.deepEqual(rows.map(row => row.english), sentence.split(' '));
  assert.match(rows[1].note!, /地球温暖化（ちきゅうおんだんか）/);
  assert.equal(rows[2].matches[0].word, '温暖化');
  for (const i of [0, 4, 6]) assert.match(rows[i].note!, /articles/);
  assert.equal(rows[9].matches[0].word, 'から');
  assert.equal(rows[10].matches[0].word, 'ペンギン');
  assert.match(rows[11].note!, /possibility/);
  assert.deepEqual(rows[12].matches, [{word: '死ぬ', reading: 'しぬ'}]);
  assert.deepEqual(other.map(row => row.matches[0]?.word),
    ['私', '走る', '猫', '猫', 'あなた', 'できない', '泳ぐ', '子供', '行く', '泳ぐ', '勉強', '書く', undefined]);
  assert.match(other[0].note!, /I am/);
  assert.equal(other.at(-1)?.english, 'Unlistedword');
  assert.match(other.at(-1)!.note!, /No entry/);
  const separated = await lookupEnglish('Global. Warming.');
  assert.equal(separated[0].note, undefined);
  assert.deepEqual((await lookupEnglish('The men')).at(-1)!.matches, [{word: '男', reading: 'おとこ'}]);
});
