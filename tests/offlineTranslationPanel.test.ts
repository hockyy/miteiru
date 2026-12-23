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
  const infoCalls: unknown[][] = [];
  const info: Record<string, unknown> = {};
  const settings: Record<string, unknown> = {};
  let frame: () => void;
  globals.window = {
    miteiruStore: {
      get: async (key: string, fallback: unknown) => settings[key] ?? fallback,
      set: async (key: string, value: unknown) => { settings[key] = value; },
    },
    requestAnimationFrame: (callback: () => void) => { frame = callback; return 1; },
    cancelAnimationFrame: () => {},
    backend: { invoke: async (...args: unknown[]) => {
      const metadata = args[0] === 'translation:offline-info';
      (metadata ? infoCalls : calls).push(args);
      const reply = metadata ? info[String(args[1] ?? 'ja')] : replies.shift();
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
  const switchScript = (code: 'zh-CN' | 'zh-TW') => {
    const button = elements(read(), 'button').find(item => elements(item, 'span').some(el => el.props.lang === code));
    assert.ok(button, `No ${code} script option`);
    button.props.onClick();
  };
  const edit = (value: string) => field().onChange({ target: { value } });
  const enter = (isComposing = false) => field().onKeyDown({
    key: 'Enter', ctrlKey: true, nativeEvent: { isComposing }, preventDefault: noop,
  });
  return { props, calls, info, infoCalls, settings, analyzed, read, html, field, edit, enter, press, switchScript, paint: () => frame() };
}

// Hold the native command open while the real pack hook and panel process progress events.
function downloadablePanel(t: TestContext, id = TRANSLATION_PACK_ID, answer = 'また明日。', local = false) {
  const pack = {id, title: id, local, bytes: 85 * 1024 * 1024, languages: [], plugins: [], weightVersion: 'e3-30ebe73f'};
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
    ...studyPanel(t, core, false, answer),
    requests,
    progress: (phase: LanguagePackProgress['phase']) => report({id, phase, done: 1, total: 2}),
    finish: () => job.resolve(),
    fail: (message = 'ECHECKSUM') => job.reject(new Error(message)),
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

test('other languages skip local runtime checks and only Japanese shows setup instructions', async t => {
  const ui = panel(t, false);
  ui.props.lang = 'vi';
  assert.doesNotMatch(ui.html(), /Translate offline|OFFLINE_TRANSLATION/);
  assert.equal(ui.calls.length, 0);
  ui.props.lang = 'ja';
  ui.read();
  await flushPromises();
  assert.match(ui.html(), /docs\/OFFLINE_TRANSLATION\.md/);
  assert.doesNotMatch(ui.html(), /Translate offline/);
  assert.match(ui.html(), /textarea.*Word by word · Offline/);
});

test('a local Cantonese preview warms without text and translates into Read without an API key', async t => {
  const ui = panel(t, true, undefined, '聽日見。');
  ui.props.lang = 'yue';
  ui.read();
  await flushPromises();
  assert.match(ui.html(), /English → Cantonese.*Offline · Preview.*Translate offline/);
  assert.doesNotMatch(ui.html(), /Japanese|Word by word|Download offline translator|OFFLINE_TRANSLATION/);
  ui.edit(' See you tomorrow. ');
  elements(ui.read(), 'textarea')[0].props.onFocus();
  ui.enter(true);
  assert.deepEqual(ui.calls, [['translation:offline-ready', 'yue'], ['translation:offline-warm', 'yue']]);
  ui.enter();
  await flushPromises();
  assert.deepEqual(ui.calls[2], ['translation:offline', 'See you tomorrow.', 'yue']);
  assert.match(ui.html(), /role="status" lang="yue"[^>]*>聽日見。.*Copy.*Open in Read/);
  ui.paint();
  assert.match(ui.html(), /\d+ ms/);
  elements(ui.read(), 'button').find(button => button.props.children === 'Open in Read')!.props.onClick();
  assert.deepEqual(ui.analyzed, ['聽日見。']);
});

for (const [lang, name, id, answer] of [
  ['zh-CN', 'Mandarin', 'translation-en-zh-win-x64', '明天见。'],
  ['yue', 'Cantonese', 'translation-en-yue-win-x64', '聽日見。'],
]) {
  test(`Study offers a ${name} download and a file import without a key`, async t => {
    const ui = downloadablePanel(t, id, answer);
    ui.props.lang = lang;
    ui.read();
    await flushPromises();
    ui.edit('See you tomorrow.');
    assert.match(ui.html(), new RegExp(`English → ${name}.*Download offline translator.*85 MB.*Install from file.*names and quantities`));
    const pending = ui.press('Download offline translator');
    assert.deepEqual(ui.requests, [['langpack_install', id]]);
    ui.progress('download');
    assert.match(ui.html(), /<progress.*45%.*Cancel/);
    ui.progress('install');
    assert.match(ui.html(), /Installing…/);
    ui.finish();
    await pending;
    assert.match(ui.html(), /Offline · Preview.*See you tomorrow\..*Translate offline/);
    await ui.press('Translate offline');
    assert.match(ui.html(), new RegExp(`role="status" lang="${lang}"[^>]*>${answer}`));
  });

  test(`Study installs the local ${name} archive and translates the existing draft without a key`, async t => {
    const ui = downloadablePanel(t, id, answer, true);
    ui.props.lang = lang;
    ui.info[lang] = { version: 'e3-30ebe73f', modelSha256: '30ebe73f'.repeat(8) };
    ui.read();
    await flushPromises();
    ui.edit('See you tomorrow.');
    assert.match(ui.html(), new RegExp(`English → ${name}.*Model e3-30ebe73f.*Install offline translator.*85 MB`));
    assert.doesNotMatch(ui.html(), /Download offline translator|Install from file|Japanese|Word by word/);
    assert.deepEqual(ui.infoCalls, []);
    const pending = ui.press('Install offline translator');
    assert.deepEqual(ui.requests, [['langpack_install', id]]);
    assert.match(ui.html(), /Installing…/);
    ui.progress('install');
    assert.match(ui.html(), /Installing…/);
    ui.finish();
    await pending;
    await ui.press('Translate offline');
    assert.deepEqual(ui.calls, [['translation:offline-ready', lang], ['translation:offline', 'See you tomorrow.', lang]]);
    assert.deepEqual(ui.infoCalls, [['translation:offline-info', lang]]);
    assert.match(ui.html(), /Weights SHA-256 · 30ebe73f.*Model e3-30ebe73f/);
    assert.match(ui.html(), new RegExp(`role="status" lang="${lang}"[^>]*>${answer}`));
    elements(ui.read(), 'button').find(button => button.props.children === 'Open in Read')!.props.onClick();
    assert.deepEqual(ui.analyzed, [answer]);
  });
}

test('Study directs an incompatible translator file to Downloads and keeps the draft for retry', async t => {
  const id = 'translation-en-zh-win-x64';
  const ui = downloadablePanel(t, id);
  ui.props.lang = 'zh-CN';
  ui.read();
  await flushPromises();
  ui.edit('See you tomorrow.');
  const pending = ui.press('Install from file');
  await flushPromises();
  assert.deepEqual(ui.requests, [['langpack_install_file', 'translator.mtrpack']]);
  ui.fail(`EVERSION: old.mtrpack is the ${id} language pack, but not the version Miteiru expects`);
  await pending;
  assert.match(ui.html(), /See you tomorrow\..*Download offline translator.*role="alert".*Home → Downloads → Translation/);
});

test('Study uses Update for an older translator even when a portable archive is available', async t => {
  const ui = studyPanel(t, {invoke: async () => ({
    running: [], packs: [{id: 'translation-en-zh-win-x64', state: 'outdated', local: true}],
  })}, false);
  ui.props.lang = 'zh-CN';
  ui.read();
  await flushPromises();
  assert.match(ui.html(), /aria-label="Update offline translator".*Update ·/);
  assert.doesNotMatch(ui.html(), /Install offline translator|Download offline translator/);
});

test('Mandarin follows the subtitle script until changed and live typing uses only the current script', async t => {
  const ui = panel(t, true, undefined, '明天見。', '明天见。');
  ui.props.lang = 'zh-CN';
  ui.settings['user.styling.primary'] = {forceSimplified: false};
  ui.read();
  await flushPromises();
  assert.match(ui.html(), /English → Mandarin.*Offline · Preview.*aria-pressed="true"[^>]*>Traditional/);
  ui.field().onFocus();
  ui.edit('See you tomorrow.');
  ui.read();
  await settleDraft();
  assert.match(ui.html(), /lang="zh-TW"[^>]*>明天見。/);
  ui.switchScript('zh-CN');
  assert.doesNotMatch(ui.html(), /明天見。/);
  await settleDraft();
  assert.match(ui.html(), /lang="zh-CN"[^>]*>明天见。/);
  assert.deepEqual(ui.settings['user.styling.primary'], {forceSimplified: false});
  assert.deepEqual(ui.calls, [
    ['translation:offline-ready', 'zh-CN'], ['translation:offline-warm', 'zh-TW'],
    ['translation:offline', 'See you tomorrow.', 'zh-TW'], ['translation:offline', 'See you tomorrow.', 'zh-CN'],
  ]);
});

test('late Mandarin replies and model metadata cannot overwrite a different script or language', async t => {
  const first = deferred<string>();
  const metadata = deferred();
  const ui = panel(t, true, first.promise, '再見。', true, '聽日見。');
  ui.props.lang = 'zh-CN';
  ui.info['zh-CN'] = metadata.promise;
  ui.info.yue = {version: 'e3-30ebe73f', modelSha256: '30ebe73f'.repeat(8)};
  ui.read();
  await flushPromises();
  ui.edit('See you tomorrow.');
  ui.enter();
  ui.switchScript('zh-TW');
  await ui.press('Translate offline');
  first.resolve('再见。');
  await flushPromises();
  assert.match(ui.html(), /lang="zh-TW"[^>]*>再見。/);
  assert.doesNotMatch(ui.html(), /再见。/);
  ui.props.lang = 'yue';
  ui.read();
  await flushPromises();
  await ui.press('Translate offline');
  metadata.resolve({version: 'base-1a2b3c4d', modelSha256: '1a2b3c4d'.repeat(8)});
  await flushPromises();
  assert.match(ui.html(), /Model e3-30ebe73f.*聽日見。/);
  assert.doesNotMatch(ui.html(), /再見。|再见。|base-1a2b3c4d|Traditional/);
  assert.deepEqual(ui.infoCalls, [['translation:offline-info', 'zh-CN'], ['translation:offline-info', 'yue']]);
});

test('legacy Japanese packs remain usable when model metadata cannot be read', async t => {
  const ui = panel(t, true, 'また明日。');
  ui.info.ja = new Error('No metadata');
  ui.read();
  await flushPromises();
  ui.edit('See you tomorrow.');
  await ui.press('Translate offline');
  assert.deepEqual(ui.infoCalls, [['translation:offline-info']]);
  assert.match(ui.html(), /Casual · Offline.*また明日。/);
  assert.doesNotMatch(ui.html(), /Model |No metadata|role="alert"/);
});

test('Mandarin without a local pack offers only the existing AI options', async t => {
  const ui = panel(t, false);
  ui.props.lang = 'zh-CN';
  ui.read();
  await flushPromises();
  assert.match(ui.html(), /Translate into Chinese.*Open settings/);
  assert.doesNotMatch(ui.html(), /textarea|Traditional|Translate offline|Install offline translator|Download offline translator/);
  assert.deepEqual(ui.calls, [['translation:offline-ready', 'zh-CN']]);
});

test('uninstalled Cantonese keeps its AI interface and never offers Japanese packs', async t => {
  const catalog: string[] = [];
  const ui = studyPanel(t, {invoke: async (command: string) => { catalog.push(command); }}, false);
  ui.props.lang = 'yue';
  ui.read();
  await flushPromises();
  assert.match(ui.html(), /Translate into Cantonese.*Open settings/);
  assert.doesNotMatch(ui.html(), /textarea|Preview|Translate offline|Word by word|Download offline translator|OFFLINE_TRANSLATION/);
  ui.props.openRouterApiKey = 'key';
  ui.props.openRouterModel = 'model';
  assert.match(ui.html(), /textarea.*Enter one sentence per line.*Translate with AI/);
  assert.deepEqual(ui.calls, [['translation:offline-ready', 'yue']]);
  assert.deepEqual(catalog, ['langpack_status']);
});

test('a late Cantonese result cannot replace a Japanese translation of the same draft', async t => {
  const first = deferred<string>();
  const ui = panel(t, true, first.promise, true, 'また明日。');
  ui.props.lang = 'yue';
  ui.read();
  await flushPromises();
  ui.edit('See you tomorrow.');
  ui.enter();
  ui.props.lang = 'ja';
  assert.doesNotMatch(ui.html(), /Translating offline|Offline · Preview/);
  await flushPromises();
  await ui.press('Translate offline');
  first.resolve('聽日見。');
  await flushPromises();
  assert.deepEqual(ui.calls.slice(-2), [['translation:offline-ready'], ['translation:offline', 'See you tomorrow.']]);
  assert.match(ui.html(), /lang="ja"[^>]*>また明日。/);
  assert.doesNotMatch(ui.html(), /聽日見。/);
});

test('an installed Japanese pack cannot enable an unavailable Cantonese runtime', async t => {
  const ready = deferred<boolean>();
  const ui = studyPanel(t, {invoke: async () => ({
    running: [], packs: [{id: TRANSLATION_PACK_ID, state: 'installed'}],
  })}, ready.promise, false);
  ui.read();
  await flushPromises();
  assert.match(ui.html(), /Translate offline/);
  ui.props.lang = 'yue';
  assert.doesNotMatch(ui.html(), /Translate offline/);
  ready.resolve(true);
  await flushPromises();
  assert.deepEqual(ui.calls, [['translation:offline-ready'], ['translation:offline-ready', 'yue']]);
  assert.doesNotMatch(ui.html(), /Translate offline|Japanese|Word by word|Preview/);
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
