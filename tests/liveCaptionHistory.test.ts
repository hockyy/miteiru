import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createLiveCaptionHistory} from '../main/helpers/liveCaptionHistory';

test('recognition revises active sentences in place and keeps their first timestamps', () => {
  const history = createLiveCaptionHistory();
  history.update('  we   need a cap', 10);
  history.update('We need a cab.', 20);
  history.update('We need a cab. Can you', 30);
  history.update('We need a cab. Can you call one?', 40);
  history.update('We need a cab. Can you call one?', 50);
  assert.deepEqual(history.entries(), [
    {id: 1, text: 'We need a cab.', time: 10},
    {id: 2, text: 'Can you call one?', time: 30},
  ]);
});

test('an unrelated caption or explicit empty update starts a new segment', () => {
  const history = createLiveCaptionHistory();
  for (const part of ['Wait', 'today is sunny', 'I saw a cat.', 'I saw a dog.', '  ', 'I saw a dog.']) {
    history.update(part);
  }
  assert.deepEqual(history.entries().map(line => line.text), [
    'Wait', 'today is sunny', 'I saw a cat.', 'I saw a dog.', 'I saw a dog.',
  ]);
});

test('recognition can add commas and change punctuation after the line appeared', () => {
  const history = createLiveCaptionHistory();
  history.update('Hello there', 1);
  history.update('Hello, there!', 2);
  history.update('Hello, there?', 3);
  assert.deepEqual(history.entries(), [{id: 1, time: 1, text: 'Hello, there?'}]);
});

test('a twelve word window rolls across multiple sentence boundaries without duplicates', () => {
  const history = createLiveCaptionHistory();
  const text = 'I see it. Is it a cat or a dog? It is a dog. Can we go and say hi?';
  const words = text.split(' ');
  for (let i = 1; i <= words.length; i++) {
    history.update(words.slice(Math.max(i - 12, 0), i).join(' '), i);
  }
  assert.deepEqual(history.entries(), [
    {id: 1, text: 'I see it.', time: 1},
    {id: 2, text: 'Is it a cat or a dog?', time: 4},
    {id: 3, text: 'It is a dog.', time: 11},
    {id: 4, text: 'Can we go and say hi?', time: 15},
  ]);
});

test('overflow leaves ten characters, sometimes cutting through a word or a CJK sentence', () => {
  for (const text of [
    'Please remember to bring your umbrella because the weather forecast predicts rain in the evening.',
    '今日我哋約好咗放工之後一齊去銅鑼灣食飯，點知落大雨，大家都冇帶遮，只好喺地鐵站等多陣先再出發，順便打個電話去餐廳問吓可唔可以遲少少先到。',
    'I like that. I like this. I like that. I like this. I like that. I like this. I like that. I like this.',
  ]) {
    const history = createLiveCaptionHistory();
    let start = 0;
    for (let i = 1; i <= text.length; i++) {
      if (i - start > 70) start = i - 10;
      history.update(text.slice(start, i).trim().split(' ').slice(-12).join(' '), i);
    }
    assert.equal(history.entries()[0].time, 1);
    assert.equal(history.entries().map(line => line.text).join(' '), text);
  }
});

test('CJK revisions and mixed punctuation split into sentences, including the unfinished line', () => {
  const history = createLiveCaptionHistory();
  history.update('今日係星', 0);
  history.update('今日係星期五。食咗飯未？Yes! It cost 4.50', 5);
  history.update('食咗飯未？Yes! It cost 4.50.', 6);
  assert.deepEqual(history.entries(), [
    {id: 1, text: '今日係星期五。', time: 0},
    {id: 2, text: '食咗飯未？', time: 5},
    {id: 3, text: 'Yes!', time: 5},
    {id: 4, text: 'It cost 4.50.', time: 5},
  ]);
});

test('clear suppresses old words across revisions and rolling windows until the next segment', () => {
  const history = createLiveCaptionHistory();
  history.update('Here we go. Pick up the cap', 1);
  history.clear();
  history.update('Here we go. Pick up the cap', 2);
  history.update('Here we go. Pick up the cab.', 3);
  assert.deepEqual(history.entries(), []);
  history.update('Pick up the cab. Let us', 4);
  history.update('the cab. Let us leave!', 5);
  assert.deepEqual(history.entries(), [{id: 3, text: 'Let us leave!', time: 4}]);
  history.clear();
  history.update('', 6);
  history.update('Let us leave!', 7);
  assert.deepEqual(history.entries(), [{id: 4, text: 'Let us leave!', time: 7}]);
});

test('a local utterance keeps its timestamp through corrections and respects Clear', () => {
  const history = createLiveCaptionHistory();
  history.updateUtterance('さき', false, 1);
  history.updateUtterance('先ほど', false, 2);
  assert.deepEqual(history.entries(), [{id: 1, time: 1, text: '先ほど'}]);
  history.clear();
  history.updateUtterance('先ほどの話', false, 3);
  history.updateUtterance('先ほどの話。', true, 4);
  assert.deepEqual(history.entries(), []);
  history.updateUtterance('本当に？', true, 5);
  assert.deepEqual(history.entries(), [{id: 2, time: 5, text: '本当に？'}]);
  for (let i = 0; i < 120; i++) history.updateUtterance('はい', true, i);
  assert.equal(history.entries().length, 100);
});

test('only the latest 100 bounded lines survive and entries are snapshots', () => {
  const history = createLiveCaptionHistory();
  for (let i = 0; i < 105; i++) history.update('Sentence ' + i + '.', i);
  const lines = history.entries();
  assert.equal(lines.length, 100);
  assert.equal(lines[0].time, 5);
  lines[0].text = 'modified';
  assert.equal(history.entries()[0].text, 'Sentence 5.');
  history.update('風'.repeat(2000), 106);
  assert.equal(history.entries().at(-1)!.text.length, 512);
  history.update('🐧'.repeat(300) + '!', 107);
  assert.equal(history.entries().at(-1)!.text, '🐧'.repeat(255) + '!');
});

test('a corrected complete sentence stays cleared while the following sentence is added', () => {
  const history = createLiveCaptionHistory();
  history.update('Please close the door.', 1);
  history.clear();
  history.update('Please close the drawer. Thanks!', 2);
  assert.deepEqual(history.entries(), [{id: 2, time: 2, text: 'Thanks!'}]);
  history.clear();
  history.update('Thanks! 今晚', 3);
  history.update('Thanks! 今晚一齊食飯？', 4);
  assert.deepEqual(history.entries(), [{id: 3, time: 3, text: '今晚一齊食飯？'}]);
});
