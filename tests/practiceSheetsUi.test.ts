import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {validateInfographic} from '../main/infographic/model';
import type {PrivatePracticeInput} from '../main/practice/history';
import {infographicFromPractice} from '../renderer/utils/infographicReview';
import {parsePracticeFeedback, parseWordMap, type PracticeFeedback} from '../renderer/utils/translationPractice';
import {openHistory, practice} from './helpers/practiceUi';

const card = {lang: 'ja', level: 'Beginner'} as const;
const english = 'Zebra bought a book.';
const japanese = '本を買った。';
const cat = '猫が寝ている。';
const map = (gloss: string, sentence = english, toEnglish = false): PrivatePracticeInput => ({...card, toEnglish, type: 'map', sentence,
  feedback: parseWordMap(JSON.stringify(toEnglish
    ? {translation: 'The cat is asleep.', words: [{source: '猫', replacement: 'cat', gloss, reading: 'ねこ'}]}
    : {translation: japanese, words: [{source: 'book', replacement: '本', gloss, reading: 'ほん'}]}), sentence)!});
const intoEnglish = (sentence = cat, translation = 'The cat is asleep.', attempt = 'Cat sleeping.'): PrivatePracticeInput => ({
  ...card, toEnglish: true, type: 'check', sentence, feedback: parsePracticeFeedback(JSON.stringify({correct: false, translation,
    explanation: 'Quiet summary.', changes: [], words: [{source: '猫', replacement: 'cat', gloss: 'cat', reading: 'ねこ'}]}), sentence, attempt)!});
const intoJapanese = (attempt: string): PrivatePracticeInput => ({...card, toEnglish: false, type: 'check', sentence: english,
  feedback: parsePracticeFeedback(JSON.stringify({correct: false, translation: japanese, explanation: 'Quiet summary.', changes: [], words: []}),
    english, attempt)!});

/** Practice over records a closed Miteiru left behind, noting each sheet it asks for. */
async function start(t: TestContext, ...inputs: PrivatePracticeInput[]) {
  const files = new Map<string, Buffer>();
  const store = openHistory(files);
  let id = '';
  for (const input of inputs) ({id} = await store.save(input));
  const sheets: [PracticeFeedback, boolean][] = [];
  const app = practice(t, {files, openRouterApiKey: 'test-secret',
    onInfographic: async (feedback, toEnglish) => { sheets.push([feedback as PracticeFeedback, toEnglish]); return true; }});
  const open = async (inputs = {}) => {
    await app.act('practice.history');
    await app.act('history.open', {id, ...inputs});
  };
  const make = (number: number, card = app.state().card) => app.act('practice.infographic', {card, number});
  /** Nothing was asked, sent, paid for or moved between the stores. */
  const quiet = () => assert.deepEqual([app.calls, app.prompts, app.questions, app.rows], [[], [], [], []]);
  return {app, sheets, open, make, quiet, saved: () => openHistory(files).list('ja')};
}
const written = (app: ReturnType<typeof practice>) => app.find(element => element.props.id === 'practice-attempt')?.props.value;

test('a sheet uses exactly the word map on screen, for free', async t => {
  const {app, sheets, open, make, quiet, saved} = await start(t, map('First gloss'), map('Second gloss'));
  await open();
  const before = await saved();
  assert.deepEqual([app.state().maps, app.state().shownMap, app.state().shownTry], [2, 2, null]);
  assert.deepEqual(app.inputs('practice.infographic').number, {type: 'integer', minimum: 2, maximum: 2});
  await make(2);
  await app.act('practice.showMap', {number: 1});
  await assert.rejects(make(2), 'the other map is not on screen');
  await assert.rejects(make(1, 'an older card'));
  await app.press('Make a study sheet');
  assert.deepEqual(sheets.map(([{words}, toEnglish]) => [words[0].gloss, toEnglish]), [['Second gloss', false], ['First gloss', false]]);
  quiet();
  assert.deepEqual(await saved(), before);
  assert.doesNotMatch(JSON.stringify(app.inspect()), /Zebra|本を|gloss/);
});

test('an unsent answer under a word map stays exactly as typed', async t => {
  const {app, sheets, make, quiet} = await start(t, map('First gloss'));
  app.change('practice-source', english);
  app.type('本をか');
  await app.act('practice.history');
  const [{id}] = app.state('history').items;
  await app.act('history.open', {id, map: true}, true);
  app.prompts.length = 0;
  const shown = app.state();
  await make(1);
  assert.deepEqual(app.state(), shown);
  await app.press('Back to');
  assert.equal(written(app), '本をか');
  assert.ok(!app.has('practice.infographic') && !app.button('Make a study sheet'), 'an editor has no result to use');
  assert.equal(sheets.length, 1);
  quiet();
});

test('a review of an English answer makes a sheet about the Japanese sentence', async t => {
  const {app, sheets, open, make, quiet} = await start(t, intoEnglish(cat, `The cat is asleep, ${'and it has been for a while, '.repeat(4)}as usual.`));
  await open();
  assert.match(app.button('Make a study sheet')!.props.title, /not your answer/);
  await make(1);
  const [[feedback, toEnglish]] = sheets;
  assert.deepEqual([feedback.sentence, toEnglish], [cat, true]);
  assert.ok(feedback.translation.length > 80, 'only the Japanese has to fit');
  const content = infographicFromPractice({...feedback, translation: 'The cat is asleep.'}, toEnglish);
  assert.deepEqual([validateInfographic(content), content.source, content.review], [[], cat, undefined]);
  assert.doesNotMatch(JSON.stringify(content), /Cat sleeping/);
  quiet();

  const long = await start(t, intoEnglish('猫が寝ている。'.repeat(12), 'Many cats.'));
  await long.open();
  assert.ok(!long.app.has('practice.infographic') && !long.app.button('Make a study sheet'));
  assert.match(long.app.text(), /Study sheets fit up to 80 characters/);

  const plain = await start(t, intoJapanese('本を買う。'));
  await plain.open();
  assert.equal(plain.app.button('Make a study sheet')!.props.title, undefined);
  await plain.make(1);
  assert.deepEqual([plain.sheets[0][0].attempt, plain.sheets[0][1]], ['本を買う。', false]);
});

test('an assistant’s word map and review work the same and stay in Inbox', async t => {
  const {app, sheets, make, saved} = await start(t);
  const row = await app.queue.enqueue({...card, toEnglish: false, type: 'map', sentence: english, attempt: ''});
  await app.queue.answer(row.id, JSON.stringify({translation: japanese, words: [{source: 'book', replacement: '本', gloss: 'book', reading: 'ほん'}]}));
  app.props.view = 'inbox';
  await app.act('inbox.open', {id: row.id});
  assert.deepEqual([app.state().shownTry, app.state().shownMap], [null, null]);
  const rows = structuredClone(app.rows);
  await assert.rejects(make(2));
  await make(1);

  const check = await app.queue.enqueue({...card, toEnglish: true, type: 'check', sentence: cat, attempt: 'Cat sleeping.'});
  await app.queue.answer(check.id, JSON.stringify({correct: false, translation: 'The cat is asleep.', explanation: 'Quiet summary.', changes: [], words: []}));
  app.props.view = 'inbox';
  await app.act('inbox.open', {id: check.id});
  await make(1);
  assert.deepEqual(sheets.map(([{sentence}, toEnglish]) => [sentence, toEnglish]), [[english, false], [cat, true]]);
  assert.deepEqual(app.rows.filter(item => item.id === row.id), rows, 'the row it came from is unchanged');
  assert.deepEqual([app.calls, app.prompts, await saved()], [[], [], []]);
});

test('nothing hidden, covered or behind another window can become a sheet', async t => {
  const {app, sheets, open} = await start(t, map('First gloss'), intoJapanese('本を買う。'));
  const none = (why: string) => assert.ok(!app.has('practice.infographic'), why);
  none('an empty card');
  await open();
  assert.ok(app.has('practice.infographic'));
  const close = app.openWindow('lookup');
  none('a word is open over the review');
  close();
  app.props.covered = true;
  none('the sheet editor is open');
  app.props.covered = false;
  app.props.visible = false;
  none('another panel fills the window');
  app.props.visible = true;
  await app.act('practice.history');
  none('History is open');
  await app.act('history.close');

  await app.act('practice.again');
  none('the suggestion is covered');
  assert.ok(!app.button('Make a study sheet'));
  await app.act('practice.peek');
  none('a look back during a new try');
  await app.act('practice.peek');
  await app.act('practice.openMap');
  assert.deepEqual([app.state().phase, app.state().shownMap, app.has('practice.infographic')], ['again', 1, true]);
  await app.act('practice.peek');
  none('the map is closed again');
  assert.equal(app.state().phase, 'again');
  assert.equal(sheets.length, 0);

  const unsupported = practice(t, {files: app.files});
  await unsupported.act('practice.history');
  const [{id}] = unsupported.state('history').items;
  await unsupported.act('history.open', {id, map: true});
  assert.ok(!unsupported.has('practice.infographic') && !unsupported.button('Make a study sheet'));
});
