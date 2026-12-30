import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {PracticeReview} from '../renderer/components/Learn/PracticeReview';
import {practice} from './helpers/practiceUi';

/** One reviewed try and a second answer still waiting. */
async function waiting(t: TestContext, onInfographic?: (feedback: unknown) => Promise<boolean>) {
  const app = practice(t, {onInfographic});
  await app.act('practice.draft', {sentence: 'I bought a book.'});
  await app.say('本を買う。');
  await app.reply(app.state().requestId, '本を買った。', 'First note');
  await app.act('practice.again');
  await app.say('本を買いた。');
  return app;
}

const answerField = (app: ReturnType<typeof practice>) => app.find(element => element.props.id === 'practice-attempt')?.props.value;
const shownReview = (app: ReturnType<typeof practice>) => app.find(element => !!element.props.feedback && !!element.props.sourceLang)!;

test('after a restart a waiting check resumes, shows its earlier review with word links, and takes its reply', async t => {
  const before = await waiting(t);
  const saved = structuredClone(before.rows);
  const app = practice(t, {rows: saved});
  app.props.view = 'inbox';
  const [row] = (app.inspect().state.inbox as any).items;
  assert.deepEqual([row.ready, row.tries], [false, 2]);
  await app.act('inbox.open', {id: row.id});
  assert.equal(app.props.view, 'practice');
  assert.deepEqual([app.state().phase, app.state().waiting, app.state().tries, app.state().shownTry, app.state().feedback], ['waiting', true, 2, 2, null]);
  assert.match(app.text(), /Tries 1 2 waiting.*本を買いた。/);
  assert.doesNotMatch(app.text(), /First note/, 'an earlier fix appears only when it is chosen');

  await app.act('practice.showTry', {number: 1});
  assert.deepEqual([app.state().phase, app.state().shownTry, app.state().feedback.words], ['waiting', 1, 1]);
  const review = shownReview(app);
  const page = renderToStaticMarkup(React.createElement(PracticeReview, {...review.props, initialTab: 'Word by word'}));
  assert.match(page, /First note link/);
  assert.match(page, /ほん/);
  assert.match(app.text(), /First note/);
  assert.doesNotMatch(JSON.stringify(app.inspect()), /本を|I bought|First note/);
  await app.press('Back to waiting answer');
  assert.equal(app.state().shownTry, 2);

  await app.reply(row.requestId, '本を買いました。', 'Second note');
  assert.deepEqual([app.state().phase, app.state().tries, app.state().shownTry, app.state().reviewReady], ['review', 2, 2, false]);
  assert.match(app.text(), /Second note/);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].earlier![0].feedback.changes[0].explanation, 'First note');
  assert.deepEqual(app.prompts, []);
});

test('a reply that lands behind an older review moves nothing until the learner opens it', async t => {
  const app = await waiting(t);
  const {requestId} = app.state();
  await app.press('Try 1');
  const reading = shownReview(app).props.feedback;
  app.focus.length = 0;
  await app.reply(requestId, '本を買いました。', 'Second note');
  assert.equal(shownReview(app).props.feedback, reading);
  assert.deepEqual(app.focus, []);
  assert.deepEqual([app.state().phase, app.state().shownTry, app.state().reviewReady, app.state().waiting], ['review', 1, true, false]);
  assert.match(app.text(), /Try 2 ready\./);
  assert.match(app.text(), /Tries 1 Try 2 ready/);
  assert.doesNotMatch(app.text(), /Second note/);
  await app.press('Show try 2');
  assert.match(app.text(), /Second note/);
  assert.equal(app.state().reviewReady, false);
});

test('editing a waiting answer keeps its row, and sending replaces it with the learner’s approval', async t => {
  const app = await waiting(t);
  await app.press('Edit answer');
  assert.deepEqual([app.state().phase, app.state().waiting, app.state().shownTry], ['edit', true, null]);
  assert.equal(app.find(element => element.props.id === 'practice-source'), undefined, 'a stray key must not detach the row');
  assert.match(app.text(), /still waiting\. Sending this one replaces it/);
  app.type('本を買いました。');
  await assert.rejects(app.act('practice.submit', {type: 'check'}), /approve/);
  assert.match(app.prompts.at(-1)!, /Share this sentence and attempt.*\n.*replaces the answer that is waiting/);
  await assert.rejects(app.say('違う答え'), /approve/);
  assert.match(app.prompts.at(-1)!, /Replace the answer you typed\?\nReplace the answer that is waiting/);
  assert.equal(app.rows[0].attempt, '本を買いた。');
  await app.act('practice.submit', {type: 'check'}, true);
  assert.equal(app.props.view, 'practice');
  assert.equal(app.state().phase, 'waiting');
  assert.equal(app.rows.length, 1);
  assert.deepEqual([app.rows[0].attempt, app.rows[0].superseded![0].attempt, app.rows[0].earlier!.length], ['本を買いました。', '本を買いた。', 1]);
  assert.match(app.text(), /Replaced answers.*本を買いた。/);
  await app.press('Edit answer');
  app.type('やめた');
  await app.press('Keep the sent answer');
  assert.deepEqual([app.state().phase, app.rows[0].attempt], ['waiting', '本を買いました。']);
});

test('a reply that lands during an edit keeps the typed answer and becomes the try before it', async t => {
  const app = await waiting(t);
  const {requestId} = app.state();
  await app.press('Edit answer');
  app.type('打ちかけの答え');
  await app.press('Try 1');
  assert.match(app.text(), /First note/);
  assert.ok(!app.button('My own sentence'), 'nothing beside a preview may drop the edit');
  await app.press('Back to my answer');
  app.focus.length = 0;
  await app.reply(requestId, '本を買いました。', 'Second note');
  assert.equal(answerField(app), '打ちかけの答え');
  assert.deepEqual(app.focus, []);
  assert.deepEqual([app.state().phase, app.state().reviewReady, app.state().waiting, app.state().feedback], ['edit', true, false, null]);
  assert.match(app.text(), /Try 2 ready.*Try 2 was reviewed while you were editing/);
  assert.doesNotMatch(app.text(), /Second note/);
  await app.press('Send for review');
  assert.equal(app.rows.length, 1);
  assert.equal(app.rows[0].earlier!.length, 2);
  assert.deepEqual([app.state().phase, app.state().tries], ['waiting', 3]);
});

test('leaving reconnects an untouched card, and only the learner can give up an edit when it is resumed', async t => {
  const app = await waiting(t);
  app.props.view = 'inbox';
  app.render();
  app.props.view = 'practice';
  assert.equal(app.state().phase, 'waiting');
  await app.press('Edit answer');
  app.type('続きの答え');
  app.props.view = 'inbox';
  app.render();
  await assert.rejects(app.act('inbox.open', {id: app.rows[0].id}), /approve/);
  assert.match(app.prompts.at(-1)!, /may replace an unsaved draft/);
  await app.press('Resume');
  assert.deepEqual([app.props.view, app.state().phase, answerField(app)], ['practice', 'edit', '続きの答え']);
  app.props.view = 'inbox';
  app.render();
  await app.act('inbox.open', {id: app.rows[0].id}, true);
  assert.deepEqual([app.state().phase, app.state().waiting], ['waiting', true]);
  assert.deepEqual([app.rows.length, app.rows[0].attempt], [1, '本を買いた。']);
});

test('a waiting sentence or word map stays closed, while a waiting check can be resumed', async t => {
  const app = practice(t);
  for (const type of ['generate', 'map', 'check'] as const) {
    await app.queue.enqueue({type, lang: 'ja', toEnglish: false, level: 'Beginner', sentence: 'A book.', attempt: '本。'});
  }
  app.props.view = 'inbox';
  const check = app.rows.find(row => row.type === 'check')!;
  assert.deepEqual(app.inputs('inbox.open').id.enum, [check.id]);
  await assert.rejects(app.act('inbox.open', {id: app.rows.find(row => row.type === 'map')!.id}));
  assert.equal(app.text().match(/Resume/g)?.length, 1);
  assert.doesNotMatch(app.text(), /Translate/);
});

test('switching tries starts a clean review but keeps the chosen tool for that sentence', async t => {
  const app = await waiting(t);
  await app.reply(app.state().requestId, '本を買いました。', 'Second note');
  const second = shownReview(app);
  second.props.onTab('Word by word');
  await app.act('practice.showTry', {number: 1});
  const first = shownReview(app);
  assert.notEqual(first.key, second.key);
  assert.equal(first.props.initialTab, 'Word by word');
  const page = renderToStaticMarkup(React.createElement(PracticeReview, first.props));
  assert.match(page, /aria-pressed="true"[^>]*>(?:<svg.*?<\/svg>)? ?Word by word/);
  await app.act('practice.clear', {}, true);
  await app.act('practice.draft', {sentence: 'Another book.'});
  await app.say('別の本。');
  await app.reply(app.state().requestId, '別の本です。', 'Other note');
  assert.equal(shownReview(app).props.initialTab, undefined);
});

test('a study sheet can use an earlier review while the next answer waits, but not a preview behind an edit', async t => {
  const got: any[] = [];
  const app = await waiting(t, async feedback => { got.push(feedback); return true; });
  assert.ok(!app.has('practice.infographic'), 'a waiting answer has no review to use');
  await app.act('practice.showTry', {number: 1});
  assert.deepEqual([app.inputs('practice.infographic').number.minimum, app.inputs('practice.infographic').number.maximum], [1, 1]);
  await app.press('Make a study sheet');
  assert.equal(got[0].attempt, '本を買う。');
  await app.act('practice.revise');
  await app.act('practice.peek');
  assert.match(app.text(), /First note/);
  assert.ok(!app.has('practice.infographic') && !app.button('Make a study sheet'));
  await app.act('practice.peek');
  assert.equal(app.state().phase, 'edit');
  assert.equal(app.state().peeking, false);
});

test('after ten replacements the waiting answer explains why it can’t be changed', async t => {
  const app = await waiting(t);
  for (let n = 1; n <= 10; n++) await app.say(`答え${n}`, true);
  assert.equal(app.rows[0].superseded!.length, 10);
  assert.ok(!app.has('practice.try') && !app.has('practice.revise') && !app.button('Edit answer'));
  assert.match(app.text(), /replaced this answer 10 times, so wait for its review/);
  await app.act('practice.showTry', {number: 1});
  assert.match(app.text(), /First note/);
});
