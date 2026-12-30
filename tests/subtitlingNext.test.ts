import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {LineSummary, Track} from '../main/subtitling/types';
import {lineDone, optionalTranslation, practiceProgress, unfinishedTrack} from '../renderer/utils/subtitling';

function line(number: number, ...finished: Track[]): LineSummary {
  const draft = (track: Track) => {
    const done = finished.includes(track);
    return {done, text: done ? track : '', subtitle: done ? track : ''};
  };
  return {id: String(number), number, startMs: number * 1000, endMs: number * 1000 + 900,
    ending: finished.includes('ja') ? 'caught' : null, drafts: {ja: draft('ja'), en: draft('en'), id: draft('id')}};
}

test('one language finishes all 18 lines and the other tab can continue from any line', () => {
  const lines = Array.from({length: 18}, (_, i) => line(i + 1, 'ja', 'en'));
  assert.deepEqual(practiceProgress(lines, 17, 'en', 'id'), {remaining: 0});
  assert.deepEqual(practiceProgress(lines, 17, 'ja', 'id'), {remaining: 0});
  assert.deepEqual(practiceProgress(lines, 17, 'id', 'en'),
    {remaining: 18, extra: 'id', following: lines[0], nextTrack: 'id'});
  lines[0] = line(1, 'ja', 'en', 'id');
  assert.deepEqual(practiceProgress(lines, 0, 'id', 'en'),
    {remaining: 17, extra: 'id', following: lines[1], nextTrack: 'id'});
  assert.ok(lines.every(item => lineDone(item) && !unfinishedTrack(item, 'id')));
  lines[1].drafts.id.text = 'masih menulis';
  assert.deepEqual(practiceProgress(lines, 1, 'id', 'en'),
    {remaining: 17, extra: 'id', following: lines[2], nextTrack: 'id'});
  assert.deepEqual(practiceProgress(lines, 17, 'id', 'en'),
    {remaining: 17, extra: 'id', following: lines[1], nextTrack: 'id'});
});

test('mixed translations skip completed rows, wrap once and stop on the last gap', () => {
  const lines = [line(1, 'ja', 'id'), line(2, 'ja', 'en', 'id'), line(3, 'ja', 'en'), line(4, 'ja', 'id')];
  assert.deepEqual(practiceProgress(lines, 0, 'en', 'id'),
    {remaining: 2, extra: 'en', following: lines[3], nextTrack: 'en'});
  assert.deepEqual(practiceProgress(lines, 3, 'en', 'id'),
    {remaining: 2, extra: 'en', following: lines[0], nextTrack: 'en'});
  assert.deepEqual(practiceProgress(lines, 2, 'id', 'en'), {remaining: 1, extra: 'id'});
  lines[2] = line(3, 'ja', 'en', 'id');
  assert.deepEqual(practiceProgress(lines, 2, 'id', 'en'), {remaining: 0});
  assert.deepEqual(practiceProgress([], -1, 'id', 'en'), {remaining: 0});
});

test('a draft, a retry or unfinished Japanese takes priority over the optional pass', () => {
  const lines = [line(1, 'ja', 'en'), line(2, 'ja', 'en'), line(3, 'ja', 'id'), line(4, 'ja', 'en')];
  lines[2].drafts.en.text = 'partly written';
  lines[3].drafts.ja.retry = true;
  assert.deepEqual(practiceProgress(lines, 0, 'id', 'en'), {remaining: 2, following: lines[2], nextTrack: 'en'});
  assert.deepEqual(practiceProgress(lines, 2, 'id', 'en'), {remaining: 2, following: lines[3], nextTrack: 'ja'});
  lines[2] = line(3, 'ja', 'en', 'id');
  lines[3] = line(4, 'ja', 'en');
  lines[3].drafts.en.retry = true;
  assert.deepEqual(practiceProgress(lines, 0, 'id', 'id'), {remaining: 1, following: lines[3], nextTrack: 'en'});
  assert.deepEqual(practiceProgress(lines, 3, 'id', 'id'), {remaining: 1});
});

test('an optional pass resumes drafts and retries before blank lines, even after wrapping', () => {
  const lines = [line(1, 'ja', 'id', 'en'), line(2, 'ja', 'id'), line(3, 'ja', 'id'), line(4, 'ja', 'id')];
  lines[0].drafts.en.retry = true;
  lines[2].drafts.en.text = 'unfinished';
  assert.deepEqual(practiceProgress(lines, 0, 'en', 'id'),
    {remaining: 4, extra: 'en', following: lines[2], nextTrack: 'en'});
  assert.deepEqual(practiceProgress(lines, 2, 'en', 'id'),
    {remaining: 4, extra: 'en', following: lines[0], nextTrack: 'en'});
  lines[0].drafts.id.retry = true;
  assert.deepEqual(practiceProgress(lines, 2, 'en', 'id'), {remaining: 2, following: lines[0], nextTrack: 'en'});
  assert.deepEqual(practiceProgress([lines[2]], 0, 'en', 'id'), {remaining: 1, extra: 'en'});
  const only = line(1, 'ja', 'en');
  only.drafts.en.retry = true;
  assert.deepEqual(practiceProgress([only], 0, 'en', 'en'), {remaining: 1});
});

test('normal navigation remembers a translation language and never selects the current line', () => {
  const lines = [line(1, 'ja', 'id'), line(2, 'ja'), line(3)];
  assert.deepEqual(practiceProgress(lines, 0, 'ja', 'en'), {remaining: 2, following: lines[1], nextTrack: 'id'});
  assert.deepEqual(practiceProgress(lines, 0, 'en', 'id'), {remaining: 2, following: lines[1], nextTrack: 'en'});
  assert.deepEqual(practiceProgress(lines, 1, 'id', 'id'), {remaining: 2, following: lines[2], nextTrack: 'ja'});
  assert.deepEqual(practiceProgress([lines[1]], 0, 'en', 'id'), {remaining: 1});
});

test('finish one language, start the other at the first gap and stop after both are complete', () => {
  for (const [first, second] of [['en', 'id'], ['id', 'en']] as const) {
    const lines = [line(1, 'ja', 'en', 'id'), line(2, 'ja', first), line(3, 'ja')];
    const offer = (index: number, track: Track) => optionalTranslation(lines, track, practiceProgress(lines, index, track, first));
    assert.equal(offer(2, first), undefined);
    lines[2] = line(3, 'ja', first);
    assert.equal(offer(2, 'ja'), undefined);
    assert.deepEqual(offer(2, first), {track: second, remaining: 2, next: 2});
    lines[1].drafts[second].text = 'draft';
    assert.deepEqual(offer(1, second), {track: second, remaining: 2, next: 3});
    lines[1] = line(2, 'ja', 'en', 'id');
    assert.deepEqual(offer(1, second), {track: second, remaining: 1, next: 3});
    assert.equal(offer(2, second)?.next, undefined);
    lines[2] = line(3, 'ja', 'en', 'id');
    for (const track of [first, second]) assert.equal(offer(2, track), undefined);
  }
});
