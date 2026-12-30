import assert from 'node:assert/strict';
import {test} from 'node:test';
import {openRouterStatusMessage} from '../renderer/utils/openRouterConstants';
import {practice} from './helpers/privatePractice';
import {deferred, flushPromises} from './helpers/reactHookHost';

const sentence = 'I read a book.';
const attempt = '本を読む。';
const second = '本を読みます。';
const words = [{source: 'book', replacement: '本', gloss: 'book', reading: 'ほん'}];
const generate = JSON.stringify({sentence});
const map = JSON.stringify({translation: attempt, words});
const annotatedMap = (gloss: string) => JSON.stringify({translation: attempt, words: [{...words[0], gloss}]});
const grade = (explanation = 'A private review.') => JSON.stringify({correct: true, explanation, words});

test('a private sentence, its map and every graded try reopen together with links and no permission to share', async t => {
  const {read, calls, writes, reopen, remount} = practice(t, generate, map, grade(), grade('Second review.'));
  read().setLevel('Intermediate');
  await read().generate();
  const generated = read();
  assert.ok(generated.historyId);
  assert.equal(generated.saved, 'private');
  assert.equal(generated.hasUnsavedDraft([], false), false);
  assert.equal((await reopen().list('ja'))[0].generated, true);

  generated.setAttempt('Unsent answer');
  await read().mapWords();
  assert.equal(read().attempt, 'Unsent answer');
  assert.equal(read().saved, 'private');
  assert.equal(read().hasUnsavedDraft([], false), true);
  assert.doesNotMatch(JSON.stringify([calls, writes]), /Unsent answer/);
  read().revise();
  read().setAttempt(attempt);
  assert.equal(read().historyId, generated.historyId);
  await read().check();
  read().again();
  assert.equal(read().phase, 'again');
  assert.equal(read().hasUnsavedDraft([], false), false);
  read().setAttempt(second);
  read().peek();
  assert.equal(read().shownReview.attempt, attempt);
  read().peek();
  assert.equal(read().attempt, second);
  await read().check();
  assert.equal(read().shownTry, 1);
  assert.equal(read().historyId, generated.historyId);
  assert.equal(read().saved, 'private');
  assert.doesNotMatch(JSON.stringify(writes), /test-key|test-model|Unsent answer|requestId|inboxId/);
  const records = await reopen().list('ja');
  assert.equal(records.length, 1);
  const [row] = records;
  assert.deepEqual(row.tries.map(entry => entry.attempt), [attempt, second]);
  assert.deepEqual(row.tries.map(entry => entry.feedback.words[0].reading), ['ほん', 'ほん']);
  remount().openPrivate(row);
  assert.equal(read().level, 'Intermediate');
  assert.equal(read().shownReview.explanation, 'Second review.');
  assert.deepEqual([read().inboxId, read().requestId, read().sentenceCleared, read().spoken, read().assistantDraft],
    ['', '', false, false, false]);
  read().showTry(0);
  assert.deepEqual(read().shownReview, row.tries[0].feedback);
  read().openPrivate(row, true);
  assert.deepEqual(read().shownReview, row.map);
  assert.equal(read().tries.length, 0);
  assert.equal(read().feedback.attempt, '');
  assert.equal(read().attempt, '');
  assert.equal(read().hasUnsavedDraft([], false), false);
  assert.equal(calls.length, 4);
});

test('repeating an earlier cached check selects that try without another charge or duplicate', async t => {
  const {read, calls, reopen} = practice(t, grade('First.'), grade('Second.'));
  read().setSentence(sentence);
  for (const answer of [attempt, second, attempt]) {
    if (read().feedback) read().again();
    read().setAttempt(answer);
    await read().check();
  }
  assert.equal(calls.length, 2);
  assert.equal((await reopen().list('ja'))[0].tries.length, 2);
  assert.equal(read().shownTry, 0);
  assert.equal(read().shownReview.explanation, 'First.');
});

test('private word maps retain every annotation, reopen newest first and select a cached earlier map by number', async t => {
  const notes = Array.from({length: 12}, (_, i) => 'note ' + (i + 1));
  const {read, options, calls, writes, remount, reopen} = practice(t, ...notes.map(annotatedMap), grade());
  read().setSentence(sentence);
  read().setAttempt('Unsent draft');
  for (const [index, model] of notes.entries()) {
    options.openRouterModel = model;
    await read().mapWords();
    assert.equal(read().shownMap, index + 1);
    assert.equal(read().shownReview.words[0].gloss, model);
    read().revise();
    assert.equal(read().shownMap, 0);
    read().showMap(1);
    assert.equal(read().shownReview, null);
  }
  const [before] = await reopen().list('ja');
  // A fresh editor has no linked record yet. Its first request can hit the original cached response.
  read().reset();
  read().setSentence(sentence);
  read().setAttempt('Unsent draft');
  options.openRouterModel = notes[0];
  await read().mapWords();
  assert.equal(calls.length, notes.length);
  assert.equal(read().shownMap, 1);
  assert.deepEqual(read().maps.map(feedback => feedback.words[0].gloss), notes);
  assert.deepEqual(await reopen().list('ja'), [before]);
  const card = read().card;
  read().showMap(2);
  for (const invalid of [0, -1, 13, 2.5, NaN]) read().showMap(invalid);
  assert.equal(read().shownMap, 2);
  read().showMap(1);
  assert.equal(read().shownReview.words[0].gloss, notes[0]);
  assert.equal(read().card, card);
  assert.equal(read().historyId, before.id);
  assert.equal(read().attempt, 'Unsent draft');
  assert.equal(read().hasUnsavedDraft([], false), true);
  assert.doesNotMatch(JSON.stringify([calls, writes]), /Unsent draft/);
  remount().openPrivate(before);
  assert.equal(read().shownMap, notes.length);
  assert.deepEqual(read().shownReview, before.map);
  read().revise();
  read().setAttempt(attempt);
  await read().check();
  const [after] = await reopen().list('ja');
  remount().openPrivate(after);
  assert.equal(read().shownMap, 0);
  read().showMap(1);
  assert.deepEqual(read().shownReview, after.tries[0].feedback);
  read().openPrivate(after, true);
  assert.equal(read().shownMap, notes.length);
  assert.equal(read().tries.length, 0);
  read().showMap(3);
  assert.deepEqual(read().shownReview, after.earlierMaps[2]);
  read().openItem({
    id: 'inbox', type: 'map', lang: 'ja', toEnglish: false, level: 'Beginner', createdAt: 1, sentence, attempt: '', feedback: after.map,
  });
  assert.equal(read().hasSavedMap, false);
  read().openSavedMap();
  read().showMap(3);
  assert.equal(read().shownMap, 0);
  assert.deepEqual(read().maps, []);
  assert.deepEqual(read().shownReview, after.map);
});

test('saved maps open offline above the exact review or unfinished retry, without reading or writing history', async t => {
  const {read, options, backend, calls, writes, reopen, remount} = practice(t, map, annotatedMap('New gloss'), grade(), grade('Second.'));
  read().setSentence(sentence);
  await read().mapWords();
  await read().mapWords();
  read().revise();
  read().setAttempt(attempt);
  await read().check();
  read().again();
  read().setAttempt(second);
  await read().check();
  const [record] = await reopen().list('ja');
  options.openRouterApiKey = '';
  options.openRouterModel = '';
  backend.blocked = 'No model request is allowed.';
  remount().openPrivate(record);
  read().showTry(0);
  const review = read();
  assert.equal(review.hasSavedMap, true);
  review.openSavedMap();
  assert.equal(read().shownMap, 2);
  assert.equal(read().shownReview.words[0].gloss, 'New gloss');
  assert.equal(read().shownTry, -1);
  assert.equal(read().tries, review.tries);
  assert.equal(read().hasUnsavedDraft([], false), false);
  assert.equal(read().card, review.card);
  read().revise();
  assert.equal(read().shownReview, review.shownReview);
  assert.equal(read().shownTry, 0);
  read().again();
  read().setAttempt('My ongoing answer');
  const editor = read();
  editor.openSavedMap();
  assert.equal(read().phase, 'again');
  assert.equal(read().peeking, true);
  read().showMap(1);
  assert.equal(read().shownReview.words[0].gloss, 'book');
  assert.equal(read().hasUnsavedDraft([], false), true);
  assert.equal(read().saved, 'private');
  read().peek();
  assert.equal(read().card, editor.card);
  assert.equal(read().phase, 'again');
  assert.equal(read().peeking, false);
  assert.equal(read().attempt, editor.attempt);
  assert.equal(read().shownReview, null);
  assert.equal(read().hasUnsavedDraft([], false), true);
  assert.equal(read().error, '');
  assert.equal(calls.length, 4);
  assert.equal(writes.length, 4);
  assert.deepEqual(await reopen().list('ja'), [record]);
});

test('showing a map is free even after a failed save, while an explicit new request bypasses the model cache', async t => {
  const {read, options, calls, backend, writes, reopen} = practice(t, map, annotatedMap('Another gloss'), map);
  read().setSentence(sentence);
  read().setAttempt('Never submitted');
  assert.equal(read().hasSavedMap, false);
  read().openSavedMap();
  assert.equal(read().shownMap, 0);
  backend.fail = true;
  await read().mapWords();
  assert.equal(read().saveFailed, true);
  read().revise();
  read().setAttempt('Edited, still private');
  options.openRouterApiKey = '';
  const editor = read();
  assert.equal(editor.hasSavedMap, true);
  editor.openSavedMap();
  assert.equal(read().shownMap, 1);
  assert.equal(read().phase, 'review');
  assert.equal(read().card, editor.card);
  assert.equal(read().saveFailed, true);
  assert.equal(read().saved, null);
  read().revise();
  assert.equal(read().phase, 'edit');
  assert.equal(read().attempt, 'Edited, still private');
  backend.fail = false;
  assert.equal(await read().saveAgain(), true);
  assert.equal(read().shownReview, null);
  read().openSavedMap();
  assert.equal(read().saved, 'private');
  await read().mapWords();
  assert.equal(calls.length, 1);
  options.openRouterApiKey = 'test-key';
  await read().mapWords();
  assert.equal(calls.length, 2);
  assert.equal(read().shownMap, 2);
  const [record] = await reopen().list('ja');
  assert.equal(record.map.words[0].gloss, 'Another gloss');
  await read().mapWords();
  assert.equal(calls.length, 3);
  assert.equal(read().shownMap, 1);
  assert.deepEqual(await reopen().list('ja'), [record]);
  read().revise();
  assert.equal(read().attempt, 'Edited, still private');
  assert.doesNotMatch(JSON.stringify([calls, writes]), /Never submitted|Edited, still private/);
});

test('a failed new map remains selectable, and a free retry preserves the chosen map and the draft underneath', async t => {
  const {read, options, calls, backend, reopen} = practice(t, map, annotatedMap('new note'));
  read().setSentence(sentence);
  read().setAttempt('Never sent');
  await read().mapWords();
  read().revise();
  options.openRouterModel = 'another model';
  backend.fail = true;
  await read().mapWords();
  assert.equal(read().shownMap, 2);
  assert.equal(read().saved, null);
  assert.equal(read().shownReview.words[0].gloss, 'new note');
  assert.equal(await read().saveAgain(), false);
  read().showMap(1);
  backend.fail = false;
  assert.equal(await read().saveAgain(), true);
  assert.equal(read().shownMap, 1);
  assert.equal(read().shownReview.words[0].gloss, 'book');
  assert.equal(read().saveFailed, false);
  assert.equal(read().saved, 'private');
  assert.equal(await read().saveAgain(), false);
  read().showMap(2);
  assert.deepEqual(read().shownReview, (await reopen().list('ja'))[0].map);
  assert.equal(calls.length, 2);
  read().revise();
  assert.equal(read().attempt, 'Never sent');
  assert.equal(read().hasUnsavedDraft([], false), true);
});

test('a background map becomes available for free without moving the draft or selected map', async t => {
  const first = deferred<string>();
  const next = deferred<string>();
  const {read, options, calls} = practice(t, generate, first.promise, next.promise);
  await read().generate();
  read().setAttempt('Keep this draft');
  const pending = read().mapWords();
  await flushPromises();
  options.view = 'history';
  read();
  first.resolve(map);
  await pending;
  options.view = 'practice';
  assert.equal(read().hasSavedMap, true);
  assert.equal(read().shownReview, null);
  read().openSavedMap();
  assert.equal(read().shownMap, 1);
  const another = read().mapWords();
  await flushPromises();
  options.view = 'history';
  read();
  next.resolve(annotatedMap('Another gloss'));
  await another;
  options.view = 'practice';
  assert.equal(read().shownMap, 1);
  assert.equal(read().maps.length, 2);
  read().revise();
  read().openSavedMap();
  assert.equal(read().shownMap, 2);
  assert.equal(read().attempt, 'Keep this draft');
  assert.equal(read().hasUnsavedDraft([], false), true);
  assert.equal(calls.length, 3);
});

test('a paid job stays alive across a remount and a language switch without displacing the new draft', async t => {
  const reply = deferred<string>();
  const {read, remount, options, calls, practiceWorkPending, subscribePracticeWork, reopen} = practice(t, reply.promise);
  const pending: boolean[] = [];
  const off = subscribePracticeWork(() => pending.push(practiceWorkPending()));
  read().setSentence(sentence);
  read().setAttempt(attempt);
  const job = read().check();
  await flushPromises();
  assert.equal(practiceWorkPending(), true);
  options.lang = 'vi';
  remount().setSentence('Another language.');
  read().setAttempt('Private text');
  assert.equal(read().busy, null);
  const card = read().card;
  assert.equal(calls[0][3].signal.aborted, false);
  reply.resolve(grade());
  await job;
  off();
  assert.equal(pending[0], true);
  assert.equal(pending.at(-1), false);
  assert.equal(read().card, card);
  assert.equal(read().attempt, 'Private text');
  assert.equal(read().feedback, null);
  assert.match(read().historyNotice, /Saved to History/);
  read().dismissNotice();
  assert.equal(read().historyNotice, '');
  assert.equal((await reopen().list('ja'))[0].tries[0].attempt, attempt);
  assert.deepEqual(await reopen().list('vi'), []);
});

test('returning before completion reattaches only the unchanged editor, without starting a second charge', async t => {
  const reply = deferred<string>();
  const {read, calls, options, practiceWorkPending} = practice(t, reply.promise);
  read().setSentence(sentence);
  read().setAttempt(attempt);
  const original = read();
  const job = original.check();
  await flushPromises();
  options.view = 'history';
  assert.equal(read().busy, null);
  options.view = 'practice';
  assert.notEqual(read().card, original.card);
  assert.equal(read().busy, 'checking');
  await read().check();
  assert.equal(calls.length, 1);
  reply.resolve(grade());
  await job;
  assert.equal(read().shownReview.attempt, attempt);
  assert.equal(read().saved, 'private');
  assert.equal(read().historyNotice, '');
  assert.equal(practiceWorkPending(), false);
});

for (const exit of ['History', 'opposite direction', 'free save'] as const) {
  test('a retry finished in the background reopens its new review after ' + exit, async t => {
    const reply = deferred<string>();
    const {read, options, backend, calls, reopen} = practice(t, grade(), reply.promise);
    read().setSentence(sentence);
    read().setAttempt(attempt);
    await read().check();
    read().again();
    read().setAttempt(second);
    const job = read().check();
    await flushPromises();
    if (exit === 'opposite direction') {
      read().swapDirection();
      read().setSentence('Another card');
    } else options.view = 'history';
    const token = read().card;
    backend.fail = exit === 'free save';
    reply.resolve(grade('Retry.'));
    await job;
    if (backend.fail) {
      assert.equal(read().hasUnsavedDraft([], false), true);
      backend.fail = false;
      assert.equal(await read().saveAgain(), true);
    }
    assert.match(read().historyNotice, /Saved to History/);
    assert.equal(read().hasUnsavedDraft([], false), false);
    assert.equal(read().card, token);
    assert.equal(read().feedback, null);
    assert.equal(read().shownReview, null);
    const [row] = await reopen().list('ja');
    if (exit === 'opposite direction') {
      assert.equal(read().sentence, 'Another card');
      read().swapDirection();
    } else {
      if (exit === 'History') read().openPrivate(row);
      options.view = 'practice';
    }
    assert.equal(read().saved, 'private');
    assert.equal(read().shownTry, 1);
    assert.deepEqual(read().shownReview, row.tries[1].feedback);
    assert.equal(read().attempt, second);
    assert.equal(read().typedAnswer, false);
    assert.equal(calls.length, 2);
  });
}

test('an edit to the same private retry severs the paid request even if the text is changed back', async t => {
  const reply = deferred<string>();
  const {read, options, reopen} = practice(t, grade(), reply.promise);
  read().setSentence(sentence);
  read().setAttempt(attempt);
  await read().check();
  read().again();
  read().setAttempt(second);
  const job = read().check();
  await flushPromises();
  read().setAttempt('An amended answer');
  read().setAttempt(second);
  options.view = 'history';
  read();
  reply.resolve(grade('Retry.'));
  await job;
  assert.equal(read().hasUnsavedDraft([], false), true);
  options.view = 'practice';
  assert.equal(read().phase, 'again');
  assert.equal(read().attempt, second);
  assert.equal(read().typedAnswer, true);
  assert.equal(read().shownReview, null);
  assert.equal((await reopen().list('ja'))[0].tries.length, 2);
});

test('failed and unacknowledged saves survive a page change and retry without calling the provider again', async t => {
  const {read, calls, remount, backend, practiceWorkPending, writes, reopen} = practice(t, grade());
  read().setSentence(sentence);
  read().setAttempt(attempt);
  backend.fail = true;
  await read().check();
  assert.equal(read().error, '');
  assert.equal(read().saveFailed, true);
  assert.equal(read().saved, null);
  assert.equal(read().shownReview.attempt, attempt);
  assert.equal(practiceWorkPending(), true);
  backend.fail = false;
  backend.loseReply = true;
  await read().saveAgain();
  assert.equal(read().saveFailed, true);
  assert.equal((await reopen().list('ja')).length, 1);
  backend.loseReply = false;
  remount().setSentence('Do not overwrite this.');
  assert.equal(read().saveFailed, true);
  await Promise.all([read().saveAgain(), read().saveAgain()]);
  assert.equal(writes.length, 3);
  assert.deepEqual(writes[2], writes[0]);
  assert.equal((await reopen().list('ja'))[0].tries.length, 1);
  assert.equal(calls.length, 1);
  assert.equal(read().saveFailed, false);
  assert.equal(read().sentence, 'Do not overwrite this.');
  assert.equal(read().historyId, '');
  assert.equal(practiceWorkPending(), false);
  assert.match(read().historyNotice, /Saved to History/);
});

test('a free retry attaches the saved generated sentence to its card, including while direction is swapped', async t => {
  const {read, calls, backend, reopen} = practice(t, generate);
  backend.fail = true;
  await read().generate();
  assert.equal(read().sentence, sentence);
  assert.equal(read().saved, null);
  read().swapDirection();
  read().setSentence('Other draft.');
  backend.fail = false;
  await read().saveAgain();
  assert.equal(read().sentence, 'Other draft.');
  assert.equal(read().historyId, '');
  read().swapDirection();
  assert.equal(read().saved, 'private');
  assert.equal(read().historyId, (await reopen().list('ja'))[0].id);
  assert.equal(calls.length, 1);
});

test('preflight rejects a full or unreadable file before a paid call, and Cancel stops a pending preflight', async t => {
  const {read, calls, writes, backend, practiceWorkPending} = practice(t);
  read().setSentence(sentence);
  read().setAttempt(attempt);
  for (const message of ['Private practice history is full.', 'Cannot read private practice history.']) {
    backend.blocked = message;
    for (const action of ['generate', 'check', 'mapWords'] as const) {
      await read()[action]();
      assert.equal(read().error, message);
      assert.equal(read().attempt, attempt);
      assert.equal(practiceWorkPending(), false);
    }
  }
  backend.blocked = '';
  const job = read().check();
  read().cancel();
  await job;
  assert.equal(practiceWorkPending(), false);
  assert.equal(calls.length, 0);
  assert.equal(writes.length, 0);
});

test('preflight recognizes a full sentence typed from scratch and still permits its word map', async t => {
  const {read, calls, reopen} = practice(t, ...Array(10).fill(grade()), map);
  read().setSentence(sentence);
  for (let n = 1; n <= 10; n++) {
    if (n > 1) read().again();
    read().setAttempt(attempt + n);
    await read().check();
  }
  read().reset();
  read().setSentence(sentence);
  read().setAttempt('Eleven');
  assert.equal(read().historyId, '');
  await read().check();
  assert.match(read().error, /10 reviews/);
  assert.equal(calls.length, 10);
  await read().mapWords();
  assert.equal(calls.length, 11);
  const [saved] = await reopen().list('ja');
  assert.equal(saved.tries.length, 10);
  assert.equal(saved.map.words[0].reading, 'ほん');
  assert.equal(read().attempt, 'Eleven');
});

test('a background notice explains a known provider refusal and keeps raw errors private', async t => {
  const first = deferred<string>();
  const next = deferred<string>();
  const {read, options, writes, practiceWorkPending} = practice(t, first.promise, next.promise);
  for (const reply of [first, next]) {
    options.view = 'practice';
    const job = read().generate();
    await flushPromises();
    options.view = 'history';
    read();
    reply.reject(new Error(reply === first ? openRouterStatusMessage(402) : 'Private text and test-key'));
    await job;
    assert.equal(read().noticeFailed, true);
    assert.equal(read().error, '');
    assert.doesNotMatch(read().historyNotice, /test-key|Private text/);
    if (reply === first) assert.match(read().historyNotice, /credits/);
    read().dismissNotice();
    assert.equal(read().noticeFailed, false);
    assert.equal(read().historyNotice, '');
    assert.equal(practiceWorkPending(), false);
  }
  assert.deepEqual(writes, []);
});

test('overlapping failures retain each result and protect unrelated drafts until both free saves finish', async t => {
  const first = deferred<string>();
  const secondReply = deferred<string>();
  const {read, calls, backend, practiceWorkPending, reopen} = practice(t, first.promise, secondReply.promise);
  backend.fail = true;
  const older = read().generate();
  await flushPromises();
  read().swapDirection();
  const newer = read().generate();
  await flushPromises();
  first.resolve(generate);
  await older;
  assert.equal(read().busy, 'generating');
  secondReply.resolve(JSON.stringify({sentence: attempt}));
  await newer;
  assert.equal(read().sentence, attempt);
  assert.equal(read().saveFailed, true);
  backend.fail = false;
  await read().saveAgain();
  assert.equal(read().saved, 'private');
  assert.equal((await reopen().list('ja'))[0].sentence, attempt);
  assert.equal(practiceWorkPending(), true);
  read().setAttempt('My unfinished draft.');
  await read().saveAgain();
  assert.equal(read().attempt, 'My unfinished draft.');
  assert.equal(read().saveFailed, false);
  assert.equal(practiceWorkPending(), false);
  assert.equal(calls.length, 2);
  assert.deepEqual((await reopen().list('ja')).map(row => row.sentence).sort(), [sentence, attempt].sort());
});

test('switching providers detaches both histories, keeps the draft and never shares a private review', async t => {
  const {read, options, reopen} = practice(t, grade());
  read().setSentence(sentence);
  read().setAttempt(attempt);
  await read().check();
  const [original] = await reopen().list('ja');
  read().revise();
  read().setAttempt('Unsent edit');
  read().switchProvider();
  assert.equal(read().sentence, sentence);
  assert.equal(read().attempt, 'Unsent edit');
  assert.equal(read().typedAnswer, true);
  assert.equal(read().sentenceCleared, false);
  assert.equal(read().historyId, '');
  assert.equal(read().requestId, '');
  assert.deepEqual(read().tries, []);
  read().openPrivate(original);
  const received: unknown[][] = [];
  const items = [];
  options.inbox = {
    items, otherCount: 0, loading: false, saving: false, queuedId: '', error: '', enqueue: async () => false, remove: async () => false,
    queueTry: async (...args) => {
      received.push(args);
      const item = {...args[0], id: 'assistant-row', createdAt: 1};
      items.push(item);
      return item;
    },
  };
  assert.equal(read().sentenceCleared, false);
  assert.equal(await read().sendTry('Spoken reply', true), true);
  assert.deepEqual(received, [[{
    type: 'check', lang: 'ja', level: 'Beginner', toEnglish: false, sentence, attempt: 'Spoken reply', spoken: true,
  }, undefined, undefined]]);
  assert.equal(read().spoken, true);
  assert.equal(read().saved, 'inbox');
  assert.equal(read().historyId, '');
  read().switchProvider();
  assert.equal(read().requestId, '');
  assert.equal(read().inboxId, '');
  assert.equal(read().sentenceCleared, false);
  assert.deepEqual(await reopen().list('ja'), [original]);
});

test('removing the source record while a request runs saves the result separately and never swaps out an edit', async t => {
  const reply = deferred<string>();
  const {read, store, reopen} = practice(t, generate, reply.promise);
  await read().generate();
  const [original] = await store.list('ja');
  read().setAttempt(attempt);
  const pending = read().check();
  await flushPromises();
  await store.remove(original.id, original.updatedAt);
  read().detachPrivate(original.id);
  assert.equal(read().attempt, attempt);
  assert.equal(read().historyId, '');
  read().setAttempt('Something new');
  reply.resolve(grade());
  await pending;
  const [saved] = await reopen().list('ja');
  assert.notEqual(saved.id, original.id);
  assert.equal(saved.generated, false);
  assert.equal(saved.tries[0].attempt, attempt);
  assert.equal(read().attempt, 'Something new');
  assert.equal(read().hasUnsavedDraft([], false), true);
  assert.match(read().historyNotice, /Saved to History/);
});

test('after deletion only an explicit free save writes the genuinely unsaved result, without reviving prior history', async t => {
  const {read, store, backend, calls, reopen, practiceWorkPending} = practice(t, generate, map, grade(), grade('New result.'));
  await read().generate();
  await read().mapWords();
  read().revise();
  read().setAttempt(attempt);
  await read().check();
  const [original] = await store.list('ja');
  read().again();
  read().setAttempt(second);
  backend.fail = true;
  await read().check();
  assert.equal(read().saveFailed, true);
  backend.fail = false;
  await store.remove(original.id, original.updatedAt);
  read().detachPrivate(original.id, original);
  assert.deepEqual(await reopen().list('ja'), []);
  assert.equal(read().saveFailed, true);
  read().setSentence('A separate card');
  read().setAttempt('Keep me');
  const card = read().card;
  backend.loseReply = true;
  assert.equal(await read().saveAgain(), false);
  backend.loseReply = false;
  assert.equal(await read().saveAgain(), true);
  const rows = await reopen().list('ja');
  assert.equal(rows.length, 1);
  assert.notEqual(rows[0].id, original.id);
  assert.equal(rows[0].generated, false);
  assert.equal(rows[0].map, undefined);
  assert.deepEqual(rows[0].tries.map(entry => entry.attempt), [second]);
  assert.equal(read().card, card);
  assert.equal(read().attempt, 'Keep me');
  assert.equal(read().historyId, '');
  assert.equal(calls.length, 4);
  assert.equal(practiceWorkPending(), false);
});

test('deletion includes an already committed map whose acknowledgement was lost, preserving only the local answer', async t => {
  const {read, store, backend, reopen, practiceWorkPending} = practice(t, map);
  read().setSentence(sentence);
  read().setAttempt('Unsent');
  backend.loseReply = true;
  await read().mapWords();
  assert.equal(read().saveFailed, true);
  const [record] = await store.list('ja');
  await store.remove(record.id, record.updatedAt);
  read().detachPrivate(record.id, record);
  backend.loseReply = false;
  assert.equal(await read().saveAgain(), false);
  assert.equal(read().saveFailed, false);
  assert.equal(read().feedback, null);
  assert.deepEqual(read().maps, []);
  assert.equal(read().attempt, 'Unsent');
  assert.equal(read().hasUnsavedDraft([], false), true);
  assert.equal(practiceWorkPending(), false);
  assert.deepEqual(await reopen().list('ja'), []);
});

test('a late paid result cannot attach to a same-sentence replacement, even on Save again', async t => {
  const reply = deferred<string>();
  const {read, store, calls, reopen} = practice(t, generate, reply.promise);
  await read().generate();
  const [original] = await store.list('ja');
  read().setAttempt(attempt);
  const pending = read().check();
  await flushPromises();
  await store.remove(original.id, original.updatedAt);
  read().detachPrivate(original.id, original);
  const replacement = await store.save({type: 'generate', level: 'Beginner', lang: 'ja', toEnglish: false, sentence});
  read().openPrivate(replacement);
  read().setAttempt('Unsent replacement');
  const card = read().card;
  reply.resolve(grade());
  await pending;
  assert.equal(read().saveFailed, true);
  assert.equal(await read().saveAgain(), false);
  assert.deepEqual(await reopen().list('ja'), [replacement]);
  assert.equal(read().card, card);
  assert.equal(read().historyId, replacement.id);
  assert.equal(read().attempt, 'Unsent replacement');
  assert.equal(read().shownReview, null);
  assert.equal(calls.length, 2);
});

test('a repeated paid result already in the deleted row cannot recreate that row', async t => {
  const reply = deferred<string>();
  const {read, store, options, reopen, practiceWorkPending} = practice(t, map, annotatedMap('Second map'), reply.promise);
  read().setSentence(sentence);
  await read().mapWords();
  options.openRouterModel = 'second';
  read().revise();
  await read().mapWords();
  const [original] = await store.list('ja');
  options.openRouterModel = 'third';
  read().revise();
  const pending = read().mapWords();
  await flushPromises();
  await store.remove(original.id, original.updatedAt);
  read().detachPrivate(original.id, original);
  reply.resolve(map);
  await pending;
  assert.equal(practiceWorkPending(), false);
  assert.equal(read().saveFailed, false);
  assert.equal(read().feedback, null);
  assert.deepEqual(await reopen().list('ja'), []);
});

test('removing a saved review clears only its own card, keeping an unsent answer behind the opposite direction', async t => {
  const {read, reopen} = practice(t, grade());
  read().setSentence(sentence);
  read().setAttempt(attempt);
  await read().check();
  const [saved] = await reopen().list('ja');
  const assistant = {
    id: saved.id, type: 'check' as const, lang: 'ja', level: saved.level, toEnglish: true,
    sentence: '助けて。', attempt: 'Help.', createdAt: 1,
  };
  read().openItem(assistant);
  read().revise();
  read().setAttempt('Help me!');
  read().swapDirection();
  const token = read().card;
  read().detachInbox(assistant.id);
  assert.equal(read().card, token);
  assert.equal(read().historyId, saved.id);
  read().detachPrivate(saved.id);
  assert.equal(read().sentence, '');
  read().swapDirection();
  assert.equal(read().attempt, 'Help me!');
  assert.equal(read().inboxId, '');
  assert.equal(read().requestId, '');
  assert.equal(read().hasUnsavedDraft([], true), true);
});
