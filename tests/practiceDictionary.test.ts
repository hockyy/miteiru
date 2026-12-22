import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import React from 'react';
import { renderToStaticMarkup as html } from 'react-dom/server';
import { PracticeReview } from '../renderer/components/Learn/PracticeReview';
import { parsePracticeFeedback } from '../renderer/utils/translationPractice';
import { deferred, flushPromises, HookHost, loadHooks } from './helpers/reactHookHost';

function elements(node: React.ReactNode, tag: string): React.ReactElement<any>[] {
  if (!React.isValidElement<any>(node)) return [];
  if (node.type === tag) return [node];
  const { children } = node.props as { children?: React.ReactNode };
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

test('a learner can open the offline dictionary before submitting a study-language sentence', t => {
  const { host, onLookup, calls } = setup(t);
  const { TranslationPractice } = loadHooks<typeof import('../renderer/components/Learn/TranslationPractice')>(
    'renderer/components/Learn/TranslationPractice.tsx', host,
  );
  const noop = () => {};
  const submissions: unknown[] = [];
  const read = () => host.render(() => TranslationPractice({
    open: true, view: 'practice', lang: 'ja', selectedLine: '', openRouterApiKey: '', openRouterModel: '',
    onLookup, onClose: noop, onView: noop, onOpenSettings: noop, onMoveToAnalyzer: noop,
    inbox: { items: [], otherCount: 0, error: '', loading: false, saving: false,
      enqueue: async item => { submissions.push(item); return true; }, remove: async () => true },
  }));
  const buttons = () => elements(read(), 'button').map(button => button.props);
  const dictionary = () => buttons().find(button => 'aria-expanded' in button);
  const input = (index: number) => elements(read(), 'textarea')[index].props;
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
