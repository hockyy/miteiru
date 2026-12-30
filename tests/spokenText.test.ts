import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {spokenWord} from '../renderer/components/Meaning/spokenWord';
import type {MeaningContentState} from '../renderer/components/Meaning/MeaningBox/types';
import {deferred, flushPromises, HookHost, loadHooks} from './helpers/reactHookHost';

function entry(reading?: string): MeaningContentState {
  return {id: 'sample', sense: [], content: '', simplified: '', single: [{key: 0, text: '生', reading}]};
}

test('only Japanese homographs use the selected spelling’s own reading', () => {
  const entries = [entry('なま'), entry('せい')];
  entries[1].single.unshift({key: 1, text: '別', reading: 'べつ'});
  assert.equal(spokenWord('ja', '生', entries, 0), 'なま');
  assert.equal(spokenWord('ja', '生', entries, 1), 'せい');
  assert.equal(spokenWord('ja', '生', entries, 2), '生');
  assert.equal(spokenWord('ja', '生', [entry('なま'), entry('なま')], 1), '生');
  assert.equal(spokenWord('ja', '生', [entry('なま'), entry()], 0), '生');
  assert.equal(spokenWord('ja', '生', [], 0), '生');
  for (const lang of ['zh-CN', 'zh-TW', 'yue', 'vi']) assert.equal(spokenWord(lang, '生', entries, 1), '生');
});

function desktop(t: TestContext, liveCaptions?: object) {
  const host = new HookHost();
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const questions: string[] = [];
  const fake = {
    miteiru: {platform: 'win32', liveCaptions},
    miteiruStore: {get: async () => ''},
    confirm: (question: string) => { questions.push(question); return false; },
  };
  Object.defineProperty(globalThis, 'window', {configurable: true, value: fake});
  t.after(() => {
    host.dispose();
    if (original) Object.defineProperty(globalThis, 'window', original);
    else Reflect.deleteProperty(globalThis, 'window');
  });
  return {host, questions};
}

const idle = {state: 'stopped', running: false};
test('caption events supersede old snapshots and stale card subscriptions cannot clear the guard', async t => {
  let pending = deferred<object>();
  let notify: (state: object) => void;
  let fail: () => void;
  let removed = 0;
  const {host} = desktop(t, {
    getState: () => pending.promise,
    onState: (run: typeof notify) => { notify = run; return () => { removed++; }; },
    onError: (run: typeof fail) => { fail = run; return () => { removed++; }; },
  });
  const {useCaptioning} = loadHooks<typeof import('../renderer/hooks/useCaptioning')>('renderer/hooks/useCaptioning.ts', host);
  const read = (active = true) => host.render(() => useCaptioning(active));
  assert.equal(read(), null);
  notify({state: 'starting', running: false});
  pending.resolve(idle);
  await flushPromises();
  assert.equal(read(), true);
  notify(idle);
  assert.equal(read(), false);
  fail();
  assert.equal(read(), true);
  for (const state of [{...idle, running: true}, {...idle, state: 'error'}, {...idle, latestError: 'private'}, {}]) {
    notify(state);
    assert.equal(read(), true);
  }
  notify(idle);
  assert.equal(read(), false);
  const stale = notify;
  assert.equal(read(false), null);
  assert.equal(removed, 2);
  pending = deferred<object>();
  assert.equal(read(), null);
  stale(idle);
  assert.equal(read(), null);
  pending.reject(new Error('private'));
  await flushPromises();
  assert.equal(read(), true);
  stale(idle);
  assert.equal(read(), true);
});

test('an unreadable caption service defaults to a warning', t => {
  const {host} = desktop(t, {onState() { throw new Error('private'); }});
  const {useCaptioning} = loadHooks<typeof import('../renderer/hooks/useCaptioning')>('renderer/hooks/useCaptioning.ts', host);
  assert.equal(host.render(() => useCaptioning(true)), true);
});

test('no speech before caption status, no stale decisions, no private strings in state or prompts', async t => {
  const {host, questions} = desktop(t);
  const input = {lang: 'ja', text: 'private line', active: true, captioning: null as boolean | null, what: 'sentence' as const};
  const pending = deferred<ArrayBuffer>();
  let requests = 0;
  const {useSpokenText} = loadHooks<typeof import('../renderer/hooks/useSpokenText')>('renderer/hooks/useSpokenText.ts', host, {
    invoke: async (command: string) => {
      if (command === 'speech_voices') return [{id: 'private id', name: 'One'}];
      assert.equal(command, 'speech_synthesize');
      requests++;
      return pending.promise;
    },
  });
  const read = () => host.render(() => useSpokenText(input));
  read().listen();
  assert.deepEqual(Object.values(read().actions), [false, false, false, false]);
  assert.equal(requests, 0);
  input.captioning = false;
  read();
  await flushPromises();
  const before = read();
  before.listen(true);
  assert.equal(read().state.speech.speaking, 'slow');
  input.captioning = true;
  const guarded = read();
  assert.deepEqual(guarded.state, {speech: {available: true, speaking: null, failed: false, error: null}});
  before.listen();
  assert.ok(before.actions.listen);
  before.actions.listen.run({});
  guarded.listen();
  assert.equal(requests, 1);
  assert.equal(questions.length, 1);
  assert.match(questions[0], /Live captions/);
  assert.doesNotMatch(JSON.stringify([guarded.state, guarded.actions, questions]), /private/);
  pending.reject(new Error(input.text));
  await flushPromises();
  assert.equal(read().state.speech.error, null);
});
