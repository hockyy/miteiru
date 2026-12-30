import {useEffect, useMemo, useState} from 'react';
import {invoke} from '@tauri-apps/api/core';
import {emitTo, type UnlistenFn} from '@tauri-apps/api/event';
import {getCurrentWebviewWindow} from '@tauri-apps/api/webviewWindow';
import type {FloatingCaptionFont} from './useFloatingCaptionFont';

export interface FloatingCaption {
  text: string;
  lang: string;
  mic: boolean;
  clickThrough: boolean;
  fontFamily?: string;
}

export interface CaptionWindowControl {
  open: boolean;
  busy: boolean;
  error: string;
  toggle: () => void;
  clickThrough: boolean;
  setClickThrough: (enabled: boolean) => void;
}

const setWindow = (open: boolean) => invoke<void>('set_caption_window', {open});

/** Only the current, throttled line crosses to the display. No history or device names. */
export function useFloatingCaptions(active: boolean, {text, lang, mic}: Pick<FloatingCaption, 'text' | 'lang' | 'mic'>,
  font?: FloatingCaptionFont): CaptionWindowControl | undefined {
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(0);
  const [clickThrough, setClickThrough] = useState(false);
  const [error, setError] = useState('');
  const enabled = active && typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
  const preset = font?.preset;
  const fontFamily = font?.failed ? undefined : font?.value;

  useEffect(() => {
    if (!enabled) {
      setOpen(false);
      setError('');
      return;
    }
    if (!open) return;
    let disposed = false;
    let requested = false;
    let timeout: ReturnType<typeof setTimeout>;
    const listeners: UnlistenFn[] = [];
    const main = getCurrentWebviewWindow();
    const connect = async () => {
      // Register before opening. Readiness also fires after a reload of just the display.
      for (const [event, callback] of [
        ['caption-window-closed', () => {
          requested = false;
          setOpen(false);
        }],
        ['caption-window-ready', () => {
          clearTimeout(timeout);
          setReady(revision => revision + 1);
        }],
        ['caption-window-through', (value: unknown) => {
          if (value === null) {
            setError('Couldn’t change click-through. Reopen floating captions.');
            setOpen(false);
          }
        }],
        ['caption-window-stop', () => {
          void window.miteiru.liveCaptions.stop().catch(() => setError('Couldn’t stop captions. Try Stop again.'));
        }],
        ['caption-window-font', (name: unknown) => {
          // Only a known preset name can cross back. The picker shows any save error.
          if (preset) void preset(name).catch(() => {});
        }],
      ] as const) {
        const unlisten = await main.listen(event, message => { if (!disposed) callback(message?.payload); });
        if (disposed) return unlisten();
        listeners.push(unlisten);
      }
      requested = true;
      timeout = setTimeout(() => {
        setError('Floating captions didn’t connect. Try again.');
        setOpen(false);
      }, 10000);
      await setWindow(true);
    };
    void connect().catch(() => {
      if (disposed) return;
      setError('Couldn’t open floating captions. Try again.');
      setOpen(false);
    });
    return () => {
      disposed = true;
      clearTimeout(timeout);
      listeners.forEach(unlisten => unlisten());
      setReady(0);
      setClickThrough(false);
      if (requested) void setWindow(false).catch(() => setError('Close the floating window with Escape.'));
    };
  }, [enabled, open, preset]);

  useEffect(() => {
    if (!enabled || !open || !ready) return;
    void emitTo('captions', 'caption-line', {text, lang, mic, clickThrough, fontFamily}).catch(() => {
      setError('Couldn’t update floating captions. Try again.');
      setOpen(false);
    });
  }, [enabled, open, ready, text, lang, mic, clickThrough, fontFamily]);

  return useMemo(() => enabled ? {
    open, busy: open && !ready, error, clickThrough, setClickThrough,
    toggle: () => {
      setError('');
      setOpen(previous => !previous);
    },
  } : undefined, [enabled, open, ready, error, clickThrough]);
}
