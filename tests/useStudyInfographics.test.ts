import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {createInfographicStore} from '../main/infographic/store';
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
  globals.window = {miteiru: {platform: 'win32'}, backend: {
    on: () => () => {},
    invoke: (name: keyof typeof handlers, ...args: unknown[]) => Reflect.apply(handlers[name], null, args),
  }};
  const {useStudyInfographics} = loadHooks<typeof import('../renderer/hooks/useStudyInfographics')>(
    'renderer/hooks/useStudyInfographics.ts', host,
  );
  const render = () => host.render(() => useStudyInfographics({
    lang: 'ja', selectedLine: '', openRouterApiKey: '', openRouterModel: '',
  }));
  render();
  await flushPromises();
  return {render, store};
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
