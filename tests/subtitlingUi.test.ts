import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import type {LineSummary, LineView, Note, NoteKind} from '../main/subtitling/types';
import {ClipShelf} from '../renderer/components/Subtitling/ClipShelf';
import {JapanesePanel, onEnter} from '../renderer/components/Subtitling/JapanesePanel';
import {MarkedAnswer} from '../renderer/components/Subtitling/LineMarks';
import {Timeline} from '../renderer/components/Subtitling/Timeline';
import {TranslationPanel} from '../renderer/components/Subtitling/TranslationPanel';
import {WatchPanel} from '../renderer/components/Subtitling/WatchPanel';
import {subtitlingScope, type SubtitlingPage} from '../renderer/hooks/useSubtitlingControls';
import {AppControls, type AppControl} from '../renderer/utils/appControls';
import {PlaybackClock} from '../renderer/utils/playbackClock';
import {deskKey, kanaPreview, lineDone, markAnswer, nextOpenLine, noteAdvice, readingSpeed, toSrt, translationLanguage, unfinishedTrack, watchTracks} from '../renderer/utils/subtitling';

const nothing = () => {};
const note = (kind: NoteKind, from: number, to: number, extra: Partial<Note> = {}): Note => ({kind, from, to, beats: 1, words: [0], startMs: 0, endMs: 500, soft: false, ...extra});
const draft = (text = '', done = false, subtitle = text) => ({text, subtitle, done});
const summary = (number: number, extra: Partial<LineSummary> = {}, drafts = {}): LineSummary => ({
  id: `l${number}`, number, startMs: number * 1000, endMs: number * 1000 + 800, ending: null, drafts: {ja: draft(), en: draft(), id: draft(), ...drafts}, ...extra,
});
const translation = (extra = {}) => ({text: '', offered: true, compared: false, verdict: null, waiting: null, reviews: [], covered: 0, ...extra});
const view = (ja = {}, extra: Partial<LineView> = {}): LineView => ({
  id: 'l1', number: 1, startMs: 1000, endMs: 3000, changed: false, translations: {en: translation(), id: translation()},
  ja: {text: '', open: true, ending: null, tries: [], ...ja}, ...extra,
});
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const render = (element: React.ReactElement) => renderToStaticMarkup(element);
const panel = {busy: false, input: {current: null}, onText: nothing, onNext: nothing, renderLine: (line: string) => React.createElement('p', null, `[${line}]`)};
const japanese = (line: LineView, value = line.ja.text) => render(React.createElement(JapanesePanel, {
  ...panel, line, text: value, preferred: 'en', onCheck: nothing, onHint: nothing, onReveal: nothing, onAgain: nothing, onAccept: nothing, onPlay: nothing, onTranslate: nothing,
}));

test('every note has advice made only from the learner’s own answer', () => {
  const kinds: NoteKind[] = ['missing', 'particleMissing', 'different', 'particle', 'extra', 'hold', 'noHold', 'stop', 'noStop', 'n', 'noN', 'glide', 'voicing', 'vowel', 'consonant', 'beat', 'beatMissing',
    'wa', 'o', 'e', 'zu', 'longSpelling', 'kanji', 'filler'];
  for (const kind of kinds) {
    const [title, detail] = noteAdvice(kind, 'mokoga', 3);
    assert.ok(title && detail && !/undefined|null/.test(title + detail), kind);
  }
  assert.deepEqual(noteAdvice('voicing', 'ga', 1), ['Voiced or not?', 'Is it か or が?']);
  assert.deepEqual(noteAdvice('voicing', 'しょ', 1), ['Voiced or not?', 'Is it しょ or じょ?']);
  assert.equal(noteAdvice('missing', '', 1)[0], '1 beat missing');
});

test('an answer is cut at its notes, with gaps where something is missing', () => {
  const pieces = markAnswer('ねこわ', [note('wa', 2, 3, {soft: true}), note('missing', 3, 3, {beats: 4}), note('hold', 1, 1)]);
  assert.deepEqual(pieces, [{text: 'ね', notes: []}, {text: '', notes: [2], gap: true}, {text: 'こ', notes: []}, {text: 'わ', notes: [0]}, {text: '', notes: [1], gap: true}]);
  assert.deepEqual(markAnswer('', [note('missing', 0, 0)]), [{text: '', notes: [0], gap: true}]);
  assert.equal(markAnswer('abc', [note('beat', 0, 2), note('vowel', 1, 3)]).map(piece => piece.text).join('|'), 'a|b|c');
});

test('one gap shows every missing beat without giving away the word', () => {
  for (const notes of [[note('beatMissing', 2, 2, {beats: 2})], [note('beatMissing', 2, 2), note('n', 2, 2)]]) {
    const html = render(React.createElement(MarkedAnswer, {text: 'こわい', notes, active: [], onHover: nothing}));
    assert.equal((html.match(/aria-label="Listen for 2 beats here"/g) ?? []).length, 1);
    assert.equal((html.match(/size-1\.5 rounded-full/g) ?? []).length, 2);
    assert.ok(!html.includes('くな'));
  }
  assert.equal(noteAdvice('beatMissing', '', 2)[0], '2 beats missing');
});

test('romaji previews as kana word by word, and other writing is left alone', () => {
  assert.equal(kanaPreview('kyou wa shimbun to matcha'), 'きょう わ しんぶん と まっちゃ');
  assert.equal(kanaPreview('KŌHĪ'), 'こうひい');
  assert.equal(kanaPreview('今日 wa'), '今日 わ');
  for (const plain of ['', 'きょうは', '今日は！']) assert.equal(kanaPreview(plain), '');
});

test('reading speed judges the time on screen, never the translation', () => {
  assert.equal(readingSpeed('Wait, wait!', 2000, 'en')!.pace, 'easy');
  assert.equal(readingSpeed('I really think that you might be wrong here', 2000, 'en')!.pace, 'quick');
  assert.equal(readingSpeed('I really think that you might be wrong here', 900, 'en')!.pace, 'rushed');
  assert.equal(readingSpeed('ちょっと 待って', 1200, 'ja')!.perSecond, 6);
  assert.equal(readingSpeed('  ', 900, 'id'), null);
});

test('subtitles export as SRT on the file’s own times, finished versions first', () => {
  const lines = [summary(1, {startMs: 61_005, endMs: 3_723_050}, {en: draft('One\n\ntwo')}), summary(2), summary(3, {}, {en: draft('', true, 'Kept')})];
  assert.equal(toSrt(lines, 'en'), '1\n00:01:01,005 --> 01:02:03,050\nOne\ntwo\n\n2\n00:00:03,000 --> 00:00:03,800\nKept\n');
  assert.equal(toSrt(lines, 'id'), '');
});

test('Watch keeps the active translation beside Japanese and uses only populated tracks', () => {
  const ja = summary(1, {}, {ja: draft('', true, 'ねこ')});
  const en = summary(2, {}, {en: draft('Cat')});
  const id = summary(3, {}, {id: draft('Kucing')});
  assert.deepEqual(watchTracks([ja, en, id], 'id'), ['ja', 'id']);
  assert.deepEqual(watchTracks([ja, en, id], 'en'), ['ja', 'en']);
  assert.deepEqual(watchTracks([ja, id], 'en'), ['ja', 'id']);
  assert.deepEqual(watchTracks([en, id], 'id'), ['en', 'id']);
  assert.deepEqual(watchTracks([id], 'en'), ['id']);
  assert.deepEqual(watchTracks([summary(1)], 'id'), []);
});

test('the next line is the next unfinished one, from the end back to the start', () => {
  const done = {ja: draft('x', true), id: draft('x', true)};
  const lines = [summary(1), summary(2, {}, done), summary(3, {}, {ja: draft('x', true)}), summary(4, {}, done)];
  const open = (from: number) => nextOpenLine(lines, from, line => !lineDone(line))?.number;
  assert.deepEqual([0, 1, 2, 3].map(open), [3, 3, 1, 1]);
  assert.equal(nextOpenLine(lines.map(line => ({...line, drafts: {...line.drafts, ...done}})), 1, line => !lineDone(line)), undefined);
});

test('next unfinished resumes drafts and retries without requiring a second translation', () => {
  const ja = draft('きた', true);
  const en = draft('Here!', true);
  const id = draft('Tuh');
  assert.equal(unfinishedTrack(summary(1, {}, {id}), 'en'), 'ja');
  assert.equal(unfinishedTrack(summary(1, {}, {ja}), 'id'), 'id');
  assert.equal(unfinishedTrack(summary(1, {}, {ja, id}), 'en'), 'id');
  assert.equal(unfinishedTrack(summary(1, {}, {ja, en}), 'id'), undefined);
  assert.equal(unfinishedTrack(summary(1, {}, {ja, en, id}), 'en'), 'id');
  assert.equal(unfinishedTrack(summary(1, {}, {ja, en: {...en, retry: true}}), 'id'), 'en');
  assert.equal(unfinishedTrack(summary(1, {}, {ja: {...ja, retry: true}, en}), 'id'), 'ja');
});

test('Enter after Japanese continues the translation on this line or in this clip', () => {
  const first = summary(1, {}, {id: draft('Tunggu', true)});
  const second = summary(2, {}, {en: draft('Wait', true)});
  const both = summary(3, {}, {en: draft('Hey', true), id: draft('Hei')});
  assert.equal(translationLanguage([first], first, 'en'), 'id');
  assert.equal(translationLanguage([first], summary(4), 'en'), 'id');
  assert.equal(translationLanguage([first, second], first, 'en'), 'id');
  assert.equal(translationLanguage([first, second], summary(4), 'en'), 'en');
  assert.equal(translationLanguage([first, second, both], both, 'en'), 'id');
});

test('Enter checks an answer, but never while an input method is choosing kanji', () => {
  let ran = 0, prevented = 0;
  const press = (extra: object, native: object = {}) => onEnter(() => { ran++; })({key: 'Enter', nativeEvent: {isComposing: false, keyCode: 13, ...native}, preventDefault: () => { prevented++; }, ...extra} as never);
  press({}, {isComposing: true});
  press({}, {keyCode: 229}); // WebKit ends a composition with this one.
  press({shiftKey: true}); press({altKey: true}); press({key: 'a'});
  assert.deepEqual([ran, prevented], [0, 0]);
  press({}); press({repeat: true});
  assert.deepEqual([ran, prevented], [1, 2]);
});

test('page shortcuts wait for the input method, and typing keeps its letters', () => {
  const press = (key: string, extra: object = {}, at: object = {}) => deskKey({key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, altKey: false, ctrlKey: false, metaKey: false,
    isComposing: false, keyCode: 0, defaultPrevented: false, ...extra}, {typing: false, word: false, watching: false, ...at});
  const typing = {typing: true};
  // Choosing kanji uses the arrows, Escape and Enter. None of them may move the page or close the dictionary.
  for (const composing of [{isComposing: true}, {keyCode: 229}]) {
    for (const key of ['Escape', 'ArrowUp', 'ArrowDown', 'r', 'e', 'h', 'n']) {
      for (const at of [{}, typing, {word: true}, {word: true, ...typing}, {watching: true}]) assert.equal(press(key, {...composing, altKey: true}, at), null, `${key} ${JSON.stringify(at)}`);
      assert.equal(press(key, composing, {word: true}), null);
    }
  }
  assert.deepEqual(['r', 'e', 'ArrowUp', 'ArrowDown', 'Escape', 'x'].map(key => press(key)), ['hear', 'toggle', 'previous', 'next', null, null]);
  assert.deepEqual(['r', 'e', 'ArrowUp', 'ArrowDown', 'Escape'].map(key => press(key, {}, typing)), [null, null, null, null, null]);
  assert.deepEqual(['r', 'e', 'ArrowUp', 'ArrowDown'].map(key => press(key, {altKey: true}, typing)), ['hear', 'toggle', 'previous', 'next']);
  assert.equal(press('r', {altKey: true}), null);
  assert.deepEqual([press('n'), press('n', {}, typing), press('n', {altKey: true}, typing), press('n', {}, {watching: true})],
    ['unfinished', null, 'unfinished', null]);
  assert.deepEqual([press('h'), press('h', {}, typing), press('h', {altKey: true}, typing), press('h', {}, {watching: true})],
    ['hearMiss', null, 'hearMiss', null]);
  // Reloading, copying and other browser shortcuts stay what they are.
  assert.equal(press('r', {ctrlKey: true}), null);
  assert.equal(press('r', {metaKey: true}), null);
  assert.deepEqual([press('Escape', {}, {word: true, ...typing}), press('r', {}, {word: true}), press('Escape', {defaultPrevented: true}, {word: true})], ['closeWord', null, null]);
  assert.deepEqual([press('Escape', {}, {watching: true}), press('ArrowUp', {}, {watching: true}), press('e', {}, {watching: true})], ['stopWatching', null, 'toggle']);
});

test('an open line shows blanks, marks and advice without a covered word in the page', () => {
  assert.match(japanese(view()), /Show me the blanks/);
  assert.doesNotMatch(japanese(view(), 'ね'), /Show me the blanks/);
  const tile = {beats: 2, kind: 'word' as const, startMs: 0, endMs: 1};
  const html = japanese(view({text: 'neko', checked: 'neko', tries: [{at: 1, caught: 0, total: 4}, {at: 2, caught: 1, total: 4}], check: {
    caught: 1, total: 4, done: false, notes: [note('missing', 4, 4, {beats: 5}), note('hold', 2, 2)],
    tiles: [{...tile, state: 'caught', mine: 'neko'}, {...tile, state: 'missed'}, {...tile, state: 'close', sound: 'や'}, {...tile, state: 'missed', sound: 'と', word: {text: '飛んだ', reading: 'とんだ'}}, {...tile, state: 'free'}],
  }}));
  const words = text(html);
  assert.match(words, /1 of 4 words caught 1 more than last time/);
  assert.match(words, /5 beats missing/);
  assert.match(words, /Alt \+ H/);
  assert.equal(html.match(/aria-keyshortcuts="Alt\+H H"/g)?.length, 1);
  assert.match(html, /aria-label="Word 2, still open, 2 beats\. Show the first sound"/);
  assert.match(html, /aria-label="Word 3, almost, 2 beats, starts with や\. Open the word"/);
  assert.match(words, /とんだ 飛んだ/);
  assert.match(html, /Show the line/);
  const extra = japanese(view({text: 'x', checked: 'x', tries: [{at: 1, caught: 1, total: 1}], check: {caught: 1, total: 1, done: false, notes: [note('extra', 0, 1)], tiles: [{...tile, state: 'caught', mine: 'x'}]}}));
  assert.match(text(extra), /Every word is there, and something extra/);
});

test('a finished line says how it went and offers both languages, the last used one first', () => {
  const answer = {text: '猫が飛んだ', words: []};
  const caught = text(japanese(view({open: false, ending: 'caught', text: 'ねこがとんだ', tries: [{at: 1, caught: 3, total: 3}]}, {answer})));
  assert.match(caught, /Caught by ear First try .*\[猫が飛んだ\].*Use the clip’s line.*Put it in English Indonesian/);
  const shown = text(japanese(view({open: false, ending: 'shown', text: 'もこがとんだ', checked: 'もこがとんだ', tries: [], check: {caught: 2, total: 3, done: false, tiles: [], notes: [note('different', 0, 2)]}}, {answer})));
  assert.match(shown, /Here’s the line.*You wrote.*This part sounds different.*Mine was right/);
});

test('a translation stays the learner’s call: compare, decide, then ask', () => {
  const props = {...panel, onCompare: nothing, onAgain: nothing, onJudge: nothing, onAsk: nothing, onWithdraw: nothing, onJapanese: nothing, lang: 'id' as const};
  const show = (line: LineView, value: string) => text(render(React.createElement(TranslationPanel, {...props, line, text: value})));
  const covered = show(view(), 'Kucing terbang');
  assert.match(covered, /still covered\. Translate by ear.*stays covered until you’ve written yours.*Compare/);
  assert.match(covered, /once the Japanese is finished/);
  const answer = {text: '猫', words: []};
  assert.match(show(view({}, {answer, translations: {en: translation(), id: translation({offered: false})}}), 'Kucing'), /no Indonesian version to compare with.*Done/);
  const compared = show(view({}, {answer, translations: {en: translation(), id: translation({compared: true, reference: 'Kucingnya melompat.'})}}), 'Kucing terbang');
  assert.match(compared, /Yours Kucing terbang The clip’s Kucingnya melompat\. Same meaning\? Different words are fine\. Yes Not quite Next line/);
  assert.doesNotMatch(compared, /wrong|incorrect|score/i);
  const waiting = show(view({}, {answer, translations: {en: translation(), id: translation({waiting: {id: 'r1', attempt: 'Kucing'}})}}), 'Kucing terbang');
  assert.match(waiting, /Waiting for your assistant You sent Kucing\b.*Send the new version instead Take it back/);
  const retry = show(view({}, {answer, translations: {en: translation(), id: translation({covered: 1, waiting: {id: 'old'}})}}), '');
  assert.match(retry, /earlier subtitle is still in the inbox.*Take it back.*when you finish this translation/);
  assert.doesNotMatch(retry, /You sent|Send the new version/);
  const revise = show(view({}, {answer, translations: {en: translation(), id: translation({text: 'Kucing', compared: true, verdict: 'again', reference: 'Kucingnya melompat.'})}}), 'Kucing');
  assert.match(revise, /Not quite Try again Next line/);
  const feedback = {sentence: '猫', attempt: 'Kucing terbang', correct: true, translation: 'Kucing terbang', explanation: 'Fun and clear.', changes: [], words: []};
  const reviewed = view({}, {answer, translations: {en: translation(), id: translation({compared: true, reviews: [{id: 'r1', at: 1, attempt: 'Kucing terbang', feedback}]})}});
  assert.match(show(reviewed, 'Kucing terbang'), /This works Fun and clear\./);
  assert.doesNotMatch(show(reviewed, 'Kucing terbang'), /Want another opinion/);
  assert.match(show(reviewed, 'Kucing melayang'), /Changed it\?/);
  assert.match(show(view({}, {translations: {en: translation(), id: translation({covered: 2})}}), 'x'), /Your 2 reviews come back when the Japanese is finished again/);
});

test('finishing a translation offers playback and a separate, optional language', () => {
  const line = view({open: false, ending: 'caught'}, {answer: {text: '猫', words: []},
    translations: {en: translation({compared: true, text: 'Cat'}), id: translation()}});
  const props = {...panel, line, text: 'Cat', lang: 'en' as const, onCompare: nothing, onAgain: nothing,
    onAsk: nothing, onWithdraw: nothing, onJudge: nothing, onJapanese: nothing};
  const finished = (options: Partial<React.ComponentProps<typeof TranslationPanel>>) =>
    text(render(React.createElement(TranslationPanel, {...props, onNext: undefined, ...options})));
  assert.match(finished({optional: {track: 'id', remaining: 2, next: 1}, onMore: nothing, onWatch: nothing}),
    /English complete Try 2 lines in Indonesian Watch with my subtitles/);
  assert.match(finished({optional: {track: 'en', remaining: 1, next: 2}, onNext: nothing}), /Next in English/);
  assert.match(finished({onWatch: nothing}), /Both translations complete Watch with my subtitles/);
  assert.doesNotMatch(finished({onNext: nothing}), /complete|Try 2 lines|Watch with my subtitles/);
});

test('an earlier translation stays out of pending lines and hover titles until the second attempt is finished', () => {
  const clock = new PlaybackClock(() => 0);
  const lines = [summary(1, {}, {en: draft('Already done', true), id: draft('Sudah', true)}),
    summary(2, {}, {en: draft('Hidden next', true)}),
    summary(3, {}, {en: draft('Hidden retry', true), id: {...draft('Coba', true), retry: true}})];
  const timeline = (coverPending: boolean) => render(React.createElement(Timeline,
    {lines, current: 'l1', track: 'id', clock, disabled: false, coverPending, onGo: nothing}));
  const attempt = timeline(true);
  assert.match(attempt, /Already done/);
  assert.match(attempt, /Coba/);
  assert.doesNotMatch(attempt, /Hidden next|Hidden retry/);
  assert.match(timeline(false), /Hidden next.*Hidden retry/);
});

test('the timeline names every block and the shelf says where to go on', () => {
  const clock = new PlaybackClock(() => 0);
  const lines = [summary(1, {ending: 'caught'}, {ja: draft('ねこ', true)}), summary(2, {ending: 'shown'}, {ja: draft('', true)}), summary(3, {}, {en: draft('Cat')})];
  const html = render(React.createElement(Timeline, {lines, current: 'l1', track: 'ja', clock, disabled: false, onGo: nothing}));
  for (const label of ['Line 1, Japanese, done', 'Line 2, Japanese, opened', 'Line 3, English, draft', 'Line 3, Indonesian, empty']) assert.ok(html.includes(`aria-label="${label}"`), label);
  assert.equal(html.match(/aria-current="true"/g)?.length, 1);
  // A finished line that's being tried again must not show its old answer.
  const again = render(React.createElement(Timeline, {lines: [summary(1, {ending: 'caught'}, {ja: draft('', true, 'ねこがとんだ')})], current: 'l1', track: 'ja', clock, disabled: false, onGo: nothing}));
  assert.ok(again.includes('covered while you try again') && !again.includes('ねこ'));
  const blind = render(React.createElement(Timeline, {lines: [summary(1, {}, {en: draft('Secret wording', true), id: draft('Kucing')})],
    current: 'l1', track: 'id', clock, disabled: false, blind: true, onGo: nothing}));
  assert.ok(blind.includes('Kucing') && !blind.includes('Secret wording'));
  const card = {id: 'a', title: 'Clip', translationOnly: false, people: ['Mela'], lines: 2, seconds: 65, done: {ja: 2, en: 1, id: 1}, complete: 1, remaining: 1, missed: 1, next: 2, track: 'id' as const, updatedAt: 1};
  const shelf = {folder: 'Subtitling', missing: false, standard: true, unpaired: ['x.huf'], clips: [card, {...card, id: 'b', complete: 2, remaining: 0}, {...card, id: 'c', updatedAt: null}, {...card, id: 'd', problem: 'Broken.'}]};
  const page = text(render(React.createElement(ClipShelf, {shelf, busy: '', error: '', onHome: nothing, onOpen: nothing, onChoose: nothing, onStandard: nothing, onRefresh: nothing})));
  // One line in both languages is one line. The other still has no translation.
  assert.match(page, /Mela · 2 lines · 1:05.*Continue at line 2 · Indonesian · 1 left.*Finished\. 1 line to hear again.*Not started Start.*Broken\./);
  assert.match(page, /1 file is missing a partner/);
  const watch = text(render(React.createElement(WatchPanel, {title: 'Clip', lines, clock, shown: ['ja'], ended: true, onShown: nothing, onPlay: nothing, onEdit: nothing, onSave: nothing, onRedo: nothing, onClose: nothing})));
  assert.match(watch, /1 of 3 lines caught by ear, 1 opened with help.*Practice the one you opened/);
});

const secret = ['猫が飛んだ', 'もこ', 'A private draft', 'The cat jumped', 'private title.mp4', 'C:/'];
function page(overrides: Record<string, unknown> = {}, line = view({text: 'もこ', checked: 'もこ', tries: [{at: 1, caught: 1, total: 2}], check: {caught: 1, total: 2, done: false,
  notes: [note('different', 0, 2), note('wa', 0, 1, {soft: true})], tiles: [{state: 'caught', beats: 2, kind: 'word', startMs: 0, endMs: 1, mine: 'もこ'}, {state: 'missed', beats: 2, kind: 'word', startMs: 1, endMs: 2}]}})) {
  const calls: unknown[][] = [];
  const record = (name: string) => (...args: unknown[]) => { calls.push([name, ...args]); return Promise.resolve({}); };
  const clip = {id: 'c1', title: 'Clip', people: [], video: 'C:/private title.mp4', track: 'ja' as const, line, lines: [summary(1, {}, {ja: draft('もこ')}), summary(2)]};
  const result = {
    desk: {shelf: {folder: 'Subtitling', missing: false, standard: true, unpaired: [], clips: [{id: 'c1', title: 'Clip', people: [], lines: 2, seconds: 5, done: {ja: 0, en: 0, id: 0}, complete: 0, missed: 0, next: 1, updatedAt: null}, {id: 'c2', title: 'Bad', problem: 'x'}]},
      clip, text: 'もこ', busy: '', error: '', saveState: 'saved', act: record('act'), edit: record('edit'), flush: record('flush'), openClip: record('openClip'), closeClip: record('closeClip'), refresh: record('refresh'), chooseFolder: record('chooseFolder'), ...overrides},
    player: {phase: 'ready', playing: false, speed: 1, loop: false, observed: () => 1.5, isPaused: () => true, pause: nothing, resume: nothing, changeSpeed: record('speed'), setLoop: record('loop')},
    ready: true, watching: false, shown: ['ja'], playLine: nothing, openLine: record('openLine'), watch: record('watch'), stopWatching: nothing, setShown: nothing, save: record('save'), missed: 0, drilling: null, redo: record('redo'),
  } as unknown as SubtitlingPage;
  return {page: result, calls};
}
const register = (target: SubtitlingPage, written = {current: ''}) => {
  const controls = new AppControls();
  controls.register(Symbol(), {scope: 'app', state: {view: 'subtitle'}, actions: {}});
  controls.register(Symbol(), subtitlingScope(target, written));
  const snapshot = controls.inspect();
  const act = (id: string, inputs = {}, approve = false) => controls.handle({ticket: 1, expires: Date.now() + 5000, action: {instance: snapshot.instance, id: `subtitling.${id}`, inputs}}, () => approve, async () => {});
  return {snapshot, act, state: snapshot.state.subtitling as Record<string, any>, has: (id: string) => snapshot.controls.find(item => item.id === `subtitling.${id}`)};
};

test('an assistant sees scores and states, never the line, the learner’s words or a path', () => {
  const {snapshot, state} = register(page().page);
  for (const item of secret) assert.ok(!JSON.stringify(snapshot).includes(item), item);
  assert.deepEqual(state.japanese, {open: true, ending: null, tries: 1, checked: true, caught: 1, total: 2, blanks: [2], listenFor: ['different']});
  assert.deepEqual([state.hasText, state.player.seconds, state.line.number], [true, 1.5, 1]);
  const shelf = register(page({clip: null}).page);
  assert.deepEqual(shelf.state.clips.map((clip: any) => [clip.id, clip.playable]), [['c1', true], ['c2', false]]);
  assert.deepEqual((shelf.has('open')!.inputs as any).clip.enum, ['c1']);
  assert.equal(shelf.has('folder')!.requiresDecision, true);
  // No control on either screen takes a file or a folder.
  for (const {inputs, id} of [...snapshot.controls, ...shelf.snapshot.controls]) for (const key of Object.keys(inputs)) assert.doesNotMatch(key, /path|file|folder|url/i, id);
});

test('Japanese stays visible above one translation input, including the optional second language', () => {
  const answer = {text: '猫が飛んだ', words: []};
  const line = view({open: false, text: answer.text}, {answer, translations: {
    en: translation({text: 'A private draft', compared: true, reference: 'The cat jumped'}), id: translation(),
  }});
  const html = render(React.createElement(TranslationPanel, {...panel, lang: 'id', line, text: '',
    onCompare: nothing, onAgain: nothing, onJudge: nothing, onAsk: nothing, onWithdraw: nothing, onJapanese: nothing}));
  assert.match(html, /猫が飛んだ[\s\S]*<textarea[^>]*lang="id"/);
  assert.equal(html.match(/<textarea/g)?.length, 1);
  assert.doesNotMatch(html, /still covered|by ear|A private draft|The cat jumped/);
  const clock = new PlaybackClock(() => 0);
  const lines = [summary(1, {}, {ja: draft(answer.text, true), en: draft('A private draft', true)}), summary(2, {}, {ja: draft('空まで', true)})];
  const timeline = render(React.createElement(Timeline, {translationOnly: true, lines, current: 'l1', track: 'id', clock, disabled: false, blind: true, coverPending: true, onGo: nothing}));
  assert.match(timeline, /aria-label="Line 1, Japanese source, 猫が飛んだ"/);
  assert.match(timeline, /aria-label="Line 2, Japanese source, 空まで"/);
  assert.doesNotMatch(timeline, /A private draft/);
  const watch = text(render(React.createElement(WatchPanel, {translationOnly: true, title: 'Clip', lines, clock, shown: ['ja', 'en'], ended: true,
    onShown: nothing, onPlay: nothing, onEdit: nothing, onSave: nothing, onClose: nothing})));
  assert.match(watch, /1 of 2 lines translated/);
  assert.doesNotMatch(watch, /caught by ear|opened with help/);
});

test('native controls provide the Japanese source privately and allow only translation edits', async () => {
  const answer = {text: '猫が飛んだ', words: []};
  const {page: target, calls} = page({text: 'A private draft'}, view({open: false, text: answer.text}, {answer}));
  target.desk.clip = {...target.desk.clip!, translationOnly: true, track: 'en',
    lines: [summary(1, {}, {ja: draft(answer.text, true), en: draft('A private draft')})]};
  const {state, has, act, snapshot} = register(target);
  assert.deepEqual([state.translationOnly, state.japanese.provided, state.japanese.tries, state.clip.done.ja, state.clip.remaining], [true, true, 0, 0, 1]);
  assert.ok(has('compare') && has('ask') && has('watch'));
  for (const id of ['hint', 'hear', 'check', 'reveal', 'again', 'redo']) assert.ok(!has(id), id);
  for (const id of ['line', 'track']) assert.deepEqual((has(id)!.inputs as any).track.enum, ['en', 'id']);
  assert.deepEqual((has('save')!.inputs as any).track.enum, ['ja', 'en']);
  await assert.rejects(act('track', {track: 'ja'}));
  await assert.rejects(act('line', {number: 1, track: 'ja'}));
  assert.deepEqual(calls, []);
  for (const item of secret) assert.ok(!JSON.stringify(snapshot).includes(item), item);
});

test('an optional second pass has a separate count and uses the same native Next control', async () => {
  const {page: target} = page();
  const both = {ja: draft('ねこ', true), en: draft('The cat jumped', true)};
  target.desk.clip = {...target.desk.clip!, track: 'id', lines: [
    summary(1, {}, {...both, id: draft('Kucing', true)}), summary(2, {}, both)]};
  target.optional = {track: 'id', remaining: 1, next: 2};
  let calls = 0;
  target.nextLine = async () => ++calls;
  const session = register(target);
  assert.equal(session.state.clip.remaining, 0);
  assert.deepEqual(session.state.optional, {track: 'id', remaining: 1, next: 2});
  assert.match(session.has('next')!.label, /optional Indonesian/);
  assert.doesNotMatch(JSON.stringify(session.snapshot), /The cat jumped|Kucing/);
  await session.act('next');
  assert.equal(calls, 1);
});

test('Watch and Save include a pending first subtitle and report a failed write', async () => {
  const {page: target} = page({text: '', saveState: 'saving'});
  target.desk.clip = {...target.desk.clip!, track: 'id', lines: [summary(1)]};
  const empty = register(target);
  assert.ok(!empty.has('watch') && !empty.has('save'));
  target.desk.text = 'Tunggu!';
  target.watch = async () => false;
  const pending = register(target);
  assert.deepEqual((pending.has('save')!.inputs as any).track.enum, ['id']);
  assert.equal(pending.has('save')!.requiresDecision, true);
  await assert.rejects(pending.act('watch'), /could not do that/);
});

test('an assistant can work the line, but replacing or sharing what the learner typed is theirs to allow', async () => {
  const {page: target, calls} = page();
  const {act, has} = register(target);
  assert.equal(has('write')!.requiresDecision, true);
  await assert.rejects(act('write', {text: 'x'}), /did not approve/);
  assert.deepEqual(calls, []);
  await act('check');
  await act('hint', {word: 2});
  await assert.rejects(act('hint', {word: 1}), /already caught/);
  assert.deepEqual(calls, [['act', 'check', 'もこ'], ['act', 'hint', 1]]);
  for (const id of ['compare', 'judge', 'ask', 'withdraw', 'accept']) assert.ok(!has(id), id);
  await assert.rejects(act('line', {number: 3}), /from 1 to 2/);

  const finished = view({open: false, ending: 'caught'}, {answer: {text: '猫が飛んだ', words: []}, translations: {en: translation(), id: translation()}});
  const translating = (text: string, written = '') => {
    const made = page({text}, finished);
    (made.page.desk.clip as any).track = 'en';
    return {...register(made.page, {current: written}), calls: made.calls};
  };
  const typed = translating('A private draft');
  assert.ok(!JSON.stringify(typed.snapshot).includes('private draft'));
  await assert.rejects(typed.act('ask'), /did not approve/);
  await typed.act('ask', {}, true);
  assert.deepEqual(typed.calls, [['act', 'ask', 'en', 'A private draft']]);
  // Dictated through the assistant, the subtitle is already known to it.
  const dictated = translating('A cat flew', 'A cat flew');
  assert.ok(!dictated.has('ask')!.requiresDecision && !dictated.has('write')!.requiresDecision);
  await dictated.act('ask');
  assert.equal(dictated.calls.length, 1);
});

test('slow replay addresses a missed sound without revealing an answer or spending a hint', async () => {
  const {page: target, calls} = page();
  let starts = 1;
  target.player.playCount = () => starts;
  target.player.isPaused = () => false; // Still hearing the original line at the instant of the request.
  target.playPart = range => {
    calls.push(['part', range.startMs, range.endMs]);
    setTimeout(() => { starts++; }, 5);
  };
  const {act, state} = register(target);
  assert.deepEqual(state.japanese.listenFor, ['different']);
  await act('hear');
  assert.equal(starts, 2, 'wait for the new playback, even if the last line was still playing');
  await act('hear', {issue: 1});
  await assert.rejects(act('hear', {issue: 2}), /from 1 to 1/);
  assert.deepEqual(calls, [['part', 0, 500], ['part', 0, 500]]);
  assert.ok(!register({...target, watching: true}).has('hear'));
  assert.ok(!register({...target, desk: {...target.desk, clip: {...target.desk.clip!, track: 'id'}}}).has('hear'));
  assert.ok(!register(page({}, view()).page).has('hear'));
});

test('a subtitle still being saved is unsaved work, and a busy desk offers nothing to change', () => {
  const saving = subtitlingScope(page({saveState: 'saving'}).page, {current: ''});
  assert.match(saving.dirty!, /being saved/);
  const busy = Object.entries(subtitlingScope(page({busy: 'check'}).page, {current: ''}).actions).filter(([, action]) => action).map(([name]) => name);
  assert.deepEqual(busy.sort(), ['loop', 'pause', 'play', 'speed']);
  const labels = Object.values(subtitlingScope(page().page, {current: ''}).actions).filter(Boolean).map(action => (action as AppControl).label);
  assert.ok(labels.every(label => label.length > 5));
});
