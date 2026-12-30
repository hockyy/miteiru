import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import type {SpeechVoice} from '../renderer/hooks/useReadAloud';
import {deferred, flushPromises, HookHost, loadHooks} from './helpers/reactHookHost';

const voices = [{id: 'jp-1', name: 'First'}, {id: 'jp-2', name: 'Second'}];
const bytes = () => new ArrayBuffer(16);

// Every native invocation, media element, URL and setting belongs to this isolated fixture.
function speech(t: TestContext) {
  const input = {lang: 'ja', text: '  Synthetic private sentence  ', active: true};
  const host = new HookHost();
  const settings = new Map<string, string>();
  const keys: string[] = [];
  const desktop = {
    miteiru: {platform: 'win32'}, __MITEIRU_MCP_TEST__: false,
    miteiruStore: {
      get: async (key: string) => { keys.push(key); return settings.get(key); },
      set: async (key: string, id: string) => { keys.push(key); settings.set(key, id); },
    },
  };
  const mock = {
    installed: async (): Promise<SpeechVoice[]> => voices,
    synthesize: async () => bytes(),
    start: async (): Promise<void> => {},
    durations: [] as number[],
  };
  const calls: {command: string; args: Record<string, unknown>}[] = [];
  const native = {
    async invoke(command: string, args: Record<string, unknown>) {
      calls.push({command, args});
      if (command === 'speech_voices') return mock.installed();
      if (command === 'speech_synthesize') return mock.synthesize();
      throw new Error('Unexpected native invocation');
    },
  };
  const elements: FakeAudio[] = [];
  const created: string[] = [];
  const revoked: string[] = [];
  class FakeAudio {
    onended: () => void;
    onerror: () => void;
    oncanplay: () => void;
    preload = '';
    duration = 0;
    pauses = 0;
    loads = 0;
    plays = 0;
    url = '';
    constructor() { elements.push(this); }
    set src(value: string) {
      this.url = value;
      if (this.preload === 'auto') queueMicrotask(() => {
        const duration = mock.durations.shift();
        if (duration === undefined) this.onerror?.();
        else { this.duration = duration; this.oncanplay?.(); }
      });
    }
    play() { this.plays++; return mock.start(); }
    pause() { this.pauses++; }
    load() { this.loads++; }
    removeAttribute(key: string) { if (key === 'src') this.url = ''; }
  }
  const restore: (() => void)[] = [];
  function replace(object: object, name: string, value: unknown) {
    const before = Object.getOwnPropertyDescriptor(object, name);
    Object.defineProperty(object, name, {configurable: true, value});
    restore.push(() => before ? Object.defineProperty(object, name, before) : Reflect.deleteProperty(object, name));
  }
  t.after(() => {
    try { host.dispose(); }
    finally { restore.reverse().forEach(reset => reset()); }
    assert.deepEqual(revoked, created);
  });
  replace(globalThis, 'window', desktop);
  replace(globalThis, 'Audio', FakeAudio);
  replace(URL, 'createObjectURL', (blob: Blob) => {
    assert.equal(blob.type, 'audio/wav');
    const url = 'blob:only-for-test-' + created.length;
    created.push(url);
    return url;
  });
  replace(URL, 'revokeObjectURL', (url: string) => revoked.push(url));
  const module = loadHooks<typeof import('../renderer/hooks/useReadAloud')>('renderer/hooks/useReadAloud.ts', host, native);
  const read = () => host.render(() => module.useReadAloud(input));
  const ready = async () => { read(); await flushPromises(); return read(); };
  return {...module, read, ready, host, input, mock, desktop, calls, elements, settings, keys, created, revoked};
}

test('only visible Windows cards enumerate installed voices, with a separate saved choice per language', async t => {
  const {read, ready, desktop, input, calls, settings, keys} = speech(t);
  desktop.miteiru.platform = 'darwin';
  assert.equal((await ready()).supported, false);
  assert.equal(await read().listen(false), false);
  desktop.miteiru.platform = 'win32';
  input.active = false;
  assert.equal((await ready()).voices, null);
  assert.equal(await read().listen(true), false);
  assert.deepEqual(calls, []);
  assert.deepEqual(keys, []);
  settings.set('tts.option.voice', 'jp-2');
  settings.set('tts.voice.ja', 'uninstalled');
  input.active = true;
  assert.equal(read().voices, null);
  assert.equal((await ready()).voice, 'jp-1');
  assert.deepEqual(read().voices, voices);
  read().setVoice('not installed');
  assert.equal(read().voice, 'jp-1');
  read().setVoice('jp-2');
  assert.equal(read().voice, 'jp-2');
  assert.equal(settings.get('tts.voice.ja'), 'jp-2');
  input.lang = 'vi';
  assert.equal((await ready()).voice, 'jp-1');
  input.lang = 'ja';
  assert.equal((await ready()).voice, 'jp-2');
  assert.deepEqual(keys, ['tts.voice.ja', 'tts.voice.ja', 'tts.voice.vi', 'tts.voice.ja']);
  assert.deepEqual(calls, ['ja', 'vi'].map(lang => ({command: 'speech_voices', args: {lang}})));
});

test('reopening shares pending discovery, rereads the selection and refreshes only on request', async t => {
  const {read, ready, mock, input, calls, keys, settings} = speech(t);
  const found = deferred<SpeechVoice[]>();
  mock.installed = () => found.promise;
  read();
  input.active = false;
  read();
  input.active = true;
  settings.set('tts.voice.ja', 'jp-2');
  read();
  found.resolve(voices);
  assert.equal((await ready()).voice, 'jp-2');
  assert.equal(calls.length, 1);
  assert.deepEqual(keys, ['tts.voice.ja', 'tts.voice.ja']);
  mock.installed = async () => [voices[0]];
  await read().reloadVoices();
  assert.equal(read().voice, 'jp-1');
  assert.equal(calls.length, 2);
  input.active = false;
  read();
  input.active = true;
  assert.equal((await ready()).voice, 'jp-1');
  assert.equal(calls.length, 2);
});

test('discovery failures and removed voices never poison later openings', async t => {
  const {read, ready, mock, input, calls} = speech(t);
  async function reopen() {
    input.active = false;
    read();
    input.active = true;
    return ready();
  }
  mock.installed = async () => { throw new Error(input.text); };
  assert.equal((await ready()).error, 'failed');
  input.text = 'Another line';
  assert.equal(read().error, 'failed', 'the retry button must survive changing lines');
  mock.installed = async () => [];
  assert.equal((await reopen()).error, 'no-voice');
  mock.installed = async () => voices;
  assert.equal((await reopen()).voice, 'jp-1');
  mock.synthesize = async () => { throw 'no-voice'; };
  assert.equal(await read().listen(false), false);
  mock.installed = async () => [voices[1]];
  assert.equal((await reopen()).voice, 'jp-2');
  assert.equal(calls.filter(call => call.command === 'speech_voices').length, 4);
});

test('check again ignores late voice lists and recovers from missing voices and discovery errors', async t => {
  const {read, input, mock, calls} = speech(t);
  const oldList = deferred<SpeechVoice[]>();
  mock.installed = () => oldList.promise;
  read();
  input.lang = 'yue';
  mock.installed = async () => [];
  read();
  await flushPromises();
  oldList.resolve(voices);
  await flushPromises();
  assert.deepEqual(read().voices, []);
  assert.equal(read().voice, '');
  assert.equal(read().error, 'no-voice');
  assert.equal(await read().listen(false), false);
  mock.installed = async () => { throw new Error(input.text); };
  await read().reloadVoices();
  assert.equal(read().error, 'failed');
  mock.installed = async () => [{id: 'hk', name: 'Installed'}];
  await read().reloadVoices();
  assert.equal(read().voice, 'hk');
  assert.equal(read().error, null);
  assert.ok(calls.every(call => call.command === 'speech_voices'));
});

test('listen trims text and counts Unicode characters before any synthesis', async t => {
  const {read, ready, input, calls, elements, revoked, MAX_SPEECH} = speech(t);
  input.text = '   ';
  await ready();
  assert.equal(await read().listen(false), false);
  input.text = '𠮷'.repeat(MAX_SPEECH + 1);
  assert.equal(await read().listen(false), false);
  assert.equal(read().error, 'too-long');
  assert.equal(calls.length, 1);
  input.text = '  ' + '𠮷'.repeat(500) + '  ';
  const pending = read().listen(true);
  assert.equal(read().speaking, 'slow');
  assert.equal(await pending, true);
  assert.deepEqual(calls[1], {command: 'speech_synthesize', args: {lang: 'ja', text: input.text.trim(), voice: 'jp-1', slow: true}});
  assert.equal(elements[0].plays, 1);
  elements[0].onended();
  assert.equal(read().speaking, null);
  assert.equal(read().error, null);
  assert.equal(revoked.length, 1);
});

for (const change of ['stop', 'voice', 'text', 'language', 'cover', 'unmount', 'slow']) {
  test('a late WAV cannot start after ' + change, async t => {
    const {read, ready, host, input, mock, elements} = speech(t);
    const first = deferred<ArrayBuffer>();
    mock.synthesize = () => first.promise;
    const original = await ready();
    const pending = original.listen(false);
    assert.equal(read().speaking, 'normal');
    switch (change) {
      case 'stop': read().stop(); break;
      case 'voice': read().setVoice('jp-2'); break;
      case 'text': input.text = 'New sentence'; read(); break;
      case 'language': input.lang = 'zh-CN'; read(); break;
      case 'cover': input.active = false; read(); break;
      case 'unmount': host.dispose(); break;
      case 'slow':
        mock.synthesize = async () => bytes();
        assert.equal(await read().listen(true), true);
    }
    first.resolve(bytes());
    assert.equal(await pending, false);
    assert.equal(elements.length, change === 'slow' ? 1 : 0);
    if (change !== 'stop' && change !== 'slow') {
      assert.equal(await original.listen(false), false);
    }
    if (change !== 'unmount') {
      assert.equal(read().speaking, change === 'slow' ? 'slow' : null);
      assert.equal(read().error, null);
    }
  });
}

test('replacement, Stop, changing voice and unmount each release the current audio exactly once', async t => {
  const {read, ready, elements, created, revoked, host, mock} = speech(t);
  const start = deferred<void>();
  mock.start = () => start.promise;
  const pending = (await ready()).listen(false);
  await flushPromises();
  const oldError = elements[0].onerror;
  mock.start = async () => {};
  assert.equal(await read().listen(true), true);
  oldError();
  start.reject(new Error('Late browser failure'));
  assert.equal(await pending, false);
  assert.equal(read().speaking, 'slow');
  assert.equal(read().error, null);
  read().stop();
  read().stop();
  assert.equal(await read().listen(false), true);
  read().setVoice('jp-2');
  assert.equal(read().speaking, null);
  assert.equal(await read().listen(true), true);
  host.dispose();
  assert.equal(elements.length, 4);
  assert.ok(elements.every(audio => audio.pauses === 1 && audio.loads === 1 && !audio.url && !audio.onended && !audio.onerror));
  assert.deepEqual(revoked, created);
});

test('native and playback failures never expose the input, and a removed voice must be rediscovered', async t => {
  const {read, ready, elements, input, mock} = speech(t);
  await ready();
  mock.synthesize = async () => { throw new Error(input.text); };
  assert.equal(await read().listen(true), false);
  assert.equal(read().error, 'failed');
  mock.synthesize = async () => bytes();
  mock.start = async () => { throw new Error(input.text); };
  assert.equal(await read().listen(false), false);
  assert.equal(read().speaking, null);
  assert.equal(read().error, 'failed');
  mock.start = async () => {};
  assert.equal(await read().listen(false), true);
  elements[1].onerror();
  assert.equal(read().error, 'failed');
  assert.equal(read().speaking, null);
  mock.synthesize = async () => { throw 'no-voice'; };
  assert.equal(await read().listen(false), false);
  assert.deepEqual(read().voices, []);
  assert.equal(read().voice, '');
  assert.equal(read().error, 'no-voice');
  assert.doesNotMatch(JSON.stringify(read()), /private sentence/);
});

test('measureSpeech requires an isolated Windows test profile and an installed voice', async t => {
  const {measureSpeech, desktop, calls, elements, mock} = speech(t);
  await assert.rejects(measureSpeech('ja'), /unsupported/);
  desktop.__MITEIRU_MCP_TEST__ = true;
  await assert.rejects(measureSpeech('not a language'), /unsupported/);
  desktop.miteiru.platform = 'linux';
  await assert.rejects(measureSpeech('vi'), /unsupported/);
  assert.equal(calls.length, 0);
  desktop.miteiru.platform = 'win32';
  mock.installed = async () => [];
  await assert.rejects(measureSpeech('vi'), /no-voice/);
  assert.deepEqual(calls, [{command: 'speech_voices', args: {lang: 'vi'}}]);
  assert.equal(elements.length, 0);
});

test('measurement decodes the same fixed phrase twice without playing, including on decoder failures', async t => {
  const {measureSpeech, desktop, calls, keys, elements, mock, revoked} = speech(t);
  desktop.__MITEIRU_MCP_TEST__ = true;
  mock.durations = [2, 2.5, 0.01, NaN];
  assert.deepEqual(await measureSpeech('ja'), {normal: 2, slow: 2.5});
  assert.equal(calls[1].command, 'speech_synthesize');
  assert.deepEqual(calls[1].args, {lang: 'ja', voice: 'jp-1', slow: false, text: calls[2].args.text});
  assert.equal(calls[2].args.slow, true);
  assert.doesNotMatch(JSON.stringify(calls), /private sentence/);
  assert.deepEqual(keys, []);
  for (const lang of ['zh-CN', 'yue', 'vi']) await assert.rejects(measureSpeech(lang), /failed/);
  assert.equal(elements.length, 5);
  assert.ok(elements.every(audio => audio.preload === 'auto' && audio.plays === 0 && audio.pauses === 1));
  assert.equal(revoked.length, 5);
});

test('a zh-TW measurement checks for an installed Taiwanese voice and uses a fixed Traditional Chinese sentence', async t => {
  const {measureSpeech, desktop, calls, elements, mock} = speech(t);
  desktop.__MITEIRU_MCP_TEST__ = true;
  mock.installed = async () => [{id: 'tw', name: 'Synthetic zh-TW'}];
  mock.durations = [2, 2.5];
  const sample = {lang: 'zh-TW', text: '今天天氣很好，我們一起去公園散步吧。', voice: 'tw'};
  assert.deepEqual(await measureSpeech('zh-TW'), {normal: 2, slow: 2.5});
  assert.deepEqual(calls, [
    {command: 'speech_voices', args: {lang: 'zh-TW'}},
    {command: 'speech_synthesize', args: {...sample, slow: false}},
    {command: 'speech_synthesize', args: {...sample, slow: true}},
  ]);
  assert.ok(elements.every(audio => !audio.plays));
  mock.installed = async () => [];
  await assert.rejects(measureSpeech('zh-TW'), /no-voice/);
  assert.equal(elements.length, 2);
});
