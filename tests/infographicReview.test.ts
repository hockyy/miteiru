import assert from 'node:assert/strict';
import {test} from 'node:test';
import {validateInfographic} from '../main/infographic/model';
import {infographicFromPractice, practiceSheetText} from '../renderer/utils/infographicReview';
import {parsePracticeFeedback, parseWordMap} from '../renderer/utils/translationPractice';

test('Japanese answers keep the exact try, summary, split edits, insertions and removals', () => {
  const attempt = '昨日は本を読むよ。';
  const feedback = parsePracticeFeedback(JSON.stringify({
    correct: false, translation: '昨日本を読みました。', explanation: 'Keep  both spaces.',
    changes: [
      {original: ['昨日', '読む'], replacement: ['昨日', '読み'], explanation: 'Match the time.'},
      {original: 'は', explanation: 'Drop the topic marker.'},
      {replacement: 'ました', explanation: 'Past tense.'},
      {original: 'よ', explanation: 'Leave this out.'},
    ],
    words: [{source: 'book', replacement: '本', gloss: 'book', reading: 'ほん'}],
  }), 'I read a book yesterday.', attempt);
  const original = structuredClone(feedback);
  const sheet = infographicFromPractice(feedback, false);
  assert.equal(practiceSheetText(feedback, false), '昨日本を読みました。');
  assert.deepEqual(sheet, {
    kind: 'sentence', source: feedback.translation, meaning: feedback.sentence,
    review: {attempt, summary: 'Keep  both spaces.', edits: [
      {before: '昨日 … 読む', after: '昨日 … 読み', explanation: 'Match the time.'},
      {before: 'は', explanation: 'Drop the topic marker.'},
      {after: 'ました', explanation: 'Past tense.'},
      {before: 'よ', explanation: 'Leave this out.'},
    ]},
    words: [{text: '本', meaning: 'book', reading: 'ほん'}],
  });
  assert.deepEqual(validateInfographic(sheet), []);
  assert.deepEqual(feedback, original);
});

test('an English answer supplies the corrected meaning, never an English try or correction notes', () => {
  const feedback = parsePracticeFeedback(JSON.stringify({
    correct: false, translation: 'It is raining.', explanation: 'Private review.',
    changes: [{original: 'rain', replacement: 'raining', explanation: 'Use the progressive.'}],
    words: [{source: '雨', replacement: 'raining', gloss: 'rain', reading: 'あめ'}],
  }), '雨が降っている。', 'It rain.');
  assert.equal(practiceSheetText(feedback, true), feedback.sentence);
  const sheet = infographicFromPractice(feedback, true, {meaning: 'unused', reading: 'あめがふっている。'});
  assert.deepEqual(sheet, {
    kind: 'sentence', source: '雨が降っている。', meaning: 'It is raining.', reading: 'あめがふっている。',
    words: [{text: '雨', meaning: 'rain', reading: 'あめ'}],
  });
  assert.deepEqual(validateInfographic(sheet), []);
});

test('maps in either direction prefer the displayed gloss, filling gaps and conflicting spans locally', () => {
  const japanese = '駅で本を買う。';
  const english = 'I buy a book at the station.';
  const facts = {
    characters: [{text: '駅', meaning: 'station'}],
    words: [{text: '駅', meaning: 'station', reading: 'えき', role: 'noun'}, {text: 'で', meaning: 'at', role: 'particle'},
      {text: '本', meaning: 'book', reading: 'ほん'}, {text: '買う', meaning: 'purchase'}],
  };
  const links = [['買う', 'buy', 'buy'], ['本', 'book', 'volume'], ['本', 'a', 'one'],
    ['本', 'book', 'book'], ['駅', 'station', 'train station'], ['駅', 'the', 'train station']];
  for (const toEnglish of [true, false]) {
    const feedback = parseWordMap(JSON.stringify({
      translation: toEnglish ? english : japanese,
      words: links.map(([ja, en, gloss]) => ({source: toEnglish ? ja : en, replacement: toEnglish ? en : ja, gloss})),
    }), toEnglish ? japanese : english);
    const sheet = infographicFromPractice(feedback, toEnglish, facts);
    assert.deepEqual(sheet, {
      kind: 'sentence', source: japanese, meaning: english, characters: facts.characters,
      words: [{text: '駅', meaning: 'train station', reading: 'えき', role: 'noun'}, facts.words[1], facts.words[2], {text: '買う', meaning: 'buy'}],
    });
    assert.deepEqual(validateInfographic(sheet), []);
  }
});

test('a gloss for a later occurrence cannot silently attach to the first one', () => {
  const feedback = parseWordMap(JSON.stringify({
    translation: 'Cats and kittens.',
    words: [{source: {text: '猫', occurrence: 2}, replacement: 'kittens', gloss: 'kittens'}],
  }), '猫と猫。');
  assert.equal(infographicFromPractice(feedback, true).words, undefined);
  const sheet = infographicFromPractice(feedback, true, {words: [{text: '猫', meaning: 'cats'}, {text: '猫', meaning: 'cats'}]});
  assert.deepEqual(sheet.words, [{text: '猫', meaning: 'cats'}, {text: '猫', meaning: 'kittens'}]);
  assert.deepEqual(validateInfographic(sheet), []);
});

test('split, overlapping, invalid and oversized links cannot spoil a valid sheet', () => {
  const long = '字'.repeat(33);
  const feedback = parseWordMap(JSON.stringify({
    translation: 'A long example.',
    words: [
      {source: ['東', '店'], gloss: 'split'}, {source: '京都', gloss: 'overlap'},
      {source: '東京', gloss: 'Tokyo', reading: 'とうきょう'}, {source: 'の', gloss: 'a'.repeat(65)},
      {source: '店', gloss: 'shop', reading: 'み'.repeat(49)}, {source: 'で', gloss: 'https://invalid.example'},
      {source: long, gloss: 'too long'}, {source: '買う', gloss: 'buy', reading: 'kau'},
    ],
  }), '東京都の店で' + long + 'を買う。');
  const fallback = {text: '店', meaning: 'store', reading: 'みせ'};
  const sheet = infographicFromPractice(feedback, true, {words: [fallback]});
  assert.deepEqual(sheet.words, [{text: '東京', meaning: 'Tokyo', reading: 'とうきょう'}, fallback]);
  assert.deepEqual(validateInfographic(sheet), []);
});

test('combined dictionary and map rows stop at twelve in Japanese source order', () => {
  const letters = [...'一二三四五六七八九十百千万'];
  const feedback = parseWordMap(JSON.stringify({
    translation: 'Numbers.', words: letters.slice(1).reverse().map(source => ({source, gloss: 'number'})),
  }), letters.join(''));
  const sheet = infographicFromPractice(feedback, true, {words: [{text: '一', meaning: 'one'}]});
  assert.deepEqual(sheet.words.map(word => word.text), letters.slice(0, 12));
  assert.deepEqual(validateInfographic(sheet), []);
});
