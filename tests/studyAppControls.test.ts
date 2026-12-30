import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import React from 'react';
import {flushPromises, HookHost, loadHooks} from './helpers/reactHookHost';
import {createPracticeInbox, type PracticeItem} from '../main/mcp/practiceInbox';
import type {GrammarNotesDatabase, JpGrammarEntry} from '../renderer/types/jpGrammar';
import {studyViewDecision} from '../renderer/components/Learn/StudyWorkspace';

function find(node: React.ReactNode, match: (element: React.ReactElement<any>) => boolean): React.ReactElement<any> {
  if (!React.isValidElement<any>(node)) return null;
  if (match(node)) return node;
  const {children} = node.props as {children?: React.ReactNode};
  for (const child of React.Children.toArray(children)) {
    const result = find(child, match);
    if (result) return result;
  }
}

function study(t: TestContext, items: PracticeItem[] = []) {
  const host = new HookHost();
  t.after(() => host.dispose());
  const {appControls, TranslationPractice, PracticeInbox} = loadHooks<typeof import('./helpers/studyControlsFixture')>(
    'tests/helpers/studyControlsFixture.ts', host,
  );
  appControls.register(Symbol(), {scope: 'app', state: {view: 'learn'}, actions: {}});
  const {instance} = appControls.inspect();
  const prompts: string[] = [];
  const queue = createPracticeInbox(() => {}, async () => ({
    get: () => items,
    set: (_key, next) => { items.splice(0, items.length, ...next as PracticeItem[]); },
  }));
  const noop = () => {};
  const props: React.ComponentProps<typeof TranslationPractice> = {
    open: true, view: 'practice', lang: 'ja', selectedLine: '', openRouterApiKey: 'test-secret', openRouterModel: 'test-model',
    onLookup: noop, onView: view => { props.view = view; }, onOpenSettings: noop, onMoveToAnalyzer: noop,
    inbox: { items, otherCount: 0, error: '', loading: false, saving: false, queuedId: '',
      enqueue: async input => { props.inbox.queuedId = (await queue.enqueue(input)).id; return true; },
      queueTry: async (input, rowId, requestId) => {
        const saved = rowId ? await queue.retry(rowId, requestId, input) : await queue.enqueue(input);
        props.inbox.queuedId = saved.requestId ?? saved.id;
        return saved;
      },
      remove: async () => { throw new Error('Removal requires a learner decision.'); },
    },
  };
  const render = () => host.render(() => {
    const tree = TranslationPractice(props);
    const inbox = find(tree, element => element.type === PracticeInbox);
    PracticeInbox(inbox?.props ?? {visible: false, inbox: props.inbox, busy: false, onOpen: noop, onOpenSettings: noop});
    return tree;
  });
  render();
  return {
    render, props, items, prompts, queue, inspect: () => appControls.inspect(),
    act: (id: string, inputs = {}, approve = false) => appControls.handle({
      ticket: 1, action: {instance, id, inputs}, expires: Date.now() + 5000,
    }, message => { prompts.push(message); return approve; }, async () => { render(); }),
  };
}

const draft = {sentence: 'I bought a book.', attempt: '本を買う。'};

test('returning to Read asks before restarting the Google timer and preserves the history decision', () => {
  for (const current of ['practice', 'inbox', 'live'] as const) {
    assert.match(studyViewDecision('read', current, true, false), /Google/);
    assert.equal(studyViewDecision('read', current, false, false), undefined);
  }
  assert.equal(studyViewDecision('read', 'closed', true, false), undefined);
  assert.equal(studyViewDecision('practice', 'closed', true, true), undefined);
  assert.match(studyViewDecision('live', 'closed', false, true), /history/);
});

test('a native Practice draft uses the assistant even with a saved key and reopens a waiting check or its review', async t => {
  const {act, render, items, inspect, props, queue} = study(t);
  const snapshot = await act('practice.draft', draft);
  assert.equal(Reflect.get(snapshot.state.practice, 'provider'), 'assistant');
  const editor = render();
  assert.equal(find(editor, e => e.props.id === 'practice-source').props.value, draft.sentence);
  assert.equal(find(editor, e => e.props.id === 'practice-attempt').props.value, draft.attempt);
  assert.doesNotMatch(JSON.stringify(snapshot), /test-secret|I bought|本を/);
  const queued = await act('practice.submit', {type: 'check'});
  const {id} = items[0];
  const [pending] = Reflect.get(queued.state.inbox, 'items');
  assert.deepEqual([pending.id, pending.type, pending.toEnglish, pending.ready], [id, 'check', false, false]);
  assert.equal(queued.unsaved.length, 0);
  await assert.rejects(act('practice.submit', {type: 'check'}));
  const waiting = await act('inbox.open', {id});
  assert.equal(Reflect.get(waiting.state.practice, 'phase'), 'waiting');
  assert.equal(Reflect.get(waiting.state.practice, 'requestId'), id);
  assert.equal(Reflect.get(waiting.state.practice, 'provider'), 'assistant');
  assert.equal(waiting.unsaved.length, 0);
  assert.doesNotMatch(JSON.stringify(waiting), /test-secret|I bought|本を/);
  assert.equal(items.length, 1);
  props.view = 'inbox';
  render();
  await queue.answer(id, JSON.stringify({
    correct: false, translation: '本を買った。', explanation: 'Use the past tense.',
    changes: [{original: '買う', replacement: '買った', explanation: 'Past tense.'}],
  }));
  render();
  assert.equal(Reflect.get(inspect().state.inbox, 'items')[0].ready, true);
  const review = await act('inbox.open', {id});
  assert.equal(Reflect.get(review.state.practice, 'inboxId'), id);
  assert.deepEqual(Reflect.get(review.state.practice, 'feedback'), {correct: false, changes: 1, words: 0, hasExplanation: true});
  assert.doesNotMatch(JSON.stringify(review), /past tense|I bought|本を/);
  assert.equal(review.unsaved.length, 0);
});

test('a waiting check exposes earlier reviews and makes a private sheet from exactly the try on screen', async t => {
  const {act, render, inspect, props, queue, items} = study(t);
  const first = await queue.enqueue({...draft, type: 'check', lang: 'ja', toEnglish: false, level: 'Beginner'});
  await queue.answer(first.id, JSON.stringify({correct: true, explanation: 'Private first review.'}));
  const second = await queue.retry(first.id, first.id, {attempt: '本を買いました。', spoken: true});
  const sheets: string[] = [];
  props.onInfographic = async review => { sheets.push(review.attempt); return true; };
  props.view = 'inbox';
  render();
  const state = () => inspect().state.practice as {
    card: string; requestId: string; phase: string; tries: number; shownTry: number; feedback: object;
  };
  const makeSheet = (number: number) => act('practice.infographic', {card: state().card, number});
  await act('inbox.open', {id: first.id});
  assert.equal(state().requestId, second.requestId);
  assert.equal(state().tries, 2);
  assert.equal(state().feedback, null);
  await assert.rejects(makeSheet(1));
  await act('practice.showTry', {number: 1});
  assert.equal(state().shownTry, 1);
  assert.equal(state().phase, 'waiting');
  await assert.rejects(makeSheet(2));
  await makeSheet(1);
  assert.equal((await queue.pending(10)).total, 1);
  await queue.answer(second.requestId, JSON.stringify({correct: true, explanation: 'Private second review.'}));
  render();
  assert.equal(state().phase, 'review');
  assert.equal(state().shownTry, 1);
  assert.equal(state().tries, 2);
  await makeSheet(1);
  await act('practice.showTry', {number: 2});
  await assert.rejects(makeSheet(1));
  await makeSheet(2);
  assert.deepEqual(sheets, [first.attempt, first.attempt, second.attempt]);
  assert.equal(items.length, 1);
  assert.equal((await queue.pending(10)).total, 0);
  assert.doesNotMatch(JSON.stringify(inspect()), /Private|本を|I bought|test-secret/);
});

test('editing a resumed check protects the private draft and replaces only the pending try after approval', async t => {
  const {act, render, inspect, props, queue, items, prompts} = study(t);
  const other = await queue.enqueue({...draft, type: 'check', lang: 'ja', toEnglish: false, level: 'Beginner'});
  const {id} = await queue.enqueue(other);
  await queue.answer(id, JSON.stringify({correct: true, explanation: 'Private grade.'}));
  const old = await queue.retry(id, id, {attempt: 'Retired transcript', spoken: true});
  const pending = await queue.retry(id, old.requestId, {attempt: 'Waiting transcript', spoken: true});
  props.view = 'inbox';
  render();
  await act('inbox.open', {id});
  await act('practice.revise', {}, true);
  const editor = () => find(render(), element => element.props.id === 'practice-attempt');
  assert.equal(editor().props.value, pending.attempt);
  editor().props.onChange({target: {value: 'Private edit'}});
  render();
  assert.equal(inspect().unsaved.length, 1);
  const card = Reflect.get(inspect().state.practice, 'card');
  await assert.rejects(act('practice.try', {card, attempt: 'Unapproved'}), /approve/);
  assert.match(prompts.at(-1), /waiting/i);
  props.view = 'inbox';
  render();
  await assert.rejects(act('inbox.open', {id: other.id}), /approve/);
  props.view = 'practice';
  render();
  await assert.rejects(act('practice.submit', {type: 'check'}), /approve/);
  assert.equal(editor().props.value, 'Private edit');
  assert.equal(items[0].requestId, pending.requestId);
  await act('practice.submit', {type: 'check'}, true);
  assert.equal(items.length, 2);
  assert.deepEqual(items[1], other);
  const [saved] = items;
  assert.equal(saved.id, id);
  assert.notEqual(saved.requestId, pending.requestId);
  assert.equal(saved.attempt, 'Private edit');
  assert.deepEqual(saved.earlier, pending.earlier);
  assert.deepEqual(saved.superseded.map(entry => [entry.attempt, entry.spoken]), [[old.attempt, true], [pending.attempt, true]]);
  assert.equal(inspect().unsaved.length, 0);
  await assert.rejects(queue.answer(pending.requestId, '{}'), /no longer pending/);
  const page = await queue.pending(10, saved.requestId);
  assert.equal(page.total, 1);
  assert.equal(page.requests[0].id, saved.requestId);
  assert.doesNotMatch(JSON.stringify(page), /transcript|grade|本を|superseded|earlier/);
  assert.doesNotMatch(JSON.stringify(inspect()), /transcript|Private|本を|I bought|test-secret/);

  // A new window has only the saved rows. A reply during the next edit must turn the sent answer into a graded try.
  const reopened = study(t, structuredClone(items));
  reopened.props.view = 'inbox';
  reopened.render();
  await reopened.act('inbox.open', {id});
  await reopened.act('practice.revise');
  const field = () => find(reopened.render(), element => element.props.id === 'practice-attempt');
  assert.equal(field().props.value, saved.attempt);
  field().props.onChange({target: {value: 'Still writing'}});
  reopened.render();
  await reopened.queue.answer(saved.requestId, JSON.stringify({correct: true, explanation: 'Late grade.'}));
  assert.equal(field().props.value, 'Still writing');
  assert.equal(Reflect.get(reopened.inspect().state.practice, 'reviewReady'), true);
  await reopened.act('practice.showTry', {number: 2});
  await reopened.act('practice.peek');
  assert.equal(field().props.value, 'Still writing');
  await reopened.act('practice.submit', {type: 'check'}, true);
  const [next] = reopened.items;
  assert.equal(next.id, id);
  assert.equal(next.attempt, 'Still writing');
  assert.deepEqual(next.earlier.map(entry => entry.feedback.explanation), ['Private grade.', 'Late grade.']);
  assert.deepEqual(next.superseded, saved.superseded);
  assert.deepEqual(reopened.items.slice(1), [other]);
});

test('a learner edit revokes automatic sharing, survives hidden views and cannot be silently replaced', async t => {
  const {act, render, items, props, inspect} = study(t);
  await act('practice.draft', draft);
  find(render(), e => e.props.id === 'practice-attempt').props.onChange({target: {value: 'private draft'}});
  render();
  await assert.rejects(act('practice.submit', {type: 'check'}), /approve/);
  await assert.rejects(act('practice.submit', {type: 'check', confirm: true}), /Unknown argument/);
  await assert.rejects(act('practice.clear'), /approve/);
  await act('practice.swap');
  await assert.rejects(act('practice.draft', draft), /approve/);
  await act('practice.swap');
  assert.equal(find(render(), e => e.props.id === 'practice-attempt').props.value, 'private draft');
  props.open = false;
  render();
  assert.equal(inspect().unsaved.length, 1);
  assert.doesNotMatch(JSON.stringify(inspect()), /private draft|test-secret/);
  await assert.rejects(act('practice.draft', draft));
  assert.equal(items.length, 0);
});

test('practice.try consumes a card once, keeps reviews together and never echoes learner or review text', async t => {
  const { act, render, inspect, items, prompts, props, queue } = study(t);
  const state = () => inspect().state.practice as {
    card: string; requestId: string; inboxId: string; phase: string; tries: number; spoken: boolean; peeking: boolean;
  };
  const redacted = () => assert.doesNotMatch(JSON.stringify(inspect()), /I bought|本を|private note|test-secret/);
  await act('practice.draft', { sentence: draft.sentence });
  const ids = new Set<string>();
  for (let n = 1; n <= 3; n++) {
    if (n > 1) {
      await act('practice.again');
      assert.equal(state().phase, 'again');
      assert.equal(state().peeking, false);
      await act('practice.peek');
      assert.equal(state().peeking, true);
      redacted();
    }
    const { card } = state();
    const inputs = { card, attempt: `本を${n}冊買った。`, spoken: n !== 2 };
    await act('practice.try', inputs);
    assert.equal(props.view, 'practice');
    assert.equal(state().phase, 'waiting');
    assert.notEqual(state().card, card);
    assert.equal(items.length, 1);
    assert.equal(state().inboxId, items[0].id);
    const id = state().requestId;
    ids.add(id);
    assert.equal(ids.size, n);
    assert.equal(id, items[0].requestId ?? items[0].id);
    await assert.rejects(act('practice.try', inputs, true), /must be one of|unavailable|stale|changed/);
    assert.equal(prompts.length, 0);
    redacted();
    await queue.answer(id, JSON.stringify({correct: true, explanation: `private note ${n}`}));
    render();
    assert.equal(state().phase, 'review');
    assert.equal(state().tries, n);
    assert.equal(state().spoken, inputs.spoken);
    redacted();
  }
  assert.deepEqual(items[0].earlier.map(entry => entry.feedback.explanation), ['private note 1', 'private note 2']);
});

test('approval for a local source stays on this card, and never authorizes practice.submit or a reopened review', async t => {
  const { act, render, inspect, prompts, props, queue, items } = study(t);
  const card = () => Reflect.get(inspect().state.practice, 'card');
  await act('practice.draft', {sentence: draft.sentence});
  const stale = card();
  find(render(), e => e.props.id === 'practice-source').props.onChange({target: {value: 'Private sentence.'}});
  render();
  const send = (approve = false) => act('practice.try', {card: card(), attempt: draft.attempt}, approve);
  await assert.rejects(act('practice.try', {card: stale, attempt: draft.attempt}, true));
  assert.equal(prompts.length, 0);
  await assert.rejects(send(), /approve/);
  assert.equal(items.length, 0);
  assert.equal(prompts.length, 1);
  await send(true);
  assert.equal(prompts.length, 2);
  const answer = async () => {
    await queue.answer(items[0].requestId ?? items[0].id, JSON.stringify({correct: true, explanation: 'Private review.'}));
    render();
  };
  await answer();
  await act('practice.again');
  await send();
  assert.equal(prompts.length, 2);
  await answer();
  props.view = 'inbox';
  render();
  assert.equal(Reflect.get(inspect().state.inbox, 'queuedId'), items[0].requestId);
  await act('inbox.open', {id: items[0].id});
  await act('practice.again');
  await assert.rejects(send(), /approve/);
  assert.doesNotMatch(JSON.stringify(inspect()), /Private sentence|Private review|本を/);
  await assert.rejects(act('practice.submit', {type: 'map'}), /approve/);
});

test('a blank retry is saved, a typed retry is protected, and practice.submit still opens Inbox', async t => {
  const {act, render, inspect, prompts, queue, items, props} = study(t);
  await act('practice.draft', {sentence: draft.sentence});
  const card = Reflect.get(inspect().state.practice, 'card');
  await act('practice.try', {card, attempt: draft.attempt});
  await queue.answer(items[0].id, JSON.stringify({correct: true, explanation: 'Saved.'}));
  render();
  await act('practice.again');
  assert.deepEqual(inspect().unsaved, []);
  const type = (value: string) => {
    find(render(), e => e.props.id === 'practice-attempt').props.onChange({target: {value}});
    render();
  };
  type('private draft');
  assert.equal(inspect().unsaved.length, 1);
  await assert.rejects(act('practice.draft', draft), /approve/);
  await assert.rejects(act('practice.submit', {type: 'check'}), /approve/);
  type('');
  assert.deepEqual(inspect().unsaved, []);
  await act('practice.draft', {sentence: 'Next one.'});
  assert.equal(prompts.length, 2);
  props.view = 'inbox';
  render();
  await act('inbox.open', {id: items[0].id}, true);
  await act('practice.again');
  type('another answer');
  await act('practice.submit', {type: 'check'}, true);
  assert.equal(props.view, 'inbox');
  assert.equal(items.length, 2);
});

test('a generated sentence may be shared, but loading the same line from Read revokes that clearance', async t => {
  const {act, render, inspect, prompts, queue, items, props} = study(t);
  await act('practice.provider', {provider: 'assistant'});
  await act('practice.submit', {type: 'generate'});
  const id = items[0].id;
  await queue.answer(id, JSON.stringify({sentence: 'A generated line.'}));
  render();
  await act('inbox.open', {id});
  const send = () => act('practice.try', {card: Reflect.get(inspect().state.practice, 'card'), attempt: draft.attempt});
  await send();
  assert.equal(prompts.length, 0);
  await act('practice.draft', {sentence: 'Read line.', toEnglish: true});
  props.selectedLine = 'Read line.';
  render();
  await act('practice.useRead', {}, true);
  await assert.rejects(send(), /approve/);
  assert.equal(items.length, 2);
});

test('practice.try requires a real decision to replace typed and waiting answers and rejects late replies', async t => {
  const { act, render, inspect, prompts, queue, items } = study(t);
  const card = () => Reflect.get(inspect().state.practice, 'card');
  await act('practice.draft', { sentence: draft.sentence });
  const first = card();
  find(render(), e => e.props.id === 'practice-attempt').props.onChange({target: {value: 'Private typed answer.'}});
  render();
  const input = {card: card(), attempt: draft.attempt, spoken: true};
  await assert.rejects(act('practice.try', {...input, card: first}, true));
  await assert.rejects(act('practice.try', {...input, confirm: true}), /Unknown argument/);
  assert.equal(prompts.length, 0);
  await assert.rejects(act('practice.try', input), /approve/);
  assert.equal(find(render(), e => e.props.id === 'practice-attempt').props.value, 'Private typed answer.');
  assert.equal(items.length, 0);
  await act('practice.try', input, true);
  const old = items[0].id;
  const replacement = {card: card(), attempt: 'Replacement answer.'};
  await assert.rejects(act('practice.try', replacement), /approve/);
  assert.equal(items[0].attempt, draft.attempt);
  await act('practice.try', replacement, true);
  assert.equal(items.length, 1);
  assert.equal(items[0].id, old);
  assert.notEqual(items[0].requestId, old);
  assert.equal(items[0].attempt, replacement.attempt);
  assert.deepEqual(items[0].earlier, []);
  assert.equal(items[0].superseded[0].attempt, draft.attempt);
  await assert.rejects(queue.answer(old, '{}'), /no longer pending/);
  assert.doesNotMatch(JSON.stringify(inspect()), /Private typed|Replacement answer|本を/);
});

test('OpenRouter submissions and Inbox removal cannot be authorized with action arguments', async t => {
  const {act, render, props, items} = study(t);
  await act('practice.draft', {...draft, toEnglish: true});
  await act('practice.provider', {provider: 'openrouter'});
  await assert.rejects(act('practice.submit', {type: 'check'}), /approve/);
  items.push({...draft, id: 'keep', createdAt: 2, lang: 'ja', level: 'Beginner', toEnglish: false, type: 'check'});
  props.view = 'inbox';
  render();
  const request = await act('inbox.requestRemoval', {id: 'keep'});
  assert.equal(Reflect.get(request.state.inbox, 'removalPending'), true);
  await assert.rejects(act('inbox.remove', {id: 'keep', confirm: true}));
  assert.equal(items.length, 1);
});

test('Study resize controls persist visible panels only and enforce the same bounds as the dividers', async t => {
  const host = new HookHost();
  const globals = globalThis as Record<string, any>;
  const previous = globals.window;
  const settings = new Map<string, number>();
  globals.window = {miteiruStore: {
    get: async (_key: string, fallback: number) => fallback,
    set: async (key: string, value: number) => { settings.set(key, value); },
  }};
  t.after(() => {
    host.dispose();
    if (previous === undefined) delete globals.window;
    else globals.window = previous;
  });
  const {appControls, StudyWorkspace} = loadHooks<typeof import('./helpers/studyControlsFixture')>(
    'tests/helpers/studyControlsFixture.ts', host,
  );
  appControls.register(Symbol(), {scope: 'app', state: {view: 'learn'}, actions: {}});
  const {instance} = appControls.inspect();
  const noop = () => {};
  const panels = {width: 1200, compact: false, tools: true, lines: true, document: true, focusDocument: noop, show: noop};
  const render = () => host.render(() => StudyWorkspace({
    panels, language: 'Japanese', view: 'closed', onView: noop, liveStatus: 'unsupported',
    saving: false, inboxCount: 0, lineCount: 2, onHome: noop, onSettings: noop, onVideo: noop,
    tool: 'translate', onTool: noop, canExplore: true, japanese: true, reference: null, children: null,
    sentences: null, details: 'test card',
  }));
  const act = (id: string, percent: number) => appControls.handle({
    ticket: 2, action: {instance, id, inputs: {percent}}, expires: Date.now() + 5000,
  }, () => false, async () => { render(); });
  render();
  await act('layout.toolsWidth', 33);
  await act('layout.sentencesWidth', 25);
  const result = await act('layout.sentencesHeight', 55);
  assert.deepEqual(result.state.layout, {compact: false, toolsWidth: 33, sentencesWidth: 25, sentencesHeight: 55});
  assert.equal(settings.get('learn.layout.leftColumnWidth'), 33);
  assert.equal(settings.get('learn.layout.rightColumnWidth'), 25);
  assert.equal(settings.get('learn.layout.sentencesSectionHeight'), 55);
  await assert.rejects(act('layout.toolsWidth', 99));
  panels.compact = true;
  panels.lines = false;
  render();
  await assert.rejects(act('layout.toolsWidth', 32));
  await assert.rejects(act('layout.sentencesHeight', 60));
});

async function grammarEditor(t: TestContext, saved = false) {
  const host = new HookHost();
  const globals = globalThis as Record<string, any>;
  const previous = globals.window;
  const entry: JpGrammarEntry = {
    id: 'fixture-id', index: 42, level: 'N5', form: 'fixture-form', reading: 'fixture-reading', meaning: 'fixture-meaning',
  };
  let database: GrammarNotesDatabase = saved ? {
    [entry.id]: {usageNote: '', relatedGrammar: [], examples: [], funFact: '', updatedAt: 1,
      lines: [{sentence: 'private sentence', start: 0, end: 7, meaning: 'private translation'}]},
  } : {};
  globals.window = {miteiruStore: {
    get: async () => structuredClone(database),
    set: async (_key: string, value: GrammarNotesDatabase) => { database = structuredClone(value); },
  }};
  t.after(() => {
    host.dispose();
    if (previous === undefined) delete globals.window;
    else globals.window = previous;
  });
  const {appControls, GrammarLines, useGrammarNotes} = loadHooks<typeof import('./helpers/studyControlsFixture')>(
    'tests/helpers/studyControlsFixture.ts', host,
  );
  appControls.register(Symbol(), {scope: 'app', state: {view: 'learn'}, actions: {}});
  const {instance} = appControls.inspect();
  // Render just the row under test, plus its editor when open.
  const mount = (element: React.ReactElement<any>) => (element.type as React.FunctionComponent)(element.props);
  const render = () => host.render(() => {
    const tree = GrammarLines({entry, notes: useGrammarNotes(), onAnalyze: () => {}});
    const row = saved && find(tree, child => !!child.props.line);
    const editor = find(row ? mount(row) as React.ReactNode : tree, child => !!child.props.onDone);
    if (editor) mount(editor);
  });
  render();
  await flushPromises();
  render();
  return {
    lines: () => database[entry.id]?.lines ?? [],
    act: async (id: string, inputs = {}, approve = false) => {
      const snapshot = await appControls.handle({
        ticket: 3, action: {instance, id, inputs}, expires: Date.now() + 5000,
      }, () => approve, async () => { render(); });
      assert.doesNotMatch(JSON.stringify(snapshot), /fixture-|private sentence|private translation|edited meaning|𠮷/);
      return snapshot;
    },
  };
}

test('grammar draft ranges respect Unicode, keep content private and require an explicit save', async t => {
  const {act, lines} = await grammarEditor(t);
  await act('grammarLines.add');
  const draft = await act('grammarLine.sentence', {text: '𠮷野です。'});
  assert.equal(draft.modal, 'grammarLine');
  assert.equal(draft.unsaved.length, 1);
  await assert.rejects(act('grammarLine.range', {start: 1, end: 3}), /complete characters/);
  await assert.rejects(act('grammarLine.range', {start: 3, end: 2}), /nonempty/);
  await act('grammarLine.range', {start: 0, end: 3});
  await act('grammarLine.translation', {text: 'private translation'});
  await assert.rejects(act('grammarLine.sentence', {text: 'new'}), /approve/);
  await assert.rejects(act('grammarLine.cancel'), /approve/);
  await assert.rejects(act('grammarLine.save'), /approve/);
  assert.deepEqual(lines(), []);
  await act('grammarLine.save', {}, true);
  assert.deepEqual(lines(), [{sentence: '𠮷野です。', start: 0, end: 3, meaning: 'private translation'}]);
});

test('editing a saved grammar line cannot change its source or silently replace its translation', async t => {
  const {act, lines} = await grammarEditor(t, true);
  await assert.rejects(act('grammarLines.edit', {index: 1}));
  await act('grammarLines.edit', {index: 0});
  await assert.rejects(act('grammarLine.sentence', {text: 'new'}));
  await assert.rejects(act('grammarLine.translation', {text: 'edited meaning'}), /approve/);
  await act('grammarLine.translation', {text: 'edited meaning'}, true);
  assert.equal(lines()[0].meaning, 'private translation');
  await act('grammarLine.save', {}, true);
  assert.equal(lines()[0].meaning, 'edited meaning');
});

test('saved grammar line removal can be cancelled and requires a separate learner decision', async t => {
  const {act, lines} = await grammarEditor(t, true);
  await act('grammarLines.remove', {index: 0});
  await assert.rejects(act('grammarRemoval.remove', {confirm: true}), /Unknown argument/);
  await assert.rejects(act('grammarRemoval.remove'), /approve/);
  await act('grammarRemoval.cancel');
  assert.equal(lines().length, 1);
  await act('grammarLines.remove', {index: 0});
  await act('grammarRemoval.remove', {}, true);
  assert.equal(lines().length, 0);
});

test('revealing grammar practice in the window keeps the lesson and the learner’s line out of MCP', async t => {
  const host = new HookHost();
  t.after(() => host.dispose());
  const {appControls, GrammarPractice} = loadHooks<typeof import('./helpers/studyControlsFixture')>(
    'tests/helpers/studyControlsFixture.ts', host,
  );
  appControls.register(Symbol(), {scope: 'app', state: {view: 'learn'}, actions: {}});
  const render = () => host.render(() => GrammarPractice({
    items: [{
      entry: {id: 'fixture-id', index: 42, level: 'N5', form: 'fixture-form', reading: 'fixture-reading', meaning: 'fixture-meaning'},
      line: {sentence: 'private sentence', start: 0, end: 7, meaning: 'private translation'},
    }],
    onFinish: () => {},
  }));
  render();
  const result = await appControls.handle({
    ticket: 4, action: {instance: appControls.inspect().instance, id: 'grammarPractice.reveal'}, expires: Date.now() + 5000,
  }, () => false, async () => { render(); });
  assert.deepEqual(result.state.grammarPractice, {index: 0, count: 1, revealed: true, hint: false});
  assert.doesNotMatch(JSON.stringify(result), /fixture-|private sentence|private translation/);
});
