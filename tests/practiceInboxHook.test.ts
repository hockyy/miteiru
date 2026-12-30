import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { PracticeItem, PracticeSubmission } from '../main/mcp/practiceInbox';
import { parsePracticeFeedback } from '../renderer/utils/translationPractice';
import { deferred, flushPromises, HookHost, loadHooks } from './helpers/reactHookHost';

const draft: PracticeSubmission = {
  lang: 'ja', level: 'Beginner', toEnglish: false, type: 'check', sentence: 'A book.', attempt: '本。',
};
const item: PracticeItem = { ...draft, id: 'one', createdAt: 1 };

function inbox(t: TestContext, ...replies: unknown[]) {
  const host = new HookHost();
  const { usePracticeInbox } = loadHooks<typeof import('../renderer/hooks/usePracticeInbox')>(
    'renderer/hooks/usePracticeInbox.ts', host,
  );
  const { useTranslationPractice } = loadHooks<typeof import('../renderer/hooks/useTranslationPractice')>(
    'renderer/hooks/useTranslationPractice.ts', host,
  );
  const globals = globalThis as Record<string, unknown>;
  const previous = globals.window;
  const calls: unknown[][] = [];
  let listener: (() => void) | undefined;
  globals.window = { backend: {
    on(channel: string, changed: () => void) {
      assert.equal(channel, 'practice:changed');
      listener = changed;
      return () => { listener = undefined; };
    },
    async invoke(...args: unknown[]) {
      calls.push(args);
      const reply = replies.shift();
      if (reply instanceof Error) throw reply;
      return reply;
    },
  } };
  t.after(() => {
    host.dispose();
    if (previous === undefined) delete globals.window;
    else globals.window = previous;
  });
  const read = (lang = 'ja') => host.render(() => usePracticeInbox(lang));
  const options = { open: true, lang: 'ja', openRouterApiKey: '', openRouterModel: '', visible: true, view: 'practice' as 'inbox' | 'practice' };
  const card = () => host.render(() => {
    const state = usePracticeInbox(options.lang);
    return { ...useTranslationPractice({ ...options, inbox: state }), inbox: state };
  });
  return { read, card, options, calls, changed: () => listener?.(), subscribed: () => !!listener, host };
}

test('the latest snapshot wins and changing language filters locally, newest first', async t => {
  const initial = deferred();
  const newer = { ...item, id: 'newer', createdAt: 2 };
  const other = { ...item, id: 'other', lang: 'vi' };
  const { read, changed, calls } = inbox(t, initial.promise, [item, other, newer]);
  assert.equal(read().loading, true);
  changed();
  await flushPromises();
  assert.equal(read().loading, false);
  initial.reject(new Error('stale'));
  await flushPromises();
  assert.equal(read().error, '');
  assert.deepEqual(read().items, [newer, item]);
  assert.deepEqual(read('vi').items, [other]);
  assert.deepEqual(calls, [['practice:list'], ['practice:list']]);
});

test('local edits survive an older snapshot and generation never sends the draft', async t => {
  const initial = deferred();
  const generate = { ...draft, type: 'generate' as const, sentence: '', attempt: '' };
  const added = { ...generate, id: 'two', createdAt: 2 };
  const { read, calls } = inbox(t, initial.promise, added, true);
  assert.equal(await read().enqueue({ ...draft, type: 'generate' }), true);
  assert.deepEqual(read().items, [added]);
  assert.equal(await read().remove(item.id), true);
  initial.resolve([item]);
  await flushPromises();
  assert.deepEqual(read().items, [added]);
  assert.deepEqual(calls, [['practice:list'], ['practice:enqueue', generate], ['practice:remove', item.id]]);
});

test('an enqueue response cannot replace a newer agent answer or submit twice', async t => {
  const enqueue = deferred();
  const pending = { ...item, type: 'generate', sentence: '', attempt: '' };
  const answered = { ...pending, generated: 'Hello!' };
  const { read, changed, calls } = inbox(t, [], enqueue.promise, [answered]);
  const state = read();
  const first = state.enqueue({ ...draft, type: 'generate' });
  assert.equal(await state.enqueue(draft), false);
  assert.equal(read().saving, true);
  changed();
  await flushPromises();
  enqueue.resolve(pending);
  assert.equal(await first, true);
  assert.equal(read().saving, false);
  assert.deepEqual(read().items, [answered]);
  assert.equal(calls.length, 3);
});

test('failed reads and writes report errors, retain data and allow retries', async t => {
  const { read, changed, calls } = inbox(t, [item], new Error('Read failed'), [item], new Error('Inbox full'), true);
  read();
  await flushPromises();
  changed();
  await flushPromises();
  assert.equal(read().error, 'Read failed');
  assert.deepEqual(read().items, [item]);
  changed();
  await flushPromises();
  assert.equal(read().error, '');
  assert.equal(await read().enqueue(draft), false);
  assert.deepEqual(calls[3], ['practice:enqueue', draft]);
  assert.equal(read().error, 'Inbox full');
  assert.equal(await read().remove(item.id), true);
  assert.equal(read().error, '');
  assert.deepEqual(read().items, []);
});

test('unmount unsubscribes and ignores pending reads and writes', async t => {
  const load = deferred();
  const save = deferred();
  const { host, read, changed, calls, subscribed } = inbox(t, load.promise, save.promise);
  const state = read();
  const saving = state.enqueue(draft);
  host.dispose();
  assert.equal(subscribed(), false);
  changed();
  load.resolve([item]);
  save.resolve(item);
  assert.equal(await saving, false);
  assert.equal(await state.remove(item.id), false);
  assert.equal(calls.length, 2);
});

const feedback = parsePracticeFeedback('{"correct":true,"explanation":"Good work."}', item.sentence, item.attempt);
const reviewed: PracticeItem = { ...item, feedback };
const retry: PracticeItem = {
  ...item, requestId: 'two', spoken: true, createdAt: 2, attempt: 'にさつ',
  earlier: [{ id: item.id, createdAt: item.createdAt, attempt: item.attempt, feedback }],
};
const answered: PracticeItem = {
  ...retry, feedback: parsePracticeFeedback('{"correct":true,"explanation":"Second review."}', item.sentence, retry.attempt),
};

test('a retry replays over an old list but never overwrites a faster answer or a different request', async t => {
  const older = deferred();
  const delayed = deferred();
  const third = { ...retry, requestId: 'three', attempt: 'my replacement' };
  const newer = { ...retry, requestId: 'four', attempt: 'other window' };
  const { read, changed, calls } = inbox(t, [reviewed], older.promise, retry, delayed.promise, [newer]);
  read();
  await flushPromises();
  changed();
  assert.deepEqual(await read().queueTry(retry, item.id, item.id), retry);
  assert.deepEqual(calls[2], ['practice:try', 'one', 'one', { attempt: retry.attempt, spoken: true }]);
  older.resolve([reviewed]);
  await flushPromises();
  assert.deepEqual(read().items, [retry]);
  assert.equal(read().queuedId, 'two');
  const save = read().queueTry(third, item.id, 'two');
  changed();
  await flushPromises();
  delayed.resolve(third);
  await save;
  assert.deepEqual(read().items, [newer]);
  assert.equal(read().queuedId, 'three');
});

test('on-card feedback survives a fast answer, a failed save, retry and a duplicate submission', async t => {
  const delayed = deferred();
  const { card, calls, changed } = inbox(t, [], item, [reviewed], new Error('Disk full'), delayed.promise, [answered]);
  card().setAssistantDraft(item.sentence);
  const initial = card();
  assert.equal(initial.sentenceCleared, true);
  assert.equal(await initial.sendTry('  ', true), false);
  assert.equal(calls.length, 1);
  assert.equal(await initial.sendTry(item.attempt, false), true);
  assert.equal(await initial.sendTry(item.attempt, false), false);
  assert.deepEqual(calls[1], ['practice:enqueue', { ...draft, spoken: false }]);
  const waiting = card();
  assert.equal(waiting.phase, 'waiting');
  assert.equal(waiting.requestId, 'one');
  assert.equal(waiting.inbox.queuedId, 'one');
  assert.notEqual(waiting.card, initial.card);
  assert.equal(waiting.assistantDraft, false);
  changed();
  await flushPromises();
  const first = card();
  assert.equal(first.phase, 'review');
  assert.deepEqual(first.feedback, feedback);
  first.again();
  const next = card();
  assert.equal(next.phase, 'again');
  assert.equal(next.attempt, '');
  assert.equal(next.feedback, null);
  assert.deepEqual(next.previous, feedback);
  assert.equal(next.peeking, false);
  next.peek();
  assert.equal(card().peeking, true);
  assert.equal(await next.sendTry(retry.attempt, true), false);
  assert.equal(card().inbox.error, 'Disk full');
  assert.equal(card().inbox.queuedId, 'one');
  assert.equal(card().phase, 'again');
  assert.equal(card().card, next.card);
  assert.equal(card().peeking, true);
  const pending = card().sendTry(retry.attempt, true);
  assert.equal(await next.sendTry(retry.attempt, true), false);
  changed();
  await flushPromises();
  delayed.resolve(retry);
  assert.ok(await pending);
  const second = card();
  assert.equal(second.phase, 'review');
  assert.equal(second.requestId, 'two');
  assert.equal(second.inboxId, 'one');
  assert.equal(second.inbox.queuedId, 'two');
  assert.deepEqual(second.tries.map(entry => entry.feedback), [feedback, answered.feedback]);
  assert.deepEqual(second.previous, feedback);
  assert.equal(second.spoken, true);
  assert.equal(second.peeking, false);
  assert.equal(second.inbox.error, '');
  assert.equal(calls.length, 6);
});

for (const action of ['swap', 'inbox', 'close', 'hide']) {
  test(`returning after ${action} reconnects the same waiting try without restoring permission to share`, async t => {
    const { card, changed, options } = inbox(t, [], item, [reviewed]);
    card().setAssistantDraft(item.sentence);
    await card().sendTry(item.attempt, false);
    const waiting = card();
    assert.equal(waiting.phase, 'waiting');
    assert.equal(waiting.sentenceCleared, true);
    if (action === 'swap') waiting.swapDirection();
    if (action === 'inbox') options.view = 'inbox';
    if (action === 'close') options.open = false;
    if (action === 'hide') options.visible = false;
    card();
    changed();
    await flushPromises();
    assert.equal(card().feedback, null);
    assert.notEqual(card().card, waiting.card);
    if (action === 'swap') card().swapDirection();
    options.view = 'practice';
    options.open = options.visible = true;
    const returned = card();
    assert.equal(returned.requestId, item.id);
    assert.equal(returned.phase, 'review');
    assert.deepEqual(returned.shownReview, feedback);
    assert.equal(returned.sentenceCleared, false);
    assert.equal(returned.reviewReady, false);
    assert.equal(returned.waiting, false);
    assert.equal(await waiting.sendTry('stale', false), false);
  });
}

for (const action of ['source', 'supersede', 'remove']) {
  test(`a late reply cannot reattach to Practice after ${action}`, async t => {
    const rows = action === 'supersede' ? [retry] : action === 'remove' ? [] : [reviewed];
    const { card, changed } = inbox(t, [], item, rows, [reviewed]);
    card().setAssistantDraft(item.sentence);
    await card().sendTry(item.attempt, false);
    card().revise();
    card().setAttempt('Changed answer.');
    if (action === 'source') card().setSentence('Different sentence.');
    changed();
    await flushPromises();
    assert.equal(card().requestId, '');
    changed();
    await flushPromises();
    assert.equal(card().feedback, null);
    assert.equal(card().phase, 'edit');
    assert.equal(card().requestId, '');
    assert.equal(card().sentence, action === 'source' ? 'Different sentence.' : item.sentence);
    assert.equal(card().attempt, 'Changed answer.');
    assert.equal(card().typedAnswer, true);
    assert.equal(card().sentenceCleared, false);
    assert.equal(card().hasUnsavedDraft(card().inbox.items, false), true);
  });
}

test('reopening a waiting check follows its current request and pins an older review across a late reply', async t => {
  const { card, options, changed, calls } = inbox(t, [retry], [structuredClone(answered)]);
  options.view = 'inbox';
  card();
  await flushPromises();
  for (const type of ['generate', 'map'] as const) {
    card().openItem({ ...item, type, attempt: '' });
    assert.equal(card().inboxId, '');
  }
  card().openItem({ ...retry, lang: 'vi' });
  assert.equal(card().inboxId, '');
  card().openItem(retry);
  options.view = 'practice';
  const resumed = card();
  assert.equal(resumed.phase, 'waiting');
  assert.equal(resumed.attempt, retry.attempt);
  assert.equal(resumed.spoken, true);
  assert.equal(resumed.requestId, retry.requestId);
  assert.equal(resumed.sentenceCleared, false);
  assert.equal(resumed.shownTry, 1);
  assert.equal(resumed.shownReview, null);
  assert.equal(resumed.hasUnsavedDraft(resumed.inbox.items, false), false);
  resumed.showTry(0);
  assert.equal(card().shownReview, feedback);
  assert.equal(card().phase, 'waiting');
  card().showTry(1);
  assert.equal(card().shownReview, null);
  card().showTry(0);
  options.visible = false;
  card();
  changed();
  await flushPromises();
  options.visible = true;
  const ready = card();
  assert.equal(ready.phase, 'review');
  assert.equal(ready.waiting, false);
  assert.equal(ready.shownTry, 0);
  assert.equal(ready.shownReview, feedback);
  assert.equal(ready.reviewReady, true);
  assert.deepEqual(ready.feedback, answered.feedback);
  assert.equal(ready.tries.length, 2);
  ready.showTry(2);
  assert.equal(card().shownTry, 0);
  card().showTry(1);
  assert.equal(card().reviewReady, false);
  assert.deepEqual(card().shownReview, answered.feedback);
  assert.deepEqual(calls, [['practice:list'], ['practice:list']]);
});

test('a late reply during editing can be read without replacing the draft, and the next send uses the graded row', async t => {
  const next = {
    ...retry, requestId: 'three', createdAt: 3, attempt: 'Private edit', spoken: false,
    earlier: [...retry.earlier, { id: 'two', createdAt: 2, attempt: retry.attempt, spoken: true, feedback: answered.feedback }],
  };
  const { card, changed, calls } = inbox(t, [retry], [answered], new Error('Disk full'), next);
  card();
  await flushPromises();
  card().openItem(retry);
  card().revise();
  assert.equal(card().attempt, retry.attempt);
  assert.equal(card().editingWaiting, true);
  assert.equal(card().waiting, true);
  card().setAttempt(next.attempt);
  const editing = card();
  const duplicate = { ...item, id: 'other', attempt: next.attempt };
  assert.equal(editing.hasUnsavedDraft([retry, duplicate], false), true);
  changed();
  await flushPromises();
  const ready = card();
  assert.equal(ready.phase, 'edit');
  assert.equal(ready.editingWaiting, true);
  assert.equal(ready.waiting, false);
  assert.equal(ready.reviewReady, true);
  assert.equal(ready.typedAnswer, true);
  assert.equal(ready.shownReview, null);
  assert.equal(ready.feedback, null);
  assert.equal(ready.attempt, next.attempt);
  assert.equal(await editing.sendTry('stale', true), false);
  ready.showTry(0);
  assert.equal(card().shownReview, feedback);
  assert.equal(card().reviewReady, true);
  card().peek();
  assert.equal(card().shownReview, null);
  card().peek();
  assert.equal(card().shownReview, answered.feedback);
  assert.equal(card().peeking, true);
  assert.equal(card().reviewReady, false);
  card().peek();
  assert.equal(card().attempt, next.attempt);
  assert.equal(card().shownReview, null);
  assert.equal(await card().sendTry(next.attempt, false), false);
  assert.equal(card().attempt, next.attempt);
  assert.equal(card().editingWaiting, true);
  assert.equal(await card().sendTry(next.attempt, false), true);
  assert.equal(card().editingWaiting, false);
  assert.equal(card().phase, 'waiting');
  assert.deepEqual(card().tries, next.earlier);
  assert.equal(card().requestId, 'three');
  assert.deepEqual(calls.slice(2), Array(2).fill(['practice:try', 'one', 'two', { attempt: next.attempt, spoken: false }]));
});

test('leaving or editing during a save never replaces the new draft when the write finishes', async t => {
  const save = deferred();
  const { card } = inbox(t, [], save.promise);
  card().setSentence(item.sentence);
  const pending = card().sendTry(item.attempt, false);
  card().setSentence('New sentence.');
  save.resolve(item);
  assert.ok(await pending);
  assert.equal(card().sentence, 'New sentence.');
  assert.equal(card().sentenceCleared, false);
  assert.equal(card().phase, 'edit');
  assert.deepEqual(card().inbox.items, [item]);
});
