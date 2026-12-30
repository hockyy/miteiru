import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {HookHost, loadHooks} from './helpers/reactHookHost';
import {Line} from '../renderer/components/Subtitle/DataStructures';
import {activeVideoLines, translationWord, waitForPlayer} from '../renderer/utils/videoAppControls';
import type {TrackSelection} from '../renderer/components/Utils/MediaTrackSelectionModal';
import type {MediaTrack} from '../renderer/types/media';
import type {UserDictionaryEntry} from '../renderer/hooks/useUserDictionary';

function video(t: TestContext, {paidNotice, entries = [], loaded = true, saveError}: {
  paidNotice?: string;
  entries?: UserDictionaryEntry[];
  loaded?: boolean;
  saveError?: string;
} = {}) {
  const host = new HookHost();
  t.after(() => host.dispose());
  Object.assign(host.react, {useId: () => 'fixture'});
  const controls = loadHooks<typeof import('./helpers/videoControlsFixture')>('tests/helpers/videoControlsFixture.ts', host);
  const {appControls} = controls;
  appControls.register(Symbol(), {scope: 'app', state: {view: 'video'}, actions: {}});
  const {instance} = appControls.inspect();
  let rate = 1;
  let level = 1;
  const player = {
    playbackRate: (value = rate) => rate = value,
    volume: (value = level) => level = value,
  };
  const tracks: MediaTrack[] = [
    {type: 'subtitle', index: 4, language: 'ja', codec: 'ass'},
    {type: 'subtitle', index: 5, language: 'en', codec: 'hdmv_pgs_subtitle'},
    {type: 'subtitle', index: 7, language: 'en', codec: 'srt'},
  ];
  const audioTracks: MediaTrack[] = [
    {type: 'audio', index: 1, language: 'ja', codec: 'aac'},
    {type: 'audio', index: 2, language: 'en', codec: 'aac'},
  ];
  let subtitleSelection: TrackSelection;
  let audioSelection: number;
  let modal = '';
  const close = () => { modal = ''; };
  let saves = 0;
  const removed: string[] = [];
  const render = () => host.render(() => {
    controls.Speed({player});
    controls.Volume({player});
    controls.MediaTrackSelectionModal({
      isOpen: modal === 'subtitles', fileName: 'fixture.mkv', currentAppLanguage: 'Japanese', appLanguageCode: 'ja',
      paidNotice,
      subtitleTracks: tracks, onClose: close, onConfirm: selection => { subtitleSelection = selection; close(); },
    });
    controls.AudioTrackModal({
      isOpen: modal === 'audio', fileName: 'fixture.mkv', appLanguageCode: 'ja', audioTracks,
      onClose: close, onSelect: index => { audioSelection = index; close(); },
    });
    controls.UserDictionaryPanel({
      isOpen: modal === 'dictionary', languageName: 'Japanese', onClose: close,
      dictionary: {entries, loaded, error: '', save: async () => {
        if (saveError) throw new Error(saveError);
        saves++;
      }, remove: async surface => { removed.push(surface); }},
    });
  });
  render();
  return {
    inspect: () => structuredClone(appControls.inspect()),
    show: (name: string) => { modal = name; render(); },
    audio: () => audioSelection, subtitles: () => subtitleSelection, saves: () => saves,
    removed,
    act: (id: string, inputs = {}, approveInWindow = false) => appControls.handle({
      ticket: 1, action: {instance, id, inputs}, expires: Date.now() + 5000,
    }, () => approveInWindow, async () => { render(); }),
  };
}

test('the same speed and volume controls drive the player and update the visible sliders', async t => {
  const {act, inspect} = video(t);
  await act('speed.set', {rate: 0.8});
  await act('volume.set', {level: 0.4});
  assert.deepEqual(inspect().state.speed, {rate: 0.8, slider: 0.8});
  assert.deepEqual(inspect().state.volume, {level: 0.4, slider: 0.4});
  await act('volume.toggleMute');
  assert.deepEqual(inspect().state.volume, {level: 0, slider: 0});
  await act('volume.toggleMute');
  await assert.rejects(act('volume.set', {level: 2}));
  assert.deepEqual(inspect().state.volume, {level: 0.4, slider: 0.4});
  await assert.rejects(waitForPlayer(() => false, 0), /did not confirm/);
});

test('subtitles respect disabled picture tracks, modal boundaries, slot choices and ASS styling', async t => {
  const {act, show, inspect, subtitles} = video(t);
  show('subtitles');
  assert.equal(inspect().modal, 'subtitleTracks');
  await assert.rejects(act('speed.set', {rate: 2}));
  await assert.rejects(act('subtitleTracks.select', {slot: 'primary', track: 'embedded-1'}));
  await act('subtitleTracks.select', {slot: 'primary', track: 'embedded-0'});
  await act('subtitleTracks.originalAss', {slot: 'primary', enabled: true});
  await act('subtitleTracks.select', {slot: 'secondary', track: 'embedded-2'});
  await act('subtitleTracks.apply');
  assert.equal(inspect().modal, null);
  assert.equal(subtitles().primarySubtitleTrackIndex, 0);
  assert.equal(subtitles().originalAss.primary, true);
  assert.equal(subtitles().secondarySubtitleTrackIndex, 2);
  await assert.rejects(act('subtitleTracks.apply'));
});

test('audio playback uses a selected zero-based index only after applying the dialog', async t => {
  const {act, show, inspect, audio} = video(t);
  show('audio');
  await assert.rejects(act('audioTracks.select', {index: 2}));
  await act('audioTracks.select', {index: 1});
  assert.equal((inspect().state.audioTracks as {selected: number}).selected, 1);
  assert.equal(audio(), undefined);
  await act('audioTracks.apply');
  assert.equal(audio(), 1);
  assert.equal(inspect().modal, null);
});

test('loading a track that would start a paid forecast waits for the learner', async t => {
  const {act, show, inspect, subtitles} = video(t, {paidNotice: 'Allow paid requests?'});
  show('subtitles');
  await act('subtitleTracks.select', {slot: 'primary', track: 'embedded-0'});
  await assert.rejects(act('subtitleTracks.apply'), /did not approve/);
  assert.equal(subtitles(), undefined);
  assert.equal(inspect().modal, 'subtitleTracks');
});

test('a subtitle lookup sees only visible lines at their shifted time', () => {
  const lines = [new Line(1000, 2000, 'One two')];
  assert.deepEqual(activeVideoLines(lines, 1.4, 500, true), []);
  const current = activeVideoLines(lines, 1.6, 500, true);
  assert.deepEqual(current, [{index: 0, text: 'One two', startSeconds: 1.5, endSeconds: 2.5}]);
  assert.deepEqual(translationWord(current, 'two'), {text: 'One two', start: 4, end: 7});
  assert.throws(() => translationWord(activeVideoLines(lines, 1.6, 500, false), 'two'), /no longer visible/);
});

test('an unsaved dictionary draft is redacted, protected on close, and never silently saved or replaced', async t => {
  const {act, show, inspect, saves} = video(t);
  show('dictionary');
  await act('dictionary.search', {query: 'empty dictionary'});
  await act('dictionary.draft', {surface: '月', meaning: 'private draft'});
  assert.doesNotMatch(JSON.stringify(inspect()), /private draft/);
  await assert.rejects(act('dictionary.save'), /did not approve/);
  assert.equal(saves(), 0);
  await act('dictionary.close');
  assert.equal(inspect().modal, null);
  assert.deepEqual(inspect().unsaved, ['Unsaved dictionary entry']);
  show('dictionary');
  await assert.rejects(act('dictionary.draft', {surface: '空', meaning: 'sky'}), /did not approve/);
  await assert.rejects(act('dictionary.clear'), /did not approve/);
});

const privateEntry: UserDictionaryEntry = {
  surface: 'private-surface-é', reading: 'private-reading', meaning: 'private-meaning',
  language: 'ja', source: 'manual', updatedAt: 115,
};

test('dictionary results, selected entries and errors expose only metadata, with consent for search and changes', async t => {
  const {act, inspect, show, removed} = video(t, {entries: [privateEntry], saveError: 'private-backend-error'});
  show('dictionary');
  const checkRedacted = () => assert.doesNotMatch(JSON.stringify(inspect()), /private-/);
  checkRedacted();
  await assert.rejects(act('dictionary.search', {query: 'private-reading'}), /did not approve/);
  await act('dictionary.search', {query: 'private-reading'}, true);
  await act('dictionary.edit', {index: 0});
  assert.deepEqual(Reflect.get(inspect().state.dictionary, 'entries'), [{index: 0, source: 'manual', selected: true}]);
  checkRedacted();
  await assert.rejects(act('dictionary.remove'), /did not approve/);
  assert.deepEqual(removed, []);
  await assert.rejects(act('dictionary.draft', {surface: 'foo', meaning: 'bar'}), /did not approve/);
  await act('dictionary.save', {}, true);
  assert.equal(Reflect.get(inspect().state.dictionary, 'failed'), true);
  checkRedacted();
  await act('dictionary.remove', {}, true);
  assert.deepEqual(removed, [privateEntry.surface]);
  checkRedacted();
});

test('a dictionary still loading cannot be searched as if it were empty', async t => {
  const {act, show} = video(t, {loaded: false});
  show('dictionary');
  await assert.rejects(act('dictionary.search', {query: 'private-reading'}), /unavailable/);
});

test('canonical spelling changes update a dictionary entry without deleting it', async t => {
  const {act, show, removed, saves} = video(t, {entries: [privateEntry]});
  show('dictionary');
  await act('dictionary.edit', {index: 0});
  await act('dictionary.draft', {surface: privateEntry.surface.normalize('NFD'), reading: 'foo', meaning: 'bar'}, true);
  await act('dictionary.save', {}, true);
  assert.equal(saves(), 1);
  assert.deepEqual(removed, []);
});
