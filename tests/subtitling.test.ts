import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createPracticeInbox} from '../main/mcp/practiceInbox';
import {withSubtitles} from '../main/subtitling/handlers';
import {parseHuf} from '../main/subtitling/huf';
import {createSubtitling} from '../main/subtitling/service';
import type {LineUpdate, Track} from '../main/subtitling/types';
import {memoryDisk} from './helpers/subtitlingDisk';

const secrets = ['猫', 'ねこ', '屋根', 'やね', '飛んだ', 'とんだ', 'The cat', 'jumped', 'Kucingnya', 'melompat', 'Cat Name'];
const word = (content: string, hiragana: string, extra = {}) => ({content, rubyMap: {hiragana}, ...extra});
const lines = [
  {id: 'l1', startMs: 1000, endMs: 2000, words: [word('猫', 'ねこ', {aliases: ['Cat Name']}), word('が', 'が'), word('飛んだ', 'とんだ')], translations: {en: 'The cat jumped.', id: 'Kucingnya melompat.'}},
  {id: 'l2', startMs: 2500, endMs: 4000, words: [word('屋根', 'やね'), word('に', 'に'), word('いる', 'いる')], translation: {en: 'It’s on the roof.'}},
  {id: 'l3', startMs: 4000, endMs: 5000, words: [{content: '♪'}]},
];
const huf = (sentences: object[] = lines, extra = {}) => JSON.stringify({format: 'holokara-unified-format', version: '0.1.0', syncMs: 250, title: '猫の事件', singer: 'Mela', sentences, ...extra});
const PROFILE = '/profile', DOCS = '/docs', CLIPS = '/docs/Miteiru/Subtitling';

const pair = (content: string) => ({[`${CLIPS}/cat.mp4`]: 'video', [`${CLIPS}/cat.huf`]: content});
function desk(files: Record<string, string> = pair(huf(lines, {practice: 'dictation'})), saved = memoryDisk(files)) {
  const settings: Record<string, unknown> = {};
  const arrived: string[] = [];
  const notices: [string, boolean][] = [];
  const service = createSubtitling({
    userData: PROFILE, documents: DOCS, analyze: async () => [], disk: saved.disk,
    settings: async () => ({get: (key, fallback) => settings[key] ?? fallback, set: (key, value) => { settings[key] = value; }}),
    notify: (clip, line, lang, covered) => { arrived.push(`${clip} ${line}`); notices.push([lang, covered]); },
  });
  return {service, settings, arrived, notices, ...saved, saved};
}
const private_ = (value: unknown, allowed: string[] = []) => {
  const text = JSON.stringify(value);
  for (const secret of secrets.filter(item => !allowed.includes(item))) assert.ok(!text.includes(secret), `${secret} reached the window: ${text}`);
};
async function opened(app = desk()) {
  const {clips: [card]} = await app.service.shelf();
  const clip = await app.service.open(card.id);
  return {...app, id: card.id, clip, line: clip.line.id};
}

test('a HUF file gives exact times, readings, both spellings of translations and only lines with speech', () => {
  const clip = parseHuf(huf([
    {id: 'b', startMs: 3000, endMs: 4000, words: [{content: 'あと', readings: 'あと'}, {content: '何', readings: ['なに', 'なん']}], translation: {en: ' Later ', id: ''}},
    {id: 'b', startMs: 900, endMs: 2000, words: [{content: '空', startAtMs: 0, rubyMap: {romaji: 'sora', hiragana: {content: 'そら'}}}, {content: '色', startAtMs: 400}]},
    {startMs: 5000, endMs: 5000, words: [{content: '無'}]}, {startMs: 'x', endMs: 9}, null, {id: 'n', startMs: 6000, endMs: 7000, words: [{content: '♪'}]},
  ], {id: 'kairos:1', singer: ['A', '', 'B']}));
  assert.deepEqual(clip.lines.map(line => [line.id, line.startMs, line.endMs, line.text]), [['b-2-2', 1150, 2250, '空色'], ['b', 3250, 4250, 'あと何']]);
  assert.deepEqual(clip.lines[0].words.map(item => [item.readings, item.at]), [[['そら'], 0], [[], 400]]);
  assert.deepEqual(clip.lines[1].words[1].readings, ['なに', 'なん']);
  assert.deepEqual([clip.lines[1].translations, clip.people, clip.id], [{en: 'Later'}, ['A', 'B'], 'kairos:1']);
  assert.throws(() => parseHuf('{nope'), /not valid JSON/);
  assert.throws(() => parseHuf('{"format":"srt"}'), /holokara-unified-format/);
  assert.deepEqual(parseHuf('\uFEFF' + JSON.stringify({format: 'holokara-unified-format', contents: [{startMs: 0, endMs: 1, words: [{content: 'あ'}]}]})).lines.length, 1);
});

test('the shelf pairs files by name, explains broken ones and never lists a path', async () => {
  const {service} = desk({
    [`${CLIPS}/cat.mp4`]: 'v', [`${CLIPS}/cat.huf`]: huf(), [`${CLIPS}/Two_words-here.MP4`]: 'v', [`${CLIPS}/two_words-here.huf`]: huf(lines, {title: ''}),
    [`${CLIPS}/bad.mp4`]: 'v', [`${CLIPS}/bad.huf`]: 'no', [`${CLIPS}/quiet.mp4`]: 'v', [`${CLIPS}/quiet.huf`]: huf([lines[2]]), [`${CLIPS}/alone.huf`]: '{}', [`${CLIPS}/alone too.mkv`]: 'v', [`${CLIPS}/notes.txt`]: 'x',
  });
  const shelf = await service.shelf();
  assert.deepEqual([shelf.folder, shelf.standard, shelf.missing], ['Subtitling', true, false]);
  assert.deepEqual(shelf.clips.map(clip => [clip.title, clip.lines, !!clip.problem]), [['bad', 0, true], ['猫の事件', 2, false], ['猫の事件', 0, true], ['Two words here', 2, false]]);
  assert.deepEqual(shelf.unpaired, ['alone.huf', 'alone too.mkv']);
  assert.match(shelf.clips[0].problem!, /not valid JSON/);
  assert.match(shelf.clips[2].problem!, /no lines with speech/);
  assert.ok(!JSON.stringify(shelf).includes('/docs'));
  await assert.rejects(service.open(shelf.clips[0].id), /not valid JSON/);
  await assert.rejects(service.open('../../etc'), /no longer in the folder/);
});

test('the learner’s folder comes first, then the profile’s own, then Documents', async () => {
  const own = {'/mine/a.mp4': 'v', '/mine/a.huf': huf()};
  const test_ = {[`${PROFILE}/Subtitling/b.mp4`]: 'v', [`${PROFILE}/Subtitling/b.huf`]: huf()};
  const app = desk({...own, ...test_, [`${CLIPS}/c.mp4`]: 'v', [`${CLIPS}/c.huf`]: huf()});
  assert.equal((await app.service.shelf()).standard, false, 'an isolated profile never reads the real clips');
  assert.deepEqual([(await app.service.useFolder('/mine')).folder, app.settings['subtitling.folder']], ['mine', '/mine']);
  await assert.rejects(app.service.useFolder('/mine/a.mp4'), /Choose a folder/);
  app.contents.delete('/mine/a.mp4'); app.contents.delete('/mine/a.huf');
  assert.deepEqual(await app.service.shelf(), {folder: 'mine', missing: true, standard: false, clips: [], unpaired: []});
  assert.equal((await app.service.useFolder(null)).missing, false);
  assert.deepEqual(await desk({}).service.shelf(), {folder: null, missing: false, standard: false, clips: [], unpaired: []});
});

test('Japanese is ready on every line by default, while each translation stays covered until compared', async () => {
  const {service, id, clip, line, saved} = await opened(desk(pair(huf())));
  const [card] = (await service.shelf()).clips;
  assert.deepEqual([card.translationOnly, card.track, card.complete, card.remaining, card.missed, card.done],
    [true, 'en', 0, 2, 0, {ja: 0, en: 0, id: 0}]);
  assert.deepEqual([clip.translationOnly, clip.track, clip.line.answer?.text], [true, 'en', '猫が飛んだ']);
  assert.deepEqual(clip.line.ja, {text: '猫が飛んだ', open: false, ending: null, tries: []});
  assert.equal(clip.line.answer?.words[0].reading, 'ねこ');
  assert.ok(clip.line.answer?.words.every(word => !word.caught));
  assert.deepEqual(clip.lines.map(row => row.drafts.ja), ['猫が飛んだ', '屋根にいる'].map(text => ({text, subtitle: text, done: true})));
  assert.doesNotMatch(JSON.stringify(clip), /The cat|Kucingnya|roof|Cat Name/);
  for (const action of [
    () => service.write(id, line, 'ja', 'guess'), () => service.check(id, line, 'guess'), () => service.reveal(id, line),
    () => service.hint(id, line, 0), () => service.accept(id, line), () => service.again(id, line, 'ja'),
    () => service.go(id, line, 'ja'), () => service.go(id, line, 'ja', true),
  ]) await assert.rejects(action(), /Japanese is provided/);
  assert.equal(saved.writes, 0);
  const first = await service.compare(id, line, 'en', 'The kitty leapt.');
  assert.deepEqual([first.line.answer?.text, first.line.translations.en.reference, first.line.translations.id.reference],
    ['猫が飛んだ', 'The cat jumped.', undefined]);
  await service.compare(id, line, 'id', 'Si kucing loncat!');
  const next = await service.go(id, 'l2', 'id');
  assert.deepEqual([next.line.answer?.text, next.line.ja.open, next.line.translations.id.text], ['屋根にいる', false, '']);
  await service.write(id, 'l2', 'id', 'Di atas');
  const restart = desk({}, saved).service;
  const [progress] = (await restart.shelf()).clips;
  assert.deepEqual([progress.track, progress.next, progress.complete, progress.remaining, progress.done], ['id', 2, 1, 1, {ja: 0, en: 1, id: 1}]);
  const back = await restart.open(id);
  assert.deepEqual([back.track, back.line.answer?.text, back.line.translations.id.text], ['id', '屋根にいる', 'Di atas']);
  assert.doesNotMatch(saved.text(`${PROFILE}/subtitling.json`), /"ja":|飛んだ|屋根/);
});

test('a supplied source can be reviewed immediately, with finished context and private retries', async () => {
  const app = desk(pair(huf(lines, {id: 'kairos:cat'})));
  app.settings['subtitling.language'] = 'id';
  const {service, id, clip, line, notices} = await opened(app);
  assert.equal(clip.track, 'id');
  const request = async () => (await service.ask(id, 'l2', 'en', 'Up on the roof!')).line.translations.en.waiting!.id;
  const reply = JSON.stringify({correct: true, explanation: 'The location is clear.', changes: []});
  const first = await request();
  const [pending] = (await service.pending(1, first)).requests;
  assert.deepEqual([pending.sentence, pending.before, pending.clipTranslation], ['屋根にいる', undefined, undefined]);
  await service.answer(first, reply);
  const reviewed = (await service.open(id)).line;
  assert.deepEqual([reviewed.translations.en.reviews.length, reviewed.translations.en.reference, notices], [1, undefined, [['en', false]]]);
  await service.compare(id, line, 'id', 'Si kucing loncat!');
  const second = await request();
  assert.deepEqual((await service.pending(1, second)).requests[0].before, ['猫が飛んだ']);
  await service.again(id, 'l2', 'en');
  await service.answer(second, reply);
  const retry = (await service.open(id)).line;
  assert.deepEqual([retry.answer?.text, retry.translations.en.covered, retry.translations.en.reviews, notices.at(-1)],
    ['屋根にいる', 2, [], ['en', true]]);
  assert.doesNotMatch(app.saved.text(`${PROFILE}/subtitling.json`), /"ja":/);
});

test('opening old work in translation mode keeps the original dictation draft and resumes the translation', async () => {
  const {service, id, line, put, saved} = await opened();
  await service.go(id, line, 'ja');
  await service.check(id, line, 'neko ga');
  await service.write(id, line, 'id', 'Si kucing');
  put(`${CLIPS}/cat.huf`, huf());
  const [card] = (await service.shelf()).clips;
  const clip = await service.open(id);
  assert.deepEqual([card.track, clip.track, clip.line.ja.text, clip.line.ja.tries, clip.line.translations.id.text],
    ['id', 'id', '猫が飛んだ', [], 'Si kucing']);
  await service.compare(id, line, 'id', 'Si kucing loncat!');
  assert.equal((await desk({}, saved).service.open(id)).track, 'id');
  put(`${CLIPS}/cat.huf`, huf(lines, {practice: 'dictation'}));
  const restored = await desk({}, saved).service.open(id);
  assert.deepEqual([restored.translationOnly, restored.line.ja.text, restored.line.ja.tries.length, restored.line.answer],
    [false, 'neko ga', 1, undefined]);
});

test('in dictation nothing of the line or its translations reaches the window before the learner is done', async () => {
  const {service, id, clip, line} = await opened();
  assert.deepEqual([clip.lines.length, clip.line.startMs, clip.line.endMs], [2, 1250, 2250]);
  const title = {...clip, title: ''};
  private_(title);
  private_(await service.write(id, line, 'ja', 'kitto'));
  const checked = await service.check(id, line, 'mokoga tonda');
  private_(checked, []);
  assert.deepEqual([checked.line.ja.check!.caught, checked.line.ja.check!.total, checked.line.ja.open], [2, 3, true]);
  const first = await service.hint(id, line, 0);
  assert.deepEqual([first.line.ja.check!.tiles[0].sound, first.line.ja.check!.tiles[0].word], ['ね', undefined]);
  private_(first);
  const second = await service.hint(id, line, 0);
  assert.deepEqual(second.line.ja.check!.tiles[0].word, {text: '猫', reading: 'ねこ'});
  private_(second, ['猫', 'ねこ']);
  await assert.rejects(service.hint(id, line, 9), /asking for a word/);
  await assert.rejects(service.ask(id, line, 'en', 'A cat flew'), /Finish the Japanese/);
  const translated = await service.write(id, line, 'en', 'A cat flew');
  assert.equal(translated.line.translations.en.offered, true);
  private_(translated, ['猫', 'ねこ']);
  const done = await service.check(id, line, 'neko ga tonda');
  assert.equal(done.line.answer!.text, '猫が飛んだ');
  assert.equal(done.line.ja.ending, 'helped', 'a word was opened on the way');
  private_(done, ['猫', 'ねこ', '飛んだ', 'とんだ']);
  const compared = await service.compare(id, line, 'en', 'A cat flew');
  assert.equal(compared.line.translations.en.reference, 'The cat jumped.');
  private_(compared, ['猫', 'ねこ', '飛んだ', 'とんだ', 'The cat', 'jumped']);
  // The other line is as covered as before.
  private_({...(await service.open(id)).lines[1]});
});

test('trying again covers the line, keeps the best result and the finished subtitle', async () => {
  const {service, id, line} = await opened();
  const caught = await service.check(id, line, 'nekogatonda');
  assert.deepEqual([caught.line.ja.ending, caught.line.ja.open, caught.summary.drafts.ja.done], ['caught', false, true]);
  await assert.rejects(service.check(id, line, 'x'), /already finished/);
  await service.write(id, line, 'ja', '猫が飛んだ！');
  const again = await service.again(id, line, 'ja');
  private_(again.line);
  assert.deepEqual([again.line.ja.text, again.line.ja.ending, again.line.ja.tries.length, again.line.answer], ['', 'caught', 1, undefined]);
  assert.deepEqual([again.summary.drafts.ja.subtitle, again.summary.drafts.ja.done], ['猫が飛んだ！', true]);
  const shown = await service.reveal(id, line);
  assert.equal(shown.line.ja.ending, 'caught', 'looking later doesn’t take the first catch away');
  const other = await service.reveal(id, 'l2');
  assert.deepEqual([other.line.ja.ending, other.summary.ending], ['shown', 'shown']);
  await assert.rejects(service.accept(id, 'l2'), /Look at the line/);
  await service.write(id, 'l2', 'ja', 'やねにいた');
  assert.equal((await service.accept(id, 'l2')).line.ja.ending, 'caught');
  const translation = await service.compare(id, line, 'id', 'Kucing terbang');
  assert.equal(translation.line.translations.id.reference, 'Kucingnya melompat.');
  assert.equal((await service.judge(id, line, 'id', 'again')).line.translations.id.verdict, 'again');
  const covered = await service.again(id, line, 'id');
  assert.deepEqual([covered.line.translations.id.reference, covered.line.translations.id.text, covered.summary.drafts.id.subtitle, covered.summary.drafts.id.done], [undefined, '', 'Kucing terbang', true]);
});

test('a line translated into both languages counts once', async () => {
  const app = await opened();
  const {service, id, line} = app;
  await service.reveal(id, line);
  await service.reveal(id, 'l2');
  await service.compare(id, line, 'en', 'It flew');
  await service.compare(id, line, 'id', 'Terbang');
  let [card] = (await service.shelf()).clips;
  assert.deepEqual([card.lines, card.done, card.complete, card.missed], [2, {ja: 2, en: 1, id: 1}, 1, 2]);
  await service.compare(id, 'l2', 'id', 'Di atap');
  [card] = (await service.shelf()).clips;
  assert.equal(card.complete, 2);
});

test('work survives a restart, down to the line, the track and the marks on screen', async () => {
  const app = await opened();
  await app.service.check(app.id, app.line, 'neko ga');
  await app.service.go(app.id, 'l2', 'id');
  await app.service.write(app.id, 'l2', 'id', 'Di atap');
  const again = desk({}, app.saved);
  const {clips: [card]} = await again.service.shelf();
  assert.deepEqual([card.id, card.next], [app.id, 2]);
  const clip = await again.service.open(card.id);
  assert.deepEqual([clip.line.id, clip.track, clip.line.translations.id.text], ['l2', 'id', 'Di atap']);
  const {line} = await again.service.go(card.id, 'l1', 'ja');
  assert.deepEqual([line.ja.text, line.ja.check!.caught, line.ja.check!.total], ['neko ga', 2, 3]);
  assert.ok(![...app.contents.keys()].some(name => name.endsWith('.tmp')));
});

test('a missed-line drill covers the target in the move itself, including after a restart', async () => {
  const {id, line, service, saved} = await opened();
  await service.write(id, line, 'ja', 'an earlier guess');
  await service.reveal(id, line);
  await service.compare(id, line, 'id', 'Kucingnya loncat!');
  await service.reveal(id, 'l2');
  await service.compare(id, 'l2', 'en', 'On the roof');
  await service.go(id, 'l2', 'en');
  const [finished] = (await service.shelf()).clips;
  assert.deepEqual([finished.complete, finished.remaining], [2, 0]);
  await assert.rejects(service.go(id, line, 'id', true), /Choose Japanese/);
  const retry = await service.go(id, line, 'ja', true);
  assert.deepEqual([retry.line.answer, retry.line.ja.text, retry.line.ja.open], [undefined, '', true]);
  assert.deepEqual(retry.summary.drafts.ja, {text: '', subtitle: 'an earlier guess', done: true, retry: true});
  const reopened = desk({}, saved).service;
  const [active] = (await reopened.shelf()).clips;
  assert.deepEqual([active.next, active.track, active.complete, active.remaining], [1, 'ja', 2, 1]);
  assert.equal((await reopened.open(id)).line.answer, undefined);
  await reopened.write(id, line, 'ja', 'neko ga');
  assert.equal((await reopened.go(id, line, 'ja', true)).line.ja.text, 'neko ga', 'a second redo preserves unfinished typing');
  await reopened.check(id, line, 'neko ga tonda');
  assert.equal((await reopened.shelf()).clips[0].remaining, 0);
  await reopened.go(id, line, 'id');
  await reopened.judge(id, line, 'id', 'again');
  assert.equal((await reopened.shelf()).clips[0].remaining, 1);
  await reopened.again(id, line, 'id');
  const [translation] = (await reopened.shelf()).clips;
  assert.deepEqual([translation.next, translation.track, translation.remaining], [1, 'id', 1]);
  await reopened.compare(id, line, 'id', 'Si kucing lompat!');
  assert.equal((await reopened.shelf()).clips[0].remaining, 0);
});

test('drafts follow a clip’s own id through renames, and a corrected line keeps the learner’s words', async () => {
  const app = await opened(desk(pair(huf(lines, {id: 'kairos:cat', practice: 'dictation'}))));
  await app.service.check(app.id, app.line, 'neko ga');
  await app.service.hint(app.id, app.line, 2);
  app.contents.clear();
  app.put(`${CLIPS}/renamed.mp4`, 'v');
  app.put(`${CLIPS}/renamed.huf`, huf([{...lines[0], words: [...lines[0].words, word('よ', 'よ')]}, lines[1]], {id: 'kairos:cat', practice: 'dictation'}));
  const {clips: [card]} = await app.service.shelf();
  assert.equal(card.id, app.id);
  const {line} = await app.service.open(card.id);
  assert.deepEqual([line.changed, line.ja.text], [true, 'neko ga']);
  const checked = await app.service.check(card.id, 'l1', 'neko ga tonda yo');
  assert.deepEqual([checked.line.changed, checked.line.ja.ending], [false, 'caught'], 'a hint for the old wording is forgotten');
});

test('a correction replays the retimed word when only the HUF line end changes', async () => {
  const {service, id, line, put} = await opened();
  const before = await service.check(id, line, 'neko ga');
  assert.equal(before.line.ja.check!.notes[0].endMs, 2250);

  // The in-memory disk uses byte length for its modification time.
  put(`${CLIPS}/cat.huf`, huf([{...lines[0], endMs: 2400}, ...lines.slice(1)], {practice: 'dictation'}) + '\n');
  await service.shelf();
  const {line: updated} = await service.open(id);
  assert.equal(updated.endMs, 2650);
  const {tiles, notes} = updated.ja.check!;
  const last = tiles.at(-1)!;
  assert.equal(last.endMs, updated.endMs);
  assert.deepEqual([notes[0].startMs, notes[0].endMs], [last.startMs, last.endMs]);
});

test('a failed save changes nothing, and unreadable work is set aside instead of overwritten', async () => {
  const app = await opened();
  await app.service.write(app.id, app.line, 'ja', 'first');
  app.state.full = true;
  await assert.rejects(app.service.write(app.id, app.line, 'ja', 'second'), /Could not save/);
  app.state.full = false;
  assert.equal((await app.service.open(app.id)).line.ja.text, 'first');
  const damaged = desk({[`${CLIPS}/cat.mp4`]: 'v', [`${CLIPS}/cat.huf`]: huf(), [`${PROFILE}/subtitling.json`]: '{"version":1,"clips":{"x":{"lines":'});
  await opened(damaged);
  assert.ok(damaged.service.wasSetAside());
  const kept = [...damaged.contents.keys()].find(name => name.includes('unreadable'))!;
  assert.equal(damaged.text(kept), '{"version":1,"clips":{"x":{"lines":');
});

test('a review goes out only when asked, quotes no covered line, and comes back to its own subtitle', async () => {
  const app = await opened();
  const {service, id, line} = app;
  const rows: Record<string, unknown> = {};
  const practice = createPracticeInbox(() => {}, async () => ({get: (key: string, fallback: unknown) => rows[key] ?? fallback, set: (key: string, value: unknown) => { rows[key] = value; }}) as never);
  const tools = withSubtitles(practice, service);
  await service.reveal(id, line);
  await service.write(id, line, 'id', 'Kucing terbang');
  assert.deepEqual(await tools.pending(5), {total: 0, requests: []});
  const asked = await service.ask(id, line, 'id', ' Kucing terbang ');
  const request = asked.line.translations.id.waiting!.id;
  const sentence = await practice.enqueue({lang: 'ja', toEnglish: true, type: 'check', level: 'Beginner', sentence: '水', attempt: 'water'});
  const {total, requests} = await tools.pending(5) as unknown as {total: number; requests: Record<string, any>[]};
  assert.equal(total, 2);
  const sent = requests.find(item => item.id === request)!;
  assert.deepEqual([sent.target, sent.sentence, sent.attempt, sent.clipTranslation, sent.before], ['Indonesian', '猫が飛んだ', 'Kucing terbang', undefined, undefined]);
  assert.match(sent.instructions, /Never call an attempt wrong for differing/);
  assert.equal((await tools.pending(5, sentence.id)).total, 1);
  await assert.rejects(tools.answer(request, '{"nope":1}'), /Return JSON/);
  const response = JSON.stringify({correct: true, translation: 'ignored', explanation: 'The surprise comes through.', changes: []});
  assert.deepEqual(await tools.answer(request, response), {id: request, answered: true});
  assert.deepEqual(app.arrived, [`${id} ${line}`]);
  await assert.rejects(tools.answer(request, response), /no longer pending/);
  const {translations} = (await service.open(id)).line;
  assert.deepEqual([translations.id.waiting, translations.id.reviews.length, translations.id.reviews[0].feedback.translation], [null, 1, 'Kucing terbang']);
  // The review quotes the line, so covering the line covers the review.
  const again = await service.again(id, line, 'ja');
  assert.deepEqual([again.line.translations.id.reviews, again.line.translations.id.covered], [[], 1]);
  private_(again.line);
  private_((await service.open(id)).line);
  const back = await service.check(id, line, 'neko ga tonda');
  assert.deepEqual([back.line.translations.id.reviews.length, back.line.translations.id.covered], [1, 0]);
  // Neighbouring lines go along only once the learner has finished them.
  await service.reveal(id, 'l2');
  await service.compare(id, 'l2', 'en', 'On the roof');
  await service.ask(id, 'l2', 'en', 'On the roof');
  const [next] = (await tools.pending(5)).requests.filter((item: any) => item.sentence === '屋根にいる') as any[];
  assert.deepEqual([next.before, next.clipTranslation], [['猫が飛んだ'], 'It’s on the roof.']);
  await service.withdraw(id, 'l2', 'en');
  assert.equal((await tools.pending(5)).total, 1);
});

test('a fresh translation hides its own old reviews, even when one arrives late or the clip reopens', async () => {
  const {service, saved, id, line, notices} = await opened();
  const answer = (explanation: string) => JSON.stringify({correct: true, explanation, changes: []});
  await service.reveal(id, line);
  for (const lang of ['en', 'id'] as const) {
    const draft = lang === 'en' ? 'The cat leapt!' : 'Si kucing lompat!';
    await service.compare(id, line, lang, draft);
    const first = (await service.ask(id, line, lang, draft)).line.translations[lang].waiting!.id;
    await service.answer(first, answer('Earlier explanation'));
  }
  const pending = (await service.ask(id, line, 'id', 'Kucingnya loncat!')).line.translations.id.waiting!.id;
  const retry = (await service.again(id, line, 'id')).line.translations;
  assert.deepEqual(retry.id.waiting, {id: pending});
  assert.deepEqual([retry.id.covered, retry.id.reviews, retry.id.reference, retry.en.reviews.length], [1, [], undefined, 1]);
  assert.doesNotMatch(JSON.stringify(retry.id), /Earlier explanation|Kucingnya|kucing/);
  await service.write(id, line, 'id', 'Eh, kucingnya lompat!');
  await service.go(id, line, 'en');
  await service.answer(pending, answer('Late explanation'));
  assert.deepEqual(notices, [['en', false], ['id', false], ['id', true]]);
  const app = desk({}, saved).service;
  const back = (await app.go(id, line, 'id')).line.translations.id;
  assert.deepEqual([back.covered, back.waiting, back.reviews, back.reference], [2, null, [], undefined]);
  const next = (await app.ask(id, line, 'id', back.text)).line.translations.id.waiting!.id;
  assert.equal((await app.pending(1, next)).requests[0].clipTranslation, undefined);
  await app.answer(next, answer('New explanation'));
  const early = (await app.open(id)).line.translations.id;
  assert.deepEqual([early.covered, early.reviews.map(review => review.id), early.reference], [2, [next], undefined]);
  await app.again(id, line, 'ja');
  assert.equal((await app.open(id)).line.translations.id.covered, 3);
  await app.reveal(id, line);
  const finished = (await app.compare(id, line, 'id', back.text)).line.translations.id;
  assert.deepEqual([finished.covered, finished.reviews.length, finished.reference], [0, 3, 'Kucingnya melompat.']);
  const en = (await app.again(id, line, 'en')).line.translations;
  assert.deepEqual([en.en.covered, en.en.reviews, en.id.reviews.length], [1, [], 3]);
});

test('an inconsistent review stays pending and a verdict belongs only to the wording judged', async () => {
  const {service, id, line} = await opened();
  await service.reveal(id, line);
  const attempt = 'The cat leapt.';
  const request = (await service.ask(id, line, 'en', attempt)).line.translations.en.waiting!.id;
  await assert.rejects(service.answer(request, JSON.stringify({correct: false, translation: attempt, explanation: 'Try this.'})), /Retry this review/);
  assert.equal((await service.pending(1, request)).total, 1);
  await service.answer(request, JSON.stringify({correct: true, explanation: 'Leapt gets the sudden movement across.'}));
  await service.compare(id, line, 'en', attempt);
  await service.judge(id, line, 'en', 'again');
  assert.equal((await service.write(id, line, 'en', attempt + ' ')).line.translations.en.verdict, 'again');
  assert.equal((await service.write(id, line, 'en', 'The cat took off!')).line.translations.en.verdict, null);
  await service.judge(id, line, 'en', 'again');
  assert.equal((await service.compare(id, line, 'en', 'The cat flew!')).line.translations.en.verdict, null);
  await service.judge(id, line, 'en', 'works');
  assert.equal((await service.ask(id, line, 'en', 'A flying cat!')).line.translations.en.verdict, null);
});

test('steps that make no sense are refused before anything is saved', async () => {
  const app = await opened();
  const before = app.writes;
  const {service, id, line} = app;
  const refused: [Promise<LineUpdate>, RegExp][] = [
    [service.write(id, line, 'fr' as Track, 'x'), /English or Indonesian/], [service.write(id, line, 'ja', 'x'.repeat(1001)), /under 1000/], [service.write(id, 'nope', 'ja', 'x'), /no longer in the clip/],
    [service.compare(id, line, 'en', '  '), /your own version/], [service.judge(id, line, 'en', 'works'), /Compare/], [service.accept(id, line), /Look at the line/],
    [service.go(id, line, 'xx' as Track), /subtitle track/], [service.hint(id, line, 0), /Check your answer/],
  ];
  for (const [step, reason] of refused) await assert.rejects(step, reason);
  assert.equal(app.writes, before);
});
