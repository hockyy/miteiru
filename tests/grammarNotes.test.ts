import {test} from 'node:test';
import assert from 'node:assert/strict';
import {HookHost, loadHooks, flushPromises} from './helpers/reactHookHost';
import {
  buildGrammarMoreExamplesUserPrompt, normalizeGrammarUserData, parseGrammarAiResponse,
} from '../renderer/utils/aiGrammarPrompts';

const example = {sentence: '今ご飯を食べている。', start: 6, end: 9, meaning: 'My own translation'};
const examples = Array.from({length: 6}, (_, i) => ({sentence: '第' + i + '話を見ている。', meaning: 'Watching episode ' + i}));

test('stores additional examples, keeps personal lines private and rejects AI-supplied personal data', () => {
  const data = {examples, lines: [example, {...example, end: 90}, {...example, start: -2}]};
  const note = normalizeGrammarUserData(data);
  assert.equal(note.examples.length, examples.length);
  assert.deepEqual(note.lines, [example]);
  const response = parseGrammarAiResponse(JSON.stringify(data));
  assert.equal(response.examples.length, 3);
  assert.equal(response.lines, undefined);
  const prompt = buildGrammarMoreExamplesUserPrompt({
    form: 'ている', reading: 'te iru', level: 'N5', meaning: 'in progress',
  }, note.examples);
  assert.doesNotMatch(prompt, /My own translation|今ご飯/);
});

test('serializes explicit saves, preserves raw unrelated entries and keeps lines through AI changes', async () => {
  const previous = globalThis.window;
  const host = new HookHost();
  let database: Record<string, any> = {legacy: {kept: true}, broken: 'keep', 'N5-1': {lines: 'bad'}};
  let writes = 0;
  let fail = false;
  const store = {
    async get(key: string) {
      assert.equal(key, 'user.grammarNotes');
      if (fail) throw new Error('read failure');
      return structuredClone(database);
    },
    async set(key: string, data: Record<string, unknown>) {
      assert.equal(key, 'user.grammarNotes');
      database = structuredClone(data);
      writes++;
    },
  };
  try {
    globalThis.window = {miteiruStore: store} as unknown as Window & typeof globalThis;
    const {useGrammarNotes} = loadHooks<typeof import('../renderer/hooks/useGrammarNotes')>('renderer/hooks/useGrammarNotes.ts', host);
    const read = () => host.render(useGrammarNotes);
    read();
    await flushPromises();
    const notes = read();
    assert.equal(notes.isLoading, false);
    assert.equal(writes, 0);
    await Promise.all([notes.saveLine('N5-66', example), notes.saveLine('N5-3', example), notes.saveLine('N5-66', example)]);
    assert.deepEqual(read().getGrammarNote('N5-66')?.lines, [example]);
    assert.deepEqual(read().getGrammarNote('N5-3')?.lines, [example]);
    await notes.saveLine('N5-66', {...example, meaning: 'Another subtitle'}, true);
    assert.deepEqual(read().getGrammarNote('N5-66')?.lines, [example]);
    await notes.setGrammarNote('N5-66', normalizeGrammarUserData({examples, lines: []}));
    assert.equal(read().getGrammarNote('N5-66')?.examples.length, 6);
    await notes.deleteGrammarNote('N5-66');
    assert.deepEqual(read().getGrammarNote('N5-66')?.lines, [example]);
    await assert.rejects(notes.saveLine('N5-1', example), /safely/);
    fail = true;
    await assert.rejects(notes.removeLine('N5-66', example), /read failure/);
    assert.deepEqual(database['N5-66'].lines, [example]);
    fail = false;
    await notes.removeLine('N5-66', example);
    assert.equal(read().getGrammarNote('N5-66'), null);
    assert.deepEqual(database.legacy, {kept: true});
    assert.equal(database.broken, 'keep');
    assert.equal(database['N5-1'].lines, 'bad');
  } finally {
    host.dispose();
    globalThis.window = previous;
  }
});
