import { useEffect, useRef, useState } from 'react';

type Translation =
  | { status: 'pending' }
  | { status: 'error'; message: string }
  | { status: 'done'; text: string; started: number; elapsed?: number };

/** Check for the optional English → Japanese runtime without submitting any text. */
export function useOfflineTranslation(enabled: boolean, input: string, installed?: boolean) {
  const [ready, setReady] = useState<boolean | null>(null);
  const [result, setResult] = useState<Translation | null>(null);
  const active = useRef<symbol | null>(null);

  useEffect(() => {
    if (!enabled) {
      setReady(null);
      return;
    }
    if (installed !== undefined) {
      setReady(installed);
      return;
    }
    let current = true;
    window.backend.invoke('translation:offline-ready').then(
      installed => { if (current) setReady(installed === true); },
      () => { if (current) setReady(false); },
    );
    return () => { current = false; };
  }, [enabled, installed]);

  useEffect(() => {
    setResult(null);
    return () => { active.current = null; };
  }, [input, enabled]);

  useEffect(() => {
    if (result?.status !== 'done' || result.elapsed !== undefined) return;
    // Include the first model load, IPC, React commit and the next display frame.
    const frame = window.requestAnimationFrame(() => {
      const elapsed = Math.round(performance.now() - result.started);
      setResult(current => current === result ? { ...current, elapsed } : current);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [result]);

  const text = input.trim();
  const tooLong = text.length > 500;
  const busy = result?.status === 'pending';
  const canTranslate = enabled && ready === true && !!text && !tooLong && !busy;
  async function translate() {
    if (!canTranslate || active.current) return;
    const started = performance.now();
    const request = Symbol();
    active.current = request;
    setResult({ status: 'pending' });
    try {
      const reply = await window.backend.invoke('translation:offline', text);
      if (active.current !== request) return;
      if (typeof reply !== 'string' || !reply.trim()) throw new Error('No translation returned. Try a shorter sentence.');
      setResult({ status: 'done', text: reply.trim(), started });
    } catch (error) {
      if (active.current === request) {
        setResult({ status: 'error', message: error instanceof Error ? error.message : 'Offline translation failed. Try again.' });
      }
    } finally {
      if (active.current === request) active.current = null;
    }
  }

  function warm() {
    // Start loading when the learner focuses the field, without sending any draft text.
    if (enabled && ready && !busy) void window.backend.invoke('translation:offline-warm').catch(() => undefined);
  }
  return { ready: enabled ? ready : null, result, busy, tooLong, canTranslate, translate, warm };
}
