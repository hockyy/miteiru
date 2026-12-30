import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {LiveCaptionControl} from '../renderer/components/Subtitle/LiveCaptionControl';
import {LiveCaptionSource} from '../renderer/components/Subtitle/LiveCaptionSource';
import {filterCaptionHistory} from '../renderer/components/Subtitle/LiveCaptionHistory';
import {buildLiveCaptionSubtitle} from '../renderer/components/Subtitle/useLiveCaptionSubtitle';
import {defaultPrimarySubtitleStyling} from '../renderer/utils/CJKStyling';
import {maxCaptionApps} from '../renderer/types/liveCaptions';
import type {LiveCaptionDevices, LiveCaptionLevel, LiveCaptionOptions} from '../renderer/types/liveCaptions';
import {alternativeCaptionPackId, CAPTIONS_PACK_ID, captionModel} from '../renderer/utils/languagePacks';
import {deferred, flushPromises, HookHost, loadHooks} from './helpers/reactHookHost';
import {fontStackFor} from '../renderer/utils/fonts';

type Props = React.ComponentProps<typeof LiveCaptionControl>;

const history: Props['history'] = {
  open: false, available: false, entries: [], error: '', setOpen() {}, async clear() {},
};

function render(overrides: Partial<Props> = {}) {
  return renderToStaticMarkup(React.createElement(LiveCaptionControl, {
    supported: true, state: 'stopped', starting: false, running: false, history,
    settingsOpen: false, debugMessages: ['Ready'], refreshIntervalMs: 250,
    onSettingsOpenChange() {}, onRefreshIntervalChange() {}, onToggle() {}, ...overrides,
  }));
}

test('floating font settings are available before and during capture and show a custom family', () => {
  const floatingFont = {value: fontStackFor('Meiryo'), async choose() {}, async preset() {}, failed: false, error: ''};
  assert.doesNotMatch(render({floatingFont}), /Floating caption font/);
  for (const running of [true, false]) {
    const html = render({settingsOpen: true, floatingFont, running, state: running ? 'running' : 'stopped'});
    assert.match(html, /role="combobox" aria-label="Floating caption font".*value="Meiryo"/);
  }
});

test('the player offers history and settings before the first caption without starting a session', () => {
  const closed = render();
  assert.match(closed, /aria-label="Start captions"/);
  assert.match(closed, /aria-label="Caption history"[^>]*aria-expanded="false"/);
  assert.match(closed, /aria-label="Live caption settings"[^>]*aria-expanded="false"/);
  assert.doesNotMatch(closed, /Troubleshooting|No captions yet/);
  const empty = render({history: {...history, open: true, available: true}});
  assert.match(empty, /aria-controls="player-caption-history"/);
  assert.match(empty, /No captions yet/);
  assert.doesNotMatch(empty, /Search caption history/);
  assert.equal(render({supported: false, state: 'unsupported'}), '');
});

test('floating controls only appear during capture and click-through always has a way back', () => {
  const floating = {open: false, busy: false, clickThrough: false, error: '', toggle() {}, setClickThrough() {}};
  assert.doesNotMatch(render({floating}), /Float captions|Click-through/);
  const active = {running: true, state: 'running' as const, settingsOpen: true};
  assert.doesNotMatch(render(active), /Float captions|Click-through/);
  const closed = render({...active, floating});
  assert.match(closed, /aria-label="Float captions"/);
  assert.doesNotMatch(closed, /Click-through/);
  const open = render({...active, floating: {...floating, open: true, clickThrough: true}});
  assert.match(open, /aria-label="Close floating captions"/);
  assert.match(open, /<input type="checkbox" checked="".*Click-through/);
});

test('a stopped session keeps searchable history with the newest quote first', () => {
  const entries = [{id: 1, time: 1000, text: '講嘅'}, {id: 2, time: 2000, text: '唔到'}];
  const player = render({history: {...history, open: true, entries}});
  assert.match(player, /aria-label="Search caption history"[^>]*aria-expanded="false"/);
  assert.match(player, /唔到.*講嘅/);
  assert.doesNotMatch(player, /Clear all/);
});

test('transcript search handles spoken Cantonese and full-width characters without changing the copied lines', () => {
  const rows = ['我哋去邊？', 'ＡＢＣ，こんにちは。', 'abc 嘅意思'].map((text, id) => ({text, id, time: id}));
  assert.deepEqual(filterCaptionHistory(rows, ' 哋 '), [rows[0]]);
  assert.deepEqual(filterCaptionHistory(rows, 'Abc'), [rows[1], rows[2]]);
  assert.deepEqual(filterCaptionHistory(rows, '.*'), []);
  assert.equal(filterCaptionHistory(rows, null), rows);
  assert.equal(filterCaptionHistory(rows, '  '), rows);
});

test('live learning overlays retain their language and fall back to the original line when analysis fails', async () => {
  const caption = '呢幾個字都表達唔到';
  const tokens = [{origin: caption, contextMeaning: 'These words cannot express it'}];
  const spoken = await buildLiveCaptionSubtitle(caption, 'yue', async () => tokens);
  assert.equal(spoken.language, 'yue');
  assert.deepEqual(spoken.lines[0].content, tokens);
  const empty = await buildLiveCaptionSubtitle(caption, 'zh-CN', async () => []);
  assert.equal(empty.language, 'zh-CN');
  assert.equal(empty.lines[0].content, caption);
  const failed = await buildLiveCaptionSubtitle(caption, 'yue', async () => { throw new Error('offline'); });
  assert.equal(failed.lines[0].content, caption);
});

test('only local player captions compact on overflow and stay steady until resize', async t => {
  const host = new HookHost();
  const {LiveCaptionOverlay} = loadHooks('renderer/components/Subtitle/LiveCaptionOverlay.tsx', host);
  const globals = globalThis as Record<string, any>;
  const previous = {window: globals.window, ResizeObserver: globals.ResizeObserver};
  t.after(() => {
    host.dispose();
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globals[key];
      else globals[key] = value;
    }
  });
  let measure: (() => void) | undefined;
  globals.window = new EventTarget();
  globals.ResizeObserver = class {
    constructor(private notify: () => void) {}
    observe() {measure = this.notify;}
    disconnect() {measure = undefined;}
  };
  const tokenizeMiteiru = async () => [];
  const read = (localVideo = false) => host.render(() => LiveCaptionOverlay.type({
    caption: '明日は雨です', lang: 'ja', subtitleStyling: defaultPrimarySubtitleStyling,
    tokenizeMiteiru, localVideo, setMeaning() {}, setRubyCopyContent() {},
  }));
  read();
  await flushPromises();
  assert.equal(read().props.subtitleStyling, defaultPrimarySubtitleStyling);
  const box = {scrollHeight: 200, clientHeight: 210};
  const dataset: Record<string, string> = {};
  const release = read(true).props.ref({firstElementChild: box, dataset});
  measure!();
  assert.equal(dataset.compact, undefined);
  box.scrollHeight = 600;
  measure!();
  assert.equal(dataset.compact, '');
  assert.equal(measure, undefined);
  window.dispatchEvent(new Event('resize'));
  assert.equal(dataset.compact, undefined);
  assert.equal(typeof measure, 'function');
  release();
  window.dispatchEvent(new Event('resize'));
  assert.equal(measure, undefined);
});

test('starting the helper takes priority over its running flag and errors leave retry available', () => {
  const starting = render({state: 'starting', running: true, starting: true});
  assert.match(starting, /aria-label="Starting…"[^>]*disabled/);
  assert.doesNotMatch(starting, /Stop captions/);
  assert.match(render({state: 'running', running: true}), /aria-label="Stop captions"/);
  const failed = render({state: 'error', error: 'Finish system setup.', settingsOpen: true});
  assert.match(failed, /aria-label="Retry captions"/);
  assert.match(failed, /role="alert"[^>]*>Finish system setup\./);
  assert.match(failed, /aria-pressed="true"[^>]*>250 ms</);
  assert.match(failed, /Troubleshooting.*Copy log.*Ready/);
});

const source: NonNullable<Props['source']> = {
  options: {kind: 'apps', ids: []}, loading: false, error: '', canStart: false,
  async refresh() {}, setOptions() {},
  devices: {
    modelReady: true,
    apps: Array.from({length: maxCaptionApps + 1}, (_, index) => ({id: String(index), name: `App ${index}`})),
    microphones: [{id: 'usb', name: 'Desk mic'}],
  },
};

test('local setup requires an explicit selection and exposes missing or unavailable sources', () => {
  assert.doesNotMatch(render({settingsOpen: true}), /Audio source/);
  const setup = render({settingsOpen: true, source});
  assert.match(setup, /Set up captions/);
  assert.match(setup, /Audio source.*Windows.*System audio.*Apps.*Microphone/);
  assert.doesNotMatch(setup, /type="checkbox"[^>]*checked/);
  const unavailable = render({settingsOpen: true, source: {
    ...source, options: {kind: 'apps', ids: ['closed']}, devices: {...source.devices!, modelReady: false},
  }});
  assert.match(unavailable, /SenseVoice Small · Local captions/);
  assert.match(unavailable, /Home → Downloads → Live captions or use Windows Live Captions/);
  assert.doesNotMatch(unavailable, /Reinstall Miteiru/);
  assert.match(unavailable, /Remove unavailable/);
  const loading = render({settingsOpen: true, source: {...source, loading: true}});
  assert.match(loading, /Checking audio sources/);
  assert.doesNotMatch(loading, /type="checkbox"/);
});

test('at the app limit only unselected apps are disabled, and a running mic always offers Stop', () => {
  const ids = source.devices!.apps.slice(0, maxCaptionApps).map(app => app.id);
  const limit = render({settingsOpen: true, source: {...source, canStart: true, options: {kind: 'apps', ids}}});
  assert.equal(limit.match(/type="checkbox"[^>]*checked/g)?.length, maxCaptionApps);
  assert.equal(limit.match(/type="checkbox"[^>]*disabled/g)?.length, 1);
  const mic = render({settingsOpen: true, running: true, state: 'running', source: {
    ...source, options: {kind: 'mic', ids: ['usb']},
  }});
  assert.match(mic, /Stop mic captions/);
  assert.match(mic, /<fieldset disabled="".*Desk mic.*Stop captions to change the source/);
  assert.match(mic, /role="meter" aria-label="Input level"/);
  assert.doesNotMatch(render({source}), /role="meter"/);
  assert.doesNotMatch(render({running: true, state: 'running'}), /role="meter"/);
});

test('only unselected sources have a hover background in either theme', () => {
  for (const dark of [false, true]) {
    const html = renderToStaticMarkup(React.createElement(LiveCaptionSource, {
      dark, disabled: false, source: {...source, options: {kind: 'mic', ids: ['usb']}},
    }));
    const selected = html.match(/<input [^>]*checked=""[^>]*><span class="([^"]+)"/)?.[1] ?? '';
    assert.match(selected, dark ? /bg-white text-slate-950/ : /bg-blue-700 text-white/);
    assert.doesNotMatch(selected, /hover:bg-/);
  }
});

test('a local input reports sound and speech separately and falls quiet if samples stop', t => {
  const host = new HookHost();
  const {LiveCaptionActivity} = loadHooks<typeof import('../renderer/components/Subtitle/LiveCaptionActivity')>(
    'renderer/components/Subtitle/LiveCaptionActivity.tsx', host);
  const globals = globalThis as Record<string, any>;
  const original = globals.window;
  let level: ((value: LiveCaptionLevel) => void) | undefined;
  let caption: ((text: string) => void) | undefined;
  globals.window = {miteiru: {liveCaptions: {
    onLevel(listener: typeof level) {level = listener; return () => {level = undefined;};},
    onCaption(listener: typeof caption) {caption = listener; return () => {caption = undefined;};},
  }}};
  t.after(() => {
    host.dispose();
    if (original === undefined) delete globals.window;
    else globals.window = original;
  });
  t.mock.timers.enable({apis: ['setTimeout']});
  const read = (local = true) => renderToStaticMarkup(host.render(() => LiveCaptionActivity({local})));
  assert.match(read(), /aria-valuenow="0".*Quiet/);
  level!({level: 0.42, speech: false});
  assert.match(read(), /aria-valuenow="42".*Audio/);
  level!({level: 0.79, speech: true});
  assert.match(read(), /aria-valuenow="79".*Voice/);
  t.mock.timers.tick(1000);
  assert.match(read(), /aria-valuenow="0".*Quiet/);
  level!({level: 0.79, speech: true});
  assert.doesNotMatch(read(false), /role="meter"|Receiving captions/);
  assert.equal(level, undefined);
  caption!('表達唔到');
  assert.match(read(false), /Receiving captions/);
  t.mock.timers.tick(1600);
  assert.doesNotMatch(read(false), /Receiving captions/);
  host.dispose();
  assert.equal(caption, undefined);
});

const cantonese = alternativeCaptionPackId('yue')!;

test('the local picker offers Standard and just the alternative for the active language', () => {
  assert.doesNotMatch(render({settingsOpen: true, source}), /Caption model/);
  for (const language of ['yue', 'ja', 'zh']) {
    const packId = alternativeCaptionPackId(language)!;
    const devices = {...source.devices!, modelReady: false, alternativePackId: packId, installedPackIds: [packId]};
    const options: LiveCaptionOptions = {kind: 'system', ids: [], packId};
    const selected = {...source, devices, options, canStart: true};
    const ready = render({settingsOpen: true, source: selected});
    assert.equal(ready.match(/<option /g)?.length, 2);
    assert.match(ready, /Caption model.*SenseVoice Small \(Standard\)/);
    assert.ok(ready.includes(captionModel(packId).label));
    assert.ok(ready.includes(captionModel(packId).description));
    assert.doesNotMatch(ready, /Get the pack/);
    const running = render({running: true, state: 'running', source: selected, settingsOpen: true});
    assert.ok(running.includes(captionModel(packId).label));
    assert.ok(running.includes(captionModel(packId).description));
    const windows = render({settingsOpen: true, source: {...selected, options: {kind: 'windows', ids: []}}});
    assert.doesNotMatch(windows, /Caption model|Get the pack/);
  }
});

test('an installed local alternative can run alone but cannot start after a language change', async t => {
  const host = new HookHost();
  const globals = globalThis as Record<string, any>;
  const original = globals.window;
  t.after(() => {
    host.dispose();
    if (original === undefined) delete globals.window;
    else globals.window = original;
  });
  const {default: useLiveCaptions} = loadHooks<typeof import('../renderer/hooks/useLiveCaptions')>(
    'renderer/hooks/useLiveCaptions.tsx', host);
  const devices: LiveCaptionDevices = {...source.devices!, alternativePackId: cantonese, installedPackIds: []};
  const stopped = {supported: true, running: false, state: 'stopped', latestCaption: '', latestError: ''};
  const started: LiveCaptionOptions[] = [];
  const noop = () => () => {};
  globals.window = {miteiruStore: {get: async (_: string, value: unknown) => value}, miteiru: {platform: 'win32', liveCaptions: {
    getState: async () => stopped, onCaption: noop, onState: noop, onError: noop, onDebug: noop,
    listSources: async () => ({...devices}),
    start: async (options: LiveCaptionOptions) => {
      started.push(options);
      return {...stopped, source: options, state: 'running', running: true};
    },
  }}};
  const read = () => host.render(useLiveCaptions);
  const refresh = async () => {
    read().source!.refresh();
    read();
    await flushPromises();
    return read().source!;
  };
  read();
  await flushPromises();
  const selected: LiveCaptionOptions = {kind: 'mic', ids: ['usb'], packId: cantonese};
  read().source!.setOptions(selected);
  read();
  await flushPromises();
  assert.equal(read().source!.canStart, false);
  await read().toggle();
  devices.installedPackIds = [cantonese];
  devices.alternativePackId = alternativeCaptionPackId('ja');
  const stale = await refresh();
  assert.equal(stale.canStart, false);
  assert.match(render({settingsOpen: true, source: stale}), /Unavailable.*Use Standard/);
  await read().toggle();
  devices.alternativePackId = undefined;
  const unsupported = await refresh();
  assert.equal(unsupported.canStart, false);
  assert.match(render({settingsOpen: true, source: unsupported}), /Use Standard/);
  devices.alternativePackId = cantonese;
  devices.modelReady = false;
  assert.equal((await refresh()).canStart, true);
  assert.deepEqual(started, []);
  await read().toggle();
  assert.deepEqual(started, [selected]);
});

async function checkPackInstall(t: TestContext, packId: string) {
  const host = new HookHost();
  t.after(() => host.dispose());
  const download = deferred();
  let installs = 0;
  let refreshes = 0;
  const pack = {id: packId, title: captionModel(packId).label, state: 'missing', bytes: 150 * 1024 * 1024};
  const other = {...pack, id: packId === cantonese ? CAPTIONS_PACK_ID : cantonese, bytes: 80 * 1024 * 1024};
  const {LiveCaptionPack} = loadHooks<typeof import('../renderer/components/Subtitle/LiveCaptionPack')>(
    'renderer/components/Subtitle/LiveCaptionPack.tsx', host, {
      Channel: class {},
      async invoke(key: string, args: {id: string}) {
        if (key === 'langpack_status') return {packs: [other, {...pack}], running: []};
        assert.equal(key, 'langpack_install');
        assert.equal(args.id, packId);
        installs++;
        await download.promise;
        pack.state = 'installed';
      },
    });
  const onInstalled = () => {refreshes++;};
  const read = () => host.render(() => LiveCaptionPack({dark: false, packId, onInstalled}));
  read();
  await flushPromises();
  const ready = read();
  assert.match(renderToStaticMarkup(ready), /Download · 150 MB/);
  assert.equal(installs, 0);
  const started = ready.props.children[0].props.children[1].props.onClick();
  assert.match(renderToStaticMarkup(read()), /Cancel.*Local captions installation/);
  assert.equal(installs, 1);
  assert.equal(refreshes, 0);
  download.resolve(undefined);
  await started;
  assert.match(renderToStaticMarkup(read()), /Installed\. Checking audio sources/);
  read();
  assert.equal(refreshes, 1);
}

test('the standard pack installs on request and refreshes devices once', t => checkPackInstall(t, CAPTIONS_PACK_ID));
test('a standalone alternative downloads only its own pack', t => checkPackInstall(t, cantonese));
