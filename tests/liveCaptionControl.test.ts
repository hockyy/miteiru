import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {LiveCaptionControl} from '../renderer/components/Subtitle/LiveCaptionControl';
import {filterCaptionHistory} from '../renderer/components/Subtitle/LiveCaptionHistory';
import {buildLiveCaptionSubtitle} from '../renderer/components/Subtitle/useLiveCaptionSubtitle';
import {maxCaptionApps} from '../renderer/types/liveCaptions';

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
  assert.match(unavailable, /SenseVoice Small is missing/);
  assert.match(unavailable, /Reinstall Miteiru or use Windows Live Captions/);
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
});
