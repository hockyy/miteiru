import {useCallback, useEffect, useRef, useState} from 'react';
import type {ClipView, LineUpdate, Shelf, Track, Translation} from '../../main/subtitling/types';

const SAVE_AFTER_MS = 500;
const message = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong. Try again.';
type Action = 'write' | 'check' | 'hint' | 'reveal' | 'accept' | 'again' | 'compare' | 'judge' | 'ask' | 'withdraw';
interface ReviewNotice {clip: string; line: string; lang: Translation; covered: boolean}
interface EditorDraft {
  text: string;
  saved: string;
  timer?: ReturnType<typeof setTimeout>;
  writing?: Promise<boolean>;
  lastWrite?: LineUpdate;
}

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
  const draft = useRef<EditorDraft>({text: '', saved: ''});
  const moving = useRef(false);

  const textOf = (view: ClipView) => view.track === 'ja' ? view.line.ja.text : view.line.translations[view.track].text;
  const showText = useCallback((value: string) => {
    clearTimeout(draft.current.timer);
    draft.current = {text: value, saved: value};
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

  /** Autosave and navigation share one writer per editor. Include keys (even an undo) typed during a write. */
  const flush = useCallback((): Promise<boolean> => {
    const view = open.current;
    const current = draft.current;
    clearTimeout(current.timer);
    if (current.writing) return current.writing;
    if (!view || current.text === current.saved) return Promise.resolve(true);
    setSaveState('saving');
    const save = async () => {
      try {
        while (current.text !== current.saved) {
          const value = current.text;
          const update: LineUpdate = await window.backend.invoke('subtitling:write', view.id, view.line.id, view.track, value);
          current.saved = value;
          current.lastWrite = update;
          apply(view.id, update);
        }
        if (draft.current === current) setSaveState('saved');
        return true;
      } catch (cause) {
        if (draft.current === current) {
          setSaveState('failed');
          setError(message(cause));
        }
        return false;
      }
    };
    current.writing = save().finally(() => { current.writing = undefined; });
    return current.writing;
  }, [apply]);

  /** Watch and Save need the timeline returned by the last write, even before React renders it. */
  const savedClip = useCallback(async () => {
    const current = draft.current;
    if (moving.current || !await flush() || moving.current || draft.current !== current) return null;
    return open.current;
  }, [flush]);

  const edit = useCallback((value: string) => {
    setText(value);
    clearTimeout(draft.current.timer);
    draft.current.text = value;
    if (draft.current.writing) return;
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
    if (moving.current) return false;
    moving.current = true;
    try {
      if (!await flush()) return false;
      show(null);
      showText('');
      await refresh();
      return true;
    } finally { moving.current = false; }
  }, [flush, refresh, show, showText]);

  const go = useCallback(async (line: string, track: Track, retryJapanese?: boolean) => {
    const view = open.current;
    if (!view || moving.current) return null;
    moving.current = true;
    return guard('go', async () => {
      if (!await flush()) return null;
      const previous = draft.current.lastWrite;
      const target: LineUpdate = await window.backend.invoke('subtitling:go', view.id, line, track, ...(retryJapanese === undefined ? [] : [retryJapanese]));
      // The old text box is still live while the next line loads. Save its last keys before replacing it.
      if (!await flush()) return null;
      const latest = draft.current.lastWrite;
      const update = latest && latest !== previous && line === view.line.id ? latest : target;
      apply(view.id, update, track);
      showText(track === 'ja' ? update.line.ja.text : update.line.translations[track].text);
      return update;
    }).finally(() => { moving.current = false; });
  }, [apply, flush, guard, showText]);

  /** Run one step on the line in the editor, then show the text the backend kept. */
  const act = useCallback(async (action: Action, ...args: unknown[]) => {
    const view = open.current;
    if (!view || moving.current) return null;
    const typed = draft.current.text;
    // These carry the editor's text themselves, so a pending save would only write the same words twice.
    clearTimeout(draft.current.timer);
    if ((draft.current.writing || !['check', 'compare', 'ask'].includes(action)) && !await flush()) return null;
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
  const [arrived, setArrived] = useState<ReviewNotice | null>(null);
  useEffect(() => window.backend.on('subtitling:changed', async (change: ReviewNotice) => {
    const view = open.current;
    if (view?.id === change.clip && view.line.id === change.line) {
      // A review may land during navigation. Reading it must never write the old line back as the resume point.
      const latest: ClipView | null = await window.backend.invoke('subtitling:open', view.id).catch(() => null);
      if (open.current === view && latest?.line.id === change.line) {
        show({...view, line: latest.line});
      }
    }
    const here = open.current;
    if (!change.covered && (here?.id !== change.clip || here.line.id !== change.line || here.track !== change.lang)) setArrived(change);
  }), [show]);
  useEffect(() => {
    if (arrived && clip?.id === arrived.clip && clip.line.id === arrived.line && clip.track === arrived.lang) setArrived(null);
  }, [arrived, clip]);
  useEffect(() => () => { void flush(); }, [flush]);

  return {
    shelf, clip, text, busy, error, saveState, arrived, dismissArrived: () => setArrived(null), dismissError: () => setError(''),
    refresh, chooseFolder, useStandardFolder, openClip, closeClip, go, edit, act, flush, savedClip,
  };
}
export type SubtitlingDesk = ReturnType<typeof useSubtitling>;
