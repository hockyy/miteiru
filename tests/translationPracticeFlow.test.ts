import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import type {streamOpenRouterCompletion} from '../renderer/utils/openRouterClient';
import {deferred, flushPromises, HookHost, loadHooks} from './helpers/reactHookHost';

const sentence = 'I bought a book.';
const attempt = '昨日、bookを買いました。';
const reply = {
  correct: false, translation: '本を買いました。', explanation: 'Use 本 for book and leave out yesterday.',
  changes: [{source: 'book', original: '昨日、book', replacement: '本', reading: 'ほん', explanation: 'The source gives no date.'}],
};
const correction = JSON.stringify(reply);
const feedback = {
  ...reply, sentence, attempt, words: [],
  changes: [{
    ...reply.changes[0], source: [{start: 11, end: 15}], original: [{start: 0, end: 7}], replacement: [{start: 0, end: 1}],
    kind: 'meaning', mark: 'strike', pattern: '', example: '', exampleMeaning: '',
  }],
};
const accepted = JSON.stringify({correct: true, translation: feedback.translation, explanation: 'Natural and accurate.', changes: []});

function practice(t: TestContext, ...replies: (string | Promise<string>)[]) {
  const host = new HookHost();
  t.after(() => host.dispose());
  const {useTranslationPractice} = loadHooks<typeof import('../renderer/hooks/useTranslationPractice')>(
    'renderer/hooks/useTranslationPractice.ts', host,
  );
  const options = {lang: 'ja', open: true, openRouterApiKey: 'test', openRouterModel: 'test-model'};
  const calls: Parameters<typeof streamOpenRouterCompletion>[] = [];
  const complete: typeof streamOpenRouterCompletion = async (...args) => {
    calls.push(args);
    return replies.shift() ?? '';
  };
  const read = () => host.render(() => useTranslationPractice(options, complete));
  return {read, calls, options, host};
}

test('checks a mixed-language draft, lets the learner revise it, and clears feedback on edits', async t => {
  const {read, calls} = practice(t, correction, accepted);
  read().setSentence(`  ${sentence} `);
  read().setAttempt(` ${attempt}  `);
  await read().check();
  assert.deepEqual(JSON.parse(calls[0][2][1].content), {sentence, attempt});
  assert.deepEqual(read().feedback, feedback);

  read().revise();
  assert.equal(read().feedback, null);
  assert.equal(read().attempt.trim(), attempt);
  read().setAttempt(feedback.translation);
  await read().check();
  assert.equal(read().feedback?.correct, true);
  read().swapDirection();
  assert.equal(read().feedback, null);
  assert.deepEqual(read().languages, {source: 'Japanese', target: 'English'});
  read().swapDirection();
  assert.equal(read().attempt, feedback.translation);
  read().setSentence('I read a book.');
  assert.equal(read().feedback, null);
});

test('only a successful new sentence replaces a checked draft and generation sends no draft text', async t => {
  const next = deferred<string>();
  const {read, calls} = practice(t, correction, '{}', next.promise);
  read().setSentence(sentence);
  read().setAttempt(attempt);
  await read().check();
  read().setLevel('Advanced');
  await read().generate();
  assert.ok(read().error);
  assert.equal(read().sentence, sentence);
  assert.equal(read().attempt, attempt);
  assert.deepEqual(read().feedback, feedback);

  const pending = read().generate();
  assert.equal(read().busy, 'generating');
  const request = calls[2][2][1].content;
  assert.equal(JSON.parse(request).level, 'Advanced');
  assert.ok(!request.includes(sentence) && !request.includes(attempt));
  next.resolve(JSON.stringify({sentence: 'The train is late.'}));
  await pending;
  assert.equal(read().sentence, 'The train is late.');
  assert.equal(read().attempt, '');
  assert.equal(read().feedback, null);
  assert.equal(read().busy, null);
  assert.ok(!read().error);
});

test('blank inputs and incomplete setup never call the model', async t => {
  const {read, calls, options} = practice(t);
  read().setSentence(sentence);
  read().setAttempt('  ');
  await read().check();
  read().setSentence('  ');
  read().setAttempt(attempt);
  await read().check();
  read().setSentence(sentence);
  for (const key of ['lang', 'openRouterApiKey', 'openRouterModel'] as const) {
    const saved = options[key];
    options[key] = '';
    assert.ok(read().setupMessage);
    await read().generate();
    await read().check();
    options[key] = saved;
  }
  assert.equal(calls.length, 0);
});

test('word maps omit the unsubmitted attempt and preserve it through a retry or an inbox reply', async t => {
  const map = JSON.stringify({
    translation: feedback.translation,
    words: [{source: 'book', replacement: '本', gloss: 'book', reading: 'ほん'}],
  });
  const {read, calls} = practice(t, '{}', map);
  read().setSentence(sentence);
  read().setAttempt(attempt);
  await read().mapWords();
  assert.match(read().error, /word map/);
  assert.equal(read().attempt, attempt);
  await read().mapWords();
  assert.deepEqual(JSON.parse(calls[1][2][1].content), {sentence});
  const result = read().feedback!;
  assert.equal(result.attempt, '');
  assert.equal(result.words[0].reading, 'ほん');
  read().revise();
  assert.equal(read().attempt, attempt);

  read().swapDirection();
  read().openItem({
    id: 'one', createdAt: 1, type: 'map', lang: 'ja', toEnglish: false, level: 'Beginner',
    sentence, attempt: '', feedback: result,
  });
  read().revise();
  assert.equal(read().toEnglish, false);
  assert.equal(read().attempt, attempt);
});

test('a cancelled sentence arriving during a check cannot replace the draft or stop the check', async t => {
  const generated = deferred<string>();
  const checked = deferred<string>();
  const {read} = practice(t, generated.promise, checked.promise);
  const first = read().generate();
  read().cancel();
  read().setSentence(sentence);
  read().setAttempt(attempt);
  const second = read().check();
  generated.resolve(JSON.stringify({sentence: 'A different sentence.'}));
  await first;
  assert.equal(read().sentence, sentence);
  assert.equal(read().busy, 'checking');
  checked.resolve(correction);
  await second;
  assert.deepEqual(read().feedback, feedback);
});

for (const action of ['edit', 'cancel', 'reset', 'close', 'unmount']) {
  test(`a late check cannot restore feedback after ${action}`, async t => {
    const reply = deferred<string>();
    const {read, calls, options, host} = practice(t, reply.promise);
    read().setSentence(sentence);
    read().setAttempt(attempt);
    const pending = read().check();
    assert.equal(read().busy, 'checking');
    await flushPromises();
    if (action === 'edit') read().setAttempt(feedback.translation);
    if (action === 'cancel') read().cancel();
    if (action === 'reset') read().reset();
    if (action === 'close') {
      options.open = false;
      read();
    }
    if (action === 'unmount') host.dispose();
    assert.ok(calls[0][3]?.signal?.aborted);
    reply.resolve(correction);
    await pending;
    if (action === 'unmount') return;
    assert.equal(read().feedback, null);
    assert.equal(read().busy, null);
    assert.ok(!read().error);
    if (action === 'reset') assert.equal(read().sentence, '');
    if (action === 'edit') assert.equal(read().attempt, feedback.translation);
  });
}
