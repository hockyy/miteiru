import assert from 'node:assert/strict';
import type {TestContext} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createPracticeInbox, type PracticeItem} from '../../main/mcp/practiceInbox';
import {createPracticeHistory} from '../../main/practice/history';
import {HookHost, loadHooks} from './reactHookHost';

type Element = React.ReactElement<any>;
type Files = Map<string, Buffer>;
interface Options {
  /** Inbox rows and private files outlive a window, like the saved profile does. */
  rows?: PracticeItem[];
  files?: Files;
  /** What OpenRouter answers, in order. Each one taken is a paid request. */
  replies?: (string | Promise<string>)[];
  openRouterApiKey?: string;
  onInfographic?: (feedback: unknown, toEnglish: boolean) => Promise<boolean>;
  /** Voices installed in Windows. Naming any, even none, also runs the review card itself, with a speaker that is never real. */
  voices?: {id: string; name: string}[];
  /** The offline analysis of each sentence, short meanings, and saved levels. Giving it also runs the review card itself. */
  words?: {tokens: Record<string, object[] | Promise<object[]>>; glosses: Record<string, string>; levels: Record<string, number>};
}

// Tests can open several windows in turn, so each one restores what was there before the first.
const globals = globalThis as Record<string, unknown>;
const outside = globals.window;
const outsideAudio = globals.Audio;

// Practice's own parts run here. Everything else stays an element, and is drawn only for text().
const parts = new Set(['PracticeInbox', 'PracticeHistory', 'HistoryRow', 'PracticeNotices', 'SaveAgain',
  'WaitingTry', 'TryPicker', 'MapPicker', 'FixedSentence', 'CoveredTry', 'SentenceHeading']);

function walk(node: React.ReactNode, visit: (element: Element) => void) {
  if (Array.isArray(node)) return node.forEach(child => walk(child, visit));
  if (!React.isValidElement<any>(node)) return;
  visit(node);
  walk((node as Element).props.children, visit);
}
const label = ({props}: Element) => props['aria-label']
  ?? renderToStaticMarkup(React.createElement('i', null, props.children)).replace(/<[^>]+>/g, '');

export const settle = async () => { for (let turn = 0; turn < 8; turn++) await new Promise(resolve => setImmediate(resolve)); };

/** A model's answer. `note` marks every text that only the learner may see. */
export const review = (attempt: string, translation: string, note: string, correct = false) => JSON.stringify({
  correct, translation, explanation: `${note} summary`,
  changes: correct ? [] : [{original: attempt.slice(-3), replacement: translation.slice(-3), explanation: note}],
  words: [{source: 'book', replacement: '本', gloss: `${note} link`, reading: 'ほん'}],
});

/** The history store without a disk. Changing `files` stands in for damage outside Miteiru. */
export function openHistory(files: Files, notify = () => {}, fault = () => {}) {
  const missing = () => Object.assign(new Error(), {code: 'ENOENT'});
  return createPracticeHistory('synthetic', notify, {
    lstat: async (path: string) => {
      if (!files.has(path)) throw missing();
      return {isFile: () => true, isSymbolicLink: () => false, size: files.get(path)!.length, mtimeMs: 1};
    },
    readFile: async (path: string) => files.get(path),
    writeFile: async (path: string, text: string) => { fault(); files.set(path, Buffer.from(text)); },
    rename: async (from: string, to: string) => { files.set(to, files.get(from)!); files.delete(from); },
    rm: async (path: string) => { files.delete(path); },
  } as unknown as Parameters<typeof createPracticeHistory>[2]);
}

/** The real Practice view, hook, runner and stores in one window. Only the disk, OpenRouter and native prompts are synthetic. */
export function practice(t: TestContext, {rows = [], files = new Map(), replies = [], openRouterApiKey = '', onInfographic, voices, words}: Options = {}) {
  const main = new HookHost();
  // The bundle reads its hooks from this one object. Pointing it at another host is how a part gets its own state.
  const {react} = main;
  const mainHooks = {...react};
  const calls: {system?: string; messages: unknown}[] = [];
  const speech = {
    /** What was asked of Windows, in order. `wav` answers each one, so a test can hold it back. */
    requests: [] as {lang: string; text: string; voice?: string | null; slow: boolean}[],
    wav: async () => new ArrayBuffer(64),
    installed: async () => [...voices ?? []],
    settings: new Map<string, unknown>(),
    speakers: [] as {paused: boolean; onended?: () => void}[],
    playing: () => speech.speakers.filter(speaker => !speaker.paused).length,
  };
  const native = !voices ? {} : {
    invoke: async (command: string, args: any) => {
      if (command === 'speech_voices') return speech.installed();
      if (command !== 'speech_synthesize') throw new Error(`Unexpected command ${command}`);
      speech.requests.push(args);
      return speech.wav();
    },
  };
  const running = voices || words ? new Set([...parts, 'PracticeReview', 'ReadAloud', 'VoiceHelp', 'SpeechFailure', 'SuggestedWords']) : parts;
  const saves: string[] = [];
  const {appControls, TranslationPractice} = loadHooks<typeof import('./studyControlsFixture')>('tests/helpers/studyControlsFixture.ts', main, native, {
    ai: {
      APICallError: {isInstance: () => false}, RetryError: {isInstance: () => false},
      streamText: ({system, messages}: {system?: string; messages: unknown}) => {
        calls.push({system, messages});
        const reply = replies.shift();
        return {textStream: (async function* () { yield await (reply ?? ''); })(), providerMetadata: {}};
      },
    },
    '@openrouter/ai-sdk-provider': {createOpenRouter: () => () => ({})},
  });
  appControls.register(Symbol(), {scope: 'app', state: {view: 'learn'}, actions: {}});
  const {instance} = appControls.inspect();

  const listeners = new Map<string, Set<() => void>>();
  const disk = {full: false};
  const store = openHistory(files, () => listeners.get('practice-history:changed')?.forEach(run => run()),
    () => { if (disk.full) throw new Error('No space left.'); });
  const invoked: string[] = [];
  // What the window can ask of the store. Replace one to make it fail.
  const history: Record<string, (...args: any[]) => unknown> = {...store};
  const questions: string[] = [];
  const answers: boolean[] = [];
  globals.Audio = class {
    paused = true;
    constructor() { speech.speakers.push(this); }
    async play() { this.paused = false; }
    pause() { this.paused = true; }
    removeAttribute() {}
    load() {}
  };
  globals.window = {
    ...(voices && {
      // Captions are off on this PC. A test turns them on for the page with props.captioning.
      miteiru: {platform: 'win32', liveCaptions: {
        getState: async () => ({state: 'stopped', running: false}), onState: () => () => {}, onError: () => () => {},
      }},
      miteiruStore: {
        get: async (key: string, fallback: unknown) => speech.settings.has(key) ? speech.settings.get(key) : fallback,
        set: async (key: string, value: unknown) => { speech.settings.set(key, value); },
      },
    }),
    confirm: (question: string) => { questions.push(question); return answers.shift() ?? false; },
    backend: {
      invoke: async (channel: string, ...args: unknown[]) => {
        invoked.push(channel);
        const [scope, action] = channel.split(':');
        if (scope === 'practice-history') return history[action](...args);
        if (words && channel === 'analyzeText') return words.tokens[args[0] as string] ?? [];
        if (words && channel === 'learningGlossesJapanese') {
          return (args[0] as {target: string}[]).map(({target}) => words.glosses[target] ?? '');
        }
        if (channel !== 'ai-usage:record') throw new Error(`Unexpected channel ${channel}`);
      },
      on: (channel: string, run: () => void) => {
        if (!listeners.has(channel)) listeners.set(channel, new Set());
        listeners.get(channel)!.add(run);
        return () => listeners.get(channel)!.delete(run);
      },
    },
  };

  const queue = createPracticeInbox(() => {}, async () => ({
    get: () => rows, set: (_key: string, next: unknown) => {
      rows.splice(0, rows.length, ...structuredClone(next) as PracticeItem[]);
      props.inbox.items = [...rows];
    },
  }));
  const prompts: string[] = [];
  const focus: string[] = [];
  const nothing = () => {};
  const props: React.ComponentProps<typeof TranslationPractice> = {
    open: true, view: 'practice', lang: 'ja', selectedLine: '', openRouterApiKey, openRouterModel: 'test-model', onInfographic,
    onLookup: nothing, onView: view => { props.view = view; }, onOpenSettings: nothing, onMoveToAnalyzer: nothing,
    inbox: {
      items: rows, otherCount: 0, error: '', loading: false, saving: false, queuedId: '', remove: queue.remove,
      enqueue: async input => { props.inbox.queuedId = (await queue.enqueue(input)).id; return true; },
      queueTry: async (input, id, requestId) => id ? queue.retry(id, requestId!, input) : queue.enqueue(input),
    },
  };

  if (words) {
    props.getLearningState = word => words.levels[word] ?? 0;
    // The page's own rule: a word that is already Learning or Known keeps its level.
    props.onSaveWord = async word => {
      saves.push(word);
      if (words.levels[word] === 1 || words.levels[word] === 2) return 'unchanged';
      words.levels[word] = 1;
      return 'saved';
    };
  }

  // Stand-ins for the page, so focus rules run without a browser.
  const body = {}, page = {body, activeElement: body as object};
  const attach = (tree: React.ReactNode) => {
    walk(tree, ({props}) => {
      if (!props.ref || typeof props.ref !== 'object') return;
      const name = props.id ?? props['aria-label'] ?? 'pane';
      props.ref.current = {
        value: props.value, ownerDocument: page, contains: (node: object) => node !== body, scrollIntoView: nothing, focus: () => focus.push(name),
      };
    });
    return tree;
  };
  // One host per mounted part, so leaving a view drops its state and coming back starts afresh.
  const hosts = new Map<string, HookHost>();
  const run = <T,>(host: HookHost, read: () => T) => { Object.assign(react, host === main ? mainHooks : host.react); return read(); };
  const mount = (node: React.ReactNode, path: string, seen: Set<string>): React.ReactNode => {
    if (Array.isArray(node)) return node.map((child, index) => mount(child, `${path}/${child?.key ?? index}`, seen));
    if (!React.isValidElement<any>(node)) return node;
    const {type, props} = node as Element;
    if (typeof type === 'function' && running.has(type.name)) {
      const id = `${path}/${type.name}`;
      seen.add(id);
      if (!hosts.has(id)) hosts.set(id, new HookHost());
      const host = hosts.get(id)!;
      return mount(run(host, () => host.render(() => attach((type as (props: unknown) => React.ReactNode)(props)))), id, seen);
    }
    if (props.children === undefined) return node;
    return React.cloneElement(node, undefined, ...[mount(props.children, path, seen)].flat());
  };
  const render = () => {
    const seen = new Set<string>();
    const tree = mount(run(main, () => main.render(() => attach(TranslationPractice(props)))), '', seen);
    for (const [id, host] of hosts) if (!seen.has(id)) { run(host, () => host.dispose()); hosts.delete(id); }
    return tree;
  };
  t.after(() => {
    for (const host of [...hosts.values(), main]) run(host, () => host.dispose());
    if (outside === undefined) delete globals.window;
    else globals.window = outside;
    if (outsideAudio === undefined) delete globals.Audio;
    else globals.Audio = outsideAudio;
  });

  // A view that has just opened starts loading in its first render. Listening then waits for the captions' state and the voices in turn.
  const update = async () => { for (let pass = 0; pass < 4; pass++) { await settle(); render(); } };

  // The parts left as elements keep nothing between two readings.
  const html = (tree = render()) => run(new HookHost(), () => renderToStaticMarkup(React.createElement(React.Fragment, null, tree)));
  const text = () => html().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const find = (match: (element: Element) => boolean) => {
    let hit: Element | undefined;
    walk(render(), element => { if (!hit && match(element)) hit = element; });
    return hit;
  };
  const button = (name: string) => find(element => (element.type === 'button' || !!element.props.onPress) && label(element).includes(name));
  const press = async (name: string) => {
    const target = button(name);
    assert.ok(target && !target.props.disabled, `No usable button: ${name}`);
    // Like React, don't wait for the handler. A paid request can still be running.
    void (target.props.onPress ?? target.props.onClick)();
    await update();
  };
  const change = (id: string, value: string) => {
    find(element => element.props.id === id)!.props.onChange({target: {value}});
    render();
  };
  const act = (id: string, inputs = {}, approve = false) => {
    render();
    return appControls.handle({ticket: 1, action: {instance, id, inputs}, expires: Date.now() + 5000},
      prompt => { prompts.push(prompt); return approve; }, update);
  };
  const inspect = () => { render(); return appControls.inspect(); };
  const state = (scope = 'practice') => inspect().state[scope] as Record<string, any>;
  const has = (id: string) => inspect().controls.some(control => control.id === id);
  const inputs = (id: string) => inspect().controls.find(control => control.id === id)?.inputs as Record<string, any>;
  /** Another window of the app opens over the page. Returns how to close it. */
  const openWindow = (scope: string) => {
    const key = Symbol();
    appControls.register(key, {scope, modal: true, state: {}, actions: {}});
    return () => appControls.register(key, null);
  };
  const type = (value: string) => change('practice-attempt', value);
  const say = (attempt: string, approve = false) => act('practice.try', {card: state().card, attempt, spoken: true}, approve);
  /** An assistant's review of the request with this id. */
  const reply = async (requestId: string, translation: string, note: string, correct = false) => {
    const row = rows.find(item => (item.requestId ?? item.id) === requestId)!;
    await queue.answer(requestId, review(row.attempt, translation, note, correct));
    render();
  };
  render();
  return {
    rows, files, props, prompts, focus, page, calls, saves, speech, disk, store, history, invoked, questions, answers, queue,
    render, text, find, button, press, change, type, openWindow, act, inspect, state, has, inputs, say, reply,
  };
}
