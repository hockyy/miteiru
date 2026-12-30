import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import type {Track} from '../main/subtitling/types';
import {toSrt, watchTracks} from '../renderer/utils/subtitling';
import {deferred, flushPromises, HookHost, loadHooks} from './helpers/reactHookHost';

/** Hold individual IPC replies after the backend has received them, without opening a window or a profile. */
async function editor(t: TestContext) {
  const host = new HookHost();
  const {useSubtitling} = loadHooks<typeof import('../renderer/hooks/useSubtitling')>('renderer/hooks/useSubtitling.ts', host);
  const globals = globalThis as Record<string, unknown>;
  const original = globals.window;
  const writes: string[][] = [];
  const moves: unknown[][] = [];
  const saved = new Map([['one:ja', 'あ']]);
  const holds = {write: [] as Promise<void>[], go: [] as Promise<void>[], open: [] as Promise<void>[]};
  let place = {line: 'one', track: 'ja' as Track};
  let notify: (change: {clip: string; line: string; lang: 'en' | 'id'; covered: boolean}) => Promise<void>;
  let reviewed = false;
  const row = (id: string) => ({
    id, ja: {text: saved.get(id + ':ja') ?? ''},
    translations: {en: {text: saved.get(id + ':en') ?? '', covered: reviewed ? 1 : 0}, id: {text: saved.get(id + ':id') ?? ''}},
  });
  const summary = (id: string) => {
    const draft = (track: Track) => ({subtitle: saved.get(id + ':' + track) ?? ''});
    return {id, startMs: 0, endMs: 850, drafts: {ja: draft('ja'), en: draft('en'), id: draft('id')}};
  };
  globals.window = Object.assign(new EventTarget(), {backend: {
    on: (_channel: string, listener: typeof notify) => { notify = listener; },
    async invoke(channel: string, clip: string, line: string, track: Track, ...args: unknown[]) {
      if (channel === 'subtitling:shelf') return {clips: []};
      if (channel === 'subtitling:open') {
        const view = {id: clip, line: row(place.line), track: place.track, lines: [summary('one'), summary('two')]};
        await holds.open.shift();
        return view;
      }
      if (channel === 'subtitling:write') {
        const value = String(args[0]);
        writes.push([line, track, value]);
        await holds.write.shift();
        saved.set(line + ':' + track, value);
      } else {
        assert.equal(channel, 'subtitling:go');
        moves.push([line, track, ...args]);
        place = {line, track};
        if (args[0]) saved.set(line + ':ja', '');
      }
      const update = {line: row(line), summary: summary(line)};
      if (channel === 'subtitling:go') await holds.go.shift();
      return update;
    },
  }});
  t.after(() => {
    host.dispose();
    if (original === undefined) delete globals.window;
    else globals.window = original;
  });
  const read = () => host.render(useSubtitling);
  await read().openClip('clip');
  const hold = (name: keyof typeof holds) => {
    const gate = deferred<void>();
    holds[name].push(gate.promise);
    return gate;
  };
  const review = (covered = false) => { reviewed = true; return notify({clip: 'clip', line: 'one', lang: 'en', covered}); };
  return {read, hold, review, saved, moves, writes, get place() { return place; }};
}

test('autosave and a line change share one writer and include keys typed while it saves', async t => {
  const e = await editor(t);
  const first = e.hold('write');
  e.read().edit('あい');
  const saving = e.read().flush();
  const next = e.read().go('two', 'ja');
  e.read().edit('あいう');
  assert.equal(e.read().saveState, 'saving');
  assert.equal(e.moves.length, 0);
  first.resolve();
  await Promise.all([saving, next]);
  assert.deepEqual(e.writes, [['one', 'ja', 'あい'], ['one', 'ja', 'あいう']]);
  assert.deepEqual(e.moves, [['two', 'ja']]);
  assert.deepEqual([e.read().clip?.line.id, e.read().text, e.read().saveState], ['two', '', 'saved']);
});

test('undoing during a write restores the original text before closing the clip', async t => {
  const e = await editor(t);
  const first = e.hold('write');
  e.read().edit('あい');
  const closing = e.read().closeClip();
  e.read().edit('あ');
  assert.equal(e.read().saveState, 'saving');
  first.resolve();
  assert.equal(await closing, true);
  assert.deepEqual(e.writes, [['one', 'ja', 'あい'], ['one', 'ja', 'あ']]);
  assert.equal(e.read().clip, null);
  await e.read().openClip('clip');
  assert.equal(e.read().text, 'あ');
});

test('a last keystroke while switching tracks updates the old track and survives the navigation reply', async t => {
  const e = await editor(t);
  const wait = e.hold('go');
  const move = e.read().go('one', 'en');
  await flushPromises();
  e.read().edit('あい');
  wait.resolve();
  await move;
  assert.deepEqual(e.writes, [['one', 'ja', 'あい']]);
  assert.deepEqual([e.read().clip?.track, e.read().clip?.line.ja.text, e.read().text], ['en', 'あい', '']);
  await e.read().go('one', 'ja', true);
  assert.deepEqual(e.moves, [['one', 'en'], ['one', 'ja', true]]);
  assert.equal(e.read().text, '');
});

test('a failed follow-up save keeps the latest attempt open for another try', async t => {
  const e = await editor(t);
  const first = e.hold('write');
  const second = e.hold('write');
  e.read().edit('あい');
  const moving = e.read().go('two', 'ja');
  e.read().edit('あいう');
  first.resolve();
  await flushPromises();
  second.reject(new Error('Disk full'));
  assert.equal(await moving, null);
  assert.deepEqual([e.moves.length, e.read().text, e.read().saveState], [0, 'あいう', 'failed']);
  await e.read().go('two', 'ja');
  assert.equal(e.saved.get('one:ja'), 'あいう');
  assert.equal(e.read().clip?.line.id, 'two');
});

test('Watch and SRT see the last key before a rerender and keep both translations separate', async t => {
  const e = await editor(t);
  await e.read().go('one', 'en');
  e.read().edit('Wait!');
  await e.read().go('one', 'id');
  const desk = e.read();
  const first = e.hold('write');
  desk.edit('Tunggu');
  const watching = desk.savedClip();
  const exporting = desk.savedClip();
  desk.edit('Tunggu!');
  first.resolve();
  const [watch, save] = await Promise.all([watching, exporting]);
  assert.ok(watch && save);
  assert.deepEqual(watchTracks(watch.lines, 'id'), ['ja', 'id']);
  assert.deepEqual(watchTracks(watch.lines, 'en'), ['ja', 'en']);
  assert.equal(toSrt(save.lines, 'id'), '1\n00:00:00,000 --> 00:00:00,850\nTunggu!\n');
  assert.equal(toSrt(save.lines, 'en'), '1\n00:00:00,000 --> 00:00:00,850\nWait!\n');
  assert.equal(toSrt(desk.clip!.lines, 'id'), '', 'the rendered timeline is still stale');
});

test('a failed save or closing clip cancels pending playback and export', async t => {
  const e = await editor(t);
  const first = e.hold('write');
  e.read().edit('あい');
  const failed = e.read().savedClip();
  first.reject(new Error('Disk full'));
  assert.equal(await failed, null);
  assert.equal(e.read().saveState, 'failed');
  const second = e.hold('write');
  const pending = e.read().savedClip();
  const closing = e.read().closeClip();
  second.resolve();
  assert.equal(await pending, null);
  assert.equal(await closing, true);
});

test('a review for the previous line cannot change the saved location during navigation', async t => {
  const e = await editor(t);
  const wait = e.hold('go');
  const moving = e.read().go('two', 'en');
  await flushPromises();
  await e.review();
  wait.resolve();
  await moving;
  assert.deepEqual(e.moves, [['two', 'en']]);
  assert.deepEqual(e.place, {line: 'two', track: 'en'});
  assert.deepEqual([e.read().clip?.line.id, e.read().clip?.track], ['two', 'en']);
});

test('a review on another track identifies its language without announcing covered replies', async t => {
  const e = await editor(t);
  await e.review(true);
  assert.equal(e.read().arrived, null);
  await e.review();
  assert.equal(e.read().arrived?.lang, 'en');
  await e.read().go('one', 'en');
  e.read();
  assert.equal(e.read().arrived, null);
  await e.review();
  assert.equal(e.read().arrived, null);
});

test('an active review refresh leaves the draft alone and a late reply cannot reopen a retried answer', async t => {
  const e = await editor(t);
  e.read().edit('あい');
  await e.review();
  assert.deepEqual([e.read().text, e.read().saveState, e.read().clip?.line.translations.en.covered], ['あい', 'saving', 1]);
  await e.read().flush();
  const late = e.hold('open');
  const arriving = e.review();
  await e.read().go('one', 'ja', true);
  late.resolve();
  await arriving;
  assert.deepEqual([e.read().clip?.line.ja.text, e.read().text], ['', '']);
  assert.deepEqual(e.moves, [['one', 'ja', true]]);
});
