import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import type {PrivatePracticeInput} from '../main/practice/history';
import {parsePracticeFeedback, parseWordMap} from '../renderer/utils/translationPractice';
import {openHistory, practice, review, settle} from './helpers/practiceUi';
import {deferred} from './helpers/reactHookHost';

type App = ReturnType<typeof practice>;
const haruka = {id: 'token-haruka', name: 'Microsoft Haruka'};
const ichiro = {id: 'token-ichiro', name: 'Microsoft Ichiro'};
const line = 'Zebra bought a book.';
const better = '本を買った。';
const study = {lang: 'ja', toEnglish: false, level: 'Beginner'} as const;
const checked = (attempt: string, translation = better): PrivatePracticeInput =>
  ({...study, type: 'check', sentence: line, feedback: parsePracticeFeedback(review(attempt, translation, 'Quiet'), line, attempt)});
const mapped: PrivatePracticeInput = {...study, type: 'map', sentence: line, feedback: parseWordMap(
  JSON.stringify({translation: '本を買いました。', words: [{source: 'book', replacement: '本', gloss: 'Quiet link', reading: 'ほん'}]}), line)};

/** A saved record opened in Practice. No test here has a real voice or speaker. */
async function listening(t: TestContext, inputs: PrivatePracticeInput[], voices = [haruka, ichiro]) {
  const files = new Map<string, Buffer>();
  const store = openHistory(files);
  let id = '';
  for (const input of inputs) ({id} = await store.save(input));
  const app = practice(t, {files, voices});
  await app.act('practice.history');
  await app.act('history.open', {id});
  return app;
}
const speech = (app: App) => app.state('review').speech;
const redacted = (app: App) => assert.doesNotMatch(JSON.stringify(app.inspect()), /Zebra|本を|ほん|Quiet|token-/);

test('an assistant asks every time before the sentence is read aloud, and never learns its text', async t => {
  const app = await listening(t, [checked('本を買う。')]);
  assert.deepEqual(speech(app), {available: true, speaking: null, failed: false, error: null});
  await assert.rejects(app.act('review.listen'), /approve/);
  assert.match(app.prompts.at(-1)!, /Read this sentence aloud through your speakers\?$/);
  assert.deepEqual([app.speech.requests, app.speech.speakers, speech(app).speaking], [[], [], null]);
  await assert.rejects(app.act('review.listen', {confirm: true}, true), /Unknown argument/);

  await app.act('review.listen', {}, true);
  assert.equal(app.speech.requests.length, 1);
  const {lang, text, slow} = app.speech.requests[0];
  assert.deepEqual([lang, text, slow], ['ja', better, false]);
  assert.deepEqual([speech(app).speaking, app.speech.playing()], ['normal', 1]);
  redacted(app);
  assert.ok(!app.has('review.listen'));
  const asked = app.prompts.length;
  await app.act('review.stop');
  assert.deepEqual([speech(app).speaking, app.speech.playing(), app.prompts.length], [null, 0, asked]);
  await assert.rejects(app.act('review.listen', {slow: true}), /approve/);
  await app.act('review.listen', {slow: true}, true);
  assert.deepEqual([speech(app).speaking, app.speech.requests.at(-1)!.slow], ['slow', true]);
});

test('the learner’s own click plays at once, and the pressed button becomes Stop', async t => {
  const app = await listening(t, [checked('本を買う。')]);
  await app.press('Listen');
  assert.deepEqual([speech(app).speaking, app.speech.playing()], ['normal', 1]);
  assert.ok(app.button('Stop') && !app.button('Listen') && app.button('Slow'));
  await app.press('Slow');
  assert.deepEqual([speech(app).speaking, app.speech.playing()], ['slow', 1], 'one voice at a time');
  await app.press('Stop');
  assert.deepEqual([speech(app).speaking, app.speech.playing()], [null, 0]);
  assert.deepEqual([app.questions, app.prompts], [[], []]);
  app.speech.wav = async () => { throw 'failed'; };
  await app.press('Listen');
  assert.match(app.text(), /Windows couldn’t read this aloud\. Try again, or choose another voice/);
  assert.deepEqual(speech(app), {available: true, speaking: null, failed: true, error: 'failed'});
});

test('an assistant can stop a reading that Windows is still preparing, and sees when one failed', async t => {
  const app = await listening(t, [checked('本を買う。')]);
  const wav = deferred<ArrayBuffer>();
  app.speech.wav = () => wav.promise;
  const started = await app.act('review.listen', {}, true);
  const spoken = (snapshot: typeof started) => (snapshot.state.review as Record<string, any>).speech;
  assert.deepEqual(spoken(started), {available: true, speaking: 'normal', failed: false, error: null});
  assert.deepEqual([app.speech.requests.length, app.speech.speakers.length], [1, 0]);
  const asked = app.prompts.length;
  const stopped = await app.act('review.stop');
  assert.deepEqual(spoken(stopped), {available: true, speaking: null, failed: false, error: null});
  assert.equal(app.prompts.length, asked, 'stopping never asks');
  wav.resolve(new ArrayBuffer(64));
  await settle();
  app.render();
  assert.equal(app.speech.speakers.length, 0, 'the late audio never reaches a speaker');

  app.speech.wav = async () => { throw 'failed'; };
  const failed = await app.act('review.listen', {}, true);
  assert.deepEqual(spoken(failed), {available: true, speaking: null, failed: true, error: 'failed'});
  assert.ok(app.has('review.listen') && !app.has('review.stop'));
});

test('audio that arrives after the sentence left the screen is never played', async t => {
  const away: Record<string, (app: App) => unknown> = {
    'a covered answer': app => app.press('Say it again'),
    'another try': app => app.act('practice.showTry', {number: 1}),
    'the word map': app => app.press('Show word map'),
    'another view': app => app.act('practice.history'),
    'a hidden panel': app => { app.props.visible = false; app.render(); },
    'a popup': app => { app.props.covered = true; app.render(); },
    'an explanation': app => app.act('review.explain', {index: 0}),
  };
  for (const [name, leave] of Object.entries(away)) {
    const app = await listening(t, [mapped, checked('本を買う。'), checked('本を買いた。')]);
    const wav = deferred<ArrayBuffer>();
    app.speech.wav = () => wav.promise;
    await app.press('Listen');
    assert.equal(app.speech.requests.length, 1, name);
    await leave(app);
    wav.resolve(new ArrayBuffer(64));
    await settle();
    app.render();
    assert.equal(app.speech.playing(), 0, name);
  }
});

test('speech in progress stops with its card, and a covered answer cannot be read aloud', async t => {
  const app = await listening(t, [mapped, checked('本を買う。')]);
  await app.press('Listen');
  await app.press('Show word map');
  assert.equal(app.speech.playing(), 0);
  await app.press('Listen');
  assert.equal(app.speech.requests.at(-1)!.text, '本を買いました。', 'a word map reads its own translation');
  await app.press('Back to review');
  assert.equal(app.speech.playing(), 0);
  await app.press('Listen');
  await app.press('Say it again');
  assert.equal(app.speech.playing(), 0);
  assert.ok(!app.button('Listen') && !app.has('review.listen'));
  await assert.rejects(app.act('review.listen', {}, true), /unavailable/);
  assert.equal(app.speech.requests.length, 3);
});

test('any window over the visible card stops the reading, and nothing can start under it', async t => {
  const app = await listening(t, [checked('本を買う。')]);
  const look = async () => { await settle(); app.render(); };
  for (const scope of ['lookup', 'infographic', 'captionShare']) {
    const wav = deferred<ArrayBuffer>();
    app.speech.wav = scope === 'lookup' ? async () => new ArrayBuffer(64) : () => wav.promise;
    await app.press('Listen');
    const started = app.speech.speakers.length;
    const close = app.openWindow(scope);
    await look();
    assert.deepEqual([speech(app).speaking, app.speech.playing()], [null, 0], scope);
    assert.ok(!app.has('review.listen') && !app.has('review.stop'), scope);
    await assert.rejects(app.act('review.listen', {}, true), /unavailable/);
    wav.resolve(new ArrayBuffer(64));
    await settle();
    assert.equal(app.speech.speakers.length, started, `${scope}: late audio stays silent`);
    close();
  }
  assert.ok(app.has('review.listen'));

  app.speech.wav = async () => new ArrayBuffer(64);
  const closeSettings = app.openWindow('settings');
  await app.press('Listen');
  await look();
  assert.equal(app.speech.playing(), 1, 'an unsaved setting beside the card does not silence it');
  const close = app.openWindow('lookup');
  await look();
  assert.equal(app.speech.playing(), 0);
  close();
  closeSettings();

  await app.press('Listen');
  app.props.covered = true;
  app.render();
  assert.deepEqual([app.props.visible ?? true, app.speech.playing()], [true, 0], 'visibility never changed');
  assert.ok(!app.has('review.listen') && app.button('Listen')!.props.disabled);
});

test('covering a word map or a peeked review again stops the reading and takes the controls away', async t => {
  const app = await listening(t, [mapped, checked('本を買う。')]);
  await app.press('Say it again');
  for (const open of ['Show word map', 'Peek']) {
    await app.press(open);
    await app.press('Listen');
    assert.equal(app.speech.playing(), 1, open);
    await app.press('Cover again');
    assert.equal(app.speech.playing(), 0, open);
    assert.ok(!app.button('Listen') && !app.has('review.listen') && !app.has('review.stop'), open);
  }
});

test('while captions run even the learner’s click asks, and captions that start later stop it', async t => {
  const app = await listening(t, [checked('本を買う。')]);
  await app.press('Listen');
  app.props.captioning = true;
  app.render();
  assert.equal(app.speech.playing(), 0);
  await app.press('Listen');
  assert.equal(app.questions.at(-1), 'Live captions may pick up the sound. If you’re sharing, viewers could see this sentence.\n\nRead it aloud?');
  assert.equal(app.speech.requests.length, 1);
  await assert.rejects(app.act('review.listen'), /approve/);
  assert.match(app.prompts.at(-1)!, /through your speakers\? Live captions may pick up the sound\. If you’re sharing, viewers could see this sentence\.$/);
  app.answers.push(true);
  await app.press('Listen');
  assert.equal(app.speech.playing(), 1, 'an approved reading is not stopped by captions that were already on');
});

test('translating into English reads the study-language source and never the English', async t => {
  const sentence = '猫が窓の前で寝ている。';
  const feedback = parsePracticeFeedback(JSON.stringify({correct: true, explanation: 'Natural.', changes: [],
    words: [{source: '猫', replacement: 'cat', gloss: 'cat', reading: 'ねこ'}]}), sentence, 'The cat is asleep.');
  const app = await listening(t, [{...study, toEnglish: true, type: 'check', sentence, feedback}]);
  await app.press('Listen');
  assert.deepEqual(app.speech.requests.map(({lang, text}) => [lang, text]), [['ja', sentence]]);
});

test('without a voice for the language it says how to add one, and checks again', async t => {
  const voices: typeof haruka[] = [];
  const app = await listening(t, [checked('本を買う。')], voices);
  assert.match(app.text(), /Add a Japanese voice to listen.*Time &amp; language › Speech, choose Add voices and pick Japanese/);
  assert.ok(!app.button('Listen') && !app.has('review.listen'));
  assert.deepEqual(speech(app), {available: false, speaking: null, failed: true, error: 'no-voice'});
  const {installed} = app.speech;
  const found = deferred<typeof voices>();
  app.speech.installed = () => found.promise;
  await app.press('Check again');
  assert.ok(app.find(element => element.type === 'details') && !app.button('Listen'), 'the instructions stay open while it looks');
  found.resolve([]);
  await settle();
  assert.match(app.text(), /Not found yet\./);
  app.speech.installed = installed;
  voices.push(haruka);
  await app.press('Check again');
  assert.ok(app.button('Listen') && app.has('review.listen'));
  assert.equal(app.find(element => element.props.id === 'practice-voice'), undefined, 'one voice needs no menu');
});

test('voices that can’t be found offer another try instead of dead buttons', async t => {
  const app = await listening(t, [checked('本を買う。')]);
  const {installed} = app.speech;
  app.speech.installed = async () => { throw 'failed'; };
  await app.act('practice.history');
  await app.press('Review number 1');
  assert.match(app.text(), /Couldn’t find the voices on this PC/);
  assert.deepEqual(speech(app), {available: false, speaking: null, failed: true, error: 'failed'});
  app.speech.installed = installed;
  await app.press('Try again');
  assert.equal(speech(app).available, true);
});

test('a voice is remembered for its language, by click or by its short name, and choosing one is silent', async t => {
  const app = await listening(t, [checked('本を買う。')]);
  app.change('practice-voice', ichiro.id);
  await settle();
  assert.deepEqual([...app.speech.settings], [['tts.voice.ja', ichiro.id]]);
  await app.press('Listen');
  assert.equal(app.speech.requests.at(-1)!.voice, ichiro.id);
  assert.deepEqual(app.inputs('review.voice').name.enum, ['Haruka', 'Ichiro']);
  assert.equal(app.state('review').voice, 'Ichiro');
  await app.act('review.voice', {name: 'Haruka'});
  assert.equal(app.state('review').voice, 'Haruka');
  assert.equal(app.speech.settings.get('tts.voice.ja'), haruka.id);
  assert.deepEqual([app.speech.playing(), app.speech.requests.length, app.prompts], [0, 1, []]);
});

test('voices that share a name stay apart in the menu and for an assistant', async t => {
  const voices = [haruka, {id: 'token-second', name: 'Haruka'}, {id: 'token-third', name: 'Microsoft Haruka'}];
  const app = await listening(t, [checked('本を買う。')], voices);
  assert.deepEqual(app.inputs('review.voice').name.enum, ['Haruka', 'Haruka (2)', 'Haruka (3)']);
  assert.match(app.text(), /Haruka Haruka \(2\) Haruka \(3\)/);
  await app.act('review.voice', {name: 'Haruka (2)'});
  assert.equal(app.state('review').voice, 'Haruka (2)');
  await app.press('Listen');
  assert.equal(app.speech.requests.at(-1)!.voice, 'token-second');
  redacted(app);
});

test('an assistant can look again for a missing or unreadable voice, and only then', async t => {
  const voices: typeof haruka[] = [];
  const app = await listening(t, [checked('本を買う。')], voices);
  assert.ok(app.has('review.checkVoices') && !app.has('review.voice'));
  assert.ok(!('voice' in app.state('review')), 'no menu, no voice');
  await app.act('review.checkVoices');
  assert.equal(speech(app).error, 'no-voice');
  assert.match(app.text(), /Not found yet\./, 'the learner sees the answer too');
  const {installed} = app.speech;
  app.speech.installed = async () => { throw 'failed'; };
  await app.act('review.checkVoices');
  assert.equal(speech(app).error, 'failed');
  assert.match(app.text(), /Couldn’t find the voices on this PC/);
  app.speech.installed = installed;
  voices.push(haruka);
  await app.act('review.checkVoices');
  assert.deepEqual(speech(app), {available: true, speaking: null, failed: false, error: null});
  assert.ok(!app.has('review.checkVoices') && !('voice' in app.state('review')), 'one voice needs no menu');
  assert.deepEqual([app.prompts, app.speech.requests, app.speech.speakers], [[], [], []]);

  // A sentence Windows could not read is not a missing voice. Listen is already the way to try again.
  app.speech.wav = async () => { throw 'failed'; };
  await app.press('Listen');
  assert.ok(speech(app).failed && !app.has('review.checkVoices'));
});

test('a very long sentence, and a PC without Windows voices, offer nothing to press', async t => {
  const long = await listening(t, [checked('本を買う。', 'あ'.repeat(501))]);
  assert.equal(long.button('Listen')!.props.disabled, true);
  assert.match(long.text(), /Listening works up to 500 characters/);
  assert.ok(!long.has('review.listen'));
  const files = new Map<string, Buffer>();
  const {id} = await openHistory(files).save(checked('本を買う。'));
  const mac = practice(t, {files, voices: [haruka, ichiro]});
  window.miteiru.platform = 'darwin';
  await mac.act('practice.history');
  await mac.act('history.open', {id});
  assert.match(mac.text(), /Quiet summary/);
  assert.doesNotMatch(mac.text(), /Listen|Slow|voice/);
  assert.deepEqual(speech(mac), {available: false, speaking: null, failed: false, error: null});
  for (const name of ['listen', 'stop', 'voice', 'checkVoices']) assert.ok(!mac.has(`review.${name}`), name);
});
