import assert from 'node:assert/strict';
import {test} from 'node:test';
import {processKuromojinToSeparations} from '../main/handler/languages/japaneseAnalysis';
import {parseHuf} from '../main/subtitling/huf';
import {readLine} from '../main/subtitling/reference';
import type {Answer} from '../main/subtitling/types';
import {buildRubyCopyHtml} from '../renderer/components/Subtitle/subtitleLanguageSupport';
import {withSubtitlingReadings} from '../renderer/utils/subtitlingReadings';

const token = (surface_form: string, reading: string, pronunciation = reading) =>
  processKuromojinToSeparations([{
    word_id: 0, word_type: 'KNOWN', word_position: 1, surface_form, basic_form: surface_form,
    pos: '名詞', pos_detail_1: '*', pos_detail_2: '*', pos_detail_3: '*',
    conjugated_type: '*', conjugated_form: '*', reading, pronunciation,
  }])[0];
const answer = (text: string, ...pairs: [string, string][]): Answer => ({
  text, words: pairs.map(([text, reading]) => ({text, reading, startMs: 0, endMs: 100, caught: true})),
});

test('the revealed furigana, romaji and copied ruby agree with the reading used for the check', async () => {
  const raw = {...token('良し悪し', 'ヨシワルシ'), romaji: 'yoshiwarushi', userDictionaryMeaning: 'pros and cons'};
  const [line] = parseHuf(JSON.stringify({
    format: 'holokara-unified-format', sentences: [{startMs: 0, endMs: 900,
      words: [{content: '良し悪し', rubyMap: {hiragana: 'よしあし'}}]}],
  })).lines;
  const [word] = await readLine(line, async () => [raw]);
  const [result] = withSubtitlingReadings([raw], answer(line.text, [word.text, word.beats.map(beat => beat.kana).join('')]));
  assert.equal(result.hiragana, 'よしあし');
  assert.equal(result.romaji, 'yoshiashi');
  assert.equal(result.separation.map(part => part.main).join(''), line.text);
  assert.equal(result.separation.map(part => part.hiragana).join(''), 'よしあし');
  assert.equal(result.separation.map(part => part.romaji).join(''), 'yoshiashi');
  assert.doesNotMatch(buildRubyCopyHtml([result], false), /わる/);
  assert.deepEqual([result.origin, result.basicForm, result.pos, result.userDictionaryMeaning],
    [raw.origin, raw.basicForm, raw.pos, raw.userDictionaryMeaning]);
  assert.equal(raw.hiragana, 'よしわるし');
  assert.equal(raw.separation.map(part => part.romaji).join(''), 'yoshiwarushi');
});

test('repeated kanji use their own readings, skipping spaces, asides and laughter', () => {
  const usual = token('人気', 'ニンキ');
  const punctuation = token('、', '');
  const words = [token('（', ''), usual, token('）', ''), usual, punctuation, usual, token('ｗｗ', '')];
  const fixed = withSubtitlingReadings(words, answer('（人気）人気、 \n人気ｗｗ', ['人気', 'ひとけ'], ['人気', 'にんき']));
  assert.deepEqual(fixed.map(item => item.hiragana), ['', 'にんき', '', 'ひとけ', '', 'にんき', '']);
  assert.equal(fixed[4], punctuation);
  assert.equal(fixed[5], usual);
});

test('a name can span several dictionary buttons, and a button can contain two reviewed words', () => {
  const name = token('水宮', 'ミズミヤ');
  const particle = token('は', 'ハ', 'ワ');
  const words = [name, token('枢', 'スウジク'), particle, token('良し悪し', 'ヨシワルシ')];
  const fixed = withSubtitlingReadings(words, answer('水宮枢は良し悪し', ['水宮枢', 'みずみやすう'], ['は', 'は'], ['良し', 'よし'], ['悪し', 'あし']));
  assert.deepEqual(fixed.map(item => item.hiragana), ['みずみや', 'すう', 'は', 'よしあし']);
  assert.equal(fixed[0], name);
  assert.equal(fixed[2], particle);
  assert.equal(fixed[2].separation[0].romaji, 'wa');
  assert.deepEqual(fixed.map(item => item.basicForm), words.map(item => item.basicForm));
});

test('kana anchor the split when the analysis cuts a compound differently', () => {
  const words = [token('良し', 'リョウシ'), token('悪し', 'ワルシ')];
  const fixed = withSubtitlingReadings(words, answer('良し悪し', ['良し悪し', 'よしあし']));
  assert.deepEqual(fixed.map(item => item.hiragana), ['よし', 'あし']);
});

test('a split counter keeps the small stop in its romaji', () => {
  const counted = {...token('回', 'カイ'), counterReading: {number: 'イッ', counter: 'カイ', base: 'カイ'}};
  const words = [token('一', 'イチ'), counted];
  const fixed = withSubtitlingReadings(words, answer('一回', ['一回', 'いっかい']));
  assert.deepEqual(fixed.map(item => item.hiragana), ['いっ', 'かい']);
  assert.equal(fixed.flatMap(item => item.separation.map(part => part.romaji)).join(''), 'ikkai');
  assert.equal(fixed[1], counted);
  assert.equal(words[0].separation[0].romaji, 'ichi');
});

test('covered, stale, missing and ambiguous readings never replace dictionary tokens', () => {
  const words = [token('人気', 'ニンキ')];
  assert.equal(withSubtitlingReadings(words), words);
  assert.equal(withSubtitlingReadings(words, answer('人気人気', ['人気', 'にんき'], ['人気', 'ひとけ'])), words);
  assert.equal(withSubtitlingReadings(words, answer('人気', ['人', 'ひと'])), words);
  assert.equal(withSubtitlingReadings(words, answer('人気', ['人気', '']))[0], words[0]);
  const split = [token('人', 'ジン'), token('気', 'キ')];
  assert.deepEqual(withSubtitlingReadings(split, answer('人気', ['人気', 'ひとけ'])), split);
});
