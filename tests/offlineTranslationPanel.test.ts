import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TRANSLATION_PACK_ID, type LanguagePackProgress } from '../renderer/utils/languagePacks';
import { deferred, flushPromises, HookHost, loadHooks } from './helpers/reactHookHost';
import { liveTranslationDelay } from '../renderer/hooks/useOfflineDraft';

function elements(node: React.ReactNode, tag: string): React.ReactElement<any>[] {
  if (!React.isValidElement(node)) return [];
  const { children, onPress } = node.props as { children?: React.ReactNode; onPress?: () => void };
  if (node.type === tag || (tag === 'button' && onPress)) return [node];
  return React.Children.toArray(children).flatMap(child => elements(child, tag));
}

function panel(t: TestContext, ...replies: unknown[]) {
  return studyPanel(t, {}, ...replies);
}

function studyPanel(t: TestContext, tauriCore: object, ...replies: unknown[]) {
  const host = new HookHost();
  const { LearnStudyPanel } = loadHooks<typeof import('../renderer/components/Learn/LearnStudyPanel')>(
    'renderer/components/Learn/LearnStudyPanel.tsx', host, tauriCore,
  );
  const globals = globalThis as Record<string, any>;
  const previous = globals.window;
  const calls: unknown[][] = [];
  let frame: () => void;
  globals.window = {
    miteiruStore: { get: async (_key: string, fallback: unknown) => fallback, set: async () => {} },
    requestAnimationFrame: (callback: () => void) => { frame = callback; return 1; },
    cancelAnimationFrame: () => {},
    backend: { invoke: async (...args: unknown[]) => {
      calls.push(args);
      const reply = replies.shift();
      if (reply instanceof Error) throw reply;
      return reply;
    } },
  };
  t.after(() => {
    host.dispose();
    if (previous === undefined) delete globals.window;
    else globals.window = previous;
  });
  const analyzed: string[] = [];
  const noop = () => {};
  const props = {
    lang: 'ja', languageLoaded: true, openRouterApiKey: '', openRouterModel: '',
    onOpenSettings: noop, onLookup: noop,
    onMoveToAnalyzer: (text: string) => analyzed.push(text),
  };
  const read = () => host.render(() => LearnStudyPanel(props) as React.ReactElement);
  const html = () => renderToStaticMarkup(read());
  const field = () => elements(read(), 'textarea')[0].props;
  const press = (label: string) => {
    const button = elements(read(), 'button').find(({props}) => (props['aria-label'] ?? props.children) === label);
    assert.ok(button && !button.props.disabled, `Expected an enabled ${label} button`);
    return button.props.onPress();
  };
  const edit = (value: string) => field().onChange({ target: { value } });
  const enter = (isComposing = false) => field().onKeyDown({
    key: 'Enter', ctrlKey: true, nativeEvent: { isComposing }, preventDefault: noop,
  });
  return { props, calls, analyzed, read, html, field, edit, enter, press, paint: () => frame() };
}

// Hold the native command open while the real pack hook and panel process progress events.
function downloadablePanel(t: TestContext) {
  const id = TRANSLATION_PACK_ID;
  const pack = {id, title: 'English → Japanese', bytes: 85 * 1024 * 1024, languages: [], plugins: []};
  const requests: string[][] = [];
  let installed = false;
  let job: ReturnType<typeof deferred<void>>;
  let report: (progress: LanguagePackProgress) => void;
  const core = {
    Channel: class {},
    async invoke(command: string, args: {id: string; path: string; onProgress: {onmessage: typeof report}}) {
      if (command === 'langpack_status') return {
        manifestFound: true, running: [], packs: [{...pack, state: installed ? 'installed' : 'missing'}],
      };
      if (command === 'dialog_open') return ['translator.mtrpack'];
      requests.push([command, args.id ?? args.path]);
      if (command === 'langpack_cancel') {
        job.reject(new Error('ECANCELED'));
        return;
      }
      assert.ok(command === 'langpack_install' || command === 'langpack_install_file');
      report = args.onProgress.onmessage;
      job = deferred<void>();
      await job.promise;
      installed = true;
      return pack;
    },
  };
  return {
    ...studyPanel(t, core, false, 'また明日。'),
    requests,
    progress: (phase: LanguagePackProgress['phase']) => report({id, phase, done: 1, total: 2}),
    finish: () => job.resolve(),
    fail: () => job.reject(new Error('ECHECKSUM')),
  };
}

for (const hasKey of [false, true]) {
  test(`Study downloads the translator and enables it immediately ${hasKey ? 'with' : 'without'} an AI key`, async t => {
    const ui = downloadablePanel(t);
    if (hasKey) {
      ui.props.openRouterApiKey = 'test-key';
      ui.props.openRouterModel = 'test-model';
    }
    ui.read();
    await flushPromises();
    ui.edit('See you tomorrow.');
    assert.match(ui.html(), /Download offline translator.*85 MB.*Install from file/);
    assert.doesNotMatch(ui.html(), /Translate offline|OFFLINE_TRANSLATION/);
    const pending = ui.press('Download offline translator');
    assert.deepEqual(ui.requests, [['langpack_install', TRANSLATION_PACK_ID]]);
    ui.progress('download');
    assert.match(ui.html(), /<progress.*Offline translator.*45%.*Cancel/);
    ui.progress('install');
    assert.match(ui.html(), /Installing…/);
    ui.finish();
    await pending;
    assert.match(ui.html(), /See you tomorrow\..*Translate offline/);
    assert.doesNotMatch(ui.html(), /Download offline translator|<progress/);
    assert.equal(/Translate with AI<\/button>/.test(ui.html()), hasKey);
    assert.deepEqual(ui.calls, [['translation:offline-ready']]);
    await ui.press('Translate offline');
    assert.deepEqual(ui.calls[1], ['translation:offline', 'See you tomorrow.']);
    assert.match(ui.html(), /また明日。/);
  });
}

test('Study cancels an in-flight download and can recover from a damaged retry by installing a file', async t => {
  const ui = downloadablePanel(t);
  ui.read();
  await flushPromises();
  ui.edit('Keep my draft.');
  const first = ui.press('Download offline translator');
  await ui.press('Cancel');
  await first;
  assert.deepEqual(ui.requests[1], ['langpack_cancel', TRANSLATION_PACK_ID]);
  assert.doesNotMatch(ui.html(), /role="alert"|<progress/);
  const retry = ui.press('Download offline translator');
  ui.fail();
  await retry;
  assert.match(ui.html(), /role="alert".*download was damaged/);
  const fromFile = ui.press('Install from file');
  await flushPromises();
  assert.deepEqual(ui.requests.at(-1), ['langpack_install_file', 'translator.mtrpack']);
  ui.progress('install');
  assert.match(ui.html(), /Installing…/);
  assert.doesNotMatch(ui.html(), /Cancel|role="alert"/);
  ui.finish();
  await fromFile;
  assert.match(ui.html(), /Keep my draft\..*Translate offline/);
});

test('manual submit beats the live timer, needs no key and times the rendered result', async t => {
  const ui = panel(t, true, '明日また会おうね。');
  ui.read();
  await flushPromises();
  ui.edit('  See you tomorrow. ');
  ui.enter(true);
  assert.deepEqual(ui.calls, [['translation:offline-ready']]);
  ui.enter();
  ui.enter();
  await flushPromises();
  assert.deepEqual(ui.calls[1], ['translation:offline', 'See you tomorrow.']);
  assert.equal(ui.calls.length, 2);
  assert.match(ui.html(), /明日また会おうね。.*Copy.*Open in Read/);
  ui.paint();
  assert.match(ui.html(), /\d+ ms/);
  elements(ui.read(), 'button').find(button => button.props.children === 'Open in Read')!.props.onClick();
  assert.deepEqual(ui.analyzed, ['明日また会おうね。']);
});

const settleDraft = () => new Promise(resolve => setTimeout(resolve, liveTranslationDelay + 35));

test('fast typing only translates the last draft locally and backspace uses the cache immediately', async t => {
  const ui = panel(t, true, 'こんにちは。', 'こんにちは！');
  ui.props.openRouterApiKey = 'test-key';
  ui.props.openRouterModel = 'test-model';
  ui.read();
  await flushPromises();
  for (const draft of ['H', 'He', 'Hel', 'Hell', 'Hello']) {
    ui.edit(draft);
    ui.read();
  }
  assert.equal(ui.calls.length, 1);
  await settleDraft();
  assert.match(ui.html(), /こんにちは。/);
  ui.edit('Hello!');
  assert.doesNotMatch(ui.html(), /こんにちは。/);
  await settleDraft();
  assert.match(ui.html(), /こんにちは！/);
  ui.edit('  Hello ');
  assert.match(ui.html(), /こんにちは。.*Cached/);
  await settleDraft();
  assert.deepEqual(ui.calls.slice(1), [['translation:offline', 'Hello'], ['translation:offline', 'Hello!']]);
});

test('a busy worker takes only the newest waiting draft and an obsolete error stays hidden', async t => {
  const slow = deferred<string>();
  const ui = panel(t, true, slow.promise, 'お先に。');
  ui.read();
  await flushPromises();
  ui.edit('Go');
  ui.enter();
  for (const draft of ['Go a', 'Go ahead', 'Go ahead.']) {
    ui.edit(draft);
    ui.read();
    await settleDraft();
    assert.equal(ui.calls.length, 2);
  }
  slow.reject(new Error('obsolete'));
  await flushPromises();
  assert.deepEqual(ui.calls.slice(1), [['translation:offline', 'Go'], ['translation:offline', 'Go ahead.']]);
  assert.match(ui.html(), /お先に。/);
  assert.doesNotMatch(ui.html(), /obsolete/);
});

test('IME composition, empty input, the length limit and manual mode stop the timer', async t => {
  const ui = panel(t, true, 'いいよ。');
  ui.read();
  await flushPromises();
  ui.field().onCompositionStart();
  ui.edit('O');
  ui.read();
  await settleDraft();
  ui.field().onCompositionEnd();
  ui.read();
  for (const draft of [' ', 'x'.repeat(501), 'OK']) {
    ui.edit(draft);
    ui.read();
    if (draft === 'OK') {
      const toggle = elements(ui.read(), 'input').find(item => item.props.type === 'checkbox')!;
      assert.equal(toggle.props.checked, true);
      await toggle.props.onChange({currentTarget: {checked: false}});
      await flushPromises();
      ui.read();
    }
    await settleDraft();
  }
  assert.deepEqual(ui.calls, [['translation:offline-ready']]);
  ui.enter();
  await flushPromises();
  assert.match(ui.html(), /いいよ。/);
});

test('Translate keeps the draft and actions outside the folded OpenRouter options', async t => {
  const ui = panel(t, true);
  ui.read();
  await flushPromises();
  ui.edit('See you tomorrow.');
  assert.match(ui.html(), /Translate offline.*Word by word · Offline.*<details[^>]*>.*OpenRouter.*No API key.*Open settings/);
  assert.doesNotMatch(ui.html(), /Translation practice|Inbox|Hide translation panel/);
  ui.props.openRouterApiKey = 'private-key';
  ui.props.openRouterModel = 'test-model';
  const html = ui.html();
  assert.match(html, /See you tomorrow\..*Translate offline.*Translate with AI<\/button>.*<details[^>]*>.*Key added.*Grammar notes.*<\/details>/);
  assert.doesNotMatch(html, /private-key|<details[^>]* open/);
});

test('shared AI input retains long text and an older offline reply cannot replace the new translation', async t => {
  const first = deferred<string>();
  const ui = panel(t, true, first.promise, '新しい。');
  ui.props.openRouterApiKey = 'test-key';
  ui.read();
  await flushPromises();
  assert.equal(elements(ui.read(), 'textarea').length, 1);
  ui.edit('a'.repeat(501));
  ui.enter();
  assert.match(ui.html(), /500 characters.*Translate with AI/);
  assert.equal(ui.calls.length, 1);
  ui.edit('Old');
  ui.enter();
  ui.edit('New');
  ui.enter();
  await flushPromises();
  first.resolve('古い。');
  await flushPromises();
  assert.match(ui.html(), /新しい。/);
  assert.doesNotMatch(ui.html(), /古い。/);
});

test('only Japanese checks for the optional installation and missing files show setup instructions', async t => {
  const ui = panel(t, false);
  ui.props.lang = 'yue';
  assert.doesNotMatch(ui.html(), /Translate offline|OFFLINE_TRANSLATION/);
  assert.equal(ui.calls.length, 0);
  ui.props.lang = 'ja';
  ui.read();
  await flushPromises();
  assert.match(ui.html(), /docs\/OFFLINE_TRANSLATION\.md/);
  assert.doesNotMatch(ui.html(), /Translate offline/);
  assert.match(ui.html(), /textarea.*Word by word · Offline/);
});

test('a local failure keeps the English sentence available for retry without a network fallback', async t => {
  const ui = panel(t, true, new Error('Offline translation timed out.'), '待って。');
  ui.read();
  await flushPromises();
  ui.edit('Wait.');
  ui.enter();
  await flushPromises();
  assert.match(ui.html(), /Wait\..*Offline translation timed out/);
  ui.enter();
  await flushPromises();
  assert.match(ui.html(), /待って。/);
  assert.doesNotMatch(ui.html(), /timed out/);
  assert.deepEqual(ui.calls.slice(1), [['translation:offline', 'Wait.'], ['translation:offline', 'Wait.']]);
});
