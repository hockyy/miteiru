import assert from 'node:assert/strict';
import {join} from 'node:path';
import {test} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import type {PracticeItem} from '../main/mcp/practiceInbox';
import type {PrivatePracticeInput} from '../main/practice/history';
import {isWaiting} from '../renderer/components/Learn/PracticeInbox';
import {PracticeReview} from '../renderer/components/Learn/PracticeReview';
import {parsePracticeFeedback, parseWordMap} from '../renderer/utils/translationPractice';
import {openHistory, practice, review, settle} from './helpers/practiceUi';
import {deferred} from './helpers/reactHookHost';

type App = ReturnType<typeof practice>;
const line = 'Zebra bought a book.';
const answer = '本を買う。';
const better = '本を買った。';
const openRouterApiKey = 'test-secret';
const study = {lang: 'ja', toEnglish: false, level: 'Beginner'} as const;
const generated = (sentence = line): PrivatePracticeInput => ({...study, type: 'generate', sentence});
const checked = (attempt = answer, note = 'Quiet', sentence = line): PrivatePracticeInput =>
  ({...study, type: 'check', sentence, feedback: parsePracticeFeedback(review(attempt, better, note), sentence, attempt)});
const wordMap = (note: string) => JSON.stringify({translation: better, words: [{source: 'book', replacement: '本', gloss: `${note} link`, reading: 'ほん'}]});
const mapped = (note = 'Map', sentence = line): PrivatePracticeInput => ({...study, type: 'map', sentence, feedback: parseWordMap(wordMap(note), sentence)});

/** What a closed Miteiru left on disk. */
async function saved(...inputs: PrivatePracticeInput[]) {
  const files = new Map<string, Buffer>();
  const store = openHistory(files);
  let id = '';
  for (const input of inputs) ({id} = await store.save(input));
  return {files, id, list: () => openHistory(files).list('ja')};
}
const written = (app: App) => app.find(element => element.props.id === 'practice-attempt')?.props.value;
const redacted = (app: App) => assert.doesNotMatch(JSON.stringify(app.inspect()), /Zebra|本を|ほん|Quiet|First|Second|Third|Map link|test-secret|test-model/);
const items = (app: App) => app.state('history').items as {id: string; number: number; private: boolean}[];
async function open(app: App, id: string, inputs = {}) {
  await app.act('practice.history');
  await app.act('history.open', {id, ...inputs});
}
function draft(app: App, attempt = answer, sentence = line) {
  app.change('practice-source', sentence);
  app.type(attempt);
}

test('History numbers both stores together, and a snapshot holds only ids, numbers and which store', async t => {
  const {files} = await saved(...Array.from({length: 26}, (_, n) => checked(answer, 'Quiet', `Zebra ${n} has a book.`)), generated('Zebra waits for a book.'));
  const app = practice(t, {files});
  await app.act('practice.draft', {sentence: line});
  await app.say(answer);
  await app.reply(app.state().requestId, better, 'Quiet');
  await app.queue.enqueue({...study, type: 'check', sentence: 'Zebra has no reply.', attempt: answer});
  await app.press('History');
  assert.equal(app.props.view, 'history');
  assert.equal(app.focus.at(-1), 'practice-history');
  const {items: first, ...view} = app.state('history');
  assert.deepEqual(view, {filter: 'practiced', page: 1, pages: 2, loading: false, failed: false, unreadable: false});
  const reviewed = app.rows.find(row => row.feedback)!;
  assert.deepEqual(first[0], {id: reviewed.id, number: 1, private: false});
  assert.deepEqual(first.map((item: {number: number}) => item.number), Array.from({length: 25}, (_, n) => n + 1));
  assert.ok(first.slice(1).every((item: {private: boolean}) => item.private));
  assert.match(app.text(), / 1 Assistant English → Japanese 1 review [^→]*Zebra bought a book\. .* 2 Private · OpenRouter English → Japanese 1 review [^→]*Zebra 25/);
  assert.doesNotMatch(app.text(), /no reply|waits for/);
  redacted(app);
  await app.act('history.page', {page: 2});
  assert.deepEqual(items(app).map(item => item.number), [26, 27]);
  await app.act('history.filter', {show: 'unanswered'});
  assert.deepEqual(items(app).map(({number, private: hidden}) => [number, hidden]), [[1, true]]);
  assert.match(app.text(), /not answered yet [^→]*Zebra waits/);
  assert.ok(!app.has('history.page'));
  await app.act('history.filter', {show: 'assistant'});
  assert.deepEqual(items(app).map(item => item.id), [reviewed.id]);
  redacted(app);
  await app.act('history.close');
  assert.equal(app.props.view, 'practice');
  assert.equal(app.inspect().state.history, undefined);
  assert.deepEqual(app.prompts, []);
});

test('History returns to where it was opened, and never takes focus from another panel', async t => {
  const app = practice(t);
  app.props.view = 'inbox';
  app.page.activeElement = {};
  app.focus.length = 0;
  await app.press('History');
  assert.deepEqual(app.focus, []);
  assert.match(app.text(), /Nothing practiced yet/);
  await app.press('Inbox');
  assert.equal(app.props.view, 'inbox');
});

test('after a restart a private record opens with every try, its word links and a sheet numbered like its try', async t => {
  const {files, id, list} = await saved(generated(), mapped(), checked(answer, 'First'), checked('本を買いた。', 'Second'));
  const sheets: any[] = [];
  const app = practice(t, {files, openRouterApiKey, replies: [review('本を買いました。', better, 'Third')],
    onInfographic: async feedback => { sheets.push(feedback); return true; }});
  await open(app, id);
  const {phase, tries, shownTry, provider, inboxId, saved: store} = app.state();
  assert.deepEqual({phase, tries, shownTry, provider, inboxId, store},
    {phase: 'review', tries: 2, shownTry: 2, provider: 'openrouter', inboxId: null, store: 'private'});
  assert.match(app.text(), /Tries 1 2.*Saved privately on this PC.*Second summary/);
  await app.act('practice.showTry', {number: 1});
  const shown = app.find(element => !!element.props.feedback && !!element.props.sourceLang)!;
  const page = renderToStaticMarkup(React.createElement(PracticeReview, {...shown.props, initialTab: 'Word by word'}));
  assert.match(page, /First link/);
  assert.match(page, /ほん/);
  await assert.rejects(app.act('practice.infographic', {card: app.state().card, number: 2}));
  await app.act('practice.infographic', {card: app.state().card, number: 1});
  assert.deepEqual(sheets.map(sheet => sheet.attempt), [answer]);
  redacted(app);

  await app.press('Say it again');
  assert.equal(app.state().phase, 'again');
  assert.doesNotMatch(app.text(), /summary|本を買った/);
  await app.press('Peek');
  assert.match(app.text(), /Second summary/);
  await app.press('Cover again');
  app.type('本を買いました。');
  await app.press('Check translation');
  assert.deepEqual([app.state().tries, app.state().shownTry, app.state().saved], [3, 3, 'private']);
  assert.equal(app.calls.length, 1);
  assert.deepEqual((await list()).map(row => [row.id, row.tries.length]), [[id, 3]]);
  assert.deepEqual(app.rows, []);
  redacted(app);
});

test('a record with reviews and a word map offers both, and only it accepts the map option', async t => {
  const {files, id} = await saved(checked(answer, 'Quiet', 'Zebra has another book.'), mapped(), checked(answer, 'First'));
  const app = practice(t, {files, openRouterApiKey});
  await app.press('History');
  assert.match(app.text(), /Practice history · Japanese.*1 review · word map/);
  await app.press('Word map number 1');
  assert.deepEqual([app.state().feedback.words, app.state().tries, app.state().saved], [1, 0, 'private']);
  assert.deepEqual([app.state().maps, app.state().shownMap], [1, 1]);
  assert.ok(!app.has('practice.showMap') && !app.button('Word map 1'), 'one map needs no picker');
  await open(app, id);
  assert.match(app.text(), /First summary/);
  await open(app, id, {map: true});
  assert.equal(app.state().tries, 0);
  await app.act('practice.history');
  await assert.rejects(app.act('history.open', {id: items(app)[1].id, map: true}), /no separate word map/);
  assert.equal(app.props.view, 'history');
});

test('every saved word map can be shown by number, with an unsent answer kept behind them', async t => {
  const {files, id} = await saved(mapped('First'), mapped('Second'), mapped('Third'), checked(answer, 'Quiet'));
  const app = practice(t, {files, openRouterApiKey});
  const shown = () => app.find(element => !!element.props.feedback && !!element.props.sourceLang)!;
  await open(app, id);
  assert.equal(app.state().shownMap, null);
  await app.press('Say it again');
  app.type('続きの答え');
  await app.press('History');
  assert.match(app.text(), /1 review · 3 word maps/);
  await app.press('Remove number 1');
  assert.match(app.questions.pop()!, /with its review and all 3 word maps\?/);
  await app.press('Word map number 1');
  assert.deepEqual([app.state().maps, app.state().shownMap, app.state().tries], [3, 3, 0]);
  assert.match(app.text(), /Word maps 1 2 3 .*Saved privately on this PC.*Third link/);
  const {key} = shown();
  await app.act('practice.showMap', {number: 1});
  assert.equal(app.state().shownMap, 1);
  assert.notEqual(shown().key, key, 'highlights must not carry over to another map');
  assert.match(app.text(), /First link/);
  assert.doesNotMatch(app.text(), /Third link/);
  await assert.rejects(app.act('practice.showMap', {number: 4}));
  redacted(app);
  await app.press('Word map 2');
  assert.match(app.text(), /Second link/);
  assert.equal(app.find(element => element.props['aria-pressed'] && element.props['aria-label'])!.props['aria-label'], 'Word map 2');
  await app.press('Back to my answer');
  assert.equal(written(app), '続きの答え');
  assert.ok(!app.has('practice.showMap'));
  assert.deepEqual([app.questions, app.prompts, app.calls.length], [[], [], 0]);
});

test('after a restart, Show word map opens the saved one without a key, a model or a request', async t => {
  const {files, id, list} = await saved(mapped('First'), mapped('Second'));
  const before = await list();
  const app = practice(t, {files});
  app.props.openRouterModel = '';
  await open(app, id);
  await app.press('Try translating');
  app.type('下書き');
  assert.ok(!app.has('practice.submit'), 'nothing paid can start without a key');
  await app.press('Show word map');
  assert.deepEqual([app.state().maps, app.state().shownMap, app.state().saved], [2, 2, 'private']);
  assert.match(app.text(), /Second link/);
  assert.equal(app.button('New word map')!.props.disabled, true);
  assert.equal(app.inspect().unsaved.length, 1, 'the answer behind the map still counts as unsent');
  assert.ok(!app.button('My own sentence') && !app.button('Next sentence'), 'nothing beside the map may drop it');
  await app.press('Back to my answer');
  assert.equal(written(app), '下書き');
  await app.act('practice.openMap');
  assert.equal(app.state().shownMap, 2);
  redacted(app);
  await app.act('practice.revise');
  assert.equal(written(app), '下書き');
  assert.deepEqual([app.calls, app.prompts, app.questions], [[], [], []]);
  assert.deepEqual([...new Set(app.invoked)], ['practice-history:list'], 'not even a check before paying');
  assert.deepEqual(await list(), before);
});

test('New word map is a separate paid request that an assistant can’t start alone', async t => {
  const {files, id} = await saved(mapped('First'));
  const app = practice(t, {files, openRouterApiKey, replies: [wordMap('Second'), wordMap('Third')]});
  await open(app, id);
  await app.press('New word map · paid');
  assert.deepEqual([app.calls.length, app.state().maps, app.state().shownMap], [1, 2, 2]);
  assert.match(app.text(), /Word maps 1 2 .*Second link/);
  await assert.rejects(app.act('practice.submit', {type: 'map'}), /approve/);
  assert.match(app.prompts.at(-1)!, /already has a saved word map, which is free to open\. Send it to OpenRouter for another paid one\?/);
  assert.equal(app.calls.length, 1);
  await app.act('practice.submit', {type: 'map'}, true);
  assert.deepEqual([app.calls.length, app.state().maps, app.state().shownMap], [2, 3, 3], 'a new one is never the last result again');
  redacted(app);
});

test('a word map opened over a review or a covered retry closes back to exactly that', async t => {
  const {files, id} = await saved(mapped(), checked(answer, 'First'), checked('本を買いた。', 'Second'));
  const app = practice(t, {files, openRouterApiKey});
  await open(app, id);
  await app.act('practice.showTry', {number: 1});
  app.focus.length = 0;
  await app.press('Show word map');
  assert.match(app.text(), /Map link/);
  assert.doesNotMatch(app.text(), /Tries|summary|Review ready/);
  assert.deepEqual([app.state().shownTry, app.state().shownMap], [null, 1]);
  for (const name of ['again', 'showTry', 'openMap', 'infographic']) assert.ok(!app.has(`practice.${name}`), name);
  assert.equal(app.button('Next sentence')!.props.type, 'secondary', 'going back leads');
  await app.press('Back to review');
  assert.deepEqual(app.focus, ['Word map', 'Translation review'], 'the pressed button is gone each time');
  assert.deepEqual([app.state().shownTry, app.state().shownMap], [1, null]);
  assert.match(app.text(), /First summary/);

  await app.press('Say it again');
  app.type('続きの答え');
  for (const [show, hide] of [[() => app.press('Show word map'), () => app.press('Cover again')],
    [() => app.act('practice.openMap'), () => app.act('practice.peek')]]) {
    await show();
    assert.match(app.text(), /Map link/);
    assert.ok(!app.button('My own sentence') && !app.button('Next sentence'));
    redacted(app);
    await hide();
    assert.deepEqual([app.state().phase, app.state().tries, written(app)], ['again', 2, '続きの答え']);
    assert.doesNotMatch(app.text(), /Map link|summary/);
  }
  assert.deepEqual([app.calls, app.prompts, app.questions], [[], [], []]);
});

test('a long list of word maps becomes a menu that opens on the newest', async t => {
  const {files, id} = await saved(...Array.from({length: 12}, (_, n) => mapped(`Note${n + 1}`)));
  const app = practice(t, {files, openRouterApiKey});
  await open(app, id);
  const menu = () => app.find(element => element.props.id === 'practice-map')!.props;
  assert.equal(menu().value, 12);
  assert.match(app.text(), /12 of 12.*Note12 link/);
  app.change('practice-map', '3');
  assert.deepEqual([menu().value, app.state().shownMap], [3, 3]);
  assert.match(app.text(), /Note3 link/);
});

test('an unsaved draft is replaced only if the learner agrees, whoever opens the record', async t => {
  const {files, id} = await saved(checked());
  const app = practice(t, {files, openRouterApiKey});
  draft(app, '下書き', 'Another line.');
  await app.press('History');
  await assert.rejects(app.act('history.open', {id}), /approve/);
  assert.match(app.prompts.at(-1)!, /may replace an unsaved draft/);
  await app.press('Review number 1');
  assert.equal(app.props.view, 'history');
  assert.match(app.questions.at(-1)!, /replaces the unsaved draft/);
  app.answers.push(true);
  await app.press('Review number 1');
  assert.deepEqual([app.props.view, app.state().phase], ['practice', 'review']);

  await app.press('Say it again');
  app.type('続きの答え');
  await app.press('History');
  await app.press('Review number 1');
  assert.equal(app.questions.length, 2, 'going back to this card keeps its answer, so there is nothing to ask');
  assert.equal(app.find(element => element.props.id === 'practice-attempt')!.props.value, '続きの答え');
  await app.queue.enqueue({...study, type: 'check', sentence: 'Zebra asks an assistant.', attempt: answer});
  app.props.view = 'inbox';
  await app.press('Resume');
  assert.deepEqual([app.props.view, app.questions.length], ['inbox', 3]);
});

test('the word map or generated sentence behind an unsent answer opens without losing or asking about it', async t => {
  const {files} = await saved(mapped('First'));
  const reply = deferred<string>();
  const app = practice(t, {files, openRouterApiKey, replies: [reply.promise]});
  draft(app, '下書き');
  // The second time, the card already belongs to this record and shows the answer.
  for (let time = 0; time < 2; time++) {
    await app.press('History');
    await app.press('Word map number 1');
    assert.match(app.text(), /First link/);
    await app.press('Back to my answer');
    assert.equal(written(app), '下書き');
  }
  await app.press('Show word map');
  await app.press('New word map · paid');
  await app.press('History');
  reply.resolve(wordMap('Second'));
  await settle();
  assert.match(app.text(), /Saved to History\..*2 word maps/);
  await app.press('Word map number 1');
  assert.deepEqual([app.state().maps, app.state().shownMap], [2, 2]);
  assert.match(app.text(), /Second link/);
  await app.press('Back to my answer');
  assert.equal(written(app), '下書き');

  await app.act('practice.provider', {provider: 'assistant'}, true);
  await app.queue.enqueue({...study, type: 'generate', sentence: '', attempt: ''});
  await app.queue.answer(app.rows[0].id, JSON.stringify({sentence: 'Zebra reads.'}));
  await app.press('Clear');
  app.props.view = 'inbox';
  await app.press('Translate');
  app.type('読む。');
  app.props.view = 'inbox';
  await app.press('Translate');
  assert.deepEqual([app.props.view, written(app)], ['practice', '読む。']);
  assert.deepEqual(app.questions, []);
});

test('changing provider keeps both records and shares nothing by itself', async t => {
  const {files, id, list} = await saved(checked());
  const app = practice(t, {files, openRouterApiKey});
  await open(app, id);
  app.change('practice-provider', 'assistant');
  assert.match(app.questions.at(-1)!, /separate record.*stays private in History, and nothing is shared until you send it/);
  assert.deepEqual([app.state().provider, app.state().tries], ['openrouter', 1]);
  await assert.rejects(app.act('practice.provider', {provider: 'assistant'}), /approve/);
  await app.act('practice.provider', {provider: 'assistant'}, true);
  assert.deepEqual([app.state().provider, app.state().phase, app.state().tries, app.state().saved], ['assistant', 'edit', 0, null]);
  assert.deepEqual(app.rows, []);
  await assert.rejects(app.act('practice.submit', {type: 'check'}), /approve/);
  assert.match(app.prompts.at(-1)!, /Share this sentence and attempt with connected assistants/);
  assert.deepEqual(app.rows, []);
  await app.act('practice.submit', {type: 'check'}, true);
  await app.act('inbox.open', {id: app.rows[0].id});
  assert.deepEqual([app.state().saved, app.state().waiting], ['inbox', true]);

  await assert.rejects(app.act('practice.provider', {provider: 'openrouter'}), /approve/);
  assert.match(app.prompts.at(-1)!, /separate private record.*The answer you sent stays in Inbox/);
  await app.act('practice.provider', {provider: 'openrouter'}, true);
  assert.deepEqual([app.state().provider, app.state().phase, app.state().inboxId], ['openrouter', 'edit', null]);
  assert.deepEqual([app.rows.length, app.rows[0].feedback, (await app.queue.pending(5)).total], [1, undefined, 1]);
  assert.deepEqual((await list()).map(row => row.tries.length), [1]);
  assert.equal(app.calls.length, 0);
});

test('an answer spoken on a private card is shared only with approval, and its private tries never are', async t => {
  const {files, id, list} = await saved(checked(answer, 'First'), checked('本を買いた。', 'Second'));
  const app = practice(t, {files, openRouterApiKey});
  await open(app, id);
  await app.act('practice.again');
  await assert.rejects(app.say('本を買いました。'), /approve/);
  assert.match(app.prompts.at(-1)!, /Share this sentence and your answer[^]*separate record\. Your private tries stay in History and aren’t shared/);
  assert.deepEqual(app.rows, []);
  await app.say('本を買いました。', true);
  assert.deepEqual([app.state().phase, app.state().saved, app.state().tries], ['waiting', 'inbox', 1]);
  assert.doesNotMatch(JSON.stringify([app.rows, await app.queue.pending(5)]), /First|Second|買いた。|買う/);
  assert.deepEqual((await list()).map(row => row.tries.length), [2]);
  assert.equal(app.calls.length, 0);
});

test('a paid check goes on after the learner leaves, and its review is waiting in History', async t => {
  const reply = deferred<string>();
  const app = practice(t, {openRouterApiKey, replies: [reply.promise]});
  draft(app);
  await assert.rejects(app.act('practice.submit', {type: 'check'}), /approve/);
  assert.deepEqual([app.calls.length, app.invoked], [0, []]);
  await app.act('practice.submit', {type: 'check'}, true);
  assert.deepEqual([app.state().busy, app.calls.length], ['checking', 1]);
  assert.match(app.text(), /You can leave this card\. The result is saved to History/);
  await app.act('practice.history');
  assert.match(app.text(), /still running/);
  reply.resolve(review(answer, better, 'Quiet'));
  await settle();
  assert.match(app.text(), /Saved to History\./);
  assert.doesNotMatch(app.text(), /still running/);
  redacted(app);
  await app.act('history.open', {id: items(app)[0].id});
  assert.deepEqual([app.state().phase, app.state().saved, app.calls.length], ['review', 'private', 1]);
  assert.equal(app.prompts.length, 2, 'a saved answer is no draft, so only the paid request asked');
  await app.press('Dismiss');
  assert.doesNotMatch(app.text(), /Saved to History/);
});

test('a retry reviewed while History is open is what its row opens, and an unfinished one is still there', async t => {
  const {files, id} = await saved(checked(answer, 'First'));
  const reply = deferred<string>();
  const app = practice(t, {files, openRouterApiKey, replies: [reply.promise]});
  await open(app, id);
  await app.press('Say it again');
  app.type('本を買いました。');
  await app.press('Check translation');
  await app.press('History');
  await app.press('Review number 1');
  assert.deepEqual([app.state().busy, app.state().phase], ['checking', 'again']);
  assert.equal(app.find(element => element.props.id === 'practice-attempt')!.props.value, '本を買いました。');
  await app.press('History');
  reply.resolve(review('本を買いました。', better, 'Second'));
  await settle();
  assert.match(app.text(), /Saved to History\..*2 reviews/);
  await app.press('Review number 1');
  assert.deepEqual([app.state().phase, app.state().tries, app.state().shownTry], ['review', 2, 2]);
  assert.match(app.text(), /Second summary/);
  assert.deepEqual([app.questions, app.calls.length], [[], 1]);
});

test('a background failure says why, without pointing at History', async t => {
  const reply = deferred<string>();
  const app = practice(t, {openRouterApiKey, replies: [reply.promise]});
  draft(app);
  await app.press('Check translation');
  app.props.view = 'inbox';
  app.render();
  reply.resolve('Zebra sent nonsense');
  await settle();
  assert.match(app.text(), /An OpenRouter request failed\. Could not read the feedback/);
  assert.ok(!app.button('Open History'));
  assert.doesNotMatch(app.text(), /nonsense/);
});

test('a result that can’t be saved stays on the card, and saving it again costs nothing', async t => {
  const app = practice(t, {openRouterApiKey, replies: [review(answer, better, 'Quiet')]});
  app.disk.full = true;
  draft(app);
  await app.press('Check translation');
  assert.deepEqual([app.state().phase, app.state().saved, app.state().failed], ['review', null, true]);
  assert.match(app.text(), /Not saved\. .*Saving again is free.*Quiet summary/);
  assert.doesNotMatch(app.text(), /Saved privately/);
  await app.press('Save again');
  assert.match(app.text(), /Not saved\. If this keeps happening, free some disk space/);
  app.disk.full = false;
  app.props.view = 'inbox';
  assert.match(app.text(), /Not saved\./);
  app.props.view = 'practice';
  await app.press('Save again');
  assert.doesNotMatch(app.text(), /Not saved/);
  assert.match(app.text(), /Saved privately on this PC/);
  assert.equal(app.state().saved, 'private');
  assert.deepEqual([app.calls.length, (await app.store.list('ja')).length], [1, 1]);
});

test('an assistant can retry a failed save from any Practice view, without a prompt or another charge', async t => {
  const app = practice(t, {openRouterApiKey, replies: [review(answer, better, 'Quiet')]});
  app.disk.full = true;
  draft(app);
  await app.press('Check translation');
  await assert.rejects(app.act('practice.saveAgain'), /still not saved/);
  app.props.view = 'inbox';
  assert.ok(app.has('practice.saveAgain'));
  app.props.view = 'history';
  app.disk.full = false;
  await app.act('practice.saveAgain');
  assert.ok(!app.has('practice.saveAgain'));
  assert.equal(items(app).length, 1);
  assert.deepEqual([app.prompts, app.calls.length, (await app.store.list('ja')).length], [[], 1, 1]);
  redacted(app);
});

test('only the learner can remove history, after a native prompt that says what goes with it', async t => {
  const {files, id, list} = await saved(mapped(), checked(answer, 'First'), checked('本を買いた。', 'Second'));
  const app = practice(t, {files, openRouterApiKey});
  await open(app, id);
  await app.press('History');
  assert.deepEqual(app.inspect().controls.map(control => control.id).filter(name => /^history/.test(name)), ['history.filter', 'history.open', 'history.close']);
  await app.press('Remove number 1');
  assert.match(app.questions.at(-1)!, /with all 2 reviews and its word map\? This can’t be undone\.\n\nZebra bought a book\./);
  assert.equal((await list()).length, 1);
  app.answers.push(true);
  await app.press('Remove number 1');
  assert.deepEqual(await list(), []);
  assert.match(app.text(), /Nothing practiced yet/);
  await app.press('Practice');
  assert.deepEqual([app.state().hasSentence, app.state().saved], [false, null]);

  await app.act('practice.draft', {sentence: line});
  await app.say(answer);
  await app.reply(app.state().requestId, better, 'Quiet');
  await app.press('History');
  app.answers.push(true);
  await app.press('Remove number 1');
  assert.match(app.questions.at(-1)!, /with its review\?/);
  assert.deepEqual(app.rows, []);
  await app.press('Practice');
  assert.deepEqual([app.state().hasSentence, app.state().inboxId], [false, null]);

  await app.act('practice.draft', {sentence: line});
  await app.say(answer);
  await app.reply(app.state().requestId, better, 'Quiet');
  await app.press('Say it again');
  await app.say('一つ目。');
  await app.say('二つ目。', true);
  await app.press('History');
  await app.press('Remove number 1');
  assert.match(app.questions.at(-1)!, /with its review, the answer still waiting for review and the answer you replaced\?/);
  await app.press('Practice');
  await app.press('Edit answer');
  app.type('まだ送っていない');
  app.props.view = 'inbox';
  await app.press('Remove request');
  await app.press('Remove');
  assert.deepEqual(app.rows, []);
  app.props.view = 'practice';
  assert.equal(app.find(element => element.props.id === 'practice-attempt')!.props.value, 'まだ送っていない');
});

test('removing a record also gives up a save that worked but was never confirmed', async t => {
  const app = practice(t, {openRouterApiKey, replies: [review(answer, better, 'Quiet')]});
  const {save} = app.history;
  app.history.save = async (...args) => { await save(...args); throw new Error('The reply was lost.'); };
  draft(app);
  await app.press('Check translation');
  assert.match(app.text(), /Not saved\./);
  app.history.save = save;
  await app.press('History');
  app.answers.push(true);
  await app.press('Remove number 1');
  assert.doesNotMatch(app.text(), /Not saved/);
  assert.ok(!app.has('practice.saveAgain'));
  assert.deepEqual(await app.store.list('ja'), []);
});

test('a record that gained a review since it was listed is shown again instead of being removed', async t => {
  const {files, list} = await saved(checked(answer, 'First'));
  const app = practice(t, {files, openRouterApiKey});
  await app.press('History');
  await openHistory(files).save(checked('本を買いた。', 'Second'));
  app.answers.push(true);
  await app.press('Remove number 1');
  await app.store.save(checked(answer, 'Quiet', 'Zebra lands in the background.'));
  await settle();
  assert.match(app.text(), /changed or was removed.*Reload.*lands in the background.*2 reviews/, 'a refresh keeps the reason on screen');
  assert.deepEqual((await list()).map(row => row.tries.length), [1, 2]);
  assert.equal(app.state('history').failed, true);
  await app.press('Reload');
  assert.equal(app.state('history').failed, false);
});

test('an unreadable file stops paid practice before it costs anything, and only the learner can set it aside', async t => {
  const damaged = Buffer.from('{"version":1,"records":[{"sentence":"Zebra');
  const files = new Map([[join('synthetic', 'practice-history.json'), damaged]]);
  const app = practice(t, {files, openRouterApiKey, replies: [review(answer, better, 'Quiet')]});
  draft(app);
  await app.press('Check translation');
  assert.equal(app.calls.length, 0);
  assert.match(app.text(), /Cannot read private practice history\./);
  await app.press('Open History');
  assert.deepEqual([app.state('history').unreadable, app.state('history').failed], [true, true]);
  assert.match(app.text(), /can’t read your private practice history\. The file hasn’t been changed/);
  assert.doesNotMatch(app.text(), /Nothing practiced yet/);
  assert.ok(app.inspect().controls.every(control => !/recover|aside/.test(control.id + control.label)));
  await app.press('Set it aside');
  assert.match(app.questions.at(-1)!, /old file stays on this PC/);
  assert.deepEqual([...files.values()], [damaged]);
  assert.ok(!app.invoked.includes('practice-history:recover'));
  const {recover} = app.history;
  app.history.recover = async () => { throw new Error('Cannot set aside private practice history.'); };
  app.answers.push(true);
  await app.press('Set it aside');
  assert.match(app.text(), /can’t read your private practice history.*Cannot set aside private practice history/);
  app.history.recover = recover;
  app.answers.push(true);
  await app.press('Set it aside');
  assert.equal(app.state('history').unreadable, false);
  assert.deepEqual([...files.values()], [damaged], 'the old file is only renamed');
  await app.press('Practice');
  await app.press('Check translation');
  assert.deepEqual([app.state().saved, app.calls.length, files.size], ['private', 1, 2]);
});

test('a private sentence with ten reviews takes no more answers', async t => {
  const {files, id} = await saved(...Array.from({length: 10}, (_, n) => checked(`本を${n}冊買う。`, 'Quiet')));
  const app = practice(t, {files, openRouterApiKey});
  await open(app, id);
  assert.equal(app.state().tries, 10);
  assert.match(app.text(), /This sentence has 10 saved tries/);
  assert.ok(!app.has('practice.again') && !app.has('practice.try') && !app.button('Say it again') && !app.button('Edit & retry'));
});

test('Inbox keeps every waiting request and the 50 newest replies, and sends the learner to History for the rest', async t => {
  const row = (n: number, feedback?: PracticeItem['feedback']): PracticeItem =>
    ({...study, id: `row-${n}`, createdAt: n, type: 'check', sentence: line, attempt: answer, ...(feedback && {feedback})});
  const rows = [...Array.from({length: 53}, (_, n) => row(100 - n, checked().feedback)), row(2), row(1)];
  assert.equal(rows.filter(isWaiting).length, 2, 'the header counts only these');
  const app = practice(t, {rows});
  app.props.view = 'inbox';
  const listed = app.state('inbox').items as {id: string; ready: boolean}[];
  assert.deepEqual([listed.length, listed.filter(item => !item.ready).map(item => item.id)], [52, ['row-2', 'row-1']]);
  assert.match(app.text(), /50 newest replies\. 3 older ones are in History/);
  await app.press('Open History');
  assert.equal(app.state('history').pages, 3);
  await app.act('history.page', {page: 3});
  await app.act('history.open', {id: items(app).at(-1)!.id});
  assert.deepEqual([app.state().phase, app.state().inboxId], ['review', 'row-48']);
});
