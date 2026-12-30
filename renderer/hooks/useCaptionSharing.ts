import {useEffect, useMemo, useState} from 'react';
import {invoke} from '@tauri-apps/api/core';
import {getCurrentWebviewWindow} from '@tauri-apps/api/webviewWindow';
import {useStoreData} from './useStoreData';

export const CAPTION_TARGETS = {
  en: 'English',
  ja: 'Japanese',
  'zh-Hans': 'Mandarin (Simplified)',
  'zh-Hant': 'Mandarin (Traditional)',
  yue: 'Cantonese',
  vi: 'Vietnamese',
} as const;
export type CaptionTarget = keyof typeof CAPTION_TARGETS;

/** Reported by the local server. It never contains caption text, a pairing code or a credential. */
export interface CaptionShareStatus {
  active: boolean;
  discovery: 'off' | 'starting' | 'visible' | 'unavailable';
  sessionId: string | null;
  localUrl: string | null;
  phoneUrl: string | null;
  obsUrl: string | null;
  tailscaleIp: string | null;
  translationTarget: string | null;
  analysis: boolean;
  subscribers: {transcript: number; analysis: number; translations: Record<string, number>};
  /** Goes up each time viewers come back after none. A signal for the backend, not a number of viewers. */
  audience: number;
  /** Why sharing ended by itself, as a sentence. Null after an ordinary stop. */
  reason: string | null;
}

export interface CaptionShareOptions {
  tailscaleIp: string | null;
  translationTarget: CaptionTarget | null;
  analysis: boolean;
}

export interface CaptionSharing {
  status: CaptionShareStatus;
  ready: boolean;
  busy: 'start' | 'stop' | 'revoke' | 'pair' | 'discovery' | null;
  error: string;
  /** Choices for the next start. They reset to this PC only, without extras, whenever Miteiru opens. */
  options: CaptionShareOptions;
  setOptions: (patch: Partial<CaptionShareOptions>) => void;
  addresses: string[];
  refresh: () => Promise<void>;
  canTranslate: boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
  /** Everything the learner agrees to. Callers other than the Share window must show it before `start`. */
  startPrompt: (options?: Partial<CaptionShareOptions>) => string;
  start: (options?: Partial<CaptionShareOptions>) => Promise<boolean>;
  stop: () => Promise<boolean>;
  revoke: () => Promise<boolean>;
  pair: () => Promise<boolean>;
  discovery: (enabled: boolean, sessionId: string | null) => Promise<boolean>;
  /** For the screen only. Never put it in a log, snapshot or address. */
  code: {value: string; expiresAtMs: number} | null;
}

type State = Pick<CaptionSharing, 'status' | 'ready' | 'busy' | 'error' | 'options' | 'addresses' | 'open' | 'code'>;

const initial: State = {
  status: {
    active: false, discovery: 'off', sessionId: null, localUrl: null, phoneUrl: null, obsUrl: null, tailscaleIp: null, translationTarget: null,
    analysis: false, subscribers: {transcript: 0, analysis: 0, translations: {}}, audience: 0, reason: null,
  },
  ready: false, busy: null, error: '', addresses: [], open: false, code: null,
  options: {tailscaleIp: null, translationTarget: null, analysis: false},
};

// Study, the player and the indicator show one session, so they share one copy of its state.
let state = initial;
let revision = 0;
// Goes up on every stop. Work that began before it must not leave anything running.
let stops = 0;
let codeTimer: ReturnType<typeof setTimeout> | undefined;
let disconnect: (() => void) | undefined;
const listeners = new Set<() => void>();

function update(patch: Partial<State>) {
  state = {...state, ...patch};
  listeners.forEach(listener => listener());
}

const message = (cause: unknown) => typeof cause === 'string' && cause ? cause
  : cause instanceof Error && cause.message ? cause.message : 'Caption sharing didn’t respond. Try again.';

function clearCode() {
  clearTimeout(codeTimer);
  if (state.code) update({code: null});
}

function receive(status: CaptionShareStatus) {
  ++revision;
  const ended = state.status.active && !status.active;
  const renewed = status.active && status.sessionId !== state.status.sessionId;
  if (ended || renewed) clearCode();
  // An address or paid extra chosen for one session never carries over to the next.
  update({status, ready: true, ...((ended || renewed) && {options: initial.options})});
}

/** A reply and an event can cross on the way here. When they do, read the current status instead of guessing which is newer. */
async function request(command: string, args?: Record<string, unknown>) {
  let before = revision;
  let status = await invoke<CaptionShareStatus>(command, args);
  for (let attempt = 0; before !== revision && attempt < 3; attempt++) {
    before = revision;
    status = await invoke<CaptionShareStatus>('caption_share_status');
  }
  if (before === revision) receive(status);
}

function connect() {
  let closed = false;
  let unlisten: (() => void) | undefined;
  void (async () => {
    // Listen first, so a change during the first request isn't missed.
    const stop = await getCurrentWebviewWindow().listen<CaptionShareStatus>('caption-share-status', event => {
      if (!closed) receive(event.payload);
    });
    if (closed) return stop();
    unlisten = stop;
    await request('caption_share_status');
  })().catch(cause => { if (!closed) update({error: message(cause), ready: true}); });
  return () => {
    closed = true;
    unlisten?.();
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) disconnect = connect();
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    disconnect?.();
    disconnect = undefined;
  };
}

async function run(busy: NonNullable<State['busy']>, work: () => Promise<boolean>) {
  if (state.busy) return false;
  update({busy, error: ''});
  try {
    return await work();
  } catch (cause) {
    update({error: message(cause)});
    return false;
  } finally {
    // Stop can take over from a request that is still waiting.
    if (state.busy === busy) update({busy: null});
  }
}

const merge = (options: Partial<CaptionShareOptions> = {}): CaptionShareOptions => ({
  tailscaleIp: options.tailscaleIp === undefined ? state.options.tailscaleIp : options.tailscaleIp,
  translationTarget: options.translationTarget === undefined ? state.options.translationTarget : options.translationTarget,
  analysis: options.analysis ?? state.options.analysis,
});

function startPrompt(options?: Partial<CaptionShareOptions>) {
  const {tailscaleIp, translationTarget, analysis} = merge(options);
  return [
    'Share live captions with viewers you pair?',
    tailscaleIp ? `This PC and your Tailscale devices can connect, at ${tailscaleIp}.` : 'Only apps on this PC can connect.',
    'Viewers get the caption text, including your microphone when you caption it. They never get audio.',
    analysis && 'They can ask for words and readings, worked out on this PC.',
    translationTarget && `Paid: finished lines go to OpenRouter to translate into ${CAPTION_TARGETS[translationTarget]}, only while a viewer asks for it.`,
    'Sharing ends when you stop it or close Miteiru.',
  ].filter(Boolean).join('\n');
}

const start = (options?: Partial<CaptionShareOptions>) => run('start', async () => {
  const choice = merge(options);
  const ticket = stops;
  if (choice.translationTarget) {
    const saved = await Promise.all(['openrouter.apiKey', 'openrouter.model'].map(key => window.miteiruStore.get(key, '')));
    if (!saved.every(value => typeof value === 'string' && value.trim())) {
      throw new Error('Save an OpenRouter key and model in Settings → AI before sharing translations.');
    }
  }
  if (ticket !== stops) return false;
  await request('caption_share_start', {...choice});
  if (ticket === stops) return true;
  // Stop was pressed while this was starting, and may have reached the server first.
  await request('caption_share_stop');
  return false;
});

/** Ending a share must work even while another request is stuck. */
async function stop() {
  ++stops;
  update({busy: 'stop', error: ''});
  try {
    await request('caption_share_stop');
    return true;
  } catch {
    update({error: 'Couldn’t stop sharing. Close Miteiru to end it.'});
    return false;
  } finally {
    if (state.busy === 'stop') update({busy: null});
  }
}

const revoke = () => run('revoke', async () => {
  await request('caption_share_revoke');
  clearCode();
  return true;
});

const discovery = (enabled: boolean, sessionId: string | null) => run('discovery', async () => {
  if (!sessionId || sessionId !== state.status.sessionId || !state.status.active || !state.status.phoneUrl) return false;
  await request('caption_share_discovery', {sessionId, enabled});
  return true;
});

const pair = () => run('pair', async () => {
  clearCode();
  const {sessionId} = state.status;
  const {code, expiresAtMs} = await invoke<{code: string; expiresAtMs: number}>('caption_share_pair_code');
  // Sharing may have stopped or started over meanwhile. This code belongs to the session it was asked for.
  if (!state.status.active || state.status.sessionId !== sessionId) return false;
  update({code: {value: code, expiresAtMs}});
  codeTimer = setTimeout(clearCode, Math.max(0, expiresAtMs - Date.now()));
  return true;
});

async function refresh() {
  try {
    const addresses = await invoke<string[]>('caption_share_addresses');
    const {tailscaleIp} = state.options;
    update({addresses, ...(tailscaleIp && !addresses.includes(tailscaleIp) && {options: {...state.options, tailscaleIp: null}})});
  } catch (cause) {
    update({addresses: [], error: message(cause)});
  }
}

const setOptions = (patch: Partial<CaptionShareOptions>) => update({options: {...state.options, ...patch}, error: ''});
const setOpen = (open: boolean) => update({open, error: ''});

/** Only the Windows app hosts viewers. Nothing starts here without an explicit `start`. */
export function useCaptionSharing(): CaptionSharing | undefined {
  const [current, setCurrent] = useState(state);
  const [apiKey] = useStoreData('openrouter.apiKey', '');
  const [model] = useStoreData('openrouter.model', '');
  const enabled = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window && window.miteiru?.platform === 'win32';
  useEffect(() => {
    if (!enabled) return;
    const read = () => setCurrent(state);
    read();
    return subscribe(read);
  }, [enabled]);
  const canTranslate = !!apiKey?.trim() && !!model?.trim();
  return useMemo(() => enabled ? {
    ...current, canTranslate, setOptions, setOpen, refresh, startPrompt, start, stop, revoke, pair, discovery,
  } : undefined, [enabled, current, canTranslate]);
}
