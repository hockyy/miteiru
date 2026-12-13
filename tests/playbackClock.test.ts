import assert from "node:assert/strict";
import {test} from "node:test";
import {PlaybackClock} from "../renderer/utils/playbackClock";
import {findLastLineStartingBy, findLineIndexAt, getLyricsWindow, Line, SubtitleContainer} from "../renderer/components/Subtitle/DataStructures";
import {HookHost, loadHooks} from './helpers/reactHookHost';

test("PlaybackClock notifies only when the time moves", () => {
  const clock = new PlaybackClock();
  const seen: number[] = [];
  const unsubscribe = clock.subscribe(() => seen.push(clock.get()));

  clock.set(1.5);
  clock.set(1.5);
  clock.set(Number.NaN);
  clock.set(2);
  assert.deepEqual(seen, [1.5, 2]);
  assert.equal(clock.get(), 2);

  unsubscribe();
  clock.set(3);
  assert.deepEqual(seen, [1.5, 2]);
});

test('seek previews follow the pointer while retaining real player time for cancellation', () => {
  const clock = new PlaybackClock();
  const seen: number[] = [];
  clock.set(5);
  clock.subscribe(() => seen.push(clock.get()));
  clock.preview(30);
  clock.set(5.03);
  clock.preview(60);
  clock.set(5.06);
  assert.equal(clock.get(), 60);
  assert.equal(clock.isPreviewing(), true);
  clock.cancelPreview();
  assert.equal(clock.get(), 5.06);
  assert.equal(clock.isPreviewing(), false);
  assert.deepEqual(seen, [30, 60, 5.06]);
});

test('committing a seek notifies schedulers even at the same preview time and holds stale player samples', () => {
  let now = 0;
  const clock = new PlaybackClock(() => now);
  const states: {seconds: number; previewing: boolean}[] = [];
  clock.set(5);
  clock.subscribe(() => states.push({seconds: clock.get(), previewing: clock.isPreviewing()}));
  clock.preview(60);
  clock.commitPreview(60);
  clock.set(5.1);
  assert.equal(clock.get(), 60);
  assert.deepEqual(states, [{seconds: 60, previewing: true}, {seconds: 60, previewing: false}]);
  now = 100;
  clock.set(60.05);
  assert.equal(clock.get(), 60.05);
  clock.commitPreview(100);
  now = 3200;
  clock.set(60.1);
  assert.equal(clock.get(), 60.1, 'a rejected or unavailable seek cannot freeze the clock forever');
});

// Lines as SubtitleContainer builds them: in start order, not overlapping.
const lines = [[1000, 2000], [3000, 4000], [5000, 6000], [7000, 8000], [9000, 10000]]
.map(([start, end], index) => new Line(start, end, `line ${index}`));

test("findLineIndexAt finds the shown line and nothing between lines", () => {
  assert.equal(findLineIndexAt(lines, 500), -1);
  assert.equal(findLineIndexAt(lines, 1000), 0);
  assert.equal(findLineIndexAt(lines, 2000), 0);
  assert.equal(findLineIndexAt(lines, 2500), -1);
  assert.equal(findLineIndexAt(lines, 9999), 4);
  assert.equal(findLineIndexAt(lines, 20000), -1);
  assert.equal(findLineIndexAt([], 1000), -1);
  assert.equal(findLineIndexAt(undefined, 1000), -1);
  assert.equal(findLastLineStartingBy(lines, 2500), 0);
  assert.equal(findLastLineStartingBy(lines, 20000), 4);
});

test("getLyricsWindow keeps the current line at its position and leads up to the next one", () => {
  // Current line 2 shown second of three.
  assert.deepEqual(getLyricsWindow(lines, 5500, 3, 1), {start: 1, current: 1});
  // First line cannot have a line above it.
  assert.deepEqual(getLyricsWindow(lines, 1500, 3, 1), {start: 0, current: 0});
  // Between lines 1 and 2: line 2 waits in the current position, nothing highlighted.
  assert.deepEqual(getLyricsWindow(lines, 4500, 3, 1), {start: 1, current: -1});
  // Before everything and after everything.
  assert.deepEqual(getLyricsWindow(lines, 0, 3, 1), {start: 0, current: -1});
  assert.deepEqual(getLyricsWindow(lines, 50000, 3, 1), {start: 2, current: -1});
  assert.deepEqual(getLyricsWindow([], 1000, 3, 1), {start: 0, current: -1});
});

test("auto-pause stops once in the last frames of a line and re-arms on the next line", async () => {
  const {autoPauseStep} = await import("../renderer/hooks/usePauseAndRepeat");
  const line = lines[0];
  let pauseId = -1;
  const run = (time: number, current: Line | null = line, enabled = true) => {
    const step = autoPauseStep(current ?? undefined, time, enabled, pauseId);
    pauseId = step.pauseId;
    return step.pause;
  };
  assert.equal(run(1200), false);
  assert.equal(run(1980), true);
  // Still in the pause period (e.g. the user pressed play again): no second pause.
  assert.equal(run(1990), false);
  // Next line arms again.
  assert.equal(run(3100, lines[1]), false);
  assert.equal(run(3990, lines[1]), true);
  // Disabled: never pauses; between lines: nothing to pause at.
  pauseId = -1;
  assert.equal(run(1200, line, false), false);
  assert.equal(run(1990, line, false), false);
  assert.equal(run(2500, null), false);
  assert.equal(pauseId, -1);
});

test('previewing subtitle endings does not trigger learning auto-pause', () => {
  const host = new HookHost();
  const usePauseAndRepeat = loadHooks<typeof import('../renderer/hooks/usePauseAndRepeat')>('renderer/hooks/usePauseAndRepeat.tsx', host).default;
  const clock = new PlaybackClock();
  const pauses: number[] = [];
  const subtitle = new SubtitleContainer();
  subtitle.lines = lines;
  const read = () => host.render(() => usePauseAndRepeat(subtitle, clock, 0, (value) => pauses.push(value), () => {}));
  try {
    clock.set(1.2);
    read().setAutoPause(true);
    read();
    clock.preview(1.99);
    assert.deepEqual(pauses, []);
    clock.set(1.3);
    clock.cancelPreview();
    clock.set(1.99);
    assert.deepEqual(pauses, [0]);
  } finally { host.dispose(); }
});

test('repeat and auto-pause follow the shifted playhead and transcript changes without page renders', () => {
  const host = new HookHost();
  const usePauseAndRepeat = loadHooks<typeof import('../renderer/hooks/usePauseAndRepeat')>('renderer/hooks/usePauseAndRepeat.tsx', host).default;
  const subtitle = new SubtitleContainer();
  subtitle.lines = lines;
  const clock = new PlaybackClock();
  const pauses: number[] = [];
  const seeks: number[] = [];
  const read = () => host.render(() => usePauseAndRepeat(subtitle, clock, 500, (value) => pauses.push(value), (value) => seeks.push(value)));
  try {
    const initial = read();
    clock.set(1.7);
    initial.backToHead();
    clock.set(3);
    initial.backToHead();
    clock.set(3.8);
    initial.backToHead();
    assert.deepEqual(seeks, [1.5, 3.5]);
    initial.setAutoPause(true);
    const enabled = read();
    clock.set(4.49);
    clock.set(4.5);
    clock.set(5);
    subtitle.lines = [new Line(4300, 5100, 'new cue')];
    subtitle.notifyChanged();
    enabled.backToHead();
    assert.equal(seeks.at(-1), 4.8);
    clock.set(5.59);
    assert.deepEqual(pauses, [0, 0]);
  } finally { host.dispose(); }
  clock.set(5);
  clock.set(5.59);
  assert.deepEqual(pauses, [0, 0]);
});

test('copy and translation shortcuts read the latest cue without subscribing the page to subsequent text changes', () => {
  const host = new HookHost();
  const useContentString = loadHooks<typeof import('../renderer/hooks/useContentString')>('renderer/hooks/useContentString.tsx', host).default;
  const useTranslationLinks = loadHooks<typeof import('../renderer/hooks/useTranslationLinks')>('renderer/hooks/useTranslationLinks.tsx', host).default;
  const urls: string[] = [];
  const globals = globalThis as Record<string, unknown>;
  const previous = globals.window;
  globals.window = {miteiru: {openExternal: (url: string) => urls.push(url)}};
  const read = () => host.render(() => {
    const content = useContentString();
    return {...content, ...useTranslationLinks(content.getContentString, 'ja')};
  });
  try {
    const initial = read();
    assert.equal(initial.hasShownContent, false);
    initial.setExternalContent('first');
    const current = read();
    assert.equal(current.hasShownContent, true);
    current.setExternalContent([{origin: 'next'}, {origin: ' word'}]);
    current.setRubyCopyContent('<ruby>next</ruby>');
    assert.equal(initial.getContentString(), 'next word');
    assert.equal(initial.getRubyContent(), '<ruby>next</ruby>');
    initial.openGoogleTranslate();
    initial.openDeepL();
    assert.equal(urls.length, 2);
    assert.ok(urls.every(url => url.includes('next%20word')));
    current.setExternalContent('');
    current.setRubyCopyContent('');
    assert.equal(initial.getContentString(), '');
    assert.equal(initial.getRubyContent(), '');
    assert.equal(read().setExternalContent, current.setExternalContent);
  } finally {
    host.dispose();
    if (previous === undefined) delete globals.window;
    else globals.window = previous;
  }
});

test("subtitle learning analysis announces each finished chunk", async () => {
  const {fillSubtitleWithLearningContent} = await import("../renderer/components/Subtitle/subtitleLanguageSupport");
  const {languageCodes} = await import("../renderer/languages/manifest");
  const globals = globalThis as Record<string, unknown>;
  const saved = globals.window;
  globals.window = {backend: {invoke: async (_channel: string, batch: unknown[]) => batch.map(() => "")}};
  try {
    let announcements = 0;
    const lines = Array.from({length: 70}, () => ({
      content: "x",
      meaning: [] as string[],
      async fillContentSeparations() {
        this.content = [{origin: "学生", basicForm: "学生", hiragana: "がくせい"}];
      }
    }));
    const subtitle = {language: languageCodes.japanese, lines, frequency: new Map(), progress: "", notifyChanged: () => announcements++};
    await fillSubtitleWithLearningContent(subtitle as never, async () => []);
    assert.equal(announcements, 3);
  } finally {
    if (saved === undefined) delete globals.window;
    else globals.window = saved;
  }
});
