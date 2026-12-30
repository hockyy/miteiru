import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createInfographicStore, type Draft} from '../main/infographic/store';
import {generateInfographic} from '../renderer/utils/infographicGeneration';

const lesson = {kind: 'word', source: '部屋', reading: 'へや', meaning: 'room', layout: {theme: 'sky'}};
const bytes = JSON.stringify(lesson);
const image = {id: '2f'.repeat(16), width: 400, height: 240};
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
