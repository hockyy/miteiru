import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import type {CaptionShareStatus} from '../renderer/hooks/useCaptionSharing';
import {deferred, flushPromises, HookHost, loadHooks} from './helpers/reactHookHost';

const off: CaptionShareStatus = {
  discovery: 'off',
  active: false, sessionId: null, localUrl: null, phoneUrl: null, obsUrl: null, tailscaleIp: null, translationTarget: null,
  analysis: false, subscribers: {transcript: 0, analysis: 0, translations: {}}, audience: 0, reason: null,
};
const on = (patch: Partial<CaptionShareStatus> = {}): CaptionShareStatus => ({
  ...off, active: true, sessionId: 's1', localUrl: 'http://127.0.0.1:4100/viewer', obsUrl: 'http://127.0.0.1:4100/obs', ...patch,
});

// A synthetic native side. No listener, capture, network or translation runs here.
function setup(t: TestContext, settings: Record<string, string> = {}) {
  const calls: [string, unknown][] = [];
  const replies: Record<string, (args: any) => unknown> = {
    caption_share_status: () => off, caption_share_addresses: () => ['100.64.0.7'],
    caption_share_start: args => on(args), caption_share_stop: () => off, caption_share_revoke: () => on({sessionId: 's2'}),
    caption_share_pair_code: () => ({code: '482913', expiresAtMs: Date.now() + 120_000}),
  };
  let emit: (status: CaptionShareStatus) => void = () => {};
  let unlistened = 0;
  const invoke = async (command: string, args?: unknown) => {
    calls.push([command, args]);
    return replies[command](args);
  };
  const webview = {getCurrentWebviewWindow: () => ({listen: async (_event: string, handler: (event: {payload: CaptionShareStatus}) => void) => {
    emit = payload => handler({payload});
    return () => { unlistened++; };
  }})};
  const globals = globalThis as Record<string, any>;
  const previous = globals.window;
  const confirms: string[] = [];
  let approve = false;
  const captions = {running: false, state: 'stopped', supported: true, latestCaption: '', latestError: '', source: {kind: 'mic', ids: ['m']}};
  const starts: unknown[] = [];
  const nothing = () => () => {};
  globals.window = {
    __TAURI_INTERNALS__: {}, miteiruStore: {get: async (key: string, value: unknown) => settings[key] ?? value},
    confirm: (text: string) => { confirms.push(text); return approve; },
    miteiru: {platform: 'win32', liveCaptions: {
      getState: async () => captions, listSources: async () => ({apps: [], microphones: [{id: 'm', name: 'Mic'}], modelReady: true}),
      getHistory: async () => [], start: async (options: unknown) => { starts.push(options); return captions; }, stop: async () => captions,
      onState: nothing, onCaption: nothing, onError: nothing, onDebug: nothing,
    }},
  };
  const host = new HookHost();
  t.after(() => {
    host.dispose();
    if (previous === undefined) delete globals.window;
    else globals.window = previous;
  });
  const load = <T>(file: string) => loadHooks<T>(file, host, {invoke}, {'@tauri-apps/api/webviewWindow': webview});
  return {
    host, load, calls, replies, confirms, starts, commands: () => calls.map(([command]) => command),
    emit: (status: CaptionShareStatus) => emit(status), allow: () => { approve = true; }, unlistened: () => unlistened,
  };
}

async function hook(t: TestContext, settings?: Record<string, string>) {
  const app = setup(t, settings);
  const {useCaptionSharing} = app.load<typeof import('../renderer/hooks/useCaptionSharing')>('renderer/hooks/useCaptionSharing.ts');
  const read = () => app.host.render(() => useCaptionSharing())!;
  read();
  await flushPromises();
  return {...app, read};
}

const key = {'openrouter.apiKey': 'private-key', 'openrouter.model': 'model'};

test('opening Miteiru only reads the status, and extras never carry into another session', async t => {
  const {read, commands, calls, emit, host, unlistened} = await hook(t, key);
  assert.deepEqual(commands(), ['caption_share_status']);
  assert.equal(read().ready, true);
  read().setOptions({tailscaleIp: '100.64.0.7', translationTarget: 'ja', analysis: true});
  assert.equal(await read().start(), true);
  assert.deepEqual(calls.at(-1), ['caption_share_start', {tailscaleIp: '100.64.0.7', translationTarget: 'ja', analysis: true}]);
  const safe = {tailscaleIp: null, translationTarget: null, analysis: false};
  assert.deepEqual(read().options, safe);
  read().setOptions({analysis: true});
  emit(off);
  assert.deepEqual(read().options, safe);
  host.dispose();
  await flushPromises();
  assert.equal(unlistened(), 1);
});

test('discovery stays off until explicitly requested for the same Tailscale session', async t => {
  const {read, replies, calls, emit} = await hook(t);
  emit(on());
  assert.equal(await read().discovery(true, 's1'), false);
  const remote = on({phoneUrl: 'http://100.65.2.1:51234/viewer', tailscaleIp: '100.65.2.1'});
  emit(remote);
  replies.caption_share_discovery = ({enabled}) => ({...remote, discovery: enabled ? 'visible' : 'off'});
  assert.equal(await read().discovery(true, 'old'), false);
  assert.equal(await read().discovery(true, 's1'), true);
  assert.deepEqual(calls.at(-1), ['caption_share_discovery', {enabled: true, sessionId: 's1'}]);
  assert.equal(read().status.discovery, 'visible');
  assert.equal(await read().discovery(false, 's1'), true);
  assert.equal(read().status.active, true);
  assert.equal(read().status.discovery, 'off');
});

test('the prompt names the address, the paid service and the microphone, and matches what starts', async t => {
  const {read, calls} = await hook(t, key);
  const plain = read().startPrompt();
  assert.match(plain, /Only apps on this PC can connect/);
  assert.match(plain, /microphone/);
  assert.doesNotMatch(plain, /Paid|OpenRouter|Tailscale/);
  const options = {tailscaleIp: '100.64.0.7', translationTarget: 'zh-Hant', analysis: true} as const;
  const full = read().startPrompt(options);
  assert.match(full, /100\.64\.0\.7/);
  assert.match(full, /Paid: finished lines go to OpenRouter to translate into Mandarin \(Traditional\)/);
  assert.doesNotMatch(full, /private-key/);
  await read().start(options);
  assert.deepEqual(calls.at(-1)?.[1], options);
});

test('paid translation cannot start without a saved key and model', async t => {
  const {read, commands} = await hook(t, {'openrouter.apiKey': 'private-key'});
  assert.equal(read().canTranslate, false);
  assert.equal(await read().start({translationTarget: 'en'}), false);
  assert.match(read().error, /Save an OpenRouter key and model/);
  assert.ok(!commands().includes('caption_share_start'));
  assert.equal(await read().start(), true);
});

test('stop overtakes a stuck start, and its late reply cannot show a stopped share as running', async t => {
  const {read, replies, emit} = await hook(t);
  const slow = deferred<CaptionShareStatus>();
  replies.caption_share_start = () => slow.promise;
  const starting = read().start();
  await flushPromises();
  assert.equal(read().busy, 'start');
  emit(on());
  replies.caption_share_stop = () => { emit(off); return off; };
  assert.equal(await read().stop(), true);
  slow.resolve(on());
  await starting;
  assert.equal(read().status.active, false);
  assert.equal(read().busy, null);
  replies.caption_share_stop = () => { throw 'private system text'; };
  assert.equal(await read().stop(), false);
  assert.match(read().error, /Close Miteiru to end it/);
  assert.doesNotMatch(read().error, /private system/);
});

test('stopping while a start is still reading settings starts nothing', async t => {
  const {read, commands} = await hook(t, key);
  const slow = deferred<string>();
  window.miteiruStore.get = (async () => slow.promise) as typeof window.miteiruStore.get;
  const starting = read().start({translationTarget: 'en'});
  await flushPromises();
  assert.equal(await read().stop(), true);
  slow.resolve('saved');
  assert.equal(await starting, false);
  assert.ok(!commands().includes('caption_share_start'));
  assert.equal(read().error, '');
  assert.equal(read().busy, null);
});

test('a start that reaches the server after Stop is stopped again', async t => {
  const {read, replies, emit, commands} = await hook(t);
  const slow = deferred<CaptionShareStatus>();
  let native = off;
  replies.caption_share_status = () => native;
  replies.caption_share_start = () => slow.promise;
  replies.caption_share_stop = () => native = off;
  const starting = read().start();
  await flushPromises();
  await read().stop();
  // The server handled Stop first, so this session is really running.
  native = on();
  emit(native);
  slow.resolve(native);
  assert.equal(await starting, false);
  assert.equal(native.active, false);
  assert.equal(read().status.active, false);
  assert.equal(commands().filter(command => command === 'caption_share_stop').length, 2);
});

test('a reply that crosses an event reads the current status instead of guessing', async t => {
  const {read, replies, emit, commands} = await hook(t);
  const viewer = on({subscribers: {transcript: 1, analysis: 0, translations: {}}});
  replies.caption_share_status = () => viewer;
  replies.caption_share_start = () => { emit(off); return on(); };
  assert.equal(await read().start(), true);
  assert.equal(commands().at(-1), 'caption_share_status');
  assert.equal(read().status.subscribers.transcript, 1);
});

test('a code that arrives for an earlier session is never shown', async t => {
  const {read, replies, emit} = await hook(t);
  await read().start();
  for (const next of [on({sessionId: 's2'}), off]) {
    const slow = deferred<{code: string; expiresAtMs: number}>();
    replies.caption_share_pair_code = () => slow.promise;
    const pairing = read().pair();
    await flushPromises();
    emit(next);
    slow.resolve({code: '111222', expiresAtMs: Date.now() + 120_000});
    assert.equal(await pairing, false);
    assert.equal(read().code, null);
  }
});

test('a code disappears when it expires, when viewers are disconnected and when sharing stops', async t => {
  t.mock.timers.enable({apis: ['setTimeout', 'Date'], now: 1_000});
  const {read, emit} = await hook(t);
  await read().start();
  await read().pair();
  assert.deepEqual(read().code, {value: '482913', expiresAtMs: 121_000});
  emit(on({subscribers: {transcript: 1, analysis: 0, translations: {}}}));
  assert.ok(read().code, 'another viewer returning must not hide a new code');
  t.mock.timers.tick(119_999);
  assert.ok(read().code);
  t.mock.timers.tick(1);
  assert.equal(read().code, null);
  await read().pair();
  await read().revoke();
  assert.equal(read().code, null);
  assert.equal(read().status.active, true);
  await read().pair();
  emit(off);
  assert.equal(read().code, null);
});

test('an unavailable Tailscale address is dropped instead of being used', async t => {
  const {read, replies} = await hook(t);
  read().setOptions({tailscaleIp: '100.64.0.7'});
  await read().refresh();
  assert.equal(read().options.tailscaleIp, '100.64.0.7');
  replies.caption_share_addresses = () => [];
  await read().refresh();
  assert.equal(read().options.tailscaleIp, null);
});

async function bar(t: TestContext, settings?: Record<string, string>) {
  const app = setup(t, settings);
  const {CaptionShareStatusBar} = app.load<typeof import('../renderer/components/Subtitle/CaptionSharing')>('renderer/components/Subtitle/CaptionSharing.tsx');
  const tree = () => app.host.render(() => CaptionShareStatusBar({}));
  const page = () => {
    const html = renderToStaticMarkup(React.createElement(React.Fragment, null, tree()));
    // Effects of the static children belong to no mounted component.
    Reflect.get(app.host, 'effects').length = 0;
    return html;
  };
  const click = (label: string) => {
    const find = (node: React.ReactNode): React.ReactElement<any> | undefined => {
      if (!React.isValidElement<any>(node)) return;
      if (node.type === 'button' && renderToStaticMarkup(node).includes(label)) return node;
      const {children} = node.props as {children?: React.ReactNode};
      for (const child of React.Children.toArray(children)) {
        const hit = find(child);
        if (hit) return hit;
      }
    };
    find(tree())!.props.onClick();
  };
  page();
  await flushPromises();
  return {...app, page, click, text: () => page().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')};
}

test('every page shows a running share with Stop, even without captions, and explains one that ended', async t => {
  const {text, emit, click, commands, replies} = await bar(t);
  assert.equal(text().trim(), '');
  emit(on({translationTarget: 'en', subscribers: {transcript: 2, analysis: 0, translations: {en: 1}}}));
  assert.match(text(), /Sharing captions · 2 viewers · Paid English translation/);
  replies.caption_share_stop = () => { throw 'x'; };
  click('Stop');
  await flushPromises();
  assert.ok(commands().includes('caption_share_stop'));
  assert.match(text(), /Close Miteiru to end it/);
  emit({...off, reason: 'The selected Tailscale address is unavailable.'});
  assert.match(text(), /Caption sharing stopped\. The selected Tailscale address is unavailable\./);
  click('OK');
  assert.equal(text().trim(), '');
  emit(on());
  emit(off);
  assert.equal(text().trim(), '', 'an ordinary stop needs no notice');
});

test('the window starts private, explains paid translation and puts OBS setup off air first', async t => {
  const {text, page, emit, click, commands} = await bar(t);
  emit(on());
  click('Manage');
  let shown = text();
  assert.match(shown, /Only this PC can connect/);
  assert.ok(shown.indexOf('/viewer') < shown.indexOf('Interact') && shown.indexOf('Interact') < shown.indexOf('/obs'));
  assert.match(shown, /Do this off air/);
  assert.match(shown, /Pairing ends when you stop sharing/);
  assert.doesNotMatch(shown, /On your phone/);
  assert.doesNotMatch(shown, /Make discoverable/);
  assert.ok(!commands().includes('caption_share_pair_code'), 'a code must be asked for');
  assert.doesNotMatch(page(), /(?:code|token|key)=/i);
  emit(on({tailscaleIp: '100.64.0.7', phoneUrl: 'http://100.64.0.7:4100/viewer'}));
  assert.match(text(), /On your phone.*http:\/\/100\.64\.0\.7:4100\/viewer/);
  assert.match(text(), /Miteiru for iPhone.*Find Nearby.*Make discoverable/);
  emit(on({tailscaleIp: '100.64.0.7', phoneUrl: 'http://100.64.0.7:4100/viewer', discovery: 'visible'}));
  assert.match(text(), /Stop discovery/);
  assert.match(text(), /Nearby discovery on/);
  emit(off);
  shown = text();
  assert.match(shown, /Sharing is off until you start it here/);
  assert.match(shown, /Save an OpenRouter key and model in Settings → AI/);
  assert.match(page(), /type="radio"[^>]*checked=""/);
  assert.doesNotMatch(page(), /type="checkbox"[^>]*checked=""/);
});

test('mic captions ask again while sharing is on, and refusing starts nothing', async t => {
  const app = setup(t);
  const {default: useLiveCaptions} = app.load<typeof import('../renderer/hooks/useLiveCaptions')>('renderer/hooks/useLiveCaptions.tsx');
  const read = () => app.host.render(() => useLiveCaptions('ja'));
  const settle = async () => { read(); await flushPromises(); read(); await flushPromises(); return read(); };
  let captions = await settle();
  captions.source!.setOptions({kind: 'mic', ids: ['m']});
  captions = await settle();
  assert.equal(captions.source!.canStart, true);
  app.emit(on());
  captions = await settle();
  await captions.toggle();
  assert.match(app.confirms[0], /Paired viewers will see what your microphone picks up/);
  assert.deepEqual(app.starts, []);
  app.allow();
  await captions.toggle();
  assert.equal(app.starts.length, 1);
  app.emit(off);
  captions = await settle();
  await captions.toggle();
  assert.equal(app.confirms.length, 2, 'no extra question when nothing is shared');
});
