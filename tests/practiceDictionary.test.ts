import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import React from 'react';
import { renderToStaticMarkup as html } from 'react-dom/server';
import { PracticeInbox } from '../renderer/components/Learn/PracticeInbox';
import { PracticeReview } from '../renderer/components/Learn/PracticeReview';
import { parsePracticeFeedback, parseWordMap } from '../renderer/utils/translationPractice';
import { deferred, flushPromises, HookHost, loadHooks } from './helpers/reactHookHost';

function elements(node: React.ReactNode, tag: string | ((props: any) => boolean)): React.ReactElement<any>[] {
  if (!React.isValidElement<any>(node)) return [];
  const { children, onPress } = node.props as { children?: React.ReactNode; onPress?: () => void };
  if (typeof tag === 'function' ? tag(node.props) : node.type === tag || (tag === 'button' && onPress)) return [node];
  return React.Children.toArray(children).flatMap(child => elements(child, tag));
}

function setup(t: TestContext, ...replies: unknown[]) {
  const host = new HookHost();
  const { PracticeDictionary, WordMappings } = loadHooks<typeof import('../renderer/components/Learn/PracticeDictionary')>(
    'renderer/components/Learn/PracticeDictionary.tsx', host,
  );
  const globals = globalThis as Record<string, any>;
  const previous = globals.window;
  const calls: any[][] = [];
  globals.window = { backend: { invoke: async (...args: unknown[]) => {
    calls.push(args);
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    return reply;
  } } };
  t.after(() => {
    host.dispose();
    if (previous === undefined) delete globals.window;
    else globals.window = previous;
  });
  const lookups: string[] = [];
  const onLookup = (word: string) => lookups.push(word);
  const dictionary = (text: string, lang = 'ja') => host.render(() => PracticeDictionary({ text, lang, onLookup }));
  return { host, dictionary, WordMappings, onLookup, lookups, calls };
}

test('an accepted translation keeps notes anchored only to the original attempt', () => {
  const feedback = parsePracticeFeedback(JSON.stringify({
    correct: true, explanation: 'Good work.',
    changes: [{ original: 'went', kind: 'grammar', explanation: 'Correct past tense.' }],
  }), '学校へ行った。', 'I went to school.')!;
  const markup = html(React.createElement(PracticeReview, {
    feedback, sourceLang: 'ja', targetLang: 'en', onLookup: () => {}, onMoveToAnalyzer: () => {},
  }));
  assert.match(markup, /aria-label="went · Grammar · Note 1"/);
  assert.doesNotMatch(markup, /line-through|<del/);
});

function practicePane(t: TestContext) {
  const { host, onLookup, calls } = setup(t);
  const { TranslationPractice } = loadHooks<typeof import('../renderer/components/Learn/TranslationPractice')>(
    'renderer/components/Learn/TranslationPractice.tsx', host,
  );
  const noop = () => {};
  const submissions: unknown[] = [];
  const views: string[] = [];
  const props: React.ComponentProps<typeof TranslationPractice> = {
    open: true, view: 'practice', lang: 'ja', selectedLine: '', openRouterApiKey: '', openRouterModel: '',
    onLookup, onView: view => views.push(view), onOpenSettings: noop, onMoveToAnalyzer: noop,
    inbox: { items: [], otherCount: 0, error: '', loading: false, saving: false, queuedId: '', queueTry: async () => null,
      enqueue: async item => { submissions.push(item); return true; }, remove: async () => true },
  };
  const read = () => host.render(() => TranslationPractice(props));
  const buttons = () => elements(read(), 'button').map(button => button.props);
  const input = (index: number) => elements(read(), 'textarea')[index].props;
  return { read, props, calls, submissions, views, buttons, input };
}

test('a learner can open the offline dictionary before submitting a study-language sentence', t => {
  const { calls, submissions, buttons, input } = practicePane(t);
  const dictionary = () => buttons().find(button => 'aria-expanded' in button);
  assert.equal(dictionary(), undefined);
  buttons().find(button => button['aria-label'] === 'Switch to Japanese → English').onClick();
  assert.equal(dictionary().disabled, true);
  input(0).onChange({ target: { value: '本を買いました。' } });
  dictionary().onClick();
  assert.equal(dictionary()['aria-expanded'], true);
  input(1).onChange({ target: { value: 'I bought a book.' } });
  input(1).onKeyDown({ key: 'Enter', ctrlKey: true, nativeEvent: { keyCode: 229 } });
  assert.equal(dictionary()['aria-expanded'], true);
  input(0).onChange({ target: { value: '本を読んだ。' } });
  assert.equal(dictionary()['aria-expanded'], false);
  assert.deepEqual(submissions, []);
  assert.deepEqual(calls, []);
});

test('using a Read line preserves the other direction and asks before replacing an existing draft', t => {
  const { read, props, buttons, input } = practicePane(t);
  const useLine = () => buttons().find(b => b.title === props.selectedLine).onClick();
  const swap = () => buttons().find(b => b['aria-label']?.startsWith('Switch to')).onClick();
  const draft = () => [input(0).value, input(1).value];
  input(0).onChange({ target: { value: 'My cat.' } });
  input(1).onChange({ target: { value: '私の猫。' } });
  props.selectedLine = '雨が降っている。';
  useLine();
  assert.deepEqual(draft(), [props.selectedLine, '']);
  input(1).onChange({ target: { value: 'It’s raining.' } });
  swap();
  assert.deepEqual(draft(), ['My cat.', '私の猫。']);
  useLine();
  assert.deepEqual(draft(), [props.selectedLine, 'It’s raining.']);

  swap();
  props.open = false;
  assert.equal(read(), null);
  props.selectedLine = '晴れた。';
  props.open = true;
  useLine();
  assert.deepEqual(draft(), ['雨が降っている。', 'It’s raining.']);
  buttons().find(b => b.children === 'Keep draft').onClick();
  assert.deepEqual(draft(), ['雨が降っている。', 'It’s raining.']);
  useLine();
  buttons().find(b => b.children === 'Replace draft').onPress();
  assert.deepEqual(draft(), ['晴れた。', '']);
  swap();
  assert.deepEqual(draft(), ['My cat.', '私の猫。']);
});

test('Practice submits to Inbox without a key and ignores IME, repeat and saving shortcuts', async t => {
  const { props, input, submissions, views } = practicePane(t);
  input(0).onChange({ target: { value: 'My cat.' } });
  input(1).onChange({ target: { value: '私の猫。' } });
  const enter = { key: 'Enter', ctrlKey: true, nativeEvent: {}, preventDefault() {} };
  input(1).onKeyDown({ ...enter, nativeEvent: { isComposing: true } });
  input(1).onKeyDown({ ...enter, repeat: true });
  props.inbox.saving = true;
  assert.ok(input(0).readOnly && input(1).readOnly);
  input(1).onKeyDown(enter);
  assert.deepEqual(submissions, []);
  props.inbox.saving = false;
  input(1).onKeyDown(enter);
  await flushPromises();
  assert.deepEqual(submissions, [{
    lang: 'ja', toEnglish: false, type: 'check', level: 'Beginner', sentence: 'My cat.', attempt: '私の猫。',
  }]);
  assert.deepEqual(views, ['inbox']);
});

test('opening an inbox word map shows matches and returning to practice restores the unsubmitted attempt', t => {
  const { read, props, input, buttons, views } = practicePane(t);
  const sentence = 'My cat.';
  input(0).onChange({ target: { value: sentence } });
  input(1).onChange({ target: { value: 'my 猫' } });
  const feedback = parseWordMap(JSON.stringify({
    translation: '私の猫。', words: [{ source: 'cat', replacement: '猫', reading: 'ねこ', gloss: 'cat' }],
  }), sentence)!;
  props.view = 'inbox';
  props.inbox.items = [{
    id: 'one', createdAt: 1, type: 'map', lang: 'ja', toEnglish: false, level: 'Beginner',
    sentence, attempt: '', feedback,
  }];
  const inbox = elements(read(), p => p.inbox && p.onOpen)[0].props;
  assert.match(html(React.createElement(PracticeInbox, inbox)), /Ready.*Word by word.*My cat.*Review/);
  inbox.onOpen(props.inbox.items[0]);
  assert.deepEqual(views, ['practice']);
  props.view = 'practice';
  const review = elements(read(), p => !!p.feedback)[0].props;
  const markup = html(React.createElement(PracticeReview, review));
  assert.match(markup, /English words in sentence order.*猫.*ねこ/);
  assert.doesNotMatch(markup, /Your translation|Notes|my 猫/);
  buttons().find(b => React.Children.toArray(b.children).includes('Try translating')).onPress();
  assert.equal(input(1).value, 'my 猫');
});

test('offline dictionary keeps particles and manual definitions, batches glosses and opens the verb lemma', async t => {
  const { dictionary, calls, lookups } = setup(t, [
    { origin: '本', hiragana: 'ほん', userDictionaryMeaning: 'my book' },
    { origin: 'を', basicForm: 'を', hiragana: 'を', pos: '助詞-格助詞-一般' },
    { origin: '買いました', basicForm: '買う', hiragana: 'かいました', pos: '動詞-自立' },
    { origin: '。' },
  ], ['object marker', 'bought']);
  const read = () => dictionary('本を買いました。');
  assert.match(html(read()), /Looking up/);
  await flushPromises();
  const tree = read();
  assert.deepEqual(calls.map(call => call[0]), ['analyzeText', 'learningGlossesJapanese']);
  assert.deepEqual(calls[1][1].map(item => item.target), ['を', '買う']);
  assert.match(html(tree), /ほん.*my book.*object marker.*買いました.*かいました.*bought/);
  const buttons = elements(tree, 'button');
  assert.equal(buttons.length, 3);
  buttons[2].props.onClick();
  assert.deepEqual(lookups, ['買う']);
});

test('offline readings and definitions follow the current language and ignore a stale batch', async t => {
  const stale = deferred<string[]>();
  const { dictionary, calls } = setup(t,
    [{ origin: '書', jyutping: 'syu1' }], stale.promise,
    [{ origin: '书', pinyin: 'shū' }], ['book'],
    [{ origin: 'đi bộ', meaning: 'to go on foot' }], ['walk'],
    [{ origin: '書', jyutping: 'syu1' }], ['book'],
  );
  dictionary('書', 'yue');
  await flushPromises();
  dictionary('书', 'zh-CN');
  await flushPromises();
  stale.resolve(['stale']);
  await flushPromises();
  assert.match(html(dictionary('书', 'zh-CN')), /shū.*book/);
  dictionary('Đi bộ', 'vi');
  await flushPromises();
  assert.match(html(dictionary('Đi bộ', 'vi')), /đi bộ.*walk/);
  dictionary('書', 'yue');
  await flushPromises();
  assert.match(html(dictionary('書', 'yue')), /syu1.*book/);
  assert.deepEqual(calls.filter((_, i) => i % 2).map(call => call[0]),
    ['learningGlossesChinese', 'learningGlossesChinese', 'learningGlossesVietnamese', 'learningGlossesChinese']);
});

test('a dictionary failure can be retried and punctuation alone has no rows', async t => {
  const { dictionary, calls } = setup(t, new Error('Unavailable'), [{ origin: '！' }]);
  dictionary('！');
  await flushPromises();
  const error = dictionary('！');
  assert.match(html(error), /role="alert"/);
  elements(error, 'button')[0].props.onClick();
  dictionary('！');
  await flushPromises();
  assert.match(html(dictionary('！')), /No words/);
  assert.equal(calls.length, 2);
});

for (const toEnglish of [false, true]) {
  test(`aligned words preserve order, omissions, and split highlights when translating ${toEnglish ? 'to' : 'from'} English`, async t => {
    const { host, WordMappings, lookups, onLookup, calls } = setup(t, [
      { origin: '猫' }, { origin: 'が' }, { origin: '走って', basicForm: '走る' },
      { origin: '家' }, { origin: 'に' }, { origin: '帰った', basicForm: '帰る' },
    ]);
    const english = 'The cat ran home quickly.';
    const study = '猫が走って家に帰った。';
    const link = (word: string, phrase: string | string[], gloss: string, reading = '') => ({
      source: toEnglish ? phrase : word, replacement: toEnglish ? word : phrase, gloss, reading,
    });
    const words = [
      link('ran', ['走って', '帰った'], 'returned at a run', 'はしって かえった'),
      link('The', '', 'No article needed'), link('home', '家に', 'destination'), link('cat', '猫', 'cat'),
    ];
    const feedback = parsePracticeFeedback(JSON.stringify({
      correct: false, explanation: 'Try again', translation: toEnglish ? english : study, words,
    }), toEnglish ? study : english, 'draft')!;
    const read = () => host.render(() => WordMappings({ feedback, toEnglish, studyLang: 'ja', onLookup }));
    const rows = elements(read(), 'li');
    assert.deepEqual(rows.map(row => elements(row, 'strong')[0].props.children), ['The', 'cat', 'ran', 'home', 'quickly']);
    assert.match(html(rows[0]), /No separate equivalent.*No article needed/);
    assert.match(html(rows[4]), /No match provided/);
    assert.match(html(rows[2]), /はしって かえった.*returned at a run/);
    rows[2].props.onMouseEnter();
    assert.deepEqual(elements(read(), 'mark').map(el => el.props.children), ['走って', '帰った']);
    rows[2].props.onMouseLeave();
    assert.equal(elements(read(), 'mark').length, 0);
    rows[3].props.onFocus();
    assert.deepEqual(elements(read(), 'mark').map(el => el.props.children), ['家に']);
    assert.equal(calls.length, 0);
    await elements(rows[2], 'button')[1].props.onClick();
    assert.deepEqual(calls, [['analyzeText', study]]);
    assert.deepEqual(lookups, ['帰る']);
  });
}
