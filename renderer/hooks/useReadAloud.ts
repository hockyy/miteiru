import {invoke} from '@tauri-apps/api/core';
import {useCallback, useLayoutEffect, useMemo, useRef, useState} from 'react';

declare global {
  interface Window {
    /** Injected by the native host only in an isolated MCP test profile. */
    __MITEIRU_MCP_TEST__?: boolean;
  }
}

export const MAX_SPEECH = 500;
export interface SpeechVoice { id: string; name: string }
export type SpeechError = 'no-voice' | 'too-long' | 'failed';

interface SpeechInput {
  lang: string;
  text: string;
  active: boolean;
  refreshOnOpen?: boolean;
}

interface ReadAloud {
  supported: boolean;
  voices: SpeechVoice[] | null;
  voice: string;
  setVoice(id: string): void;
  speaking: 'normal' | 'slow' | null;
  error: SpeechError | null;
  listen(slow: boolean): Promise<boolean>;
  stop(): void;
  reloadVoices(): Promise<void>;
}

const windows = () => typeof window !== 'undefined' && window.miteiru?.platform === 'win32';
const voiceKey = (lang: string) => `tts.voice.${lang}`;
const installed = (lang: string) => invoke<SpeechVoice[]>('speech_voices', {lang});
// Share in-flight discovery too, so a quick succession of popups needs just one Windows call.
// Only the installed voices belong here. Each opening reads the learner's current selection.
const voiceLists = new Map<string, Promise<SpeechVoice[]>>();
function voicesFor(lang: string) {
  const cached = voiceLists.get(lang);
  if (cached) return cached;
  const pending = installed(lang);
  voiceLists.set(lang, pending);
  const forget = () => {
    if (voiceLists.get(lang) === pending) voiceLists.delete(lang);
  };
  void pending.then(list => { if (!list?.length) forget(); }, forget);
  return pending;
}

const synthesize = (lang: string, text: string, voice: string, slow: boolean) =>
  invoke<ArrayBuffer>('speech_synthesize', {lang, text, voice, slow});

function speechError(cause: unknown): SpeechError {
  const code = cause instanceof Error ? cause.message : cause;
  return code === 'no-voice' || code === 'too-long' ? code : 'failed';
}

async function savedVoice(lang: string) {
  try { return await window.miteiruStore.get(voiceKey(lang), ''); }
  catch { return ''; }
}

async function saveVoice(lang: string, id: string) {
  try { await window.miteiruStore.set(voiceKey(lang), id); }
  catch { /* The current card can use the voice even when the settings file is unavailable. */ }
}

/** Both playback and the silent decoder use the webview's WAV support. */
function wav(bytes: ArrayBuffer) {
  if (!bytes?.byteLength) throw new Error('failed');
  const audio = new Audio();
  const url = URL.createObjectURL(new Blob([bytes], {type: 'audio/wav'}));
  function release() {
    audio.onended = audio.onerror = audio.oncanplay = null;
    try {
      audio.pause();
      audio.removeAttribute('src');
      audio.load(); // Abort a pending play() and release the decoded buffer.
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  return {audio, url, release};
}

export function useReadAloud({lang, text, active, refreshOnOpen = false}: SpeechInput): ReadAloud {
  const supported = windows();
  const enabled = supported && active;
  const [voices, setVoices] = useState<SpeechVoice[] | null>(null);
  const [voice, setVoiceId] = useState('');
  const selected = useRef('');
  const select = useCallback((id: string) => {
    selected.current = id;
    setVoiceId(id);
  }, []);
  const [speaking, setSpeaking] = useState<ReadAloud['speaking']>(null);
  const [error, setError] = useState<SpeechError | null>(null);
  const discovery = useRef(0);
  const request = useRef(0);
  const player = useRef<ReturnType<typeof wav> | null>(null);
  // A stale callback cannot speak a sentence after the learner has covered or replaced it.
  const source = useMemo(() => enabled ? {lang, text} : null, [enabled, lang, text]);
  const current = useRef<typeof source>(null);
  const release = useCallback(() => {
    request.current++;
    player.current?.release();
    player.current = null;
  }, []);
  const stop = useCallback(() => {
    release();
    setSpeaking(null);
  }, [release]);

  useLayoutEffect(() => {
    current.current = source;
    setSpeaking(null);
    // Changing lines clears a playback error, but can't fix a failed voice lookup.
    if (!source || selected.current) setError(null);
    return () => { current.current = null; release(); };
  }, [release, source]);

  const discover = useCallback(async () => {
    if (!enabled || current.current?.lang !== lang) return;
    const ticket = ++discovery.current;
    stop();
    setVoices(null);
    select('');
    setError(null);
    try {
      const [list, saved] = await Promise.all([voicesFor(lang), savedVoice(lang)]);
      if (ticket !== discovery.current) return;
      setVoices(list);
      select(list.find(item => item.id === saved)?.id ?? list[0]?.id ?? '');
      if (!list.length) setError('no-voice');
    } catch (cause) {
      if (ticket !== discovery.current) return;
      const failure = speechError(cause);
      if (failure === 'no-voice') setVoices([]);
      setError(failure);
    }
  }, [enabled, lang, select, stop]);
  const reloadVoices = useCallback(async () => {
    if (!enabled || current.current?.lang !== lang) return;
    voiceLists.delete(lang);
    await discover();
  }, [enabled, lang, discover]);

  useLayoutEffect(() => {
    if (refreshOnOpen) void reloadVoices();
    else void discover();
    return () => { discovery.current++; };
  }, [discover, refreshOnOpen, reloadVoices]);

  function setVoice(id: string) {
    if (!source || current.current !== source || voice !== selected.current || id === voice || !voices?.some(item => item.id === id)) return;
    stop();
    select(id);
    setError(null);
    void saveVoice(lang, id);
  }

  async function listen(slow: boolean) {
    if (!source || current.current !== source || !voice || voice !== selected.current) return false;
    stop();
    const sentence = text.trim();
    if (!sentence || sentence.includes('\0') || Array.from(sentence).length > MAX_SPEECH) {
      setError(!sentence || sentence.includes('\0') ? 'failed' : 'too-long');
      return false;
    }
    const ticket = request.current;
    setSpeaking(slow ? 'slow' : 'normal');
    setError(null);
    function finish(failure?: SpeechError) {
      if (ticket !== request.current) return;
      stop();
      if (failure === 'no-voice') { voiceLists.delete(lang); setVoices([]); select(''); }
      if (failure) setError(failure);
    }
    try {
      const bytes = await synthesize(lang, sentence, voice, slow);
      if (ticket !== request.current) return false;
      const clip = player.current = wav(bytes);
      clip.audio.onended = () => finish();
      clip.audio.onerror = () => finish('failed');
      clip.audio.src = clip.url;
      await clip.audio.play();
      return ticket === request.current;
    } catch (cause) {
      finish(speechError(cause));
      return false;
    }
  }

  return {
    supported, voices: enabled ? voices : null, voice: enabled ? voice : '', setVoice,
    speaking, error, listen, stop, reloadVoices,
  };
}

const samples = new Map([
  ['ja', '今日はいい天気なので、友達と公園を散歩します。'],
  ['zh-CN', '今天天气很好，我们一起去公园散步吧。'],
  ['zh-TW', '今天天氣很好，我們一起去公園散步吧。'],
  ['yue', '今日天氣好好，我哋一齊去公園行吓啦。'],
  ['vi', 'Hôm nay trời rất đẹp, chúng ta cùng đi dạo trong công viên nhé.'],
]);

async function duration(bytes: ArrayBuffer) {
  const {audio, url, release} = wav(bytes);
  let timeout: ReturnType<typeof setTimeout>;
  try {
    return await new Promise<number>((resolve, reject) => {
      const failed = () => reject(new Error('failed'));
      timeout = setTimeout(failed, 10_000);
      audio.preload = 'auto';
      audio.oncanplay = () => {
        if (Number.isFinite(audio.duration) && audio.duration >= 0.1) resolve(audio.duration);
        else failed();
      };
      audio.onerror = failed;
      audio.src = url;
    });
  } finally {
    clearTimeout(timeout);
    release();
  }
}

/** Test profile only. No input sentence and no playback, including on success. */
export async function measureSpeech(lang: string): Promise<{ normal: number; slow: number }> {
  const text = samples.get(lang);
  if (!windows() || window.__MITEIRU_MCP_TEST__ !== true || !text) throw new Error('unsupported');
  try {
    const voice = (await installed(lang))[0]?.id;
    if (!voice) throw new Error('no-voice');
    const normal = await duration(await synthesize(lang, text, voice, false));
    const slow = await duration(await synthesize(lang, text, voice, true));
    return {normal, slow};
  } catch (cause) {
    throw new Error(speechError(cause));
  }
}
