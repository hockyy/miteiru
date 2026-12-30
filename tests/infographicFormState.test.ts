import assert from 'node:assert/strict';
import {test} from 'node:test';
import {validateInfographic, type InfographicContent, type Issue} from '../main/infographic/model';
import {
  describePath, explainIssue, inSentenceOrder, keysOf, makesLoop, moveRow, pointer, receiveContent, removeAt, repairsFor,
  sameJson, startForm, valueAt, withValue,
} from '../renderer/components/Learn/InfographicFormState';

const sheet: InfographicContent = {
  kind: 'sentence', source: '狐と狐が走る。', meaning: 'Two foxes run.',
  words: [{text: '狐', meaning: 'fox'}, {text: '走る', meaning: 'run'}],
  characters: [{text: '狐', meaning: 'fox', kun: ['きつね']}],
};
const freeze = <T>(value: T): T => {
  if (typeof value === 'object' && value !== null) Object.values(Object.freeze(value)).forEach(freeze);
  return value;
};
const issueAt = (draft: unknown, path: string): Issue => {
  const issue = validateInfographic(draft).find(item => item.path === path);
  assert.ok(issue, `no issue at ${path}`);
  return issue;
};
const repair = (draft: unknown, path: string, label: string) => {
  const fixes = repairsFor(freeze(draft), issueAt(draft, path));
  const fix = fixes.find(item => item.label === label);
  assert.ok(fix, `${label} not in ${fixes.map(item => item.label)}`);
  return fix.draft;
};

test('paths survive a round trip, including keys with slashes and tildes', () => {
  for (const path of [[], ['words', 0, 'text'], ['a/b', '~1', '~']]) assert.deepEqual(keysOf(pointer(path)), path.map(String));
  assert.equal(valueAt({'a/b': {'~1': 5}}, keysOf('/a~1b/~01')), 5);
  assert.equal(valueAt({}, ['toString']), undefined);
  assert.equal(valueAt('text', ['length']), undefined);
});

test('an edit copies only its own branch and leaves every other value alone', () => {
  const draft = freeze({...sheet, extra: {any: [null]}, layout: 'loud'});
  const next = withValue(draft, ['words', 1, 'meaning'], 'to run') as typeof draft;
  assert.deepEqual(next, {...draft, words: [draft.words[0], {text: '走る', meaning: 'to run'}]});
  assert.equal(next.extra, draft.extra);
  assert.equal(next.words[0], draft.words[0]);
  assert.equal(withValue(draft, ['layout', 'theme'], 'sun'), draft, 'a wrong value is not replaced from below');
});

test('a blank optional field is absent, and an optional section goes with its last entry', () => {
  assert.deepEqual(withValue({memory: 'x'}, ['memory'], undefined), {});
  assert.deepEqual(withValue({}, ['layout', 'theme'], 'ink'), {layout: {theme: 'ink'}});
  assert.deepEqual(withValue({layout: {theme: 'ink'}}, ['layout', 'theme'], undefined), {});
  assert.deepEqual(withValue({characters: [{kun: ['き']}]}, ['characters', 0, 'kun', 0], undefined), {characters: [{}]});
  assert.deepEqual(withValue({words: [{text: '狐'}]}, ['words', 0, 'text'], undefined), {words: [{}]}, 'a cleared row stays');
  assert.deepEqual(withValue({review: {attempt: 'あ', edits: [{}]}}, ['review', 'edits', 0], undefined),
    {review: {attempt: 'あ', edits: []}}, 'a required list stays');
  assert.deepEqual(withValue(undefined, ['words', 0], {}), {words: [{}]});
});

test('comparing drafts ignores key order only', () => {
  assert.ok(sameJson({a: 1, b: [{c: 2, d: null}]}, {b: [{d: null, c: 2}], a: 1}));
  for (const [a, b] of [[{a: undefined}, {b: undefined}], [[1, 2], [2, 1]], [[], {}], [null, undefined], ['1', 1], [{a: 1}, {a: 1, b: 2}]]) {
    assert.equal(sameJson(a, b), false);
  }
});

test('grammar links follow their entries when rows move or disappear', () => {
  const row = (text: string, parent?: unknown) => ({text, explanation: 'x', ...(parent !== undefined && {parent})});
  const draft = freeze({grammar: [row('a'), row('b', 0), row('c', 1), row('d', 1), row('e', 9), row('f', 'b')]});
  const links = (value: unknown) => (valueAt(value, ['grammar']) as {text: string; parent?: unknown}[]).map(({text, parent}) => [text, parent]);
  assert.deepEqual(links(removeAt(draft, ['grammar', 1])), [['a', undefined], ['c', 0], ['d', 0], ['e', 9], ['f', 'b']]);
  assert.deepEqual(links(removeAt(draft, ['grammar', 0])), [['b', undefined], ['c', 0], ['d', 0], ['e', 9], ['f', 'b']]);
  assert.deepEqual(links(moveRow(draft, ['grammar'], 0, 2)), [['b', 2], ['c', 0], ['a', undefined], ['d', 0], ['e', 9], ['f', 'b']]);
  assert.equal(moveRow(draft, ['grammar'], 0, 6), draft);
  assert.deepEqual(removeAt({grammar: [row('a')]}, ['grammar', 0]), {});
  // A pair that names each other must not turn into an entry that is part of itself.
  assert.deepEqual(links(removeAt({grammar: [row('a', 1), row('b', 0)]}, ['grammar', 0])), [['b', undefined]]);
  assert.deepEqual(links(removeAt({grammar: [row('a', 0), row('b')]}, ['grammar', 1])), [['a', 0]], 'an unrelated loop is still reported');
  const rows = [row('a'), row('b', 0), row('c', 1)];
  assert.deepEqual([0, 1, 2].map(parent => makesLoop(rows, 0, parent)), [true, true, true]);
  assert.deepEqual([0, 1, 2].map(parent => makesLoop(rows, 2, parent)), [false, false, true]);
  assert.equal(makesLoop([row('a', 1), row('b', 0), row('c')], 2, 0), false, 'an existing loop ends the search');
});

test('sentence order is offered only when it makes every word match', () => {
  const word = (text: string) => ({text, meaning: 'x'});
  const texts = (value: unknown) => (valueAt(value, ['words']) as {text: string}[] | undefined)?.map(row => row.text);
  assert.deepEqual(texts(inSentenceOrder({...sheet, words: ['走る', '狐', '狐'].map(word)})), ['狐', '狐', '走る']);
  assert.equal(inSentenceOrder({...sheet, words: ['走る', '猫'].map(word)}), undefined);
  assert.equal(inSentenceOrder({...sheet, words: ['狐と狐', '狐'].map(word)}), undefined, 'overlaps need the learner');
  assert.equal(inSentenceOrder({...sheet, words: [word('走る'), null]}), undefined);
  assert.equal(inSentenceOrder({...sheet, words: 'x'}), undefined);
});

test('names and explains each issue in the learner’s words', () => {
  assert.deepEqual(['', '/words', '/words/1/meaning', '/characters/0/kun/2', '/characters/0/text', '/layout/theme',
    '/review/edits/0/before', '/a~1b', '/toString', '/text', '/words/0/theme'].map(describePath),
  ['Sheet', 'Word links', 'Word 2 · Meaning', 'Kanji 1 · Kun reading 3', 'Kanji 1 · Character', 'Look · Color',
    'Review · Change 1 · You wrote', 'a/b', 'toString', 'text', 'Word 1 · theme'], 'unsupported fields keep their own names');
  const bad = {...sheet, reading: 'kitsune', words: [{text: '猫', meaning: 5}], characters: [{text: '犬', meaning: 'dog', on: ['いぬ'], jyutping: ['gau']}]};
  const text = (path: string) => explainIssue(issueAt(bad, path));
  assert.match(text('/reading'), /hiragana or katakana/);
  assert.match(text('/words/0/text'), /sentence doesn’t have this/);
  assert.match(text('/words/0/meaning'), /should be text/);
  assert.match(text('/characters/0/text'), /kanji isn’t in the Japanese/);
  assert.match(text('/characters/0/on/0'), /katakana, like/);
  assert.match(text('/characters/0/jyutping/0'), /tone number/);
  assert.equal(explainIssue({path: '/x', code: 'future', expected: '', message: 'Something new.'}), 'Something new.');
  assert.equal(explainIssue(issueAt({...sheet, meaning: 'x'.repeat(161)}, '/meaning')), 'Shorten this text from 161 to 160 characters or fewer.');
});

test('each fix changes one value and keeps what the learner or assistant wrote', () => {
  const untitled = withValue({...sheet, translation: 'Two foxes run.'}, ['meaning'], undefined);
  assert.deepEqual(repair(untitled, '/translation', 'Use as Meaning'), {...sheet});
  assert.deepEqual(repair({...sheet, extra: 1}, '/extra', 'Remove'), sheet);
  assert.deepEqual(repairsFor({...sheet, extra: 'text'}, issueAt({...sheet, extra: 'text'}, '/extra')).map(fix => fix.label), ['Remove']);
  assert.deepEqual(repair({...sheet, memory: 5}, '/memory', 'Use “5”'), {...sheet, memory: '5'});
  assert.deepEqual(repair({...sheet, words: sheet.words[0]}, '/words', 'Make it a list'), {...sheet, words: [sheet.words[0]]});
  assert.deepEqual(repair({...sheet, words: ['狐']}, '/words/0', 'Use as Japanese'), {...sheet, words: [{text: '狐'}]});
  assert.deepEqual(repair({...sheet, words: [null]}, '/words/0', 'Clear'), {...sheet, words: [{}]});
  assert.deepEqual(repair([sheet], '', 'Take it out of the list'), sheet);
  assert.deepEqual(repair('text', '', 'Start with empty fields'), {});
  assert.deepEqual(repair({...sheet, meaning: 'Two\r\n foxes\u200b run.'}, '/meaning', 'Remove line breaks'), sheet);
  assert.deepEqual(repair({...sheet, memory: '狐が　走る\n。 A  fox'}, '/memory', 'Remove line breaks'), {...sheet, memory: '狐が　走る。 A  fox'});
  assert.deepEqual(repair({...sheet, memory: ''}, '/memory', 'Leave it out'), sheet);
  assert.deepEqual(repair({...sheet, layout: {theme: 'night'}}, '/layout/theme', 'Use Auto'), sheet);
  assert.deepEqual(repair({...sheet, grammar: [{text: '狐', explanation: 'x', parent: 4}]}, '/grammar/0/parent', 'Make it a main point'),
    {...sheet, grammar: [{text: '狐', explanation: 'x'}]});
  assert.deepEqual(repairsFor({...sheet, meaning: ''}, issueAt({...sheet, meaning: ''}, '/meaning')), [], 'a needed blank has no shortcut');
  assert.deepEqual(repairsFor({...sheet, meaning: 'https://x.test'}, issueAt({...sheet, meaning: 'https://x.test'}, '/meaning')), []);
});

test('a newer version never replaces unsaved edits, and an echo of our own save is not a conflict', () => {
  const clean = startForm(sheet);
  assert.equal(receiveContent(clean, structuredClone(sheet)), clean, 'the same content in a new object');
  const newer = {...sheet, meaning: 'Foxes run.'};
  assert.deepEqual(receiveContent(clean, newer).draft, newer);
  const mine = {...clean, draft: {...sheet, meaning: 'Mine'}};
  assert.deepEqual(receiveContent(mine, newer), {...mine, incoming: {content: newer}});
  assert.equal(receiveContent({...mine, incoming: {content: newer}}, sheet).incoming, undefined);
  const saved = receiveContent({...mine, sent: {value: {...sheet, meaning: 'Min'}}}, {...sheet, meaning: 'Min'});
  assert.deepEqual([saved.base, saved.draft, saved.incoming], [{...sheet, meaning: 'Min'}, mine.draft, undefined]);
});

test('unsafe content is refused before anything walks it', () => {
  const cycle: Record<string, unknown> = {};
  cycle.self = cycle;
  let touched = false;
  for (const content of [cycle, {words: new Array(2 ** 31)}, JSON.parse('{"__proto__": 1}'), {get meaning() { touched = true; return ''; }}, () => 1]) {
    const form = startForm(content);
    assert.ok(form.blocked);
    assert.equal(form.draft, undefined);
    assert.ok(receiveContent(startForm(sheet), content).blocked);
    assert.deepEqual(receiveContent({...startForm(sheet), draft: {}}, content).draft, {}, 'edits stay');
  }
  assert.equal(touched, false);
  for (const blank of [null, undefined]) assert.deepEqual([startForm(blank).blocked, startForm(blank).draft], [undefined, undefined]);
});
