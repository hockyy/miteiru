import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {deferred, flushPromises, HookHost, loadHooks} from './helpers/reactHookHost';
import {DeckChoice, GradeLine} from '../renderer/components/Flash/FlashStatus';
import type {FlashStore} from '../renderer/hooks/useFlashSitting';
import {AppControls} from '../renderer/utils/appControls';
import {DIFFICULTY_INTERVAL_MS, type Difficulty, type FlashDeck, type LastGrade, type SavedCard} from '../renderer/utils/flashcards';

const DAY = 24 * 60 * 60 * 1000;

/** A store that keeps the promises of the C4 contract, so the page is tested without the database. */
function sitting(t: TestContext, words: Record<string, SavedCard>, choice: FlashDeck = 'all') {
  const host = new HookHost();
  t.after(() => host.dispose());
  const {useFlashSitting} = loadHooks<typeof import('../renderer/hooks/useFlashSitting')>('renderer/hooks/useFlashSitting.ts', host);
  const records = {...words};
  let journal: {last: LastGrade; before: SavedCard} | null = null;
  const calls: string[] = [];
  /** Replaces the next save, to hold it open or make it fail. */
  const next: {save?: () => Promise<void>} = {};
  const gate = async () => {
    const {save} = next;
    delete next.save;
    await save?.();
  };
  const store: FlashStore = {
    savedWords: {...words},
    async gradeCard(word, difficulty) {
      calls.push(`${difficulty} ${word}`);
      await gate();
      const before = records[word];
      if (!before?.level) return {status: 'changed'};
      const gradedAt = Date.now();
      const card = records[word] = {level: before.level, updTime: gradedAt + DIFFICULTY_INTERVAL_MS[difficulty]};
      journal = {before, last: {word, difficulty, gradedAt, due: card.updTime}};
      return {status: 'saved', card, last: journal.last};
    },
    async undoGrade(last) {
      calls.push(`undo ${last.word}`);
      await gate();
      const kept = journal?.last.gradedAt === last.gradedAt && records[last.word]?.updTime === last.due ? journal : null;
      journal = null;
      if (!kept) return {status: 'changed'};
      records[last.word] = kept.before;
      return {status: 'undone', card: kept.before};
    },
    async readLastGrade() {
      return journal && records[journal.last.word]?.updTime === journal.last.due ? journal.last : null;
    },
  };
  const options = {lang: 'ja', store, deck: choice as FlashDeck | null, editingNote: false,
    onDeck: (deck: FlashDeck) => { options.deck = deck; }};
  const controls = new AppControls();
  const owner = Symbol();
  controls.register(Symbol(), {scope: 'app', state: {view: 'flash'}, actions: {}});
  const read = () => {
    const state = host.render(() => useFlashSitting(options));
    controls.register(owner, {scope: 'flash', ...state.controls});
    return state;
  };
  const settle = async () => { await flushPromises(); return read(); };
  const {instance} = controls.inspect();
  return {
    read, settle, options, records, calls, next,
    /** What an assistant's set_word_levels or an import does to an open page. */
    reload(changes: Record<string, SavedCard>) {
      Object.assign(records, changes);
      options.store = {...options.store, savedWords: {...records}};
      return settle();
    },
    async grade(difficulty: Difficulty) {
      read().showAnswer();
      void read().grade(difficulty);
      return settle();
    },
    offered: () => { read(); return controls.inspect().controls.map(({id}) => id); },
    act: async (id: string, inputs = {}, approve = false) => {
      read();
      await controls.handle({ticket: 1, action: {instance, id, inputs}, expires: Date.now() + 5000}, () => approve,
        async () => { await settle(); });
      return read();
    },
  };
}

const due = (days: number, level = 1): SavedCard => ({level, updTime: Date.now() - days * DAY});
const three = () => ({猫: due(3), 犬: due(2), 鳥: due(1)});

test('a failed save keeps the card and its answer, and a double press grades once', async t => {
  const page = sitting(t, three());
  await page.settle();
  page.read().showAnswer();
  page.next.save = async () => { throw new Error('disk full'); };
  void page.read().grade('good');
  let state = await page.settle();
  assert.deepEqual([state.card[0], state.answerShown, state.reviewedCount, state.failed], ['猫', true, 0, true]);
  assert.match(state.message, /not saved/);
  assert.equal(state.last, null);

  const slow = deferred<void>();
  page.next.save = () => slow.promise;
  const {grade} = state;
  void grade('good');
  void grade('banish');
  state = page.read();
  assert.ok(state.busy && !state.canUndo && !state.canChoose);
  assert.equal(state.message, '');
  void state.grade('easy');
  assert.equal(page.read().card[0], '猫', 'the card waits for the store');
  slow.resolve();
  state = await page.settle();
  assert.deepEqual([state.card[0], state.answerShown, state.reviewedCount, state.busy], ['犬', false, 1, false]);
  assert.deepEqual(page.calls, ['good 猫', 'good 猫']);
  assert.equal(state.last.difficulty, 'good');
});

test('undo brings back the graded word with its answer, also from the last screen', async t => {
  const page = sitting(t, three());
  await page.settle();
  const before = {...page.records};
  await page.grade('good');
  void page.read().undo();
  let state = await page.settle();
  assert.deepEqual([state.card[0], state.answerShown, state.reviewedCount, state.last], ['猫', true, 0, null]);
  assert.deepEqual(state.card[1], before.猫, 'the shown due date is the restored one');
  await page.grade('easy');
  assert.equal(page.read().card[0], '犬', 'grading again carries on where the learner was');

  await page.grade('good');
  state = await page.grade('banish');
  assert.ok(state.finished && state.card === null && state.canUndo);
  assert.match(state.nextReview, /3 days/);
  void state.undo();
  state = await page.settle();
  assert.deepEqual([state.finished, state.card[0], state.answerShown, state.reviewedCount], [false, '鳥', true, 2]);
  assert.deepEqual(page.records.鳥, before.鳥);
});

test('undo works in a one-card review-all and after the deck was rebuilt', async t => {
  const one = sitting(t, {猫: {level: 2, updTime: Date.now() + DAY}});
  assert.ok((await one.settle()).finished);
  one.read().reviewMore();
  let state = await one.grade('hard');
  assert.deepEqual([state.reviewAll, state.card[0], state.answerShown], [true, '猫', false]);
  void state.undo();
  state = await one.settle();
  assert.deepEqual([state.card[0], state.answerShown, state.finished, state.deckSize], ['猫', true, false, 1]);

  const page = sitting(t, three());
  await page.settle();
  await page.grade('good');
  state = await page.reload({魚: due(9)});
  assert.deepEqual([state.card[0], state.deckSize, state.reviewedCount], ['魚', 3, 1]);
  assert.equal(state.last.word, '猫');
  void state.undo();
  state = await page.settle();
  assert.deepEqual([state.card[0], state.deckSize], ['猫', 4]);
  assert.equal((await page.grade('good')).card[0], '魚', 'the card that was waiting comes next');
});

test('a grade that lands after the deck was rebuilt never skips the card now showing', async t => {
  const page = sitting(t, three());
  await page.settle();
  const slow = deferred<void>();
  page.next.save = () => slow.promise;
  page.read().showAnswer();
  void page.read().grade('good');
  let state = await page.reload({魚: due(9)});
  assert.equal(state.card[0], '魚');
  slow.resolve();
  state = await page.settle();
  assert.deepEqual([state.card[0], state.deckSize, state.reviewedCount], ['魚', 3, 1]);
});

test('a word changed since is left alone with a reason, and its undo offer goes away', async t => {
  const page = sitting(t, three());
  await page.settle();
  const {undo} = await page.grade('good');
  // Changed between the offer and the press.
  page.records.猫 = {level: 2, updTime: Date.now()};
  void undo();
  let state = await page.settle();
  assert.deepEqual([state.card[0], state.last], ['犬', null]);
  assert.equal(state.message, '猫 changed after this grade, so it was left as it is.');
  assert.equal(page.records.猫.level, 2);

  await page.grade('good');
  page.records.犬 = {level: 2, updTime: Date.now()};
  page.read().levelChanged('犬', 2);
  state = await page.settle();
  assert.equal(state.last, null, 'the popup overtook the grade');

  page.records.鳥 = {level: 0, updTime: Date.now()};
  state = await page.grade('good');
  assert.match(state.message, /^鳥 is no longer one of your cards/);
  assert.equal(state.reviewedCount, 2);
  assert.ok(state.finished);
});

test('a stale undo keeps the later grade and offers that one instead', async t => {
  const page = sitting(t, three());
  await page.settle();
  await page.grade('good');
  const later: LastGrade = {word: '犬', difficulty: 'easy', gradedAt: 1, due: 2};
  page.options.store = {...page.options.store, undoGrade: async () => ({status: 'expired'}), readLastGrade: async () => later};
  void page.read().undo();
  const state = await page.settle();
  assert.match(state.message, /can no longer be undone/);
  assert.deepEqual([state.last, state.card[0], state.reviewedCount], [later, '犬', 1]);
});

test('New words are never cards, and Learning still says how many others are due', async t => {
  const page = sitting(t, {新: due(9, 0), 知: due(5, 2), 学: due(1)});
  let state = await page.settle();
  assert.deepEqual([state.card[0], state.deckSize, state.total, state.due], ['知', 2, 2, {learning: 1, all: 2}]);
  await page.act('flash.deck', {deck: 'learning'});
  state = page.read();
  assert.deepEqual([state.card[0], state.deckSize, state.total], ['学', 1, 2]);
  state = await page.grade('good');
  assert.ok(state.finished);
  assert.deepEqual(state.due, {learning: 0, all: 1});
  state.reviewMore();
  assert.deepEqual([page.read().deckSize, page.read().card[0]], [1, '学'], 'review all stays inside the chosen deck');
  await page.act('flash.deck', {deck: 'all'});
  assert.equal(page.read().card[0], '知');

  const empty = await sitting(t, {新: due(1, 0)}).settle();
  assert.deepEqual([empty.total, empty.card, empty.finished, empty.canChoose], [0, null, false, false]);
  const waiting = sitting(t, three());
  waiting.options.deck = null;
  assert.equal((await waiting.settle()).loaded, false, 'the remembered choice comes first');
});

test('a level chosen in the popup makes the card due now, on the card and in the counts', async t => {
  const page = sitting(t, {猫: {level: 2, updTime: Date.now() + 5 * DAY}});
  await page.settle();
  page.read().reviewMore();
  assert.deepEqual(page.read().due, {learning: 0, all: 0});
  page.read().levelChanged('猫', 1);
  const state = await page.settle();
  assert.deepEqual([state.due, state.card[1].level, state.reviewAll], [{learning: 1, all: 1}, 1, true]);
  assert.ok(state.card[1].updTime <= Date.now());
});

test('a card set to New leaves at once, and the counts and controls follow', async t => {
  const page = sitting(t, three());
  await page.settle();
  await page.grade('good');
  const setNew = async (word: string) => {
    page.records[word] = {level: 0, updTime: Date.now()};
    page.read().levelChanged(word, 0);
    return page.settle();
  };
  page.read().showAnswer();
  let state = await setNew('犬');
  assert.deepEqual([state.card[0], state.answerShown, state.index, state.deckSize], ['鳥', false, 1, 2]);
  assert.deepEqual([state.total, state.due, state.reviewedCount], [2, {learning: 1, all: 1}, 1]);
  assert.deepEqual([state.message, state.failed], ['犬 is New now, so it left your cards.', false]);
  assert.deepEqual([state.last.word, state.controls.state.card], ['猫', 2], 'another word keeps its undo');
  assert.ok(page.offered().includes('flash.reveal') && !page.offered().includes('flash.grade'));
  state = await setNew('鳥');
  assert.deepEqual([state.finished, state.card, state.total, state.due.all], [true, null, 1, 0]);
  state.reviewMore();
  assert.deepEqual([page.read().deckSize, page.read().card[0]], [1, '猫']);
  state = await setNew('猫');
  assert.deepEqual([state.total, state.card, state.finished, state.last, state.canReviewMore], [0, null, false, null, false]);
  assert.deepEqual(page.offered(), []);

  const all = sitting(t, three());
  await all.settle();
  all.read().reviewMore();
  for (const word of ['鳥', '猫']) {
    all.records[word] = {level: 0, updTime: Date.now()};
    all.read().levelChanged(word, 0);
    state = await all.settle();
  }
  assert.deepEqual([state.reviewAll, state.card[0], state.deckSize, state.finished], [true, '犬', 1, false]);
  state = await all.grade('good');
  assert.deepEqual([state.card[0], state.finished], ['犬', false], 'review-all still goes round what is left');
});

test('an open note holds the card: no undo, no deck change and no rebuild', async t => {
  const page = sitting(t, three());
  await page.settle();
  await page.grade('good');
  page.options.editingNote = true;
  let state = await page.reload({魚: due(9)});
  assert.equal(state.card[0], '犬');
  assert.ok(!state.canUndo && !state.canChoose);
  assert.ok(!page.offered().some(id => id === 'flash.undo' || id === 'flash.deck'));
  void state.undo();
  state.showAnswer();
  void page.read().grade('easy');
  page.read().chooseDeck('learning');
  state = await page.settle();
  assert.deepEqual([page.calls, page.options.deck, state.message], [['good 猫'], 'all', 'Save or cancel your note first.']);
  assert.ok(!state.canGrade && !page.offered().includes('flash.grade') && !page.offered().includes('flash.banish'));
  page.options.editingNote = false;
  state = await page.settle();
  assert.equal(state.card[0], '魚');
  assert.ok(state.canUndo);
});

test('assistant controls wait for the store, report failure and never reveal an answer early', async t => {
  const page = sitting(t, three());
  await page.settle();
  assert.deepEqual(page.offered(), ['flash.reveal', 'flash.deck']);
  await page.act('flash.reveal');
  page.next.save = async () => { throw new Error('locked'); };
  await assert.rejects(page.act('flash.grade', {difficulty: 'good'}), /could not save/);
  let {state} = (await page.settle()).controls;
  assert.deepEqual([state.word, state.answerShown, state.reviewedCount, state.lastGrade], ['猫', true, 0, null]);
  await assert.rejects(page.act('flash.banish'), /did not approve/);
  assert.deepEqual(page.calls, ['good 猫']);
  await page.act('flash.banish', {}, true);
  ({state} = page.read().controls);
  assert.deepEqual([state.word, state.answerShown, state.lastGrade.word, state.lastGrade.difficulty], ['犬', false, '猫', 'banish']);
  assert.equal(new Date(state.lastGrade.due).getTime(), page.records.猫.updTime);
  await page.act('flash.undo');
  ({state} = page.read().controls);
  assert.deepEqual([state.word, state.answerShown, state.reviewedCount, state.lastGrade, state.card], ['猫', true, 0, null, 1]);
  assert.ok(!page.offered().includes('flash.undo'));
});

test('switching language drops what belonged to the other one', async t => {
  const page = sitting(t, three());
  await page.settle();
  const slow = deferred<void>();
  await page.grade('good');
  page.next.save = () => slow.promise;
  page.read().showAnswer();
  void page.read().grade('good');
  page.options.lang = 'yue';
  page.options.store = {...page.options.store, savedWords: {貓: due(1)}, readLastGrade: async () => null};
  let state = await page.settle();
  slow.resolve();
  state = await page.settle();
  assert.deepEqual([state.card[0], state.total, state.reviewedCount, state.last, state.busy], ['貓', 1, 0, null, false]);
});

test('the status line names the grade, its undo key and any failure', () => {
  const last: LastGrade = {word: '猫', difficulty: 'good', gradedAt: Date.now(), due: Date.now() + 3 * DAY};
  const line = (props: Partial<React.ComponentProps<typeof GradeLine>>) => renderToStaticMarkup(React.createElement(GradeLine,
    {lang: 'ja', last, message: '', failed: false, canUndo: true, onUndo: () => {}, ...props}));
  assert.match(line({}), /role="status".*<strong lang="ja">猫<\/strong> · Good · back in 3 days.*Undo.*Ctrl \+ Z/);
  assert.match(line({canUndo: false}), /disabled=""/);
  assert.match(line({message: 'That grade was not saved. Try again.', failed: true}), /text-red-800">That grade was not saved.*Undo<span[^>]*>猫<\/span>/);
  assert.doesNotMatch(line({message: '犬 is New now, so it left your cards.'}), /text-red/);
  assert.doesNotMatch(line({last: null}), /<button/);
  const choice = renderToStaticMarkup(React.createElement(DeckChoice,
    {deck: 'learning', due: {learning: 4, all: 16}, disabled: false, onDeck: () => {}}));
  assert.match(choice, /aria-pressed="false"[^>]*>All.*16.*aria-pressed="true"[^>]*>Learning.*4/);
});
