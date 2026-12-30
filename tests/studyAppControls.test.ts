import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import React from 'react';
import {flushPromises, HookHost, loadHooks} from './helpers/reactHookHost';
import {parsePracticeFeedback} from '../renderer/utils/translationPractice';
import type {PracticeItem} from '../main/mcp/practiceInbox';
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

function study(t: TestContext) {
  const host = new HookHost();
  t.after(() => host.dispose());
  const {appControls, TranslationPractice, PracticeInbox} = loadHooks<typeof import('./helpers/studyControlsFixture')>(
    'tests/helpers/studyControlsFixture.ts', host,
  );
  appControls.register(Symbol(), {scope: 'app', state: {view: 'learn'}, actions: {}});
  const {instance} = appControls.inspect();
  const items: PracticeItem[] = [];
  const noop = () => {};
  const props: React.ComponentProps<typeof TranslationPractice> = {
    open: true, view: 'practice', lang: 'ja', selectedLine: '', openRouterApiKey: 'test-secret', openRouterModel: 'test-model',
    onLookup: noop, onView: view => { props.view = view; }, onOpenSettings: noop, onMoveToAnalyzer: noop,
    inbox: { items, otherCount: 0, error: '', loading: false, saving: false,
      enqueue: async input => { items.push({...input, id: 'request', createdAt: 1}); return true; },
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
    render, props, items, inspect: () => appControls.inspect(),
    act: (id: string, inputs = {}) => appControls.handle({
      ticket: 1, action: {instance, id, inputs}, expires: Date.now() + 5000,
    }, () => false, async () => { render(); }),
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

test('a native Practice draft uses the assistant even with a saved key and opens only a ready reply', async t => {
  const {act, render, items, inspect} = study(t);
  const snapshot = await act('practice.draft', draft);
  assert.equal(Reflect.get(snapshot.state.practice, 'provider'), 'assistant');
  const editor = render();
  assert.equal(find(editor, e => e.props.id === 'practice-source').props.value, draft.sentence);
  assert.equal(find(editor, e => e.props.id === 'practice-attempt').props.value, draft.attempt);
  assert.doesNotMatch(JSON.stringify(snapshot), /test-secret|I bought|本を/);
  const queued = await act('practice.submit', {type: 'check'});
  assert.deepEqual(Reflect.get(queued.state.inbox, 'items'), [{id: 'request', type: 'check', toEnglish: false, ready: false}]);
  assert.equal(queued.unsaved.length, 0);
  await assert.rejects(act('practice.submit', {type: 'check'}));
  await assert.rejects(act('inbox.open', {id: 'request'}));
  assert.equal(items.length, 1);
  items[0].feedback = parsePracticeFeedback(JSON.stringify({
    correct: false, translation: '本を買った。', explanation: 'Use the past tense.',
    changes: [{original: '買う', replacement: '買った', explanation: 'Past tense.'}],
  }), draft.sentence, draft.attempt);
  render();
  assert.equal(Reflect.get(inspect().state.inbox, 'items')[0].ready, true);
  const review = await act('inbox.open', {id: 'request'});
  assert.equal(Reflect.get(review.state.practice, 'inboxId'), 'request');
  assert.deepEqual(Reflect.get(review.state.practice, 'feedback'), {correct: false, changes: 1, words: 0, hasExplanation: true});
  assert.doesNotMatch(JSON.stringify(review), /past tense|I bought|本を/);
  assert.equal(review.unsaved.length, 0);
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
