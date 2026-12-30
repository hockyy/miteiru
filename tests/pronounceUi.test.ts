import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {HookHost, deferred, loadHooks} from './helpers/reactHookHost';

type Element = React.ReactElement<any>;
type Voice = {id: string; name: string};
const haruka = {id: 'v1', name: 'Microsoft Haruka'};
const ichiro = {id: 'v2', name: 'Microsoft Ichiro'};
const warning = /Live captions may pick up the sound/;
// Everything spoken here is synthetic, and the speaker is never real.
const entry = (id: string, kanji: string, kana?: string) => ({
  id, kanji: [{text: kanji}], kana: kana ? [{text: kana, appliesToKanji: ['*']}] : [], sense: [{gloss: [{text: `meaning ${id}`}], partOfSpeech: []}],
});
const dictionary: Record<string, object[]> = {
  '空く': [{...entry('open', '開く', 'あく'), kanji: [{text: '開く'}, {text: '空く'}]}, entry('empty', '空く', 'すく')],
  '犬': [entry('dog', '犬', 'いぬ')], '猫': [entry('cat', '猫')], '鳥': [entry('bird', '鳥')],
  '辛い': [entry('hot', '辛い', 'からい'), entry('painful', '辛い', 'つらい')], '花': [entry('flower', '花', 'はな'), entry('blossom', '花', 'はな')],
};

// These parts keep no state, so they can be drawn in place. Others stay elements, with their contents still searched.
const parts = new Set(['MeaningBoxHeader', 'SpeakButton', 'ReadAloud', 'VoiceHelp', 'SpeechFailure']);
function walk(node: React.ReactNode, visit: (element: Element) => void) {
  if (Array.isArray(node)) return node.forEach(child => walk(child, visit));
  if (!React.isValidElement<any>(node)) return;
  const {type, props} = node as Element;
  visit(node as Element);
  if (typeof type === 'function' && parts.has(type.name)) return walk((type as (props: unknown) => React.ReactNode)(props), visit);
  walk(props.header, visit);
  walk(props.speechNote && typeof type !== 'function' ? props.speechNote : null, visit);
  walk(props.children, visit);
}
const textOf = (node: React.ReactNode) => renderToStaticMarkup(React.createElement('i', null, node)).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

function setup(t: TestContext, {platform = 'win32', voices = [haruka] as Voice[], captions = {running: false, state: 'stopped'} as object | Promise<object>} = {}) {
  const globals = globalThis as Record<string, any>;
  const names = ['window', 'Audio', 'SpeechSynthesisUtterance'];
  const outside = names.map(name => globals[name]);
  const host = new HookHost();
  const native = {
    voices, lookups: 0, captions,
    requests: [] as {lang: string; text: string; voice?: string; slow: boolean}[],
    wav: async () => new ArrayBuffer(64),
  };
  const speakers: {paused: boolean}[] = [], browser: string[] = [], questions: string[] = [], prompts: string[] = [], answers: boolean[] = [];
  const listeners = new Set<(state: object) => void>();
  globals.Audio = class {
    paused = true;
    constructor() { speakers.push(this); }
    async play() { this.paused = false; }
    pause() { this.paused = true; }
    removeAttribute() {}
    load() {}
  };
  globals.SpeechSynthesisUtterance = class { constructor(public text: string) {} };
  globals.window = {
    addEventListener() {}, removeEventListener() {},
    confirm: (question: string) => { questions.push(question); return answers.shift() ?? false; },
    miteiru: {platform, liveCaptions: {
      getState: async () => native.captions, onError: () => () => {},
      onState: (run: (state: object) => void) => { listeners.add(run); return () => listeners.delete(run); },
    }},
    miteiruStore: {get: async (_: string, fallback: unknown) => fallback, set: async () => {}},
    backend: {on: () => () => {}, invoke: async (command: string, word: string) => command === 'queryJapanese' ? structuredClone(dictionary[word] ?? [])
      : command === 'queryChinese' ? [{id: 'zh', content: `另寫，${word}`, simplified: '', meaning: ['school'], pinyin: [], jyutping: []}]
      : command === 'queryVietnamese' ? [{id: 'vi', content: word, meaning: ['dog']}] : null},
    get speechSynthesis() {
      browser.push('used');
      return {getVoices: () => [], cancel() {}, speak: ({text}: {text: string}) => browser.push(text)};
    },
  };
  const ui = loadHooks<typeof import('./helpers/pronounceFixture')>('tests/helpers/pronounceFixture.ts', host, {
    invoke: async (command: string, args: any) => {
      if (command === 'speech_voices') { native.lookups++; return native.voices; }
      if (command !== 'speech_synthesize') throw new Error(`Unexpected command ${command}`);
      native.requests.push(args);
      return native.wav();
    },
  });
  const notes = {userNotes: {}, getUserNote: () => null};
  Object.assign(host.react, {useContext: () => notes, useId: () => 'field'});
  const {appControls} = ui;
  appControls.register(Symbol(), {scope: 'app', state: {view: 'learn'}, actions: {}});
  const {instance} = appControls.inspect();
  t.after(() => {
    host.dispose();
    names.forEach((name, index) => { if (outside[index] === undefined) delete globals[name]; else globals[name] = outside[index]; });
  });

  const popup = {
    lang: 'ja', meaning: '犬', privateLookup: false, showMeaning: true, showCloseButton: true, customComponent: null as React.ReactNode,
    setMeaning: (next: string) => { popup.meaning = next; }, tokenizeMiteiru: async (text: string): Promise<any> => [{origin: text, separation: [{main: text}]}],
  };
  const reader = {
    lang: 'ja', visible: true, languageName: 'Japanese', sentenceInput: '', directInput: '本を買った。', onInput() {}, subtitle: null as React.ReactNode,
    onTranslate() {}, autoTranslate: false, onToggleAutoTranslate() {}, hasApiKey: false, isAnalyzing: false, isBuildingAnkiCard: false,
    onAnalyze() {}, onBuildAnkiCard() {}, onOpenSettings() {},
  };
  let view: () => React.ReactNode = () => ui.MeaningBox(popup);
  const draw = () => host.render(view);
  const update = async () => { for (let pass = 0; pass < 6; pass++) { for (let turn = 0; turn < 6; turn++) await new Promise(resolve => setImmediate(resolve)); draw(); } };
  const elements = () => { const found: Element[] = []; walk(draw(), element => found.push(element)); return found; };
  const button = (name: string) => elements().find(({type, props}) => type === 'button' && (props['aria-label'] ?? textOf(props.children)).includes(name));
  const press = async (name: string) => {
    const target = button(name);
    assert.ok(target && !target.props.disabled, `No usable button: ${name}`);
    target.props.onClick();
    await update();
  };
  return {
    native, browser, questions, prompts, answers, popup, reader, appControls, update, button, press,
    read: () => { view = () => ui.StudyReader(reader); },
    text: () => elements().filter(({type}) => typeof type === 'string').map(({props}) => textOf(props.children)).join(' '),
    playing: () => speakers.filter(speaker => !speaker.paused).length,
    spoken: () => native.requests.map(({text}) => text),
    caption: async (state: object) => { native.captions = state; listeners.forEach(run => run(state)); await update(); },
    has: (id: string) => { draw(); return appControls.inspect().controls.some(control => control.id === id); },
    control: (id: string) => { draw(); return appControls.inspect().controls.find(control => control.id === id)!; },
    state: (scope: string) => { draw(); return appControls.inspect().state[scope] as Record<string, any> | undefined; },
    act: (id: string, inputs = {}, approve = false) => {
      draw();
      return appControls.handle({ticket: 1, action: {instance, id, inputs}, expires: Date.now() + 5000}, prompt => { prompts.push(prompt); return approve; }, update);
    },
  };
}

test('a word popup on Windows reads offline, for private lookups too, and never touches browser speech', async t => {
  const app = setup(t);
  await app.update();
  assert.equal(app.playing(), 0, 'nothing plays on opening');
  await app.press('Pronounce this word');
  assert.deepEqual(app.native.requests, [{lang: 'ja', text: '犬', voice: 'v1', slow: false}]);
  assert.equal(app.playing(), 1);
  assert.deepEqual(app.state('lookup')!.speech, {available: true, speaking: 'normal', failed: false, error: null});
  assert.equal(app.state('lookup')!.speaking, true);
  await app.press('Stop speaking');
  assert.equal(app.playing(), 0);

  app.popup.privateLookup = true;
  app.popup.meaning = '猫';
  await app.update();
  assert.ok(!JSON.stringify(app.appControls.inspect()).includes('猫'));
  await app.press('Pronounce this word');
  assert.deepEqual(app.spoken(), ['犬', '猫']);
  assert.deepEqual([app.browser, app.questions], [[], []]);
  assert.equal(app.native.lookups, 1, 'reopening a popup looks for voices once');
});

test('without an installed voice the popup explains how to add one, and has no other way to speak', async t => {
  const app = setup(t, {voices: []});
  await app.update();
  assert.doesNotMatch(app.text(), /Add voices/, 'not before the learner asks');
  assert.ok(!app.has('lookup.speak') && app.has('lookup.checkVoices'));
  await app.press('Pronounce this word');
  assert.match(app.text(), /choose Add voices and pick Japanese/);
  await app.press('Check again');
  assert.match(app.text(), /Not found yet/);
  app.popup.meaning = '猫';
  await app.update();
  assert.doesNotMatch(app.text(), /Add voices/, 'help for one word does not follow to the next');
  await app.press('Pronounce this word');
  app.native.voices = [haruka];
  await app.press('Check again');
  assert.doesNotMatch(app.text(), /Add voices/);
  assert.deepEqual([app.spoken(), app.browser], [[], []], 'finding a voice plays nothing');
  await app.press('Pronounce this word');
  assert.deepEqual(app.spoken(), ['猫']);
});

test('a secondary spelling keeps its own reading while sections load in the same popup', async t => {
  const app = setup(t);
  app.popup.meaning = '空く';
  await app.update();
  await app.press('Pronounce this word');
  assert.deepEqual(app.spoken(), ['あく']);
  app.appControls.register(Symbol(), {scope: 'inflections', modal: 'lookup', state: {}, actions: {}});
  await app.update();
  assert.equal(app.playing(), 1);
  await app.act('lookup.next');
  await app.press('Pronounce this word');
  assert.deepEqual(app.spoken(), ['あく', 'すく']);
});

test('a homograph is read as the entry on screen, the same on both sides of a flashcard', async t => {
  const app = setup(t);
  Object.assign(app.popup, {meaning: '辛い', customComponent: 'Review', showCloseButton: false, showMeaning: false});
  await app.update();
  assert.ok(!app.button('Pronounce this word'));
  await app.press('Hear it · gives away the reading');
  assert.deepEqual(app.spoken(), ['からい']);
  await app.press('Stop');
  app.popup.showMeaning = true;
  await app.update();
  assert.deepEqual([app.playing(), app.spoken().length], [0, 1], 'revealing the answer plays nothing');
  await app.press('Pronounce this word');
  assert.deepEqual(app.spoken(), ['からい', 'からい']);
  await app.act('lookup.next');
  assert.equal(app.playing(), 0, 'another entry stops the last one');
  await app.press('Pronounce this word');
  assert.equal(app.spoken().at(-1), 'つらい');
  app.popup.meaning = '花';
  await app.update();
  await app.press('Pronounce this word');
  assert.deepEqual([app.spoken().at(-1), app.playing()], ['花', 1], 'one reading keeps the spelling, which sounds more natural');
  await app.act('lookup.next');
  assert.equal(app.playing(), 0, 'even when both sound the same');
});

test('a flashcard’s hint warns in the assistant’s prompt, and Vietnamese has nothing to give away', async t => {
  const app = setup(t);
  Object.assign(app.popup, {customComponent: 'Review', showCloseButton: false, showMeaning: false});
  await app.update();
  await assert.rejects(app.act('lookup.speak'), /did not approve/);
  assert.match(app.prompts.at(-1)!, /Read this word aloud through your speakers\? This gives away its reading\./);
  assert.deepEqual(app.spoken(), []);
  app.popup.showMeaning = true;
  await app.update();
  await assert.rejects(app.act('lookup.speak'), /did not approve/);
  assert.doesNotMatch(app.prompts.at(-1)!, /gives away/);
  Object.assign(app.popup, {lang: 'vi', meaning: 'chó', showMeaning: false});
  await app.update();
  assert.ok(app.button('Pronounce this word') && !app.button('gives away'));
});

test('an assistant asks every time to pronounce a word, can’t choose the text, and can always stop', async t => {
  const app = setup(t);
  await app.update();
  assert.ok(app.control('lookup.speak').requiresDecision);
  await assert.rejects(app.act('lookup.speak', {text: 'other'}, true), /Unknown argument/);
  await assert.rejects(app.act('lookup.speak', {slow: true}, true), /Unknown argument/);
  await app.act('lookup.speak', {}, true);
  assert.deepEqual([app.spoken(), app.playing()], [['犬'], 1]);
  assert.ok(!app.has('lookup.speak'));
  await app.act('lookup.stop');
  assert.equal(app.playing(), 0);
  await assert.rejects(app.act('lookup.speak'), /did not approve/);
});

test('while captions run every way to listen warns first, and captions that start stop the sound', async t => {
  const app = setup(t, {captions: {running: true, state: 'running'}});
  await app.update();
  await app.press('Pronounce this word');
  assert.match(app.questions.at(-1)!, warning);
  assert.match(app.questions.at(-1)!, /viewers could see this word/);
  assert.deepEqual(app.spoken(), []);
  await assert.rejects(app.act('lookup.speak'), /did not approve/);
  assert.match(app.prompts.at(-1)!, warning);
  app.answers.push(true);
  await app.press('Pronounce this word');
  assert.equal(app.playing(), 1);

  await app.caption({running: false, state: 'stopped'});
  await app.press('Stop speaking');
  await app.press('Pronounce this word');
  assert.deepEqual([app.questions.length, app.playing()], [2, 1], 'nothing to ask once captions stop');
  await app.caption({running: false, state: 'starting'});
  assert.equal(app.playing(), 0);
});

test('nothing can be heard until it is known whether captions are listening, and a failure to find out counts as listening', async t => {
  const reply = deferred<object>();
  const app = setup(t, {captions: reply.promise});
  await app.update();
  assert.equal(app.button('Pronounce this word')!.props.disabled, true);
  assert.ok(!app.has('lookup.speak'));
  reply.reject(new Error('The bridge is gone.'));
  await app.update();
  await app.press('Pronounce this word');
  assert.match(app.questions.at(-1)!, warning);
  assert.deepEqual(app.spoken(), []);
});

test('right after a new word opens, the previous one is never what is read', async t => {
  const app = setup(t);
  const ruby = deferred<object[]>();
  app.popup.meaning = '猫';
  await app.update();
  app.popup.tokenizeMiteiru = () => ruby.promise;
  app.popup.meaning = '鳥';
  await app.update();
  await app.press('Pronounce this word');
  assert.deepEqual(app.spoken(), ['鳥']);
});

test('closing the popup, another word or another window stops the sound, even while Windows prepares it', async t => {
  const app = setup(t);
  await app.update();
  const leave: Record<string, () => void> = {
    close: () => { app.popup.meaning = ''; }, 'another word': () => { app.popup.meaning = '猫'; },
    'another window': () => app.appControls.register(Symbol(), {scope: 'anki', modal: true, state: {}, actions: {}}),
  };
  for (const [name, go] of Object.entries(leave)) {
    app.popup.meaning = '犬';
    await app.update();
    const wav = deferred<ArrayBuffer>();
    app.native.wav = () => wav.promise;
    await app.press('Pronounce this word');
    go();
    await app.update();
    wav.resolve(new ArrayBuffer(64));
    await app.update();
    assert.equal(app.playing(), 0, name);
  }
});

test('other systems keep their own speech and its prompt', async t => {
  const app = setup(t, {platform: 'darwin'});
  await app.update();
  await app.press('Pronounce this word');
  assert.equal(app.browser.at(-1), '犬');
  assert.deepEqual([app.native.requests, app.native.lookups, app.state('lookup')!.speech], [[], 0, undefined]);
  await assert.rejects(app.act('lookup.speak'), /did not approve/);
  assert.match(app.prompts.at(-1)!, /may process it online\.$/);
  app.popup.showMeaning = false;
  await app.update();
  assert.ok(app.button('Hear it · gives away the reading'));
  await assert.rejects(app.act('lookup.speak'), /did not approve/);
  assert.match(app.prompts.at(-1)!, /may process it online\. This gives away its reading\./);
});

test('a Chinese entry with several written forms is read once, as the form that was looked up', async t => {
  const app = setup(t);
  Object.assign(app.popup, {lang: 'yue', meaning: '學校'});
  await app.update();
  await app.press('Pronounce this word');
  assert.deepEqual(app.native.requests.map(({lang, text}) => [lang, text]), [['yue', '學校']]);
});

test('Read has nothing to listen with outside Windows', async t => {
  const app = setup(t, {platform: 'darwin'});
  app.read();
  await app.update();
  assert.ok(!app.button('Listen') && !app.state('read'));
  assert.deepEqual([app.browser, app.native.lookups], [[], 0]);
});

test('Read listens to the selected line only, at two speeds, and keeps it out of every snapshot', async t => {
  const app = setup(t);
  app.read();
  await app.update();
  assert.equal(app.playing(), 0);
  await app.press('Slow');
  assert.deepEqual(app.native.requests, [{lang: 'ja', text: '本を買った。', voice: 'v1', slow: true}]);
  assert.deepEqual(app.state('read'), {speech: {available: true, speaking: 'slow', failed: false, error: null}});
  assert.doesNotMatch(JSON.stringify(app.appControls.inspect()), /本を/);
  app.reader.directInput = '本を読んだ。';
  await app.update();
  assert.deepEqual([app.playing(), app.spoken().length], [0, 1], 'another line stops it and plays nothing');
  await app.press('Listen');
  assert.equal(app.spoken().at(-1), '本を読んだ。');
  app.reader.visible = false;
  await app.update();
  assert.deepEqual([app.playing(), app.state('read')], [0, undefined], 'a popup, a sheet or another view covers it');
  Object.assign(app.reader, {visible: true, directInput: '  '});
  await app.update();
  assert.ok(!app.button('Listen') && !app.state('read'));
  Object.assign(app.reader, {directInput: '本'.repeat(501)});
  await app.update();
  assert.match(app.text(), /Listening works up to 500 characters/);
  assert.ok(app.button('Listen')!.props.disabled && !app.has('read.listen'));
  assert.deepEqual([app.browser, app.questions], [[], []]);
});

test('an assistant asks each time before Read speaks, with the caption warning, and picks voices by name', async t => {
  const app = setup(t, {voices: [haruka, ichiro]});
  app.read();
  await app.update();
  assert.deepEqual(app.state('read'), {speech: {available: true, speaking: null, failed: false, error: null}, voice: 'Haruka'});
  assert.ok(app.control('read.listen').requiresDecision);
  await assert.rejects(app.act('read.listen'), /did not approve/);
  await assert.rejects(app.act('read.listen', {text: 'other'}, true), /Unknown argument/);
  await app.act('read.voice', {name: 'Ichiro'});
  assert.deepEqual([app.playing(), app.state('read')!.voice], [0, 'Ichiro']);
  await app.act('read.listen', {slow: true}, true);
  assert.deepEqual(app.native.requests, [{lang: 'ja', text: '本を買った。', voice: 'v2', slow: true}]);
  await app.act('read.stop');
  assert.equal(app.playing(), 0);
  await app.caption({running: true, state: 'running'});
  await assert.rejects(app.act('read.listen'), /did not approve/);
  assert.match(app.prompts.at(-1)!, warning);
  await app.press('Listen');
  assert.match(app.questions.at(-1)!, /viewers could see this sentence/);
  assert.equal(app.native.requests.length, 1);
});
