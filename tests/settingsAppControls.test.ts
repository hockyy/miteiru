import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import React from 'react';
import {HookHost, flushPromises, loadHooks} from './helpers/reactHookHost';
import {defaultLearningStyling, type CJKStyling} from '../renderer/utils/CJKStyling';
import {videoConstants} from '../renderer/utils/constants';
import {DEFAULT_OPENROUTER_MODEL} from '../renderer/utils/openRouterConstants';
import {INITIAL_MEANING_CONTENT} from '../renderer/components/Meaning/MeaningBox/constants';

function fixture(t: TestContext) {
  const host = new HookHost();
  let visible = true;
  Object.assign(host.react, {useContext: () => visible, useId: () => 'field'});
  t.after(() => host.dispose());
  const ui = loadHooks<typeof import('./helpers/settingsControlsFixture')>('tests/helpers/settingsControlsFixture.ts', host);
  const controls = ui.appControls;
  controls.register(Symbol(), {scope: 'app', state: {view: 'learn'}, actions: {}});
  const {instance} = controls.inspect();
  let render: () => void;
  const draw = () => host.render(render);
  return {
    ui, controls, draw, host,
    mount: (component: () => void) => { render = component; draw(); },
    show: (open: boolean) => { visible = open; draw(); },
    has: (id: string) => controls.inspect().controls.some(control => control.id === id),
    act: (id: string, inputs = {}, approved = false) => controls.handle({
      ticket: 1, expires: Date.now() + 5000, action: {instance, id, inputs},
    }, () => approved, async () => { draw(); }),
  };
}

test('settings reflect real reading and look controls, respecting visibility, language and input bounds', async t => {
  const {ui, mount, has, act, show, draw} = fixture(t);
  let style = defaultLearningStyling;
  let lang = videoConstants.japaneseLang;
  const setSubtitleStyling = (next: CJKStyling) => { style = next; };
  mount(() => {
    ui.SubtitleContentSettings({subtitleStyling: style, setSubtitleStyling, lang, paidNotice: 'Allow AI processing?'});
    ui.SubtitleLookSettings({subtitleStyling: style, defaultStyling: defaultLearningStyling, setSubtitleStyling,
      withMeaning: true, name: 'Reading'});
  });
  assert.ok(has('reading.showFuriganaOnKana'));
  await act('reading.showFurigana', {value: false});
  assert.ok(!has('reading.showFuriganaOnKana'));
  const after = await act('reading.showRomaji', {value: false});
  assert.equal(Reflect.get(after.state.reading, 'showRomaji'), false);
  await act('look.size', {value: 37});
  await act('look.color', {target: 'text', value: '#ffeedd80'});
  assert.equal(style.text.fontSize, '37px');
  assert.equal(style.text.color, '#ffeedd80');
  await assert.rejects(act('look.weight', {value: 333}));
  await assert.rejects(act('look.size', {value: 101}));
  await assert.rejects(act('look.color', {target: 'text', value: 'url(foo)'}));
  await assert.rejects(act('look.color', {target: '__proto__', value: '#abcdef'}));
  await assert.rejects(act('look.reset'));
  assert.equal(style.text.fontSize, '37px');
  await act('look.reset', {}, true);
  assert.equal(style, defaultLearningStyling);
  lang = videoConstants.chineseLang;
  draw();
  assert.ok(!has('reading.showRomaji') && !has('reading.hskAbove'));
  await assert.rejects(act('reading.forceSimplified', {value: true}));
  await act('reading.forceSimplified', {value: true}, true);
  assert.equal(style.forceSimplified, true);
  await act('reading.hsk', {value: true});
  await act('reading.hskAbove', {value: 7});
  assert.equal(style.mandarinHskAbove, 9);
  show(false);
  assert.ok(!has('reading.hsk') && !has('look.size'));
  await assert.rejects(act('reading.showFurigana', {value: true}));
});

test('an unsaved note permits only editor controls, requires decisions and never exposes private contents', async t => {
  const {ui, mount, controls, act, has} = fixture(t);
  let saved = '';
  let generating = 0;
  let editing = false;
  const onEditingChange = (active: boolean) => { editing = active; };
  const note = {definition: 'private text', usageNote: '', funFact: '', examples: [], relatedTerms: ['private term']};
  controls.register(Symbol(), {scope: 'lookup', modal: 'lookup', state: {}, actions: {close: {label: 'Close', run: () => {}}}});
  mount(() => ui.UserNotesSection({
    term: '猫', lang: 'ja', popup: true, userNote: note, isGenerating: false, tokenizeMiteiru: async () => [],
    onSave: async value => { saved = value.definition; }, onDelete: async () => {}, onAIGenerate: async () => { generating++; },
    onNavigateToTerm: () => {}, onEditingChange,
  }));
  assert.ok(!JSON.stringify(controls.inspect()).includes('private'));
  await assert.rejects(act('note.generate'));
  assert.equal(generating, 0);
  await act('note.edit');
  assert.ok(editing);
  assert.ok(controls.inspect().unsaved.length > 0);
  controls.register(Symbol(), {scope: 'late', modal: 'lookup', state: {}, actions: {}});
  assert.ok(!has('lookup.close'));
  await assert.rejects(act('note.cancel'));
  await assert.rejects(act('note.field', {field: 'definition', value: 'another private text'}));
  await act('note.field', {field: 'definition', value: 'approved private draft'}, true);
  assert.ok(!JSON.stringify(controls.inspect()).includes('private'));
  await assert.rejects(act('note.save', {confirmed: true}));
  await assert.rejects(act('note.save'));
  assert.equal(saved, '');
  assert.ok(editing);
  await act('note.save', {}, true);
  assert.equal(saved, 'approved private draft');
  assert.ok(!editing);
  assert.ok(has('lookup.close'));
  assert.deepEqual(controls.inspect().unsaved, []);
});

test('Practice lookups keep their entire visit private, including the notes panel', async t => {
  const history = new HookHost();
  t.after(() => history.dispose());
  const {default: useMeaning} = loadHooks<typeof import('../renderer/hooks/useMeaning')>('renderer/hooks/useMeaning.tsx', history);
  const read = () => history.render(() => useMeaning());
  read().openPrivateMeaning('窓');
  assert.equal(read().privateLookup, true);
  read().setMeaning('窓口');
  assert.equal(read().privateLookup, true);
  read().undo();
  assert.equal(read().meaning, '窓');
  assert.equal(read().privateLookup, true);
  read().undo();
  assert.equal(read().privateLookup, false);
  read().openPrivateMeaning('窓');
  read().setMeaning('');
  read().setMeaning('本');
  assert.equal(read().privateLookup, false);

  const {ui, mount, controls, act} = fixture(t);
  mount(() => ui.UserNotesSection({
    term: '窓', lang: 'ja', popup: true, privateLookup: true, isLoading: true,
    userNote: null, isGenerating: false, tokenizeMiteiru: async () => [],
    onSave: async () => {}, onDelete: async () => {}, onAIGenerate: async () => {}, onNavigateToTerm: () => {},
  }));
  assert.ok(!JSON.stringify(controls.inspect()).includes('窓'));
  await act('note.toggle');
  assert.ok(!JSON.stringify(controls.inspect()).includes('窓'));
});

test('forecast consent covers restarting one paid tool while disabling the other', async t => {
  const {ui, mount, act} = fixture(t);
  let tipsEnabled = true;
  let dictionaryEnabled = true;
  mount(() => ui.AiStudySettings({
    dictionaryCount: 0, onOpenDictionary: () => {},
    forecast: {
      tipsEnabled, dictionaryEnabled, lookahead: 60, busy: false, error: '', hasApiKey: true,
      retry: () => {}, setLookahead: async () => {},
      setTipsEnabled: async value => { tipsEnabled = value; },
      setDictionaryEnabled: async value => { dictionaryEnabled = value; },
    },
  }));
  await assert.rejects(act('forecast.tips', {value: false}));
  await assert.rejects(act('forecast.dictionary', {value: false}));
  assert.ok(tipsEnabled && dictionaryEnabled);
  await act('forecast.dictionary', {value: false}, true);
  assert.ok(tipsEnabled && !dictionaryEnabled);
  await act('forecast.tips', {value: false});
  await assert.rejects(act('forecast.dictionary', {value: true}));
  assert.ok(!tipsEnabled && !dictionaryEnabled);
});

test('inflections from a private entry cannot surface when the same word switches to a public entry', async t => {
  const globals = globalThis as Record<string, any>;
  const old = globals.window;
  globals.window = {backend: {invoke: async (_command: string, request: {dictionaryForm: string}) => request}};
  const host = new HookHost();
  t.after(() => {
    host.dispose();
    if (old === undefined) delete globals.window;
    else globals.window = old;
  });
  const {useMeaningInflection} = loadHooks<typeof import('../renderer/components/Meaning/MeaningBox/hooks/useMeaningInflection')>(
    'renderer/components/Meaning/MeaningBox/hooks/useMeaningInflection.ts', host,
  );
  const custom = {
    ...INITIAL_MEANING_CONTENT, single: [{key: 0, text: 'private spelling'}],
    userDictionary: {language: 'ja', surface: 'たべた', source: 'manual' as const},
  };
  const entry = {...INITIAL_MEANING_CONTENT, single: [{key: 0, text: '食べる'}]};
  const read = (content: typeof INITIAL_MEANING_CONTENT) => host.render(() => useMeaningInflection('たべた', 'ja', content));
  read(custom);
  await flushPromises();
  assert.equal(read(custom).table?.dictionaryForm, 'private spelling');
  assert.equal(read(entry).table, null);
  await flushPromises();
  assert.equal(read(entry).table?.dictionaryForm, '食べる');
});

test('AI settings never return credentials and require approval before changing a model', async t => {
  const globals = globalThis as Record<string, any>;
  const old = globals.window;
  const writes: unknown[] = [];
  globals.window = {miteiruStore: {
    get: async (key: string, fallback: unknown) => key === 'openrouter.apiKey' ? 'private-key' : fallback,
    set: async (key: string, value: unknown) => writes.push([key, value]),
  }};
  t.after(() => {
    if (old === undefined) delete globals.window;
    else globals.window = old;
  });
  const {ui, mount, draw, controls, act} = fixture(t);
  mount(() => ui.OpenRouterSettings());
  await flushPromises();
  draw();
  assert.ok(!JSON.stringify(controls.inspect()).includes('private-key'));
  await assert.rejects(act('aiSettings.model', {value: 'example/model'}));
  await assert.rejects(act('aiSettings.model', {value: 'https://example.com/'}, true));
  assert.deepEqual(writes, []);
  await act('aiSettings.model', {value: 'example/model'}, true);
  assert.deepEqual(writes, [['openrouter.model', 'example/model']]);
  assert.equal(Reflect.get(controls.inspect().state.aiSettings, 'requestedModelApplied'), true);
});

function descendants(node: React.ReactNode): React.ReactElement<any>[] {
  if (!React.isValidElement<any>(node)) return [];
  const {children} = node.props as {children?: React.ReactNode};
  return [node, ...React.Children.toArray(children).flatMap(descendants)];
}

test('the default model is saved only when the learner asks, and showing it is not an unsaved change', async t => {
  const globals = globalThis as Record<string, any>;
  const old = globals.window;
  const stored = new Map<string, unknown>();
  let readable = true;
  let writable = true;
  globals.window = {miteiruStore: {
    get: async (key: string, fallback: unknown) => {
      if (!readable) throw new Error('unreadable');
      return stored.has(key) ? stored.get(key) : fallback;
    },
    set: async (key: string, value: unknown) => {
      if (!writable) throw new Error('full');
      stored.set(key, value);
    },
  }};
  t.after(() => {
    if (old === undefined) delete globals.window;
    else globals.window = old;
  });
  const open = () => {
    const {ui, mount, draw, controls, act} = fixture(t);
    let view: React.ReactNode;
    mount(() => { view = ui.OpenRouterSettings(); });
    const settle = async () => {
      await flushPromises();
      draw();
    };
    const input = () => descendants(view).find(node => node.type === 'input' && node.props.type === 'text')!.props;
    return {
      controls, act, settle, input,
      save: () => descendants(view).find(node => node.props.children === 'Save')!.props,
      type: (value: string) => {
        input().onChange({target: {value}});
        draw();
      },
    };
  };

  const page = open();
  assert.equal(page.save().disabled, true, 'a saved model may still be on its way');
  await page.settle();
  assert.equal(page.input().value, DEFAULT_OPENROUTER_MODEL);
  assert.equal(page.save().disabled, false);
  assert.equal(stored.size, 0, 'showing the default does not choose it');
  assert.deepEqual([page.controls.inspect().unsaved, page.controls.inspect().modal], [[], null]);
  page.type('  ');
  assert.equal(page.save().disabled, true);
  page.input().onKeyDown({key: 'Enter'});
  page.type(DEFAULT_OPENROUTER_MODEL);
  await page.settle();
  assert.equal(stored.size, 0);
  page.save().onPress();
  await page.settle();
  assert.deepEqual([...stored], [['openrouter.model', DEFAULT_OPENROUTER_MODEL]]);
  assert.equal(page.save().disabled, true, 'there is nothing left to save');
  page.type('example/model');
  assert.equal(page.save().disabled, false);
  assert.equal(page.controls.inspect().unsaved.length, 1);

  stored.set('openrouter.model', 'example/saved');
  const again = open();
  await again.settle();
  assert.deepEqual([again.input().value, again.save().disabled], ['example/saved', true]);

  stored.clear();
  const keyboard = open();
  await keyboard.settle();
  keyboard.input().onKeyDown({key: 'Enter'});
  await keyboard.settle();
  assert.equal(stored.get('openrouter.model'), DEFAULT_OPENROUTER_MODEL);

  // Nobody knows what is saved, so the default must not replace it.
  readable = false;
  const unread = open();
  await unread.settle();
  assert.equal(unread.save().disabled, true);
  stored.clear();
  unread.input().onKeyDown({key: 'Enter'});
  await unread.settle();
  assert.equal(stored.size, 0);

  // An assistant needs approval for the default as well, and learns whether it was really saved.
  readable = true;
  writable = false;
  t.mock.method(console, 'error', () => {});
  const assisted = open();
  await assisted.settle();
  await assert.rejects(assisted.act('aiSettings.model', {value: DEFAULT_OPENROUTER_MODEL}));
  await assisted.act('aiSettings.model', {value: DEFAULT_OPENROUTER_MODEL}, true);
  const applied = () => Reflect.get(assisted.controls.inspect().state.aiSettings, 'requestedModelApplied');
  assert.equal(applied(), false);
  writable = true;
  await assisted.act('aiSettings.model', {value: DEFAULT_OPENROUTER_MODEL}, true);
  assert.equal(applied(), true);
  assert.equal(stored.get('openrouter.model'), DEFAULT_OPENROUTER_MODEL);
});

test('a flashcard withholds its answer and leaves grading accessible, while a word lookup is modal', async t => {
  const globals = globalThis as Record<string, any>;
  const old = globals.window;
  globals.window = {
    addEventListener() {}, removeEventListener() {},
    miteiruStore: {get: async (_: string, fallback: unknown) => fallback},
    backend: {
      on: () => () => {},
      invoke: async (command: string, word: string) => {
        if (command !== 'queryJapanese') return null;
        if (word === '鳥') return [{
          userDictionary: {source: 'manual'}, kanji: [{text: 'private spelling'}],
          sense: [{gloss: [{text: 'private gloss'}]}],
        }, {id: 'user:ja\0鳥', kanji: [{text: 'private legacy'}], sense: []}];
        return [{kanji: [{text: word}], sense: [{gloss: [{text: 'meaning of ' + word}]}]}];
      },
    },
  };
  t.after(() => {
    if (old === undefined) delete globals.window;
    else globals.window = old;
  });
  const {host, ui, controls, mount, draw, has, act} = fixture(t);
  const notes = {userNotes: {}, getUserNote: () => null};
  Object.assign(host.react, {useContext: () => notes});
  controls.register(Symbol(), {scope: 'flash', state: {}, actions: {grade: {label: 'Grade', run: () => {}}}});
  let word = '犬';
  let level = 1;
  let isFlash = true;
  let answer = false;
  let privateLookup = false;
  const tokenize = async () => [];
  mount(() => ui.MeaningBox({
    lang: 'ja', meaning: word, setMeaning: next => { word = next; }, showCloseButton: !isFlash,
    getLearningState: () => level, setLearningLevel: (_, next) => { level = next; }, tokenizeMiteiru: tokenize,
    customComponent: isFlash ? 'Review' : null, showMeaning: answer, privateLookup,
  }));
  await flushPromises();
  draw();
  assert.ok(has('flash.grade') && !has('lookup.close'));
  assert.ok(!JSON.stringify(controls.inspect()).includes('meaning of'));
  answer = true;
  draw();
  assert.deepEqual(Reflect.get(controls.inspect().state.lookup, 'definitions'), ['meaning of 犬']);
  isFlash = false;
  word = '猫';
  draw();
  assert.ok(!controls.inspect().state.lookup);
  await flushPromises();
  draw();
  assert.equal(controls.inspect().modal, 'lookup');
  assert.deepEqual(Reflect.get(controls.inspect().state.lookup, 'definitions'), ['meaning of 猫']);
  assert.ok(!has('flash.grade'));
  await act('lookup.level', {level: 2});
  assert.equal(level, 2);
  await assert.rejects(act('lookup.level', {level: 0}));
  assert.equal(level, 2);
  privateLookup = true;
  draw();
  const hidden = controls.inspect();
  assert.ok(!JSON.stringify(hidden).includes(word));
  assert.ok(!Reflect.has(hidden.state.lookup, 'definitions'));
  const change = hidden.controls.find(control => control.id === 'lookup.level');
  assert.ok(change?.requiresDecision && !change.mayRequireDecision);
  await assert.rejects(act('lookup.level', {level: 1}), /did not approve/);
  assert.equal(level, 2);
  await act('lookup.level', {level: 1}, true);
  assert.equal(level, 1);
  privateLookup = false;
  word = '鳥';
  draw();
  await flushPromises();
  draw();
  const snapshot = controls.inspect();
  assert.equal(Reflect.get(snapshot.state.lookup, 'word'), word);
  assert.ok(!Reflect.has(snapshot.state.lookup, 'definitions'));
  assert.ok(!Reflect.has(snapshot.state.lookup, 'headwords'));
  assert.ok(!JSON.stringify(snapshot).includes('private'));
  await act('lookup.next');
  assert.ok(!JSON.stringify(controls.inspect()).includes('private'));
  await act('lookup.close');
  assert.equal(word, '');
  assert.equal(controls.inspect().modal, null);
});
