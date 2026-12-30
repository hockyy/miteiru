import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import type {PrivatePracticeInput} from '../main/practice/history';
import {parsePracticeFeedback, parseWordMap} from '../renderer/utils/translationPractice';
import {openHistory, practice, review, settle} from './helpers/practiceUi';
import {deferred} from './helpers/reactHookHost';

type App = ReturnType<typeof practice>;
const study = {lang: 'ja', toEnglish: false, level: 'Beginner'} as const;
const wrong = '本を買う。';
const better = '本を買った。';
const openRouterApiKey = 'test-secret';
const voices = [{id: 'synthetic', name: 'Synthetic'}];
const line = (name: string | number) => `Zebra ${name} has a book.`;
const checked = (name: string | number, attempt = wrong, correct = false): PrivatePracticeInput => ({...study, type: 'check', sentence: line(name),
  feedback: parsePracticeFeedback(review(attempt, correct ? attempt : better, 'Quiet', correct), line(name), attempt)});
const mapped = (name: string): PrivatePracticeInput => ({...study, type: 'map', sentence: line(name), feedback: parseWordMap(
  JSON.stringify({translation: better, words: [{source: 'book', replacement: '本', gloss: 'Map link', reading: 'ほん'}]}), line(name))});

/** Every save gets its own time, so the order of tries never depends on how fast a test runs. */
function clock(t: TestContext) {
  const {now} = Date;
  let time = now();
  Date.now = () => ++time;
  t.after(() => { Date.now = now; });
  return {nextDay: () => { time += 86_400_000; }};
}
async function saved(...inputs: PrivatePracticeInput[]) {
  const files = new Map<string, Buffer>();
  const store = openHistory(files);
  const ids: string[] = [];
  for (const input of inputs) ids.push((await store.save(input)).id);
  return {files, ids, list: () => openHistory(files).list('ja')};
}
async function inbox(app: App, name: string | number, attempt = wrong, correct = false) {
  const {id} = await app.queue.enqueue({...study, type: 'check', sentence: line(name), attempt});
  await app.queue.answer(id, review(attempt, correct ? attempt : better, 'Quiet', correct));
  return id;
}
const written = (app: App) => app.find(element => element.props.id === 'practice-attempt')?.props.value;
/** The rows on screen: number, store and sentence. */
const rows = (app: App) => [...app.text().matchAll(/ (\d+) (Private|Assistant)(?: · OpenRouter)? English → Japanese .*?Zebra (\w+) has a book/g)]
  .map(([, number, store, name]) => `${number} ${store} ${name}`);
const listed = (app: App) => rows(app).map(row => row.split(' ')[2]);
async function toRetry(app: App) {
  await app.act('practice.history');
  await app.act('history.filter', {show: 'retry'});
}
const retry = (app: App, number: number, approve = false) => app.act('history.open', {token: app.state('history').token, number}, approve);
function covered(app: App) {
  assert.deepEqual([app.props.view, app.state().phase, app.state().peeking, app.state().feedback], ['practice', 'again', false, null]);
  assert.doesNotMatch(app.text(), /summary|買った/);
  assert.equal(app.inspect().state.review, undefined);
  assert.ok(!app.inspect().controls.some(({id}) => id.startsWith('review.') || id === 'practice.infographic'));
}

test('To retry lists both stores from the oldest try, and its snapshot never says which sentences they are', async t => {
  const {nextDay} = clock(t);
  const {files, ids} = await saved(checked('one'), checked('two'), checked('works', better, true), mapped('mapped'));
  const day = (app: App) => app.find(element => element.type === 'time')!.props.dateTime.slice(0, 10);
  const tried = new Date(Date.now()).toISOString().slice(0, 10);
  const app = practice(t, {files, openRouterApiKey});
  const row = await inbox(app, 'three');
  nextDay();
  await app.store.save(mapped('one'));
  await app.press('History');
  assert.equal(listed(app)[0], 'one', 'a new word map moves its sentence up the other lists');
  assert.notEqual(day(app), tried);
  await app.press('To retry');
  assert.deepEqual(listed(app), ['one', 'two', 'three'], 'but not in this one');
  assert.equal(day(app), tried, 'the date is that of the last try');
  assert.match(app.text(), /To retry 3 .*oldest first.*1 review · word map Last try /);
  assert.ok(app.button('Try again number 1') && !app.button('Word map number'));
  const {token, ...view} = app.state('history');
  assert.deepEqual(view, {filter: 'retry', page: 1, pages: 1, first: 1, last: 3, loading: false, failed: false, unreadable: false});
  assert.ok(typeof token === 'string' && token.length > 20);
  assert.deepEqual(Object.keys(app.inputs('history.open')), ['token', 'number']);
  const snapshot = JSON.stringify(app.inspect());
  assert.ok(![...ids, row].some(id => snapshot.includes(id)));
  assert.doesNotMatch(snapshot, /Zebra|本|Quiet|summary/);

  for (const {id} of [...await app.store.list('ja')]) await app.store.remove(id, (await app.store.list('ja')).find(record => record.id === id)!.updatedAt);
  await settle();
  await app.queue.remove(row);
  assert.match(app.text(), /To retry 0 .*Nothing to retry\./);
  const {token: next, ...empty} = app.state('history');
  assert.deepEqual(empty, {filter: 'retry', page: 1, pages: 1, first: null, last: null, loading: false, failed: false, unreadable: false});
  assert.notEqual(next, token);
  assert.ok(!app.has('history.open'));
});

test('a retry from either store opens covered, can’t be read aloud, and sends nothing', async t => {
  clock(t);
  const {files, list} = await saved(checked('one'));
  const app = practice(t, {files, openRouterApiKey, voices});
  await inbox(app, 'two');
  const before = structuredClone([app.rows, await list()]);
  for (const [number, provider, store] of [[1, 'openrouter', 'private'], [2, 'assistant', 'inbox']] as const) {
    await toRetry(app);
    await (number === 1 ? app.press('Try again number 1') : retry(app, number));
    covered(app);
    assert.deepEqual([app.state().provider, app.state().saved, app.state().tries, written(app)], [provider, store, 1, '']);
    assert.equal(app.focus.at(-1), 'practice-attempt');
    await app.press('Peek');
    assert.match(app.text(), /Quiet summary/);
    assert.ok(app.inspect().controls.some(({id}) => id.startsWith('review.')), 'the review is only covered');
    await app.press('Cover again');
    covered(app);
  }
  assert.deepEqual([app.rows, await list()], before);
  assert.deepEqual([app.calls, app.prompts, app.questions, app.speech.requests], [[], [], [], []]);
});

test('an old token, or a number from another page, never opens a sentence', async t => {
  clock(t);
  const {files} = await saved(...Array.from({length: 25}, (_, n) => checked(n)));
  const app = practice(t, {files});
  const last = await inbox(app, 'last');
  await toRetry(app);
  const {token, ...first} = app.state('history');
  assert.deepEqual([first.page, first.pages, first.first, first.last], [1, 2, 1, 25]);
  await app.press('Next');
  const second = app.state('history');
  assert.deepEqual([second.page, second.first, second.last], [2, 26, 26]);
  const refused = async (inputs: object) => {
    await assert.rejects(app.act('history.open', inputs), /token must be one of|number must be|Missing argument: token|Unknown argument: id/);
    assert.equal(app.props.view, 'history');
  };
  await refused({token, number: 26});
  await refused({token: second.token, number: 1});
  await refused({token: second.token, number: 27});
  await refused({number: 26});
  await refused({token: second.token, id: last, number: 1});
  await app.press('Previous');
  assert.notEqual(app.state('history').token, token, 'the same page has a new token each time');
  await app.press('Next');
  await refused({token: second.token, number: 26});

  const current = app.state('history').token;
  await inbox(app, 'later');
  assert.equal(app.state('history').last, 27);
  await refused({token: current, number: 26});
  await retry(app, 26);
  assert.equal(app.state().inboxId, last);
  covered(app);
});

test('a pass leaves the list and a correction goes to its end, each in its own store', async t => {
  clock(t);
  const {files, ids, list} = await saved(checked('same'), checked('other'));
  const app = practice(t, {files, openRouterApiKey, replies: [review('本を買いた。', better, 'Again'), review(better, better, 'Good', true)]});
  await inbox(app, 'same');
  await toRetry(app);
  assert.deepEqual(rows(app), ['1 Private same', '2 Private other', '3 Assistant same']);

  await app.press('Try again number 1');
  app.type('本を買いた。');
  await app.press('Check translation');
  assert.match(app.text(), /Again summary/);
  assert.deepEqual([app.button('Say it again')!.props.type, app.button('Back to retry list')!.props.type], ['primary', 'secondary']);
  await app.press('Back to retry list');
  assert.deepEqual(rows(app), ['1 Private other', '2 Assistant same', '3 Private same'], 'the corrected one waits its turn');

  await app.press('Try again number 3');
  app.type(better);
  await app.press('Check translation');
  assert.deepEqual([app.button('Back to retry list')!.props.type, app.button('New sentence · paid')!.props.type], ['primary', 'secondary']);
  assert.ok(!app.button('Next sentence'));
  await app.press('Back to retry list');
  assert.deepEqual(rows(app), ['1 Private other', '2 Assistant same'], 'a private pass never hides the assistant’s row');
  assert.deepEqual((await list()).find(({id}) => id === ids[0])!.tries.length, 3);
  assert.deepEqual([app.calls.length, app.questions, app.prompts], [2, [], []], 'only the two checks were paid for');

  await app.press('Try again number 2');
  await app.say(better, true);
  assert.equal(app.state().phase, 'waiting');
  assert.deepEqual((await app.queue.pending(5)).total, 1);
  await app.reply(app.state().requestId, better, 'Good', true);
  assert.deepEqual([app.button('Back to retry list')!.props.type, app.button('Request a sentence')!.props.type], ['primary', 'secondary']);
  await app.act('practice.history');
  assert.deepEqual([app.state('history').filter, listed(app)], ['retry', ['other']]);
});

test('a pass in Inbox never hides a private retry or an unanswered private sentence', async t => {
  clock(t);
  const {files} = await saved(checked('same'), {...study, type: 'generate', sentence: line('fresh')});
  const app = practice(t, {files});
  await inbox(app, 'same', better, true);
  await inbox(app, 'fresh', better, true);
  await toRetry(app);
  assert.deepEqual(listed(app), ['same']);
  await app.press('Unanswered');
  assert.deepEqual(listed(app), ['fresh']);
});

test('opening a retry leaves the other direction, a waiting answer and the chosen provider alone', async t => {
  clock(t);
  const {files} = await saved(checked('one'));
  const app = practice(t, {files, openRouterApiKey});
  await inbox(app, 'two');
  await app.queue.enqueue({...study, type: 'check', sentence: line('waits'), attempt: wrong});
  const chosen = async (provider: string) => {
    await app.press('My own sentence');
    assert.deepEqual([app.state().provider, app.state().hasSentence], [provider, false]);
  };
  await app.press('Switch to');
  app.change('practice-source', '猫がいる。');
  app.type('A cat is');
  await app.press('Switch to');
  for (const provider of ['assistant', 'openrouter']) {
    app.change('practice-provider', provider);
    for (const number of [1, 2]) {
      await toRetry(app);
      await app.press(`Try again number ${number}`);
      covered(app);
      assert.equal(app.state().provider, number === 1 ? 'openrouter' : 'assistant', 'a saved card stays with its own store');
      await app.press('Peek');
      await chosen(provider);
    }
  }
  assert.deepEqual([app.questions, app.prompts, app.calls, (await app.queue.pending(5)).total], [[], [], [], 1]);
  await app.press('Switch to');
  assert.equal(written(app), 'A cat is');
});

test('the sentence already on screen opens covered, and an answer typed for it stays', async t => {
  clock(t);
  const {files, ids} = await saved(checked('one'), checked('two'));
  const app = practice(t, {files, openRouterApiKey});
  await app.act('practice.history');
  await app.act('history.open', {id: ids[0]});
  assert.match(app.text(), /Quiet summary/);
  assert.ok(!app.button('Back to retry list') && app.button('Next sentence'), 'this card came from another list');
  await toRetry(app);
  await app.press('Try again number 1');
  covered(app);

  app.type('まだ途中');
  await app.press('Peek');
  await app.press('History');
  await app.press('Try again number 1');
  covered(app);
  assert.deepEqual([written(app), app.questions], ['まだ途中', []]);
  await app.press('Peek');
  await app.act('practice.history');
  await assert.rejects(retry(app, 1), /approve/);
  assert.match(app.prompts.at(-1)!, /may replace an unsaved draft/);
  await retry(app, 1, true);
  covered(app);
  assert.equal(written(app), 'まだ途中', 'even with approval, its own card has nothing to replace');

  await app.press('History');
  await app.press('Try again number 2');
  assert.deepEqual([app.props.view, app.questions.length], ['history', 1]);
  assert.match(app.questions[0], /replaces the unsaved draft/);
  app.answers.push(true);
  await app.press('Try again number 2');
  covered(app);
  assert.deepEqual([written(app), app.calls], ['', []]);
  await app.press('Peek');
  assert.ok(app.button('Back to retry list'));
  await app.press('History');
  await app.press('Practiced');
  await app.act('history.open', {id: ids[1]});
  assert.ok(!app.button('Back to retry list') && app.button('Next sentence'), 'the same sentence, opened from another list');
});

test('a paid result that couldn’t be saved is what its row goes back to, so it is never lost', async t => {
  clock(t);
  const {files} = await saved(checked('one'));
  const app = practice(t, {files, openRouterApiKey, replies: [review('本を買いた。', better, 'Unsaved')]});
  await toRetry(app);
  await app.press('Try again number 1');
  app.type('本を買いた。');
  app.disk.full = true;
  await app.press('Check translation');
  await app.press('History');
  await app.press('Try again number 1');
  assert.deepEqual([app.state().phase, app.state().failed, app.questions], ['review', true, []]);
  assert.match(app.text(), /Not saved\..*Unsaved summary/);
  app.disk.full = false;
  await app.press('Save again');
  assert.deepEqual([app.state().saved, app.state().tries, app.calls.length], ['private', 2, 1]);
});

test('a word map left over an unsent answer closes when its sentence is tried again', async t => {
  clock(t);
  const {files} = await saved(checked('one'), mapped('one'));
  const app = practice(t, {files, openRouterApiKey});
  await app.press('History');
  await app.press('Word map number 1');
  await app.press('Try translating');
  app.type('下書き');
  await app.press('Show word map');
  assert.match(app.text(), /買った/);
  await toRetry(app);
  await app.press('Try again number 1');
  assert.doesNotMatch(app.text(), /summary|買った/);
  assert.deepEqual([written(app), app.state().shownMap, app.questions], ['下書き', null, []]);
});

test('History reopens on the list and page it was left on, and a new result is always on top', async t => {
  clock(t);
  const reply = deferred<string>();
  const {files} = await saved(...Array.from({length: 26}, (_, n) => checked(n)));
  const app = practice(t, {files, openRouterApiKey, replies: [reply.promise]});
  const place = () => [app.state('history').filter, app.state('history').page];
  await toRetry(app);
  await app.act('history.page', {page: 2});
  await app.press('Practice');
  await app.press('History');
  assert.deepEqual(place(), ['retry', 2]);
  await app.press('Try again number 26');
  await app.press('Peek');
  await app.press('History');
  await app.press('Private');
  await app.press('Practice');
  await app.press('Back to retry list');
  assert.deepEqual(place(), ['retry', 1], 'it leads to the retry list even if another was opened since');
  await app.press('Next');
  await app.press('Try again number 26');
  app.type('本を買いた。');
  await app.press('Check translation');
  app.props.view = 'inbox';
  app.render();
  reply.resolve(review('本を買いた。', better, 'Again'));
  await settle();
  await app.press('Open History');
  assert.deepEqual([place(), listed(app)[0]], [['practiced', 1], '25']);
});

test('when a pass empties the last page, the list stays on the one before it', async t => {
  clock(t);
  const {files} = await saved(...Array.from({length: 26}, (_, n) => checked(n)));
  const app = practice(t, {files, openRouterApiKey, replies: [review(better, better, 'Good', true)]});
  await toRetry(app);
  await app.press('Next');
  await app.press('Try again number 26');
  app.type(better);
  await app.press('Check translation');
  await app.press('Back to retry list');
  assert.deepEqual([app.state('history').page, app.state('history').last], [1, 25]);
  await inbox(app, 'new');
  assert.deepEqual([app.state('history').page, app.state('history').pages], [1, 2]);
});

test('changing or removing a private retry never moves what the learner wrote to Inbox', async t => {
  clock(t);
  const {files} = await saved(checked('one'), checked('two'));
  const app = practice(t, {files, openRouterApiKey});
  app.change('practice-provider', 'assistant');
  await toRetry(app);
  await app.press('Try again number 1');
  await app.press('Edit sentence');
  app.change('practice-source', line('changed'));
  assert.deepEqual([app.state().provider, app.state().saved], ['openrouter', null]);

  app.change('practice-provider', 'assistant');
  await app.press('Clear');
  await toRetry(app);
  await app.press('Try again number 1');
  app.type('まだ途中');
  await app.press('History');
  app.answers.push(true);
  await app.press('Remove number 1');
  await app.press('Practice');
  assert.deepEqual([written(app), app.state().provider, app.state().saved], ['まだ途中', 'openrouter', null]);
  assert.deepEqual([app.rows, app.calls], [[], []]);
});

test('an assistant’s retry stays free when its sentence is edited', async t => {
  clock(t);
  const app = practice(t, {openRouterApiKey});
  await inbox(app, 'one');
  assert.equal(app.state().provider, 'openrouter');
  await toRetry(app);
  await app.press('Try again number 1');
  await app.press('Edit sentence');
  assert.deepEqual([app.state().provider, app.state().inboxId], ['assistant', null]);
  assert.ok(app.button('Send to inbox') && !app.button('Check translation'));
});

test('a private retry spoken to an assistant still leads back, and a tenth try leaves the list', async t => {
  clock(t);
  const {files} = await saved(...Array.from({length: 9}, (_, n) => checked('nine', `本を${n}`)), checked('one'));
  const app = practice(t, {files, openRouterApiKey, replies: [review('本を九', better, 'Tenth')]});
  await toRetry(app);
  await retry(app, 2);
  await assert.rejects(app.say(better), /approve/);
  assert.match(app.prompts.at(-1)!, /Share this sentence and your answer[^]*private tries stay in History/);
  assert.deepEqual(app.rows, []);
  await app.say(better, true);
  await app.reply(app.state().requestId, better, 'Good', true);
  await app.press('Back to retry list');
  assert.deepEqual(listed(app), ['nine', 'one'], 'the private record itself still needs work');

  await app.press('Try again number 1');
  app.type('本を九');
  await app.press('Check translation');
  assert.match(app.text(), /10 saved tries/);
  assert.equal(app.button('Back to retry list')!.props.type, 'primary');
  await app.press('Back to retry list');
  assert.deepEqual(listed(app), ['one']);
});
