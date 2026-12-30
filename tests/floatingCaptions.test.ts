import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {flushPromises, HookHost, loadHooks} from './helpers/reactHookHost';
import type {FloatingCaption} from '../renderer/hooks/useFloatingCaptions';
import {DEFAULT_FLOATING_FONT, fontStackFor} from '../renderer/utils/fonts';

async function setup(t: TestContext) {
  const host = new HookHost();
  const globals = globalThis as Record<string, unknown>;
  const original = globals.window;
  let stops = 0;
  const listeners = new Map<string, (message?: {payload: unknown}) => void>();
  const requests: boolean[] = [];
  const sent: FloatingCaption[] = [];
  const store = new Map<string, string>();
  globals.window = {__TAURI_INTERNALS__: {}, miteiru: {liveCaptions: {stop: async () => { stops++; }}},
    miteiruStore: {
      get: async (key: string, fallback: string) => store.get(key) ?? fallback,
      set: async (key: string, value: string) => store.set(key, value),
    }};
  t.after(() => {
    host.dispose();
    if (original === undefined) delete globals.window;
    else globals.window = original;
  });
  const {useFloatingCaptions} = loadHooks<typeof import('../renderer/hooks/useFloatingCaptions')>(
    'renderer/hooks/useFloatingCaptions.ts', host, {
      async invoke(command: string, {open}: {open: boolean}) {
        assert.equal(command, 'set_caption_window');
        if (open) assert.ok(listeners.has('caption-window-ready'));
        requests.push(open);
      },
    }, {
      '@tauri-apps/api/event': {
        async emitTo(target: string, event: string, payload: FloatingCaption) {
          assert.equal(target, 'captions');
          assert.equal(event, 'caption-line');
          sent.push(payload);
        },
      },
      '@tauri-apps/api/webviewWindow': {
        getCurrentWebviewWindow: () => ({
          async listen(name: string, callback: () => void) {
            listeners.set(name, callback);
            return () => listeners.delete(name);
          },
        }),
      },
    },
  );
  const {useFloatingCaptionFont} = loadHooks<typeof import('../renderer/hooks/useFloatingCaptionFont')>(
    'renderer/hooks/useFloatingCaptionFont.ts', host);
  const render = (text = '今日', active = true) => host.render(() => {
    const font = useFloatingCaptionFont(true);
    return useFloatingCaptions(active, {text, lang: 'ja', mic: true}, font);
  });
  render('', false);
  await flushPromises();
  return {render, listeners, requests, sent, stops: () => stops, host, store};
}

test('the pop-out opens on request, replays only the latest line after reload and stops independently of Close', async t => {
  const {render, listeners, requests, sent, stops} = await setup(t);
  assert.equal(render('', false), undefined);
  const control = render()!;
  assert.deepEqual(requests, []);
  control.toggle();
  assert.ok(render()!.busy);
  await flushPromises();
  assert.deepEqual(requests, [true]);
  render('今日は');
  assert.deepEqual(sent, []);
  listeners.get('caption-window-ready')!();
  render('今日は');
  render('今日は');
  assert.deepEqual(sent, [{text: '今日は', lang: 'ja', mic: true, clickThrough: false, fontFamily: DEFAULT_FLOATING_FONT}]);
  render('今日は')!.setClickThrough(true);
  render('今日は晴れ');
  listeners.get('caption-window-ready')!();
  render('今日は晴れ');
  assert.equal(sent.length, 3);
  assert.equal(sent.at(-1)!.clickThrough, true);
  assert.equal(sent.at(-1)!.text, '今日は晴れ');
  listeners.get('caption-window-closed')!();
  assert.equal(render()!.open, false);
  assert.equal(render()!.clickThrough, false);
  assert.equal(stops(), 0);
  assert.equal(listeners.size, 0);
  render()!.toggle();
  render();
  await flushPromises();
  listeners.get('caption-window-stop')!();
  assert.equal(stops(), 1);
  render('', false);
  assert.deepEqual(requests, [true, true, false]);
  assert.equal(listeners.size, 0);
});

test('font changes update an unchanged line, persist without reopening and reject arbitrary window input', async t => {
  const {render, listeners, requests, sent, store} = await setup(t);
  render()!.toggle();
  render();
  await flushPromises();
  listeners.get('caption-window-ready')!();
  render();
  assert.equal(sent.at(-1)!.fontFamily, DEFAULT_FLOATING_FONT);
  listeners.get('caption-window-font')!({payload: 'Nunito'});
  await flushPromises();
  render();
  const family = fontStackFor('Nunito Variable');
  assert.equal(sent.at(-1)!.fontFamily, family);
  assert.equal(sent.at(-1)!.text, '今日');
  assert.equal(store.get('captions.floatingFont'), family);
  listeners.get('caption-window-font')!({payload: 'not a preset'});
  await flushPromises();
  render();
  assert.equal(store.get('captions.floatingFont'), family);
  assert.equal(sent.length, 2);
  assert.deepEqual(requests, [true]);
});

test('leaving while the display is connecting cancels the open request', async t => {
  const {render, listeners, requests} = await setup(t);
  render()!.toggle();
  render();
  render('', false);
  await flushPromises();
  assert.deepEqual(requests, []);
  assert.equal(listeners.size, 0);
});

test('a display that never becomes ready times out and can be retried', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const {render, requests} = await setup(t);
  render()!.toggle();
  render();
  await flushPromises();
  t.mock.timers.tick(10001);
  assert.match(render()!.error, /didn’t connect/);
  assert.deepEqual(requests, [true, false]);
  render()!.toggle();
  assert.equal(render()!.error, '');
  await flushPromises();
  render('', false);
  assert.deepEqual(requests, [true, false, true, false]);
});
