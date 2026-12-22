import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {AnalysisPhrase} from '../renderer/types/sentenceAnalysis';
import {mapAnalysisPhrases} from '../renderer/utils/analysisMap';

function phrase(text: string, gloss: string, match?: string): AnalysisPhrase {
  return {text, gloss, match, role: 'phrase'};
}

test('source spans preserve whitespace, punctuation, repeated text and unannotated gaps', () => {
  const source = '🐧「猫、 猫」も\t来た。';
  const first = phrase(' 猫 ', 'cat');
  const second = phrase('猫', 'another cat');
  const verb = phrase('来た', 'came');
  const mapped = mapAnalysisPhrases(source, '', [
    phrase('  ', ''), first, phrase('いぬ', 'dog'), second, verb, phrase('も', 'too'),
  ]);
  assert.deepEqual(mapped, [
    {phrase: first, start: 3, end: 4},
    {phrase: second, start: 6, end: 7},
    {phrase: verb, start: 10, end: 12},
  ]);
  assert.deepEqual(mapped.map(({start, end}) => source.slice(start, end)), ['猫', '猫', '来た']);
});

test('English quotes can reorder and a gloss can match the capitalized first word', () => {
  const translation = 'Penguins might die because of global warming.';
  const phrases = [
    phrase('地球温暖化', 'warming of the Earth', 'global warming'),
    phrase('で', 'cause', 'because of'),
    phrase('ペンギン', 'penguins'),
    phrase('が', 'subject marker'),
    phrase('死ぬかもしれない', 'potentially die', 'might die'),
  ];
  const mapped = mapAnalysisPhrases('地球温暖化でペンギンが死ぬかもしれない。', translation, phrases);
  assert.deepEqual(mapped.map(({english}) => english && translation.slice(english.start, english.end)),
    ['global warming', 'because of', 'Penguins', undefined, 'might die']);
});

test('verbatim chunks keep punctuation and leave whitespace between buttons', () => {
  const source = 'Hôm nay,  tôi đi học.';
  const phrases = [phrase('Hôm nay,  ', 'today'), phrase('tôi ', 'I'), phrase('đi học.', 'go to school')];
  const rows = mapAnalysisPhrases(source, 'I go to school today.', phrases);
  assert.deepEqual(rows.map(({start, end}) => source.slice(start, end)), ['Hôm nay,', 'tôi', 'đi học.']);
  assert.equal(source.slice(rows[0].end, rows[1].start), '  ');
});

test('only exact whole words match, including accented text, contractions and literal punctuation', () => {
  const source = 'Bạn ăn gì? Tôi ăn C++.';
  const translation = 'I’m trying C++ in the cafeteria.';
  const mapped = mapAnalysisPhrases(source, translation, [
    phrase('ạn', 'you'), phrase('ăn', 'in'), phrase('gì', 'he'),
    phrase('Tôi', 'I'), phrase('ăn', 'cafe'), phrase('C++', 'language', 'C++'),
  ]);
  assert.deepEqual(mapped.map(({start, end}) => source.slice(start, end)), ['ăn', 'gì', 'Tôi', 'ăn', 'C++']);
  assert.deepEqual(mapped.map(({english}) => english && translation.slice(english.start, english.end)),
    ['in', undefined, undefined, undefined, 'C++']);
});

test('ambiguous English repetitions and competing quotes leave the source intact and unlinked', () => {
  const mapped = mapAnalysisPhrases('真係好好食呀', 'It is very very very good!', [
    phrase('真係', 'really', 'very very'), phrase('好', 'very'), phrase('好', 'good', 'good'),
    phrase('食', 'delicious', 'very good'), phrase('呀', 'particle'),
  ]);
  assert.equal(mapped.length, 5);
  assert.ok(mapped.every(row => !row.english));
});

test('verbatim matches outrank earlier glosses, and a missing quote can fall back to a clean gloss', () => {
  const translation = 'I went to school.';
  const mapped = mapAnalysisPhrases('我返學', translation, [
    phrase('我', 'went'), phrase('返', 'go to', 'went to'), phrase('學', 'school', 'college'),
  ]);
  assert.deepEqual(mapped.map(({english}) => english && translation.slice(english.start, english.end)),
    [undefined, 'went to', 'school']);
});

test('missing excerpts never consume a later source anchor or invent English offsets', () => {
  const mapped = mapAnalysisPhrases('雨です。', 'It’s raining.', [
    phrase('晴れ', 'sunny'), phrase('雨', 'rain'), phrase('雨です', 'rainy'), phrase('です', 'copula'),
  ]);
  assert.deepEqual(mapped.map(row => row.phrase.text), ['雨', 'です']);
  assert.ok(mapped.every(row => !row.english));
  assert.deepEqual(mapAnalysisPhrases('', 'It’s raining.', [phrase('雨', 'rain')]), []);
});
