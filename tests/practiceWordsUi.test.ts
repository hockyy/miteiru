import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import type {PrivatePracticeInput} from '../main/practice/history';
import {saveWordQuestion} from '../renderer/components/Learn/SuggestedWords';
import {parsePracticeFeedback, parseWordMap} from '../renderer/utils/translationPractice';
import {openHistory, practice, review, settle} from './helpers/practiceUi';
import {deferred} from './helpers/reactHookHost';

type App = ReturnType<typeof practice>;
const line = 'Zebra went to the museum in the rain.';
const suggestion = '雨で美術館に行った。';
const token = (origin: string, pos: string, hiragana = origin, basicForm = origin) => ({origin, basicForm, pos, hiragana});
const particle = (origin: string) => token(origin, '助詞-格助詞-一般');
const went = token('行った', '動詞-自立', 'いった', '行く');
const rain = token('雨', '名詞-一般', 'あめ'), museum = token('美術館', '名詞-一般', 'びじゅつかん');
const latin = (origin: string) => token(origin, '名詞-固有名詞-組織');
const tokens = {
  [suggestion]: [rain, particle('で'), museum, particle('に'), went],
  'rainでmuseumに行った。': [latin('rain'), particle('で'), latin('museum'), particle('に'), went],
  '雨でmuseumに行った。': [rain, particle('で'), latin('museum'), particle('に'), went],
};
const glosses = {雨: 'wet weather', 美術館: 'art gallery', 行く: 'to go'};
const study = {lang: 'ja', toEnglish: false, level: 'Beginner'} as const;
const checked = (attempt: string, correct = false): PrivatePracticeInput =>
  ({...study, type: 'check', sentence: line, feedback: parsePracticeFeedback(review(attempt, suggestion, 'Quiet', correct), line, attempt)});
const mapped: PrivatePracticeInput = {...study, type: 'map', sentence: line, feedback: parseWordMap(
  JSON.stringify({translation: suggestion, words: [{source: 'rain', replacement: '雨', gloss: 'Quiet link', reading: 'あめ'}]}), line)};

async function reviewed(t: TestContext, inputs: PrivatePracticeInput[], levels: Record<string, number> = {}, options = {}) {
  const files = new Map<string, Buffer>();
  const store = openHistory(files);
  let id = '';
  for (const input of inputs) ({id} = await store.save(input));
  const app = practice(t, {files, words: {tokens, glosses, levels}, ...options});
  await app.act('practice.history');
  await app.act('history.open', {id});
  return app;
}
const words = (app: App) => app.state('review').words;
const secret = /雨|あめ|wet weather|美術館|びじゅつかん|art gallery|行く|Quiet|Zebra/;
const redacted = (app: App) => assert.doesNotMatch(JSON.stringify(app.inspect()), secret);

test('scrolling the feedback cannot carry its last line over the next row of suggested words', async t => {
  const input = checked('rainでmuseumに行った。');
  input.feedback.explanation = 'Here is a longer explanation that wraps onto another line. '.repeat(6);
  const app = await reviewed(t, [input]);
  const grid = app.find(el => el.props.className?.includes('grid-cols-[minmax(0,1.05fr)'));
  assert.ok(grid);
  const [feedback, details, vocabulary] = grid.props.children;
  assert.equal(details.type, 'aside');
  assert.ok(vocabulary);
  // A sticky grid item is clipped to the grid, which also contains the next row.
  // The first row needs its own containing block to bound any sticky descendants.
  assert.doesNotMatch(feedback.props.className, /sticky/);
  assert.match(feedback.props.className, /self-stretch/);
  assert.match(feedback.props.children.props.className, /sticky/);
  assert.match(app.text(), /wraps onto another line\..*Words in the suggestion/);
});
const saveFirst = 'Save word 1 to Learning';

test('words the answer lacked are listed by number, and an assistant sees only their status', async t => {
  const app = await reviewed(t, [checked('rainでmuseumに行った。')], {美術館: 2});
  const text = app.text();
  assert.match(text, /Words in the suggestion .*not in your answer, which may also have been fine\./);
  assert.match(text, /1 雨 あめ wet weather \+ Learning 2 美術館 びじゅつかん art gallery Known/);
  assert.match(text, /Saved words join Flashcards, and connected assistants can see them\./);
  const {token: list, items} = words(app);
  assert.match(list, /^[0-9a-f-]{36}$/);
  assert.deepEqual(items, [{number: 1, status: 'new'}, {number: 2, status: 'known'}]);
  redacted(app);
  assert.deepEqual([app.saves, app.prompts, app.questions], [[], [], []], 'nothing is saved by looking');
});

test('a legacy saved word shows Known and offers no save or confirmation', async t => {
  const app = await reviewed(t, [checked('rainでmuseumに行った。')], {雨: 3});
  const {token, items} = words(app);
  assert.deepEqual(items, [{number: 1, status: 'known'}, {number: 2, status: 'new'}]);
  assert.match(app.text(), /wet weather Known/);
  await assert.rejects(app.act('review.saveWord', {token, number: 1}, true), /already saved/);
  assert.deepEqual([app.saves, app.prompts], [[], []]);
  redacted(app);
});

test('each button saves exactly its own word, once, without a prompt', async t => {
  const app = await reviewed(t, [checked('rainでmuseumに行った。')]);
  const written = deferred<void>();
  const asked: string[] = [];
  const save = app.props.onSaveWord!;
  // As in the page, a word keeps its old level until the store has answered.
  app.props.onSaveWord = async word => { asked.push(word); await written.promise; return save(word); };
  await app.press(saveFirst);
  assert.match(app.text(), /Saving…/);
  assert.equal(app.button('Save word 2 to Learning')!.props.disabled, true);
  void app.button('Save word 2 to Learning')!.props.onClick();
  await settle();
  assert.deepEqual([asked, app.saves], [['雨'], []], 'a press during a save changes nothing');
  assert.ok(!app.has('review.saveWord'));
  app.focus.length = 0;
  written.resolve();
  await settle();
  assert.deepEqual(app.saves, ['雨']);
  assert.deepEqual(app.focus, ['suggested-words'], 'the pressed button is gone');
  assert.deepEqual(words(app).items.map((item: {status: string}) => item.status), ['learning', 'new']);
  assert.ok(!app.button(saveFirst) && app.button('Save word 2 to Learning'));
  assert.deepEqual([app.prompts, app.questions], [[], []]);
});

test('an assistant asks for every word, and only the prompt names it', async t => {
  const app = await reviewed(t, [checked('rainでmuseumに行った。')]);
  const {token: list} = words(app);
  const control = app.inspect().controls.find(({id}) => id === 'review.saveWord')!;
  assert.equal(control.requiresDecision, true, 'every save asks, whichever word it is');
  assert.ok(!('mayRequireDecision' in control), 'and never only maybe');
  await assert.rejects(app.act('review.saveWord', {token: list, number: 1}), /approve/);
  assert.match(app.prompts.at(-1)!, /Save “雨” to Learning\?\n\nあめ · wet weather\n\nSaved words join Flashcards, and connected assistants can see them\.$/);
  assert.deepEqual(app.saves, []);
  const snapshot = await app.act('review.saveWord', {token: list, number: 1}, true);
  assert.deepEqual(app.saves, ['雨']);
  assert.deepEqual((snapshot.state.review as Record<string, any>).words, {token: list, items: [{number: 1, status: 'learning'}, {number: 2, status: 'new'}]});
  assert.doesNotMatch(JSON.stringify(snapshot), secret);

  const asked = app.prompts.length;
  for (const inputs of [{token: list, number: 1}, {token: list, number: 3}, {token: 'old', number: 2}, {number: 2}, {token: list, number: 2, confirm: true}]) {
    await assert.rejects(app.act('review.saveWord', inputs, true), (error: Error) => !secret.test(error.message));
  }
  assert.deepEqual([app.prompts.length, app.saves.length], [asked, 1], 'a wrong request is refused before anyone is asked');
  await assert.rejects(app.act('review.saveWord', {token: list, number: 2}), /approve/);
  assert.equal(app.prompts.length, asked + 1, 'one approval never covers the next word');
});

test('the prompt always names the word and what saving shares, whatever the dictionary knows', () => {
  const shares = 'Saved words join Flashcards, and connected assistants can see them.';
  const ask = (word: string, reading = '', meaning = '') => saveWordQuestion({word, reading, meaning}).split('\n\n');
  assert.deepEqual(ask('雨', 'あめ', 'rain'), ['Save “雨” to Learning?', 'あめ · rain', shares]);
  assert.deepEqual(ask('雨'), ['Save “雨” to Learning?', shares]);
  assert.deepEqual(ask('コンピューター', 'こんぴゅーたー', 'computer'), ['Save “コンピューター” to Learning?', 'computer', shares]);
});

test('a token from another try no longer saves anything', async t => {
  const app = await reviewed(t, [checked('rainでmuseumに行った。'), checked('雨でmuseumに行った。')]);
  const {token: newest, items} = words(app);
  assert.equal(items.length, 1, 'the second answer already had one of them');
  await app.act('practice.showTry', {number: 1});
  assert.equal(words(app).items.length, 2);
  await assert.rejects(app.act('review.saveWord', {token: newest, number: 1}, true));
  assert.deepEqual([app.prompts, app.saves], [[], []]);
});

test('a save that fails or was overtaken says so without the word', async t => {
  const levels: Record<string, number> = {};
  const app = await reviewed(t, [checked('rainでmuseumに行った。')], levels);
  const save = app.props.onSaveWord!;
  const logged: unknown[] = [];
  const {error} = console;
  console.error = (...args: unknown[]) => { logged.push(args); };
  t.after(() => { console.error = error; });
  app.props.onSaveWord = async word => { throw new Error(`Could not write ${word}`); };
  await assert.rejects(app.act('review.saveWord', {token: words(app).token, number: 2}, true),
    (cause: Error) => /could not be saved/.test(cause.message) && !secret.test(cause.message));
  assert.match(app.text(), /Couldn’t save word 2\. Try again\./);
  assert.equal(words(app).items[1].status, 'new');
  assert.deepEqual(logged, []);

  app.props.onSaveWord = save;
  levels.雨 = 2;
  await app.press('Save word 2 to Learning');
  assert.doesNotMatch(app.text(), /Couldn’t save/);
  assert.deepEqual(words(app).items, [{number: 1, status: 'known'}, {number: 2, status: 'learning'}], 'a word made Known elsewhere stays Known');
});

test('accepted, covered, mapped and English answers offer no words', async t => {
  const hidden = (app: App) => {
    assert.doesNotMatch(app.text(), /Words in the suggestion/);
    assert.equal(app.inspect().state.review ? words(app) : undefined, undefined);
    assert.ok(!app.has('review.saveWord'));
  };
  hidden(await reviewed(t, [checked(suggestion, true)]));
  hidden(await reviewed(t, [mapped]));
  const app = await reviewed(t, [checked('rainでmuseumに行った。')]);
  assert.ok(words(app));
  await app.press('Say it again');
  hidden(app);
  await app.press('Peek');
  assert.ok(words(app), 'peeking shows the review again');
  const sentence = suggestion, attempt = 'I went to a museum.';
  hidden(await reviewed(t, [{...study, toEnglish: true, type: 'check', sentence, feedback: parsePracticeFeedback(JSON.stringify({
    correct: false, translation: 'I went to the museum in the rain.', explanation: 'Rain is missing.',
    changes: [{source: '雨', replacement: 'rain', kind: 'vocabulary', explanation: 'Missing.'}], words: [],
  }), sentence, attempt)}]));
});

test('words that arrive under a popup or a dialog offer nothing until it closes', async t => {
  for (const way of ['popup', 'explanation', 'dialog']) {
    const analysis = deferred<object[]>();
    const app = await reviewed(t, [checked('rainでmuseumに行った。')], {}, {
      words: {tokens: {...tokens, [suggestion]: analysis.promise}, glosses, levels: {}},
    });
    assert.deepEqual([words(app), app.has('review.saveWord')], [undefined, false], 'nothing before the analysis is done');
    let close = () => { app.props.covered = false; };
    if (way === 'popup') app.props.covered = true;
    else if (way === 'explanation') await app.act('review.explain', {index: 0});
    else close = app.openWindow('captionShare');
    app.render();
    analysis.resolve(tokens[suggestion]);
    await settle();
    assert.ok(!app.has('review.saveWord'), way);
    if (way !== 'dialog') assert.equal(words(app), undefined, way);
    await assert.rejects(app.act('review.saveWord', {token: 'any', number: 1}, true), /unavailable/);
    redacted(app);
    if (way === 'explanation') continue;
    close();
    assert.equal(words(app).items.length, 2, way);
    assert.ok(app.has('review.saveWord'), way);
    assert.deepEqual([app.saves, app.prompts], [[], []], way);
  }
});

test('a save prompt stops the reading first, and a popup takes away both', async t => {
  const app = await reviewed(t, [checked('rainでmuseumに行った。')], {}, {voices: [{id: 'token-haruka', name: 'Microsoft Haruka'}]});
  await app.press('Listen');
  assert.equal(app.speech.playing(), 1);
  await app.press(saveFirst);
  assert.equal(app.speech.playing(), 1, 'saving by hand leaves Stop within reach');
  let playing = -1;
  const {push} = app.prompts;
  app.prompts.push = (...prompts) => { playing = app.speech.playing(); return push.apply(app.prompts, prompts); };
  await assert.rejects(app.act('review.saveWord', {token: words(app).token, number: 2}), /approve/);
  assert.equal(playing, 0, 'the prompt would have blocked Stop');

  await app.press('Listen');
  const close = app.openWindow('lookup');
  app.render();
  assert.equal(app.speech.playing(), 0);
  assert.ok(!app.has('review.saveWord') && !app.has('review.listen'));
  close();
  assert.ok(app.has('review.saveWord') && app.has('review.listen'));

  const {token: list} = words(app);
  app.props.covered = true;
  app.render();
  assert.deepEqual([words(app), app.has('review.saveWord')], [undefined, false], 'a covered list offers no token');
  assert.match(app.text(), /Words in the suggestion/, 'but stays put, so the page does not jump');
  app.props.covered = false;
  assert.equal(words(app).token, list);
  await app.act('review.explain', {index: 0});
  assert.deepEqual([words(app), app.has('review.saveWord')], [undefined, false]);
});
