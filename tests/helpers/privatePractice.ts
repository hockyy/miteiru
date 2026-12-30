import type { TestContext } from 'node:test';
import type { PrivatePracticeInput } from '../../main/practice/history';
import type { streamOpenRouterCompletion } from '../../renderer/utils/openRouterClient';
import { openHistory } from './practiceUi';
import { HookHost, loadHooks } from './reactHookHost';

export function practice(t: TestContext, ...replies: (string | Promise<string>)[]) {
  // Exercise the real history writer and reload its serialized document without touching a profile on disk.
  const files = new Map<string, Buffer>();
  const reopen = () => openHistory(files);
  const store = openHistory(files, undefined, () => {
    if (backend.fail) throw new Error('Synthetic save failure');
  });
  const writes: PrivatePracticeInput[] = [];
  const backend = {
    blocked: '', fail: false, loseReply: false,
    async invoke(channel: string, value: any, type?: PrivatePracticeInput['type'] | true, source?: Pick<PrivatePracticeInput, 'lang' | 'toEnglish' | 'sentence'>) {
      if (channel === 'practice-history:check') {
        if (this.blocked) throw new Error(this.blocked);
        if (type === true) throw new Error('Unexpected detached check');
        return store.check(value, type, source);
      }
      if (channel !== 'practice-history:save') throw new Error('Unexpected channel ' + channel);
      writes.push(structuredClone(value));
      const record = await store.save(value, type === true);
      if (this.loseReply) throw new Error('Synthetic lost acknowledgement');
      return record;
    },
  };
  const globals = globalThis as Record<string, unknown>;
  const previous = globals.window;
  globals.window = {backend};
  let host = new HookHost();
  const react = host.react;
  const hooks = loadHooks<typeof import('./privatePracticeHooks')>('tests/helpers/privatePracticeHooks.ts', host);
  t.after(() => {
    host.dispose();
    if (previous === undefined) delete globals.window;
    else globals.window = previous;
  });
  const options: Parameters<typeof hooks.useTranslationPractice>[0] = {
    lang: 'ja', open: true, openRouterApiKey: 'test-key', openRouterModel: 'test-model',
  };
  const calls: Parameters<typeof streamOpenRouterCompletion>[] = [];
  const complete: typeof streamOpenRouterCompletion = async (...args) => {
    calls.push(args);
    return replies.shift() ?? '';
  };
  const read = () => host.render(() => hooks.useTranslationPractice(options, complete));
  function remount() {
    host.dispose();
    host = new HookHost();
    Object.assign(react, host.react);
    return read();
  }
  return {read, calls, options, host, store, reopen, writes, backend, remount, ...hooks};
}
