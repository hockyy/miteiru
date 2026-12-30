import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {PracticeItem, PracticeTry} from '../main/mcp/practiceInbox';
import type {PrivatePracticeRecord} from '../main/practice/history';
import {historyRows, MAX_TRIES, practiceHistory, type HistoryEntry} from '../renderer/hooks/usePracticeHistory';
import {practice} from './helpers/privatePractice';
import {deferred, flushPromises} from './helpers/reactHookHost';

const study = {lang: 'ja', toEnglish: false, level: 'Intermediate', sentence: 'A book.'} as const;
function reviewed(createdAt: number, correct = false): PracticeTry {
  const attempt = 'Answer ' + createdAt;
  return {
    id: 'try-' + createdAt, createdAt, attempt,
    feedback: {sentence: study.sentence, attempt, correct, translation: correct ? attempt : 'Suggestion', explanation: 'Review', words: [], changes: []},
  };
}
const item: PracticeItem = {...study, ...reviewed(3), id: 'inbox', type: 'check', requestId: 'try-3', earlier: [reviewed(1)]};
const record: PrivatePracticeRecord = {...study, id: 'private', createdAt: 1, updatedAt: 2, generated: true, tries: [reviewed(2)]};
const generated: PracticeItem = {...study, id: 'prompt', createdAt: 1, type: 'generate', sentence: '', generated: study.sentence, attempt: ''};
const map = {...reviewed(1).feedback, attempt: ''};
const ids = (entries: HistoryEntry[]) => entries.map(entry => entry.id);

test('a pass in either store leaves retries and unanswered prompts in the other store alone', () => {
  const passed = reviewed(4, true);
  const privatePass = {...record, tries: [passed], updatedAt: 4};
  const inboxPass = {...item, feedback: reviewed(3, true).feedback};
  assert.deepEqual(ids(historyRows(practiceHistory([item], [privatePass]), 'retry')), ['inbox']);
  assert.deepEqual(ids(historyRows(practiceHistory([inboxPass], [record]), 'retry')), ['private']);
  const unanswered = {...record, tries: []};
  assert.deepEqual(ids(historyRows(practiceHistory([generated], [privatePass]), 'unanswered')), ['prompt']);
  assert.deepEqual(ids(historyRows(practiceHistory([inboxPass], [unanswered]), 'unanswered')), ['private']);
  const sameStore = practiceHistory([generated, inboxPass, {...generated, id: 'reverse', toEnglish: true}], [privatePass]);
  assert.deepEqual(ids(historyRows(sameStore, 'unanswered')), ['reverse']);
});

test('retry uses the latest reviewed answer, then id, independently of map saves and newest-first filters', () => {
  const mapped = {...record, updatedAt: 9, map};
  const tie = {...item, id: 'alpha', createdAt: 2};
  const entries = practiceHistory([item, tie, generated], [mapped]);
  assert.deepEqual(historyRows(entries, 'retry').map(row => [row.id, row.triedAt]), [['alpha', 2], ['private', 2], ['inbox', 3]]);
  assert.deepEqual(ids(historyRows(entries, 'practiced')), ['private', 'inbox', 'alpha']);
  assert.deepEqual(ids(historyRows(entries, 'assistant')), ['inbox', 'alpha', 'prompt']);
  assert.deepEqual(ids(historyRows(entries, 'private')), ['private']);
  assert.deepEqual(ids(entries), ['private', 'inbox', 'alpha', 'prompt']);
  const retried = {...mapped, updatedAt: 10, tries: [...mapped.tries, reviewed(10)]};
  assert.deepEqual(ids(historyRows(practiceHistory([item], [retried]), 'retry')), ['inbox', 'private']);
  const passed = {...retried, updatedAt: 11, tries: [...retried.tries, reviewed(11, true)]};
  assert.deepEqual(ids(historyRows(practiceHistory([item], [passed]), 'retry')), ['inbox']);
});

const waiting = {...item, feedback: undefined, superseded: [{id: 'replaced', createdAt: 2, attempt: 'Replaced'}]};
const ten = Array.from({length: 10}, (_, index) => reviewed(index + 1));
const full = {...item, ...ten[9], id: item.id, requestId: ten[9].id, earlier: ten.slice(0, 9)};

test('retry excludes waiting, map-only, unanswered and full rows, keeping a ninth review eligible', () => {
  assert.equal(MAX_TRIES, 10);
  const entries = practiceHistory([waiting, generated, {...full, id: 'full'}], [
    {...record, id: 'map', tries: [], map}, {...record, tries: ten}, {...record, id: 'nine', tries: ten.slice(0, 9)},
  ]);
  assert.deepEqual(ids(historyRows(entries, 'retry')), ['nine']);
  assert.deepEqual(historyRows(entries, 'unanswered'), []);
  assert.ok(ids(historyRows(entries, 'practiced')).includes('map'));
  assert.equal(entries.find(row => row.waiting).triedAt, 1);
  assert.ok(entries.filter(row => !row.reviews).every(row => row.triedAt === 0));
});

test('both stores open covered on the first render and keep their tries, links and saved maps', t => {
  const {read, host, options, useTranslationPractice, calls, writes} = practice(t);
  for (const inbox of [true, false]) {
    options.view = 'history';
    if (inbox) read().openItem({...item, spoken: true}, true);
    else read().openPrivate({...record, map}, false, true);
    options.view = 'practice';
    const card = host.render(() => {
      const state = useTranslationPractice(options, async () => assert.fail('Unexpected request'));
      assert.deepEqual([state.phase, state.shownReview, state.feedback, state.attempt], ['again', null, null, '']);
      assert.deepEqual([state.peeking, state.sentenceCleared, state.typedAnswer, state.spoken], [false, false, false, false]);
      return state;
    });
    assert.deepEqual([card.inboxId, card.requestId, card.historyId], inbox ? ['inbox', 'try-3', ''] : ['', '', 'private']);
    assert.deepEqual(card.tries.map(entry => entry.id), inbox ? ['try-1', 'try-3'] : ['try-2']);
    assert.deepEqual(card.maps, inbox ? [] : [map]);
    card.peek();
    assert.equal(read().shownReview, inbox ? item.feedback : record.tries[0].feedback);
  }
  assert.deepEqual([calls, writes], [[], []]);
});

test('covered opening falls back to the ordinary editor, waiting answer or review when ineligible', t => {
  const {read} = practice(t);
  read().openItem(generated, true);
  assert.equal(read().phase, 'edit');
  read().openPrivate({...record, tries: []}, false, true);
  assert.equal(read().phase, 'edit');
  read().openItem(waiting, true);
  assert.deepEqual([read().phase, read().waitingAttempt, read().requestId], ['waiting', waiting.attempt, waiting.requestId]);
  read().openItem(full, true);
  assert.deepEqual([read().phase, read().shownReview], ['review', ten[9].feedback]);
  read().openPrivate({...record, tries: ten}, false, true);
  assert.deepEqual([read().phase, read().shownReview], ['review', ten[9].feedback]);
  read().openPrivate({...record, map}, true, true);
  assert.equal(read().shownReview, map);
});

test('opening a private retry preserves the other direction’s pending Inbox check and unsent edit', t => {
  const {read, calls, writes, options} = practice(t);
  const unexpected = async () => assert.fail('Opening a retry must leave Inbox alone');
  options.inbox = {
    items: [waiting], otherCount: 0, error: '', loading: false, saving: false, queuedId: '',
    queueTry: unexpected, enqueue: unexpected, remove: unexpected,
  };
  read().openItem(waiting);
  read().revise();
  read().setAttempt('Unsent edit');
  read().openPrivate({...record, toEnglish: true}, false, true);
  assert.equal(read().phase, 'again');
  read().swapDirection();
  const draft = read();
  assert.deepEqual([draft.inboxId, draft.requestId, draft.waitingAttempt], [waiting.id, waiting.requestId, waiting.attempt]);
  assert.deepEqual([draft.editingWaiting, draft.attempt, draft.typedAnswer], [true, 'Unsent edit', true]);
  options.inbox.items = [item];
  const ready = read();
  assert.deepEqual([ready.reviewReady, ready.waiting, ready.attempt, ready.shownReview], [true, false, 'Unsent edit', null]);
  assert.deepEqual([calls, writes], [[], []]);
});

test('a running private check finishes in the background without replacing the covered retry', async t => {
  const reply = deferred<string>();
  const {read, calls, writes, options, practiceWorkPending} = practice(t, reply.promise);
  read().setSentence('Another exercise.');
  read().setAttempt('Earlier answer');
  const job = read().check();
  await flushPromises();
  options.view = 'history';
  read().openItem(item, true);
  options.view = 'practice';
  const card = read().card;
  assert.equal(practiceWorkPending(), true);
  assert.equal(calls[0][3].signal.aborted, false);
  reply.resolve(JSON.stringify({correct: true, explanation: 'Accepted.'}));
  await job;
  assert.equal(practiceWorkPending(), false);
  assert.deepEqual([calls.length, writes.length, writes[0].sentence], [1, 1, 'Another exercise.']);
  assert.deepEqual([read().card, read().phase, read().shownReview], [card, 'again', null]);
});
