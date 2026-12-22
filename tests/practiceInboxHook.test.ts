import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { PracticeItem, PracticeSubmission } from '../main/mcp/practiceInbox';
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
  return { read, calls, changed: () => listener?.(), subscribed: () => !!listener, host };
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
