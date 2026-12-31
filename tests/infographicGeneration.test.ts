import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createInfographicStore, type Draft} from '../main/infographic/store';
import {fillDictionary} from '../main/infographic/fill';
import {generateInfographic} from '../renderer/utils/infographicGeneration';
import {flushPromises, HookHost, loadHooks} from './helpers/reactHookHost';

const lesson = {kind: 'word', source: '部屋', reading: 'へや', meaning: 'room', layout: {theme: 'sky'}};
const bytes = JSON.stringify(lesson);
const image = {id: '2f'.repeat(16), width: 400, height: 240};

test('local facts fill either AI reply once, preserve edits, and stay out of subsequent manual saves', async () => {
  let rows: unknown = [];
  let lookups = 0;
  const store = createInfographicStore(() => {}, async () => ({
    get: () => rows, set: (_key, next) => { rows = next; },
  }), async source => {
    lookups++;
    assert.equal(source, '自分');
    return {reading: 'じぶん', meaning: 'oneself', characters: [
      {text: '自', meaning: 'self', kun: ['みずか.ら'], on: ['ジ', 'シ'], radical: '自', components: ['㇒', '目']},
    ]};
  });
  const first = await store.create({source: '自分', shared: false});
  const original = {kind: 'word', source: '自分', meaning: 'my own self',
    characters: [{text: '自', meaning: 'self', on: ['ジ'], memory: 'My cue.'}]};
  const saved = await store.commit(first.id, first.revision, {op: 'candidate', raw: JSON.stringify(original)});
  assert.equal(lookups, 0);
  const raw = JSON.stringify({kind: 'word', source: '自分', meaning: original.meaning, characters: [{text: '自', components: ['自']}]});
  const paid = await store.commit(saved.id, saved.revision, {op: 'candidate', raw, generated: true});
  const expected = {...original, reading: 'じぶん', characters: [
    {...original.characters[0], kun: ['みずか.ら'], radical: '自', components: ['㇒', '目']},
  ]};
  assert.deepEqual(paid.good, expected);
  const queued = await store.commit(paid.id, paid.revision, {op: 'request'});
  const answered = await store.answer(queued.requestId, JSON.stringify({kind: 'word', source: '自分', meaning: original.meaning}));
  assert.deepEqual(answered.good, expected);
  assert.equal(lookups, 2);
  await assert.rejects(store.answer(queued.requestId, raw), /no longer pending/);
  const edited = await store.commit(answered.id, answered.revision, {op: 'candidate', raw: JSON.stringify(original)});
  assert.deepEqual(edited.good, original);
  assert.equal(lookups, 2);
});

test('dictionary filling does not guess compound readings, repeated word senses or readings for another meaning', () => {
  const base = {source: '部屋と部屋', words: [{text: '部屋'}, {text: '部屋'}], characters: [{text: '屋', meaning: 'shop'}]};
  const facts = {words: [{text: '部屋', reading: 'へや', meaning: 'room', role: 'noun'}],
    characters: [{text: '屋', meaning: 'house', on: ['オク'], mandarin: ['wū'], jyutping: ['uk1']}]};
  assert.deepEqual(fillDictionary(base, facts), {...base, characters: [{...base.characters[0], on: ['オク']}]});
  const one = {source: '部屋', words: [{text: '部屋', meaning: 'my room'}]};
  assert.deepEqual(fillDictionary(one, facts), {...one, words: [{...one.words[0], reading: 'へや', role: 'noun'}]});
});
async function session() {
  let data: unknown = [];
  const settings = {get: () => data, set: (_: string, value: unknown) => { data = value; }};
  const store = createInfographicStore(() => {}, async () => settings);
  const first = await store.create({source: lesson.source, shared: false});
  const draft = await store.commit(first.id, first.revision, {op: 'image', image});
  const accept = (previous: Draft, raw: string) =>
    store.commit(previous.id, previous.revision, {op: 'candidate', raw});
  return {store, draft, accept};
}

test('the editor includes current fixes with either button, allows opting out and never auto-sends', async t => {
  const host = new HookHost();
  t.after(() => host.dispose());
  const {Assist} = loadHooks('renderer/components/Learn/InfographicPanel.tsx', host);
  const {draft} = await session();
  const calls: unknown[] = [];
  const invoke = (name: string) => async (...args: unknown[]) => { calls.push([name, ...args]); return true; };
  const studio = {canGenerate: true, request: invoke('assistant'), generate: invoke('openrouter'), dirty: false};
  const render = () => {
    const tree = host.render(() => Assist({studio, draft}));
    const nodes: any[] = [];
    const walk = (node: any) => {
      if (Array.isArray(node)) node.forEach(walk);
      else if (node?.props) { nodes.push(node); walk(node.props.children); }
    };
    walk(tree);
    return {
      toggle: nodes.find(n => n.props.type === 'checkbox')?.props,
      edit: nodes.find(n => n.type === 'textarea').props,
      buttons: nodes.filter(n => n.props.onPress).map(n => n.props),
    };
  };
  assert.equal(render().toggle.checked, true);
  render().edit.onChange({target: {value: 'Keep it short.'}});
  assert.deepEqual(calls, []);
  render().buttons[1].onPress();
  await flushPromises();
  render().buttons[0].onPress();
  await flushPromises();
  render().toggle.onChange({target: {checked: false}});
  render().buttons[1].onPress();
  await flushPromises();
  assert.deepEqual(calls, [['openrouter', 'Keep it short.', true], ['assistant', undefined, true], ['openrouter', undefined, false]]);
  studio.dirty = true;
  assert.ok(render().toggle.disabled && render().buttons.every(button => button.disabled));
  draft.issues = [];
  assert.equal(render().toggle, undefined);
});

test('both providers get the same revision-specific, sanitized fixes with stable array positions', async () => {
  const {draft, store, accept} = await session();
  const row = await accept(draft, JSON.stringify({...lesson, words: [7, {text: '部屋', meaning: 2}],
    'unknown/sk-private-secret': 'file:///private', characters: [{text: '部', meaning: 'part', kun: ['bu', 'ぶ']}]}));
  const instruction = 'Keep the colors.';
  const queued = await store.commit(row.id, row.revision, {op: 'request', instruction, includeFixes: true});
  assert.equal((await store.get(row.id)).includeFixes, true);
  const [task] = (await store.pending(1)).requests;
  const prompt = async (includeFixes: boolean) => generateInfographic(
    {...row, issues: [{path: '/fake', message: 'private', code: 'fake', expected: 'secret'}], includeFixes},
    instruction, 'test', 'model', new AbortController().signal, async (_k, _m, messages) => messages[1].content);
  assert.equal(task.instructions, await prompt(true));
  const context = JSON.parse(task.instructions.split('\n').at(-1));
  assert.equal(context.edit, instruction);
  assert.deepEqual(context.current.words, [null, {text: '部屋'}]);
  assert.deepEqual(context.current.characters[0].kun, [null, 'ぶ']);
  assert.deepEqual(context.fixes.map(issue => issue.path), ['/words/0', '/words/1/meaning', '', '/characters/0/kun/0']);
  assert.equal(context.fixes[1].expected, 'string');
  assert.doesNotMatch(task.instructions, /private|\/fake|file:\/\/\/|sk-private/);
  assert.equal(JSON.parse((await prompt(false)).split('\n').at(-1)).fixes, undefined);
  const valid = await store.answer(queued.requestId, bytes);
  assert.equal(valid.includeFixes, undefined);
  const broken = await accept(valid, '{"raw-private":');
  await store.commit(row.id, broken.revision, {op: 'request', includeFixes: true});
  const [again] = (await store.pending(1)).requests;
  assert.match(again.instructions, /not usable JSON/);
  assert.doesNotMatch(again.instructions, /raw-private|\/words\/1\/meaning/);
});

test('OpenRouter generation and editing use only the study fields, never the local picture or rejected raw reply', async () => {
  const {store, draft, accept} = await session();
  const controller = new AbortController();
  const run = (row: Draft, reply: string) => generateInfographic(row, 'Favor a natural meaning.', 'test-only', 'test-model',
    controller.signal, async (key, model, messages, options) => {
      assert.equal(key, 'test-only');
      assert.equal(model, 'test-model');
      assert.equal(options?.signal, controller.signal);
      assert.deepEqual(messages.map(m => m.role), ['system', 'user']);
      const prompt = messages[1].content;
      assert.ok(prompt.includes('Favor a natural meaning.') && prompt.includes('部屋'));
      for (const privateValue of [image.id, row.id, 'test-only', 'unparsed reply', 'file:///private']) {
        assert.ok(!prompt.includes(privateValue));
      }
      return reply;
    });
  const first = await accept(draft, await run(draft, bytes));
  assert.deepEqual(first.good, lesson);
  const raw = '{\n"meaning": unparsed reply file:///private}';
  const invalid = await accept(first, await run(first, raw));
  assert.equal(invalid.raw, raw);
  assert.deepEqual(invalid.good, lesson);
  assert.deepEqual(invalid.candidate, lesson);
  assert.match(invalid.issues[0].message, /line 2, column/);
  const edited = {...lesson, memory: 'Remember your room.'};
  const last = await accept(invalid, await run(invalid, JSON.stringify(edited)));
  assert.deepEqual(last.good, edited);
  assert.equal(last.raw, undefined);
  assert.equal(last.shared, false);
  assert.deepEqual(last.image, image);
  assert.deepEqual(await store.pending(5), {total: 0, requests: []});
});

test('requested edits preserve phrase comparisons and filter out unknown fields and private metadata', async () => {
  const {draft, accept} = await session();
  const linked = {...lesson, comparisons: [{text: '部屋', meaning: 'room', entries: [
    {language: 'zh-Hans', text: '房间', reading: 'fángjiān', file: 'hidden.png'},
    {language: 'vi', text: 'căn phòng', explanation: 'file:///private'},
  ]}]};
  const row = await accept(draft, JSON.stringify(linked));
  await generateInfographic(row, 'Shorten the meaning.', 'test-only', 'test-model', new AbortController().signal,
    async (_key, _model, messages) => {
      const prompt = messages[1].content;
      assert.match(prompt, /Keep reliable comparisons/);
      assert.match(prompt, /Shared glyphs.*do not establish word equivalence/);
      assert.match(prompt, /房间.*fángjiān.*căn phòng/);
      assert.doesNotMatch(prompt, /hidden\.png|file:\/\/\/private/);
      return bytes;
    });
});

test('cancelled, unauthorized and late generations do not overwrite newer work', async () => {
  const {store, draft, accept} = await session();
  const controller = new AbortController();
  let calls = 0;
  const run = (key: string, instruction: string) => generateInfographic(draft, instruction, key, 'model',
    controller.signal, async () => { calls++; controller.abort(); return bytes; });
  await assert.rejects(run(' ', ''), /key and model/);
  await assert.rejects(run('dummy', 'Open https://example.invalid/private'), /links/);
  assert.equal(calls, 0);
  await assert.rejects(run('dummy', 'Make it concise'), /cancelled/);
  assert.equal(calls, 1);
  assert.deepEqual(await store.get(draft.id), draft);
  const late = await generateInfographic(draft, '', 'dummy', 'model', new AbortController().signal, async () => bytes);
  const newer = await accept(draft, JSON.stringify({...lesson, memory: 'My new note.'}));
  await assert.rejects(accept(draft, late), /changed/);
  assert.deepEqual(await store.get(draft.id), newer);
});
