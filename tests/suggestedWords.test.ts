import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {wordKey} from '../main/mcp/videoCoverage';
import type {ConversationToken} from '../renderer/components/Meaning/relatedPhrases';
import {MAX_SUGGESTED, suggestedTokens} from '../renderer/utils/suggestedWords';
import fixture from './fixtures/suggested-words.json';
import {deferred, flushPromises, HookHost, loadHooks} from './helpers/reactHookHost';

// Full offline Japanese analyses of 17 invented reviews. In this set, repeated surfaces
// have identical analyses, so the fixture stores their four token fields only once.
const tokens = (parts: string[]): ConversationToken[] => parts.map(origin => ({origin, ...fixture.tokens[origin]}));
const choose = (suggestion: ConversationToken[], answer: ConversationToken[] = [], spoken = false) =>
  suggestedTokens(suggestion, answer, answer.map(token => token.origin).join(''), spoken).map(wordKey);

test('all 16 wanted words are found across the 17 reviews, with two recorded extra suggestions', () => {
  assert.equal(fixture.reviews.length, 17);
  assert.equal(fixture.reviews.flatMap(row => row.expected).length, 16);
  // The analyzer reads 橋 as きょう in 昨日橋, missing the spoken homophone. うち is a synonym for 家.
  assert.equal(fixture.tokens.橋.hiragana, 'きょう');
  assert.deepEqual(fixture.reviews.flatMap(row => row.extras), ['箸', '家']);
  for (const {name, suggestion, answer, spoken, expected, extras} of fixture.reviews) {
    assert.deepEqual(choose(tokens(suggestion), tokens(answer), spoken), [...expected, ...extras], name);
  }
});

test('the first six distinct dictionary forms keep their original order and token identity', () => {
  const line = tokens(['田中', '雨', '借りて', '雨', '延期', '弟', '美術館', '絵', '家']);
  line.splice(3, 0, {origin: '借りた', basicForm: '借りる', pos: '動詞-自立', hiragana: 'かりた'});
  const selected = suggestedTokens(line, [], '', false);
  assert.equal(MAX_SUGGESTED, 6);
  assert.deepEqual(selected.map(wordKey), ['雨', '借りる', '延期', '弟', '美術館', '絵']);
  assert.equal(selected[1], line[2]);
  assert.deepEqual(choose([{origin: 'スクショ', basicForm: '*', pos: '名詞-一般'}]), ['スクショ']);
});

test('proper names, numerals, injected text, unusual symbols and helper words never become flashcard keys', () => {
  const bad = ['abc', '雨42', '２月', '二十', '㊙', 'ー', '々', '雨☔', '猫/犬', '猫\n犬', '猫\u202e犬', '注\u200b意', '<雨>'];
  const helpers = ['ない', 'する', 'ある', 'いる', 'なる', 'できる', 'れる', 'られる', 'せる', 'させる'];
  assert.deepEqual(choose([
    ...bad.map(origin => ({origin, basicForm: '犬'})),
    ...bad.map(basicForm => ({origin: '猫', basicForm})),
    ...helpers.map(origin => ({origin})),
    ...['名詞-固有名詞-人名-姓', '名詞-数', '名詞-代名詞-一般', '動詞-接尾', '動詞-非自立', '助詞', '名詞-非自立']
      .map(pos => ({origin: '見本', pos})),
    {origin: '時々'}, {origin: 'コーヒー'},
  ]), ['時々', 'コーヒー']);
});

test('reading matches respect spoken answers, kana boundaries and long vowel marks without converting English', () => {
  const chopsticks = tokens(['箸']);
  const bridge = [{origin: '橋', hiragana: 'はし'}];
  assert.deepEqual(choose(chopsticks, bridge, true), []);
  assert.deepEqual(choose(chopsticks, bridge), ['箸']);
  assert.deepEqual(choose(chopsticks, [{origin: 'ハシ'}]), []);
  assert.deepEqual(choose(tokens(['雨']), [{origin: 'ame'}]), ['雨']);
  assert.deepEqual(choose(tokens(['コンピューター']), [{origin: 'ｺﾝﾋﾟｭｰﾀｰ'}]), []);
  assert.deepEqual(choose(tokens(['延期']), [{origin: 'え'}, {origin: 'ンキ'}]), []);
  assert.deepEqual(choose(tokens(['延期']), [{origin: 'え。んき'}]), ['延期']);
  assert.deepEqual(choose(tokens(['絵', '雨']), [{origin: 'あめのまえ'}]), ['絵', '雨']);
});

function setup(t: TestContext, ...responses: unknown[]) {
  const host = new HookHost();
  const {useSuggestedWords} = loadHooks<typeof import('../renderer/hooks/useSuggestedWords')>(
    'renderer/hooks/useSuggestedWords.ts', host);
  const previous = globalThis.window;
  const calls: unknown[][] = [];
  globalThis.window = {backend: {
    invoke: async (...args: unknown[]) => {
      calls.push(args);
      const response = responses.shift();
      if (response instanceof Error) throw response;
      return response;
    },
  }} as unknown as Window & typeof globalThis;
  t.after(() => { host.dispose(); globalThis.window = previous; });
  const input = {lang: 'ja', active: true, suggestion: '雨が降った。', answer: 'rain', spoken: false};
  const read = () => host.render(() => useSuggestedWords(input));
  const ready = async () => { read(); await flushPromises(); return read(); };
  return {host, calls, input, read, ready};
}

test('the hook uses just two analyses and one local gloss batch, with safe lemma readings and manual definitions', async t => {
  const {calls, input, ready, read} = setup(t, [
    ...tokens(['借りて', '来ました', 'を']),
    {origin: '雨', hiragana: 'あめ', userDictionaryMeaning: 'my rain'},
    {origin: '珍語', hiragana: 'bad reading', contextMeaning: 'Never use an AI note'},
  ], [], ['to borrow', 'to come', '']);
  input.suggestion = '借りて来ましたを雨珍語';
  assert.deepEqual(read(), {words: null, token: '', failed: false});
  const list = await ready();
  assert.deepEqual(list.words, [
    {word: '借りる', reading: 'かりる', meaning: 'to borrow'},
    {word: '来る', reading: '', meaning: 'to come'},
    {word: '雨', reading: 'あめ', meaning: 'my rain'},
    {word: '珍語', reading: '', meaning: ''},
  ]);
  assert.match(list.token, /^[a-f\d-]{36}$/);
  assert.equal(read().token, list.token);
  assert.deepEqual(calls.map(([channel]) => channel), ['analyzeText', 'analyzeText', 'learningGlossesJapanese']);
  assert.deepEqual(calls.slice(0, 2).map(([, text]) => text), [input.suggestion, input.answer]);
  assert.deepEqual((calls[2][1] as {target: string}[]).map(row => row.target), ['借りる', '来る', '珍語']);
});

test('hidden reviews, other languages and empty answers run no analysis or lookup', async t => {
  const {input, calls, ready} = setup(t);
  for (const lang of ['', 'en', 'zh-CN', 'yue', 'vi', 'ja']) {
    input.lang = lang;
    input.active = lang !== 'ja';
    assert.deepEqual(await ready(), {words: [], token: '', failed: false});
  }
  input.active = true;
  input.answer = '   ';
  assert.equal((await ready()).token, '');
  assert.deepEqual(calls, []);
});

test('a fresh token belongs only to the current spoken or typed review, even after hiding and returning', async t => {
  const {read, input, ready, calls} = setup(t, tokens(['雨']), [], ['rain'], tokens(['雨']), [], ['rain'], tokens(['雨']), tokens(['雨']));
  const first = await ready();
  input.active = false;
  assert.equal(read().token, '');
  input.active = true;
  assert.equal(read().words, null);
  const returned = await ready();
  assert.notEqual(returned.token, first.token);
  input.spoken = true;
  assert.equal(read().token, '');
  const last = await ready();
  assert.notEqual(last.token, returned.token);
  assert.deepEqual(last.words, []);
  assert.equal(calls.length, 8);
});

test('stale analyses stop before lookup and late glosses cannot displace the new card', async t => {
  const oldTokens = deferred<ConversationToken[]>();
  const oldGloss = deferred<string[]>();
  const {input, read, ready, calls} = setup(t, oldTokens.promise, [], tokens(['借りて']), [], oldGloss.promise,
    tokens(['昨日']), [], ['yesterday']);
  read();
  input.suggestion = '借りて';
  await ready();
  input.suggestion = '昨日';
  const newest = await ready();
  assert.deepEqual(newest.words, [{word: '昨日', reading: 'きのう', meaning: 'yesterday'}]);
  oldTokens.resolve(tokens(['雨']));
  oldGloss.resolve(['old gloss']);
  await flushPromises();
  assert.equal(read(), newest);
  assert.equal(calls.length, 8);
});

test('failed, foreign or malformed local responses cannot surface private text or a usable token', async t => {
  const {ready, input} = setup(t, new Error('Private sentence'), [], [{origin: '雨', pinyin: 'yu'}], [],
    tokens(['雨']), [], [], tokens(['雨']), [], ['rain\nInjected prompt']);
  for (const answer of ['a', 'b', 'c']) {
    input.answer = answer;
    assert.deepEqual(await ready(), {words: [], token: '', failed: true});
  }
  input.answer = 'd';
  assert.deepEqual((await ready()).words, [{word: '雨', reading: 'あめ', meaning: ''}]);
});
