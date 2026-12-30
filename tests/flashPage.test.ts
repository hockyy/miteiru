import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {after, before, beforeEach, test} from 'node:test';
import {learningStore} from './helpers/learningStore';
import React from 'react';
import {HookHost, loadHooks} from './helpers/reactHookHost';
import Learning from '../main/handler/learning';
import {dispatchInvoke} from '../renderer/platform/backend/shims/desktop';

// The page, its hooks and the saved-word store together. Only the window and the dictionary are stand-ins.
const DAY = 24 * 60 * 60 * 1000;
const globals = globalThis as Record<string, any>;
const names = ['window', 'document', 'ResizeObserver', 'HTMLElement', 'HTMLInputElement'];
const original = names.map(name => Object.getOwnPropertyDescriptor(globalThis, name));
let directory: string;
let fixture: ReturnType<typeof learningStore>;

class Field { tagName = 'TEXTAREA'; isContentEditable = false; }

function loadPage(host: HookHost, visited: string[]) {
  // Loaded before there is a document, or the styling library looks for a real one.
  delete globals.document;
  return loadHooks<typeof import('./helpers/flashControlsFixture')>('tests/helpers/flashControlsFixture.ts', host, {}, {
    'next/router': {useRouter: () => ({push: async (url: string) => { visited.push(url); return true; }})},
    'next/head': {default: () => null, __esModule: true},
  });
}

before(async () => {
  // Bundle first. On Windows the bundler's process would inherit the open store and keep its files locked.
  loadPage(new HookHost(), []);
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'miteiru-flash-test-'));
  fixture = learningStore(directory);
  Learning.db = fixture.db;
  Learning.registerHandler();
});
beforeEach(() => Learning.db.clear());
after(async () => {
  // Every read and write goes through one queue, so this waits for anything a closed page still asked for.
  await Learning.loadState('ja');
  await fixture.close();
  await fs.rm(directory, {recursive: true, force: true, maxRetries: 5, retryDelay: 50});
  names.forEach((name, i) => original[i] ? Object.defineProperty(globalThis, name, original[i]) : delete globals[name]);
});

function find(node: unknown, match: (props: any) => boolean): any {
  if (!React.isValidElement(node)) return undefined;
  const props = node.props as {children?: React.ReactNode};
  if (match(props)) return props;
  for (const child of React.Children.toArray(props.children)) {
    const found = find(child, match);
    if (found) return found;
  }
}

/** Opens the page as a fresh window would: nothing is remembered except the store and the settings. */
async function open(settings: Record<string, unknown> = {}, answer = false) {
  const asked: string[] = [];
  const visited: string[] = [];
  const host = new HookHost();
  const {FlashPage, appControls} = loadPage(host, visited);
  const target = Object.assign(new EventTarget(), {
    miteiru: {platform: 'win32'},
    confirm: (question: string) => { asked.push(question); return answer; },
    miteiruStore: {
      get: async (key: string, fallback: unknown) => key in settings ? settings[key] : fallback,
      set: async (key: string, value: unknown) => { settings[key] = value; },
    },
    backend: {
      on: () => () => {},
      invoke: async (channel: string, ...args: unknown[]) => channel === 'getTokenizerMode' ? 'kuromoji' : dispatchInvoke(channel, args),
    },
  });
  Object.assign(globals, {window: target, HTMLElement: Field, HTMLInputElement: class extends Field {},
    document: {documentElement: {dataset: {}, setAttribute() {}, style: {setProperty() {}}}},
    ResizeObserver: class { observe() {} disconnect() {} }});
  appControls.register(Symbol(), {scope: 'app', state: {view: 'flash'}, actions: {}});
  let tree: unknown;
  const draw = () => { tree = host.render(() => FlashPage({})); };
  const settle = async () => {
    // The store answers on real I/O, so give it turns of the event loop rather than only microtasks.
    for (let i = 0; i < 12; i++) {
      draw();
      await new Promise(resolve => setTimeout(resolve, 2));
    }
    draw();
  };
  await settle();
  return {
    settle, asked, visited,
    state: () => appControls.inspect().state.flash as Record<string, any>,
    offers: (id: string) => appControls.inspect().controls.some(control => control.id === id),
    box: () => find(tree, props => 'meaning' in props && 'tokenizeMiteiru' in props),
    button(text: string) {
      const labelled = (props: any) => 'onPress' in props && React.Children.toArray(props.children).some(child => String(child).includes(text));
      // The grade buttons are handed to the card as a prop.
      return find(tree, labelled) ?? find(this.box().customComponent, labelled);
    },
    async press(key: string, more: {ctrlKey?: boolean; target?: object} = {}) {
      const event = Object.assign(new Event('keydown', {cancelable: true}), {key, code: 'Key' + key.toUpperCase(), ctrlKey: !!more.ctrlKey,
        metaKey: false, shiftKey: false, altKey: false, repeat: false});
      if (more.target) Object.defineProperty(event, 'target', {value: more.target});
      target.dispatchEvent(event);
      await settle();
      return event.defaultPrevented;
    },
    close: () => host.dispose(),
  };
}

const put = (word: string, value: string | {level: number; updTime: number}) =>
  Learning.db.put('ja/' + word, typeof value === 'string' ? value : JSON.stringify(value));
const raw = (word: string) => Learning.db.get('ja/' + word);

test('a word saved through saveWordIfNew is due in the Learning deck on the next visit', async () => {
  const save = () => dispatchInvoke('saveWordIfNew', ['鳥', 'ja']);
  const result = await save();
  const card = JSON.parse(await raw('鳥'));
  assert.deepEqual(result, {status: 'saved', card});
  assert.deepEqual(await save(), {status: 'unchanged', card});
  const page = await open({'flash.deck': 'learning'});
  assert.deepEqual([page.state().word, page.state().deckSize, page.state().dueLearning], ['鳥', 1, 1]);
  page.close();
});

test('the keyboard grades and undoes through the real store, across a restart', async () => {
  const old = JSON.stringify({level: 1, updTime: Date.now() - 2 * DAY});
  await put('猫', '1');
  await put('犬', old);
  await put('新', {level: 0, updTime: 1});
  let page = await open();
  assert.deepEqual([page.state().word, page.state().deckSize, page.state().dueAll], ['猫', 2, 2]);
  assert.equal(page.box().showMeaning, false);
  await page.press('2');
  assert.equal(await raw('猫'), '1', 'no grade before the answer');
  await page.press(' ');
  assert.equal(page.box().showMeaning, true);
  await page.press('4');
  assert.deepEqual([page.state().word, page.state().lastGrade.difficulty], ['犬', 'banish']);
  assert.ok(JSON.parse(await raw('猫')).updTime > Date.now() + 364 * DAY);
  page.close();

  page = await open();
  assert.deepEqual([page.state().word, page.state().lastGrade.word, page.state().reviewedCount], ['犬', '猫', 0]);
  assert.equal(await page.press('z', {ctrlKey: true, target: new Field()}), false, 'a note keeps its own undo');
  assert.equal(page.state().word, '犬');
  assert.equal(await page.press('z', {ctrlKey: true}), true);
  assert.deepEqual([page.state().word, page.state().answerShown, page.state().lastGrade], ['猫', true, null]);
  assert.equal(await raw('猫'), '1');
  assert.equal(await raw('犬'), old);
  assert.ok(!page.offers('flash.undo'));
  page.close();
});

test('a level chosen on the card survives its grade and ends an undo it overtook', async () => {
  await put('猫', {level: 1, updTime: 1});
  await put('犬', {level: 1, updTime: 2});
  const page = await open();
  assert.equal(page.state().word, '猫');
  page.box().setLearningLevel('猫', 2);
  await page.settle();
  assert.equal(page.box().getLearningState('猫'), 2);
  await page.press(' ');
  await page.press('3');
  assert.equal(JSON.parse(await raw('猫')).level, 2);
  assert.ok(page.offers('flash.undo'));
  page.box().setLearningLevel('猫', 1);
  await page.settle();
  assert.equal(page.state().lastGrade, null);
  assert.ok(!page.offers('flash.undo'));
  page.close();
});

test('the chosen deck is remembered and an open note locks it', async () => {
  await put('犬', {level: 2, updTime: 5});
  await put('鳥', {level: 1, updTime: 9});
  const page = await open({'flash.deck': 'learning'});
  assert.deepEqual([page.state().dueAll, page.state().dueLearning], [2, 1]);
  assert.deepEqual([page.state().deck, page.state().word], ['learning', '鳥']);
  page.box().onNoteEditingChange(true);
  await page.settle();
  assert.ok(!page.offers('flash.deck'));
  page.close();
  const odd = await open({'flash.deck': 'everything'});
  assert.deepEqual([odd.state().deck, odd.state().word], ['all', '犬']);
  odd.close();
});

test('New in the popup takes the card out of review-all and out of the store count', async () => {
  const later = Date.now() + DAY;
  await put('猫', {level: 1, updTime: later});
  await put('犬', {level: 2, updTime: later + 1});
  const page = await open();
  assert.ok(page.state().finished);
  page.button('Review more anyway').onPress();
  await page.settle();
  assert.deepEqual([page.state().word, page.state().deckSize], ['猫', 2]);
  page.box().setLearningLevel('猫', 0);
  await page.settle();
  assert.deepEqual([page.state().word, page.state().deckSize, page.state().total, page.state().reviewAll], ['犬', 1, 1, true]);
  assert.equal(page.box().meaning, '犬');
  assert.equal(JSON.parse(await raw('猫')).level, 0);
  page.close();
});

test('an open note cannot be lost to a grade, an undo, New, or leaving the page', async () => {
  const word = '猫';
  await put(word, {level: 1, updTime: 1});
  await put('犬', {level: 2, updTime: 2});
  const page = await open();
  await page.press(' ');
  page.box().onNoteEditingChange(true);
  await page.settle();
  const saved = await raw(word);
  for (const id of ['grade', 'banish', 'undo', 'deck']) assert.ok(!page.offers('flash.' + id), id);
  assert.equal(page.button('Hard').disabled, true);
  await page.press('2');
  assert.deepEqual([page.state().word, page.state().message], [word, 'Save or cancel your note first.']);
  page.box().setLearningLevel(word, 0);
  await page.settle();
  assert.equal(await raw(word), saved);
  assert.equal(await page.press('h', {ctrlKey: true}), true);
  assert.equal(await page.press('l', {ctrlKey: true, target: new Field()}), true);
  page.button('Home').onPress();
  assert.deepEqual([page.visited, page.asked.length], [[], 3]);

  page.box().setLearningLevel(word, 2);
  page.box().onNoteEditingChange(false);
  await page.settle();
  assert.deepEqual([page.state().word, page.state().message], [word, '']);
  assert.equal(JSON.parse(await raw(word)).level, 2, 'other levels keep the card, so they stay allowed');
  await page.press('h', {ctrlKey: true});
  assert.deepEqual([page.visited, page.asked.length], [['/home'], 3]);
  page.close();

  const willing = await open({}, true);
  willing.box().onNoteEditingChange(true);
  await willing.settle();
  await willing.press('h', {ctrlKey: true});
  assert.deepEqual([willing.visited, willing.asked.length], [['/home'], 1]);
  willing.close();
});
