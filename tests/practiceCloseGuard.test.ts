import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {captionCloseState, guardPracticeClose} from '../renderer/utils/practiceCloseGuard';
import {AppControls} from '../renderer/utils/appControls';

const tick = () => new Promise<void>(resolve => setImmediate(resolve));

test('stopped captions still guard ephemeral history across navigation', () => {
  assert.equal(captionCloseState({running: false, state: 'stopped', hasHistory: true}), 'history');
  assert.equal(captionCloseState({running: false, state: 'starting'}), 'active');
  assert.equal(captionCloseState({running: true, state: 'error'}), 'active');
  assert.equal(captionCloseState({running: false, state: 'stopped', hasHistory: false}), 'idle');
});

test('draft state follows committed scopes, including edits whose description is unchanged', () => {
  const registry = new AppControls();
  const owner = Symbol();
  const seen: boolean[] = [];
  const unsubscribe = registry.onDraftChange(() => seen.push(registry.hasUnsavedWork()));
  const scope = {scope: 'practice', dirty: 'unsent answer', state: {}, actions: {}};
  registry.register(owner, scope);
  registry.register(owner, {...scope});
  registry.register(owner, null);
  unsubscribe();
  registry.register(owner, scope);
  assert.deepEqual(seen, [true, true, false]);
});

function setup() {
  const calls: string[] = [];
  let fire: (() => void) | undefined;
  let notify: () => void;
  const state = {pending: false, allow: false, flush: async () => {}, close: async () => {}};
  const cleanup = guardPracticeClose({
    listen: async handler => {
      calls.push('hold');
      fire = handler;
      return () => { calls.push('release'); fire = undefined; };
    },
    subscribe: fn => { notify = fn; return () => { notify = () => {}; }; },
    pending: () => state.pending,
    ask: () => { calls.push('ask'); return state.allow; },
    flush: async () => { calls.push('flush'); await state.flush(); },
    close: async () => { calls.push('normal close'); await state.close(); },
    failed: () => { calls.push('error'); },
  });
  return {
    calls, state, cleanup, fire: () => fire?.(),
    change: (busy: boolean) => { state.pending = busy; notify(); },
  };
}

test('the normal close path is unchanged while idle and leaving Practice cannot discard paid work', async () => {
  const guard = setup();
  assert.deepEqual(guard.calls, []);
  guard.change(true);
  guard.fire();
  await tick();
  assert.deepEqual(guard.calls, ['hold', 'ask']);
  guard.change(false);
  await tick();
  guard.fire();
  assert.deepEqual(guard.calls, ['hold', 'ask', 'release']);
  guard.cleanup();
});

test('a confirmed close drains the writers and requests one normal close', async () => {
  const guard = setup();
  guard.change(true);
  guard.state.allow = true;
  guard.fire();
  guard.fire();
  await tick();
  assert.deepEqual(guard.calls, ['hold', 'ask', 'flush', 'release', 'normal close']);
  assert.equal(guard.calls.filter(v => v === 'normal close').length, 1);
  guard.cleanup();
});

test('native close rejection restores the guard for the next attempt', async () => {
  const guard = setup();
  guard.change(true);
  guard.state.allow = true;
  guard.state.close = async () => { throw new Error('close unavailable'); };
  guard.fire();
  await tick();
  assert.deepEqual(guard.calls, ['hold', 'ask', 'flush', 'release', 'normal close', 'error', 'hold']);
  guard.state.allow = false;
  guard.fire();
  await tick();
  assert.equal(guard.calls.at(-1), 'ask');
  guard.cleanup();
});

test('a save failure or a change behind the prompt keeps the window open', async () => {
  const guard = setup();
  guard.change(true);
  guard.state.allow = true;
  guard.state.flush = async () => { throw new Error('save failed'); };
  guard.fire();
  await tick();
  assert.deepEqual(guard.calls, ['hold', 'ask', 'flush', 'error']);
  guard.state.flush = async () => guard.change(true);
  guard.fire();
  await tick();
  assert.deepEqual(guard.calls, ['hold', 'ask', 'flush', 'error', 'ask', 'flush']);
  guard.cleanup();
});
