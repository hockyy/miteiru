import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test, type TestContext} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {validateInfographic, type InfographicContent, type Issue} from '../main/infographic/model';
import {InfographicForm} from '../renderer/components/Learn/InfographicForm';
import {describePath, explainIssue, valueAt, withValue} from '../renderer/components/Learn/InfographicFormState';
import {deferred, flushPromises, HookHost, loadHooks} from './helpers/reactHookHost';

type Props = React.ComponentProps<typeof InfographicForm>;
type Element = {type: string; props: Record<string, any>; text: string};

const sheet: InfographicContent = {
  kind: 'sentence', source: '狐と狐が走る。', meaning: 'Two foxes run.', reading: 'きつねときつねがはしる', memory: 'Two tails.',
  words: [{text: '狐', meaning: 'fox', role: 'noun'}, {text: '走る', meaning: 'run', reading: 'はしる'}],
  grammar: [{text: '狐と狐が', explanation: 'The pair is the subject.', parent: 1}, {text: '走る', explanation: 'What they do.'}],
  characters: [{text: '狐', meaning: 'fox', kun: ['きつね'], on: ['コ'], components: ['犭', '瓜']}],
  layout: {theme: 'sun', showReadings: true}, imageCaption: 'A fox.',
};
const reviewed: InfographicContent = {
  kind: 'sentence', source: '昨日は掃除をしていました。', meaning: 'I was cleaning yesterday.',
  review: {attempt: '昨日は掃除をしています。', summary: 'Use the past.', edits: [{before: 'しています', after: 'していました', explanation: 'Yesterday is past.'}]},
};

// Everything below the form is a plain function, so the whole tree can be read without a browser.
type Node = React.ReactElement<any>;
const run = ({type, props}: Node) => (type as (props: object) => React.ReactNode)(props);
function flatten(node: React.ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(flatten);
  if (!React.isValidElement(node)) return [];
  const element = node as Node;
  if (typeof element.type === 'function') return flatten(run(element));
  const below = flatten(element.props.children);
  return typeof element.type === 'string' ? [{type: element.type, props: element.props, text: textOf(element)}, ...below] : below;
}
function textOf(node: React.ReactNode): string {
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (!React.isValidElement(node)) return typeof node === 'string' || typeof node === 'number' ? String(node) : '';
  const element = node as Node;
  return textOf(typeof element.type === 'function' ? run(element) : element.props.children);
}

function mount(t: TestContext, content: unknown, options: Partial<Props> = {}) {
  const host = new HookHost();
  t.after(() => host.dispose());
  const module = loadHooks<typeof import('../renderer/components/Learn/InfographicForm')>('renderer/components/Learn/InfographicForm.tsx', host);
  const saves: unknown[] = [];
  const dirty: boolean[] = [];
  const focused: string[] = [];
  const removed: string[] = [];
  const props: Props = {
    content, issues: validateInfographic(content ?? null), disabled: false, onDirty: value => { dirty.push(value); },
    onSave: async next => { saves.push(next); return true; }, ...options,
  };
  let elements: Element[] = [];
  const root = {
    querySelectorAll: () => elements.filter(element => element.props['data-path'] !== undefined).map(element => ({
      dataset: {path: element.props['data-path']}, scrollIntoView() {},
      tabIndex: ['input', 'textarea', 'select', 'button'].includes(element.type) ? 0 : -1,
      focus: () => focused.push(element.props['data-path']), addEventListener: (_: string, leave: () => void) => leave(),
      removeAttribute: (name: string) => removed.push(name),
    })),
    tabIndex: 0, focus: () => focused.push('(form)'),
  };
  const render = () => {
    host.render(() => {
      const tree = module.InfographicForm(props);
      elements = flatten(tree);
      elements[0].props.ref.current = root;
      return tree;
    });
    return elements;
  };
  render();
  const at = (path: string) => {
    const element = elements.find(item => item.props['data-path'] === path);
    assert.ok(element, `nothing on screen for ${path}`);
    return element;
  };
  const button = (name: string | RegExp, nth = 0) => {
    const matches = elements.filter(item => item.type === 'button'
      && [item.props['aria-label'], item.text.trim()].some(text => typeof name === 'string' ? text === name : name.test(text ?? '')));
    assert.ok(matches[nth], `no button ${name}`);
    return matches[nth];
  };
  const press = (name: string | RegExp, nth = 0) => {
    const {props: found} = button(name, nth);
    assert.ok(!found.disabled, `${name} is disabled`);
    found.onClick();
    render();
  };
  const type = (path: string, value: string) => { at(path).props.onChange({target: {value}}); render(); };
  const status = () => elements.filter(item => item.props.role === 'status').map(item => item.text).join(' ').trim();
  const text = () => elements[0].text;
  const save = async () => { press('Save edits'); await flushPromises(); render(); };
  return {props, saves, dirty, focused, removed, render, at, button, press, type, status, text, save, elements: () => elements};
}

const has = (elements: Element[], path: string) => elements.some(item => item.props['data-path'] === path);

test('one offline fill is undoable and a newly added character includes readings without changing a custom meaning', async t => {
  const globals = globalThis as Record<string, unknown>;
  const before = globals.window;
  t.after(() => { if (before === undefined) delete globals.window; else globals.window = before; });
  const calls: string[] = [];
  const house = {text: '屋', meaning: 'house', kun: ['や'], on: ['オク'], radical: '尸', components: ['尸', '至']};
  const facts = {reading: 'へや', characters: [{text: '部', meaning: 'section', on: ['ブ']}, house]};
  globals.window = {backend: {invoke: async (name: string, source: string) => {
    calls.push(name + ' ' + source);
    return facts;
  }}};
  const part = {text: '部', meaning: 'My wording'};
  const form = mount(t, {source: '部屋', kind: 'word', meaning: 'room', characters: [part]});
  await flushPromises();
  form.render();
  assert.equal(form.dirty.includes(true), false);
  form.press('Fill from dictionary');
  assert.equal(form.at('/reading').props.value, 'へや');
  assert.equal(form.at('/characters/0/on/0').props.value, 'ブ');
  assert.equal(form.at('/characters/0/meaning').props.value, part.meaning);
  assert.equal(form.at('/characters/0/reading').props.value, '');
  form.press('Undo');
  assert.equal(form.at('/reading').props.value, '');
  form.press('Add 屋');
  assert.equal(form.at('/characters/1/kun/0').props.value, 'や');
  assert.equal(form.at('/characters/1/meaning').props.value, 'house');
  assert.deepEqual(calls, ['infographic:enrich 部屋']);
  form.type('/source', '雨');
  assert.throws(() => form.button('Fill from dictionary'), /no button/);
  form.press('Add 雨');
  assert.equal(form.at('/characters/2/meaning').props.value, '');
});

test('the built-in tree fixes 自 without touching notes, follows edits, supports Undo and fills new kanji', async t => {
  const original = globalThis.fetch;
  const paths: string[] = [];
  globalThis.fetch = (async (path: string) => {
    paths.push(path);
    assert.match(path, /^\/study-data\/miteiru-radicals\/(index|structures)\.json$/);
    return {ok: true, json: async () => JSON.parse(readFileSync('renderer/public' + path, 'utf8'))};
  }) as typeof fetch;
  t.after(() => { globalThis.fetch = original; });
  const row = {text: '自', meaning: 'self', radical: '自', components: ['自'], on: ['ジ', 'シ'], memory: 'My own cue.'};
  const content = {kind: 'sentence', source: '自分の林', meaning: 'My own forest', characters: [row]};
  const form = mount(t, content);
  await flushPromises();
  form.render();
  assert.match(form.text(), /Character tree.*Radical 自 · 132.*Parts ㇒ \+ 目/);
  assert.equal(form.at('/characters/0/components/0').props.value, '自');
  assert.deepEqual(form.saves, []);
  assert.ok(!form.dirty.includes(true));
  form.press('Use built-in data');
  assert.equal(form.at('/characters/0/components/0').props.value, '㇒');
  assert.equal(form.at('/characters/0/components/1').props.value, '目');
  assert.throws(() => form.button('Use built-in data'), /no button/);
  form.press('Undo');
  assert.equal(form.at('/characters/0/components/0').props.value, '自');
  form.type('/characters/0/text', '分');
  assert.match(form.text(), /Radical 刀 · 18.*Parts 八 \+ 刀/);
  form.type('/characters/0/text', 'abc');
  assert.doesNotMatch(form.text(), /Character tree/);
  form.type('/characters/0/text', '自');
  form.press('Use built-in data');
  form.press('Add 林');
  form.type('/characters/1/meaning', 'forest');
  assert.match(form.text(), /Parts 木 \+ 木/);
  assert.doesNotMatch(form.text(), /Radical 75/);
  await form.save();
  assert.deepEqual(form.saves, [{...content, characters: [
    {...row, components: ['㇒', '目']}, {text: '林', meaning: 'forest', radical: '木', components: ['木', '木']},
  ]}]);
  assert.equal(paths.length, 2);
});

test('adding and editing a phrase keeps other fields and exposes a stale reading after changing languages', async t => {
  const form = mount(t, sheet);
  form.press('Add comparison');
  form.type('/comparisons/0/text', '走る');
  form.type('/comparisons/0/meaning', 'run');
  assert.doesNotMatch(form.text(), /Leave it empty/);
  form.press('Add expression');
  const entry = '/comparisons/0/entries/0';
  const choose = (language: string) => {
    const option = form.elements().find(item => item.props.type === 'radio' && item.props.value === language);
    option.props.onChange();
    form.render();
  };
  choose('yue');
  assert.match(form.text(), /Jyutping with tone numbers/);
  form.type(entry + '/text', '跑');
  form.type(entry + '/reading', 'paau2');
  choose('vi');
  assert.equal(form.at(entry + '/reading').props.value, 'paau2');
  assert.match(form.text(), /omit the separate reading/);
  assert.equal(describePath(entry + '/text'), 'Comparison 1 · Expression 1 · Wording');
  form.press('Leave it out');
  assert.equal(has(form.elements(), entry + '/reading'), false);
  form.type(entry + '/text', 'chạy');
  assert.equal(form.at(entry + '/text').props.lang, 'vi');
  assert.match(form.text(), /Nothing to fix/);
  await form.save();
  assert.deepEqual(form.saves, [{...sheet, comparisons: [{text: '走る', meaning: 'run', entries: [{language: 'vi', text: 'chạy'}]}]}]);
});

test('shows a complete sheet without reporting an edit or offering a save', t => {
  const form = mount(t, sheet);
  assert.deepEqual(form.dirty, [false]);
  assert.equal(form.button('Save edits').props['aria-disabled'], true);
  form.press('Save edits');
  assert.deepEqual(form.saves, []);
  assert.match(form.text(), /Nothing to fix/);
  for (const [path, value] of [['/source', sheet.source], ['/words/1/reading', 'はしる'], ['/characters/0/components/1', '瓜'], ['/grammar/0/parent', '1']]) {
    assert.equal(form.at(path).props.value, value);
  }
  assert.equal(form.at('/layout/theme').props.checked, true);
  // Every control has a name, and every name points at its control.
  const ids = new Set(form.elements().map(item => item.props.id).filter(Boolean));
  for (const element of form.elements()) {
    if (['input', 'textarea', 'select'].includes(element.type) && !['radio', 'checkbox'].includes(element.props.type)) {
      assert.ok(element.props['aria-label'] || form.elements().some(item => item.type === 'label' && item.props.htmlFor === element.props.id));
    }
    if (element.props.htmlFor) assert.ok(ids.has(element.props.htmlFor));
    if (element.props['aria-describedby']) assert.ok(ids.has(element.props['aria-describedby']));
  }
});

test('saves only the edited field, and a blank optional field becomes absent', async t => {
  const candidate = {...sheet, extra: {deep: [1, null]}, layout: 'loud'};
  const form = mount(t, candidate);
  form.type('/words/0/meaning', 'a fox');
  form.type('/memory', '');
  assert.equal(form.dirty.at(-1), true);
  await form.save();
  const rest = withValue(candidate, ['memory'], undefined) as typeof candidate;
  assert.ok(!('memory' in rest));
  assert.deepEqual(form.saves, [{...rest, words: [{...sheet.words[0], meaning: 'a fox'}, sheet.words[1]]}]);
  assert.equal(form.dirty.at(-1), false);
  assert.match(form.status(), /Saved/);
  assert.equal(sheet.words[0].meaning, 'fox', 'the content passed in is never changed');
  form.type('/words/0/meaning', 'one fox');
  form.type('/words/0/meaning', 'a fox');
  assert.equal(form.dirty.at(-1), false, 'typing the saved text again is not an edit');
});

test('what is typed during a save stays, and the editor hears it is still unsaved', async t => {
  const answer = deferred<boolean>();
  const form = mount(t, sheet, {onSave: () => answer.promise});
  form.type('/meaning', 'Foxes run');
  form.press('Save edits');
  assert.match(form.status(), /Saving/);
  form.press('Save edits');
  form.type('/meaning', 'Foxes run fast');
  // The editor shows the saved revision, clears its own flag, and only then answers.
  form.props.content = {...sheet, meaning: 'Foxes run'};
  form.dirty.push(false);
  form.render();
  answer.resolve(true);
  await flushPromises();
  form.render();
  assert.equal(form.at('/meaning').props.value, 'Foxes run fast');
  assert.equal(form.dirty.at(-1), true);
  assert.match(form.status(), /Unsaved edits/);
  assert.equal(form.button('Save edits').props['aria-disabled'], false);
  assert.doesNotMatch(form.text(), /newer version/);
});

test('a refused or failed save keeps every edit and can be tried again', async t => {
  const warn = console.warn;
  console.warn = () => {};
  t.after(() => { console.warn = warn; });
  let calls = 0;
  const form = mount(t, sheet, {onSave: async () => {
    if (++calls === 1) return false;
    if (calls === 2) throw new Error('disk');
    return true;
  }});
  form.type('/meaning', 'Foxes run');
  for (let i = 0; i < 2; i++) {
    await form.save();
    assert.match(form.status(), /Not saved\. Your edits are still here/);
    assert.equal(form.at('/meaning').props.value, 'Foxes run');
    assert.equal(form.dirty.at(-1), true);
  }
  let prevented = 0;
  const key = (init: object) => form.elements()[0].props.onKeyDown({ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, key: 's', preventDefault: () => { prevented++; }, ...init});
  key({});
  key({ctrlKey: true, key: 'a'});
  assert.deepEqual([calls, prevented], [2, 0]);
  key({ctrlKey: true, key: 'S'});
  await flushPromises();
  form.render();
  assert.deepEqual([calls, prevented], [3, 1]);
  assert.match(form.status(), /Saved/);
});

test('a newer version waits for a choice instead of replacing edits', async t => {
  const newer = {...sheet, meaning: 'From the assistant'};
  for (const keep of [true, false]) {
    const form = mount(t, sheet);
    form.type('/memory', 'Mine');
    form.props.content = newer;
    form.render();
    assert.match(form.text(), /A newer version of this sheet arrived/);
    assert.equal(form.at('/memory').props.value, 'Mine');
    assert.equal(form.button('Save edits').props['aria-disabled'], true);
    form.press(keep ? 'Keep my edits' : 'Use the newer one');
    assert.doesNotMatch(form.text(), /newer version/);
    assert.equal(form.at('/meaning').props.value, keep ? sheet.meaning : newer.meaning);
    assert.equal(form.dirty.at(-1), keep);
    await form.save();
    assert.deepEqual(form.saves, keep ? [{...sheet, memory: 'Mine'}] : []);
  }
  const clean = mount(t, sheet);
  clean.props.content = newer;
  clean.render();
  assert.equal(clean.at('/meaning').props.value, newer.meaning);
});

test('discarding asks first, and leaving tells the editor nothing is unsaved', t => {
  const form = mount(t, sheet);
  form.type('/meaning', 'x');
  form.press('Discard edits');
  assert.equal(form.focused.at(-1), '#keep');
  form.press('Keep editing');
  assert.equal(form.at('/meaning').props.value, 'x');
  form.press('Discard edits');
  form.type('/meaning', 'y');
  assert.doesNotMatch(form.text(), /Discard every edit/, 'typing on answers the question');
  form.press('Discard edits');
  form.press('Discard edits');
  assert.equal(form.at('/meaning').props.value, sheet.meaning);
  assert.equal(form.dirty.at(-1), false);

  const host = new HookHost();
  const {InfographicForm: Form} = loadHooks('renderer/components/Learn/InfographicForm.tsx', host);
  const seen: boolean[] = [];
  host.render(() => Form({content: sheet, issues: [], disabled: false, onDirty: (value: boolean) => seen.push(value), onSave: async () => true}));
  host.dispose();
  assert.deepEqual(seen, [false, false]);
});

test('rows can be added, moved, removed and brought back, and focus follows', t => {
  const form = mount(t, sheet);
  form.press('Add word');
  assert.equal(form.focused.at(-1), '/words/2/text');
  assert.match(form.text(), /2 to fill in/);
  form.type('/words/2/text', '。');
  form.press('Move word 3 up');
  assert.equal(form.focused.at(-1), '/words/1/#up');
  form.press('Move word 2 up');
  assert.equal(form.focused.at(-1), '/words/0/#down', 'the other arrow, because this one is now off');
  assert.equal(form.at('/words/0/text').props.value, '。');
  form.press('Remove word 1');
  assert.match(form.status(), /Removed word 1, “。”\./);
  assert.equal(form.focused.at(-1), '/words/0', 'the word that took its place');
  assert.deepEqual(form.removed, ['tabindex'], 'a row can be focused only while something leads to it');
  form.press('Undo');
  assert.equal(form.at('/words/0/text').props.value, '。');
  form.press('Remove word 1');
  form.type('/meaning', 'changed elsewhere');
  assert.ok(form.button('Undo'), 'an edit in another section keeps Undo');
  form.type('/words/0/meaning', 'x');
  assert.throws(() => form.button('Undo'), /no button/, 'an edit in the same section ends it');

  form.press('Remove point 2');
  assert.equal(form.at('/grammar/0/parent').props.value, '', 'the entry that hung below it is a main point again');
  form.press('Remove point 1');
  assert.match(form.text(), /No grammar notes yet/);
  form.press('Undo');
  assert.equal(form.at('/grammar/0/text').props.value, '狐と狐が');
});

test('short lists keep a blank entry until it is removed, and stop at their limit', async t => {
  const form = mount(t, {...sheet, characters: [{text: '狐', meaning: 'fox'}]});
  for (let i = 0; i < 6; i++) form.press('Add to Japanese kun readings');
  assert.equal(form.button('Add to Japanese kun readings').props.disabled, true);
  assert.equal(form.focused.at(-1), '/characters/0/kun/5');
  for (let i = 5; i > 0; i--) form.press(`Remove Kanji 1 · Kun reading ${i + 1}`);
  form.type('/characters/0/kun/0', 'きつね');
  form.type('/characters/0/kun/0', '');
  assert.match(form.text(), /1 to fill in/);
  form.type('/characters/0/kun/0', 'きつね');
  await form.save();
  assert.deepEqual((form.saves[0] as InfographicContent).characters, [{text: '狐', meaning: 'fox', kun: ['きつね']}]);
});

test('offers the kanji in the text and the sentence order, and picks the look', async t => {
  const form = mount(t, {kind: 'sentence', source: '狐が走る。', meaning: 'A fox runs.', words: [{text: '走る', meaning: 'run'}, {text: '狐', meaning: 'fox'}]});
  form.press('Put in sentence order');
  assert.throws(() => form.button('Put in sentence order'), /no button/);
  form.press('Add 走');
  assert.equal(form.focused.at(-1), '/characters/0/meaning');
  assert.throws(() => form.button('Add 走'), /no button/);
  form.type('/characters/0/meaning', 'run');
  form.elements().find(item => item.props.type === 'radio' && item.props['data-path'] === undefined && item.props.name.endsWith('/layout/theme')).props.onChange();
  form.render();
  const readings = () => form.at('/layout/showReadings').props;
  assert.equal(readings().checked, true, 'on unless it is turned off');
  readings().onChange({target: {checked: false}});
  form.render();
  assert.equal(readings().checked, false);
  await form.save();
  assert.deepEqual(form.saves, [{
    kind: 'sentence', source: '狐が走る。', meaning: 'A fox runs.', words: [{text: '狐', meaning: 'fox'}, {text: '走る', meaning: 'run'}],
    layout: {theme: 'sun', showReadings: false}, characters: [{text: '走', meaning: 'run'}],
  }]);
});

test('kana that is still being typed is not called wrong until the learner moves on', async t => {
  const form = mount(t, sheet);
  const field = () => form.at('/words/0/reading').props;
  field().onFocus();
  form.render();
  form.type('/words/0/reading', 'k');
  assert.equal(field()['aria-invalid'], undefined);
  assert.match(form.text(), /Nothing to fix/);
  field().onBlur();
  form.render();
  assert.equal(field()['aria-invalid'], undefined, 'nothing moves under the click that left the field');
  await new Promise(resolve => setTimeout(resolve, 300));
  form.render();
  assert.equal(field()['aria-invalid'], true);
  assert.match(form.text(), /hiragana or katakana/);
  field().onFocus();
  form.render();
  form.type('/words/0/reading', 'き');
  assert.equal(field()['aria-invalid'], undefined, 'a known problem clears as soon as it is fixed');
  form.type('/words/1/reading', 'hashiru');
  field().onFocus();
  form.press('Remove word 1');
  assert.equal(field()['aria-invalid'], true, 'waiting for a blur never carries over to the row that moved up');
});

test('a disabled form can be read and searched but not changed', t => {
  const form = mount(t, {...sheet, extra: 1, meaning: 5}, {disabled: true});
  form.type('/memory', 'x');
  assert.equal(form.at('/memory').props.value, sheet.memory);
  assert.equal(form.at('/memory').props.readOnly, true);
  for (const element of form.elements()) {
    if (['select', 'fieldset'].includes(element.type) || element.props.type === 'checkbox') assert.equal(element.props.disabled, true);
  }
  assert.throws(() => form.button('Use “5”'), /no button/);
  assert.equal(form.button('Add word').props.disabled, true);
  form.press(/^Meaning/);
  assert.equal(form.focused.at(-1), '/meaning');
  assert.deepEqual(form.dirty, [false]);
});

test('a Practice review can be edited as a copy, and its edits keep their safeguards', async t => {
  const original = structuredClone(reviewed);
  const form = mount(t, reviewed);
  assert.match(form.text(), /Your review in Practice stays as it was/);
  assert.equal(form.at('/review/attempt').props.value, original.review.attempt);
  assert.match(form.text(), /しています → していました/);
  form.press('Add change');
  assert.equal(form.focused.at(-1), '/review/edits/1/before');
  assert.match(form.text(), /Fill in what you wrote, the better wording, or both/);
  form.type('/review/edits/1/after', 'は');
  assert.doesNotMatch(form.text(), /or both/);
  form.type('/review/edits/1/explanation', 'Marks the topic.');
  form.press('Move change 2 up');
  form.type('/review/summary', '');
  await form.save();
  assert.deepEqual(form.saves, [{...original, review: {
    attempt: original.review.attempt, edits: [{after: 'は', explanation: 'Marks the topic.'}, original.review.edits[0]],
  }}]);
  assert.deepEqual(reviewed, original);
  form.press('Remove review');
  assert.throws(() => form.at('/review/attempt'), /nothing on screen/);
  form.press('Undo');
  assert.equal(form.at('/review/attempt').props.value, original.review.attempt);
  const empty = mount(t, {...reviewed, review: {attempt: 'あ', edits: [{before: 'あ', explanation: 'x'}]}});
  empty.press('Remove change 1');
  assert.match(empty.text(), /Nothing to fix/, 'a review with no changes is still complete');
  const listless = mount(t, {...reviewed, review: {attempt: 'あ'}});
  listless.press('Leave it empty');
  await listless.save();
  assert.deepEqual(listless.saves, [{...reviewed, review: {attempt: 'あ', edits: []}}]);
});

test('links to problems are open for a bad reply, and quiet for an unfinished sheet or a slip while typing', t => {
  const links = (form: ReturnType<typeof mount>) => form.elements().filter(item => item.type === 'button' && item.props.className.startsWith('group')).length;
  const bad = mount(t, {...sheet, meaning: 5, extra: 1});
  assert.equal(links(bad), 2);
  bad.press('2 to fix');
  assert.equal(links(bad), 0);
  const fresh = mount(t, {kind: 'word', source: '狐'});
  assert.equal(links(fresh), 0);
  fresh.press('1 to fill in');
  assert.equal(links(fresh), 1);
  const good = mount(t, sheet);
  good.type('/words/0/text', '猫');
  assert.match(good.text(), /1 to fix/);
  assert.equal(links(good), 0);
});

test('issues only the editor knows about stay until that value changes', t => {
  const issue: Issue = {path: '/meaning', code: 'policy', expected: 'x', message: 'Reworded by the editor.'};
  const form = mount(t, sheet, {issues: [issue, null, issue, {path: 5}] as Issue[]});
  assert.ok(form.button('1 to fix'));
  assert.match(form.text(), /Reworded by the editor/);
  form.type('/memory', 'x');
  assert.match(form.text(), /Reworded by the editor/);
  form.type('/meaning', 'Foxes');
  assert.doesNotMatch(form.text(), /Reworded by the editor/);
  assert.doesNotThrow(() => mount(t, sheet, {issues: undefined}));
});

test('content that is too large to save can be shortened, and unsafe content is left alone', t => {
  const form = mount(t, sheet);
  form.type('/memory', 'x'.repeat(40000));
  assert.match(form.status(), /Too much to save/);
  assert.equal(form.button('Save edits').props['aria-disabled'], true);
  form.type('/memory', 'x');
  assert.equal(form.button('Save edits').props['aria-disabled'], false);
  const cycle: Record<string, unknown> = {};
  cycle.self = cycle;
  const blocked = mount(t, cycle, {issues: []});
  assert.match(blocked.text(), /can’t be edited here.*Nothing was changed/);
  assert.throws(() => blocked.button('Save edits'), /no button/);
});

const junk = [null, true, 0, -3, 1.5, '', ' ', 'x\ny', 'https://x.test', [], {}, ['狐'], {text: '狐'}, [[]], 'constructor', 'x'.repeat(400)];
function* paths(value: unknown, path: (string | number)[] = []): Generator<(string | number)[]> {
  yield path;
  if (typeof value !== 'object' || value === null) return;
  for (const key of Object.keys(value)) yield* paths((value as any)[key], [...path, Array.isArray(value) ? Number(key) : key]);
}
const texts = (value: unknown): string[] => typeof value === 'string' ? [value]
  : typeof value === 'object' && value !== null ? Object.values(value).flatMap(texts) : [];

test('every broken shape stays visible, reachable and unchanged', async t => {
  let seed = 7;
  const pick = <T>(list: readonly T[]) => list[(seed = (seed * 48271) % 2147483647) % list.length];
  const samples: unknown[] = [...junk, undefined];
  for (let i = 0; i < 160; i++) {
    let value: unknown = structuredClone(i % 3 ? sheet : {...reviewed, characters: sheet.characters});
    for (let step = 0; step <= i % 4; step++) {
      const path = pick([...paths(value)]);
      const target = valueAt(value, path);
      if (Array.isArray(target) && i % 2) value = withValue(value, path, [...target, ...Array(i % 15).fill(pick(junk))]);
      else if (typeof target === 'object' && target !== null && !Array.isArray(target)) value = withValue(value, path, {...target, [`odd/${i}`]: pick(junk)});
      else value = withValue(value, path, structuredClone(pick(junk)));
    }
    samples.push(value);
  }
  for (const value of samples) {
    const before = JSON.stringify(value);
    const form = mount(t, value);
    const label = before?.slice(0, 300);
    assert.deepEqual(form.dirty, [false], label);
    renderToStaticMarkup(React.createElement(InfographicForm, {...form.props}));

    // Nothing is dropped from view: each text is in a control or in the raw value beside its fix.
    const seen = new Set(form.elements().flatMap(item => [
      item.props.type === 'radio' && !item.props.checked ? undefined : item.props.value,
      item.type === 'code' || item.type === 'p' ? item.text : undefined,
    ]));
    const raw = [...seen].filter(item => typeof item === 'string').join('\n');
    for (const text of texts(value)) {
      assert.ok(seen.has(text) || raw.includes(`“${text}”`) || raw.includes(JSON.stringify(text)), `${text} is hidden in ${label}`);
    }

    const issues = validateInfographic(value ?? {});
    if (issues.length) {
      if (form.button(/to (fix|fill in)$/).props['aria-expanded'] === false) form.press(/to (fix|fill in)$/);
      for (const issue of issues) {
        const link = `${describePath(issue.path)} ${explainIssue(issue)}`;
        form.elements().find(item => item.type === 'button' && item.text === link).props.onClick();
        const found = form.focused.at(-1);
        assert.ok(issue.path === found || (found !== '(form)' && issue.path.startsWith(found) && !has(form.elements(), issue.path)), `${issue.path} led to ${found} for ${label}`);
      }
    }
    assert.equal(JSON.stringify(value), before, 'looking at it changes nothing');

    if (value === undefined || value === null || (typeof value === 'object' && !Array.isArray(value))) {
      const old = valueAt(value, ['imageCaption']);
      if (old !== undefined && typeof old !== 'string') continue;
      form.type('/imageCaption', 'A new caption');
      await form.save();
      assert.deepEqual(form.saves, [{...(value as object), imageCaption: 'A new caption'}], label);
    }
  }
});

test('the offered fixes lead a badly shaped reply to a valid sheet without a rewrite', async t => {
  const form = mount(t, [{
    kind: 'sentence', source: '狐が走る。', translation: 'A fox runs.', confidence: 0.9,
    words: [{text: '走る', meaning: 'run'}, '狐'], characters: {text: '狐', meaning: 'fox', kun: 'きつね', on: [null, 'コ']},
    grammar: [{text: '走る', explanation: 'x', parent: 0}], layout: {theme: 'night'},
  }]);
  form.press('Take it out of the list');
  form.press('Use as Meaning');
  assert.match(form.status(), /Moved “translation” to Meaning/);
  form.press('Undo');
  assert.equal(form.at('/meaning').props.value, '', 'Undo takes back both halves of a move');
  form.press('Use as Meaning');
  form.press('Remove');
  form.press('Use as Japanese');
  form.type('/words/1/meaning', 'fox');
  form.press('Put in sentence order');
  form.press('Make it a list');
  form.press('Make it a list');
  form.press('Remove Kanji 1 · On reading 1');
  form.press('Make it a main point');
  form.press('Use Auto');
  assert.match(form.text(), /Nothing to fix/);
  await form.save();
  assert.deepEqual(form.saves, [{
    kind: 'sentence', source: '狐が走る。', meaning: 'A fox runs.', words: [{text: '狐', meaning: 'fox'}, {text: '走る', meaning: 'run'}],
    characters: [{text: '狐', meaning: 'fox', kun: ['きつね'], on: ['コ']}], grammar: [{text: '走る', explanation: 'x'}],
  }]);
  assert.deepEqual(validateInfographic(form.saves[0]), []);
});
