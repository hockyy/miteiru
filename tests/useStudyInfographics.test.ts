import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {createInfographicStore} from '../main/infographic/store';
import {parsePracticeFeedback, parseWordMap} from '../renderer/utils/translationPractice';
import {flushPromises, HookHost, loadHooks} from './helpers/reactHookHost';

async function studioFixture(t: TestContext) {
  const host = new HookHost();
  const globals = globalThis as Record<string, unknown>;
  const previous = globals.window;
  t.after(() => {
    host.dispose();
    if (previous === undefined) delete globals.window;
    else globals.window = previous;
  });
  let data: unknown = [];
  const store = createInfographicStore(() => {}, async () => ({
    get: () => data, set: (_key, rows) => { data = rows; },
  }));
  const handlers = {
    'infographic:list': store.list, 'infographic:get': store.get,
    'infographic:create': store.create, 'infographic:commit': store.commit,
    'infographic:enrich': async () => ({}),
  };
  const calls: string[] = [];
  const prompts: string[] = [];
  globals.window = {miteiru: {platform: 'win32'}, confirm: (message: string) => { prompts.push(message); return false; }, backend: {
    on: () => () => {},
    invoke: (name: keyof typeof handlers, ...args: unknown[]) => {
      calls.push(name);
      return Reflect.apply(handlers[name], null, args);
    },
  }};
  const provider = () => { calls.push('provider'); throw new Error('Offline fixture'); };
  const {useStudyInfographics} = loadHooks<typeof import('../renderer/hooks/useStudyInfographics')>(
    'renderer/hooks/useStudyInfographics.ts', host, {}, {
      ai: {streamText: provider}, '@openrouter/ai-sdk-provider': {createOpenRouter: provider},
    },
  );
  const render = () => host.render(() => useStudyInfographics({
    lang: 'ja', selectedLine: '', openRouterApiKey: 'fixture', openRouterModel: 'fixture',
  }));
  render();
  await flushPromises();
  return {render, store, calls, prompts, handlers};
}

test('opening and closing an older sheet preserves its number until the learner saves it', async t => {
  const {render, store} = await studioFixture(t);
  const order = () => render().drafts.map(row => row.source);
  assert.ok(await render().begin('春'));
  const first = render().draft.id;
  assert.ok(await render().begin('夏'));
  render().close();
  assert.deepEqual(order(), ['夏', '春']);
  assert.ok(await render().select(first));
  assert.equal(render().draft.id, first);
  assert.deepEqual(order(), ['夏', '春']);
  render().close();
  assert.equal(render().open, false);
  assert.deepEqual(order(), ['夏', '春']);
  assert.ok(await render().select(first));
  assert.ok(await render().commit({op: 'patch', patches: [{op: 'add', path: '/meaning', value: 'spring'}]}));
  assert.deepEqual(order(), ['春', '夏']);
  assert.deepEqual(render().drafts, await store.list());
});

test('Practice creates fresh private sheets offline without replacing a previous sheet or requesting a map', async t => {
  const {render, store, calls, prompts, handlers} = await studioFixture(t);
  const map = parseWordMap(JSON.stringify({
    translation: 'A cat.', words: [{source: '猫', replacement: 'cat', gloss: 'cat'}],
  }), '猫。');
  const review = parsePracticeFeedback(JSON.stringify({
    correct: false, translation: '猫。', explanation: 'Use the word for cat.',
  }), 'A cat.', '犬。');
  handlers['infographic:enrich'] = async () => { throw new Error('No dictionary pack'); };
  assert.ok(await render().fromPractice(map, true));
  const first = render().draft;
  assert.deepEqual(first.good, {kind: 'sentence', source: '猫。', meaning: 'A cat.', words: [{text: '猫', meaning: 'cat'}]});
  render().close();
  assert.ok(await render().fromPractice(review, false));
  const second = render().draft;
  assert.notEqual(second.id, first.id);
  assert.deepEqual(second.good.review, {attempt: '犬。', summary: review.explanation, edits: []});
  assert.equal(first.shared || second.shared, false);
  assert.deepEqual(await store.list(), [second, first]);
  assert.deepEqual(await store.pending(10), {total: 0, requests: []});
  assert.deepEqual(calls.filter(name => name !== 'infographic:list'), [
    'infographic:create', 'infographic:enrich', 'infographic:commit',
    'infographic:create', 'infographic:enrich', 'infographic:commit',
  ]);
  assert.deepEqual(prompts, []);
});

test('incomplete Practice feedback and a declined discard leave the current editor and saved sheet alone', async t => {
  const {render, store, prompts} = await studioFixture(t);
  const map = parseWordMap(JSON.stringify({translation: '春。', words: [{replacement: '春', gloss: 'spring'}]}), 'Spring.');
  assert.ok(await render().begin('秋'));
  const original = render().draft;
  render().setDirty(true);
  assert.equal(await render().fromPractice({...map, words: []}, false), false);
  assert.deepEqual(prompts, []);
  assert.equal(await render().fromPractice(map, false), false);
  assert.equal(prompts.length, 1);
  assert.equal(render().dirty, true);
  assert.equal(render().draft.id, original.id);
  assert.deepEqual(await store.list(), [original]);
});
