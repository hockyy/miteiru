import {useCallback, useEffect, useRef, useState} from 'react';
import type {ClipView, LineUpdate, Shelf, Track} from '../../main/subtitling/types';

const SAVE_AFTER_MS = 500;
const message = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong. Try again.';
type Action = 'write' | 'check' | 'hint' | 'reveal' | 'accept' | 'again' | 'compare' | 'judge' | 'ask' | 'withdraw';

/** The shelf, the open clip and the text in the editor. The backend owns the drafts and decides what may be shown. */
export function useSubtitling() {
  const [shelf, setShelf] = useState<Shelf | null>(null);
  const [clip, setClip] = useState<ClipView | null>(null);
  // Steps can follow each other before React draws, such as opening a line and covering it. Each one starts from here.
  const open = useRef<ClipView | null>(null);
  const show = useCallback((view: ClipView | null) => {
    open.current = view;
    setClip(view);
  }, []);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'failed'>('saved');
  const draft = useRef({text: '', saved: '', timer: undefined as ReturnType<typeof setTimeout> | undefined});

  const textOf = (view: ClipView) => view.track === 'ja' ? view.line.ja.text : view.line.translations[view.track].text;
  const showText = useCallback((value: string) => {
    clearTimeout(draft.current.timer);
    draft.current = {text: value, saved: value, timer: undefined};
    setText(value);
    setSaveState('saved');
  }, []);

  const guard = useCallback(async <T,>(name: string, work: () => Promise<T>): Promise<T | null> => {
    setBusy(name);
    setError('');
    try { return await work(); } catch (cause) { setError(message(cause)); return null; } finally { setBusy(''); }
  }, []);

  const refresh = useCallback(() => guard('shelf', async () => {
    const next: Shelf = await window.backend.invoke('subtitling:shelf');
    setShelf(next);
    return next;
  }), [guard]);
  useEffect(() => { void refresh(); }, [refresh]);
  // Clips can be added while Miteiru is behind another window.
  useEffect(() => {
    const look = () => { if (!open.current) void refresh(); };
    window.addEventListener('focus', look);
    return () => window.removeEventListener('focus', look);
  }, [refresh]);

  const chooseFolder = useCallback(() => guard('folder', async () => {
    const next: Shelf | null = await window.backend.invoke('subtitling:choose-folder');
    if (next) setShelf(next);
    return next;
  }), [guard]);
  const useStandardFolder = useCallback(() => guard('folder', async () => {
    const next: Shelf = await window.backend.invoke('subtitling:standard-folder');
    setShelf(next);
    return next;
  }), [guard]);

  /** Put an update where it belongs. A reply for a line the learner has left only changes the timeline. */
  const apply = useCallback((clipId: string, {line, summary}: LineUpdate, move?: Track) => {
    const view = open.current;
    if (view?.id !== clipId) return;
    const lines = view.lines.map(item => item.id === summary.id ? summary : item);
    show(move || view.line.id === line.id ? {...view, lines, line, track: move ?? view.track} : {...view, lines});
  }, [show]);

  /** Save what's in the editor now. Resolves to false when it could not be written, so nothing moves on without it. */
  const flush = useCallback(async () => {
    const view = open.current;
    const {text: value, saved, timer} = draft.current;
    clearTimeout(timer);
    if (!view || value === saved) return true;
    setSaveState('saving');
    try {
      const update: LineUpdate = await window.backend.invoke('subtitling:write', view.id, view.line.id, view.track, value);
      if (draft.current.text === value) { draft.current.saved = value; setSaveState('saved'); }
      apply(view.id, update);
      return true;
    } catch (cause) {
      setSaveState('failed');
      setError(message(cause));
      return false;
    }
  }, [apply]);

  const edit = useCallback((value: string) => {
    setText(value);
    clearTimeout(draft.current.timer);
    draft.current.text = value;
    if (value === draft.current.saved) return setSaveState('saved');
    setSaveState('saving');
    draft.current.timer = setTimeout(() => { void flush(); }, SAVE_AFTER_MS);
  }, [flush]);

  const openClip = useCallback((id: string) => guard('open', async () => {
    const view: ClipView = await window.backend.invoke('subtitling:open', id);
    show(view);
    showText(textOf(view));
    return view;
  }), [guard, show, showText]);

  const closeClip = useCallback(async () => {
    if (!await flush()) return false;
    show(null);
    showText('');
    await refresh();
    return true;
  }, [flush, refresh, show, showText]);

  const go = useCallback(async (line: string, track: Track) => {
    const view = open.current;
    if (!view || !await flush()) return null;
    return guard('go', async () => {
      const update: LineUpdate = await window.backend.invoke('subtitling:go', view.id, line, track);
      apply(view.id, update, track);
      showText(track === 'ja' ? update.line.ja.text : update.line.translations[track].text);
      return update;
    });
  }, [apply, flush, guard, showText]);

  /** Run one step on the line in the editor, then show the text the backend kept. */
  const act = useCallback(async (action: Action, ...args: unknown[]) => {
    const view = open.current;
    if (!view) return null;
    // These carry the editor's text themselves, so a pending save would only write the same words twice.
    clearTimeout(draft.current.timer);
    if (!['check', 'compare', 'ask'].includes(action) && !await flush()) return null;
    const typed = draft.current.text;
    return guard(action, async () => {
      const update: LineUpdate = await window.backend.invoke(`subtitling:${action}`, view.id, view.line.id, ...args);
      apply(view.id, update);
      const now = open.current;
      if (now?.id === view.id && now.line.id === view.line.id) {
        const kept = now.track === 'ja' ? update.line.ja.text : update.line.translations[now.track].text;
        // A key pressed while this ran belongs to the learner. Keep it and save it next.
        if (draft.current.text === typed) showText(kept);
        else { draft.current.saved = kept; void flush(); }
      }
      return update;
    });
  }, [apply, flush, guard, showText]);

  // A review can arrive for any line, also while the learner types. Their text stays.
  const [arrived, setArrived] = useState<{clip: string; line: string} | null>(null);
  useEffect(() => window.backend.on('subtitling:changed', async (change: {clip: string; line: string}) => {
    const view = open.current;
    if (view?.id === change.clip && view.line.id === change.line) {
      const update: LineUpdate | null = await window.backend.invoke('subtitling:go', view.id, view.line.id, view.track).catch(() => null);
      if (update) apply(view.id, update);
      return;
    }
    setArrived(change);
  }), [apply]);
  useEffect(() => () => { void flush(); }, [flush]);

  return {
    shelf, clip, text, busy, error, saveState, arrived, dismissArrived: () => setArrived(null), dismissError: () => setError(''),
    refresh, chooseFolder, useStandardFolder, openClip, closeClip, go, edit, act, flush,
  };
}
export type SubtitlingDesk = ReturnType<typeof useSubtitling>;
