import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {flushPromises, HookHost, loadHooks} from './helpers/reactHookHost';

/** The native player and the clip hook, with only Tauri and the stage supplied by the test. */
function setup(t: TestContext) {
  const host = new HookHost();
  const globals = globalThis as Record<string, unknown>;
  const stubs = {
    document: {documentElement: {classList: {add() {}, remove() {}}, style: {removeProperty() {}}}},
    window: new EventTarget(),
    ResizeObserver: class {observe() {} disconnect() {}},
  };
  const original = new Map(Object.keys(stubs).map(key => [key, globals[key]]));
  Object.assign(globals, stubs);
  t.after(() => {
    host.dispose();
    for (const [key, value] of original) {
      if (value === undefined) delete globals[key];
      else globals[key] = value;
    }
  });
  const stage = () => ({getBoundingClientRect: () => ({left: 0, top: 0, width: 360, height: 640})} as HTMLElement);
  const events: ((event: {payload: object}) => void)[] = [];
  const {useClipPlayer} = loadHooks<typeof import('../renderer/hooks/useClipPlayer')>('renderer/hooks/useClipPlayer.ts', host,
    {invoke: async () => {}}, {'@tauri-apps/api/webviewWindow': {getCurrentWebviewWindow: () => ({
      listen: async (_name: string, handler: typeof events[number]) => { events.push(handler); return () => {}; },
    })}});
  const ready = (i: number) => events[i]({payload: {type: 'property', name: 'duration', value: '42'}});
  // Record the first render too. The page can mark a cue heard before a later effect resets the player.
  const read = (video: string | null) => {
    const phases: string[] = [];
    const player = host.render(() => {
      const current = useClipPlayer(video);
      phases.push(current.phase);
      return current;
    });
    return {...player, phases};
  };
  return {read, ready, stage};
}

test('returning from the shelf waits for the new clip before the first line can play', async t => {
  const {read, ready, stage} = setup(t);
  read('one').setStage(stage());
  assert.equal(read('one').phase, 'opening');
  await flushPromises();
  ready(0);
  assert.equal(read('one').phase, 'ready');
  read(null).setStage(null);
  read(null);
  const second = read('two');
  assert.deepEqual(second.phases, ['opening']);
  second.setStage(stage());
  assert.ok(read('two').phases.every(phase => phase === 'opening'));
  await flushPromises();
  ready(0);
  assert.equal(read('two').phase, 'opening', 'a disposed player cannot open the next clip');
  ready(1);
  assert.equal(read('two').phase, 'ready');
});

test('changing the video or remounting the stage cannot inherit readiness for a single render', async t => {
  const {read, ready, stage} = setup(t);
  read('one').setStage(stage());
  read('one');
  await flushPromises();
  ready(0);
  assert.equal(read('one').phase, 'ready');
  assert.ok(read('two').phases.every(phase => phase === 'opening'));
  await flushPromises();
  ready(1);
  const second = read('two');
  assert.equal(second.phase, 'ready');
  second.setStage(stage());
  assert.ok(read('two').phases.every(phase => phase === 'opening'));
  await flushPromises();
  ready(2);
  assert.equal(read('two').phase, 'ready');
});
