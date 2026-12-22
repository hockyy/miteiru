import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const cacheSize = 128;
export const liveTranslationDelay = 120;

type Translate = (text: string) => Promise<unknown>;
type Translation =
  | { status: 'pending' }
  | { status: 'error'; message: string }
  | { status: 'done'; text: string; started: number; elapsed?: number; cached: boolean };

/** The native protocol is serial. Never enqueue intermediate drafts behind a running inference. */
function createSession(invoke: Translate) {
  const cache = new Map<string, string>();
  let current: { text: string; reply: Promise<string> } | undefined;

  async function run(text: string) {
    const value = await invoke(text);
    if (typeof value !== 'string' || !value.trim()) throw new Error('No translation returned. Try a shorter sentence.');
    if (cache.size >= cacheSize) cache.delete(cache.keys().next().value);
    const translation = value.trim();
    cache.set(text, translation);
    return translation;
  }

  return {
    cache,
    async translate(text: string, isCurrent: () => boolean) {
      if (current && current.text !== text) {
        // Failures belong to the earlier draft. Only the newest waiter gets the worker.
        await current.reply.catch(() => undefined);
        if (!isCurrent()) return;
      }
      current ??= { text, reply: run(text).finally(() => { current = undefined; }) };
      return current.reply;
    },
  };
}

/** Keep only successful translations in this panel, scoped to one installed model. */
export function useOfflineDraft(input: string, invoke: Translate | null, live: boolean) {
  const session = useMemo(() => invoke && createSession(invoke), [invoke]);
  const [response, setResult] = useState<(Translation & {source: string; session: typeof session}) | null>(null);
  const active = useRef<symbol | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const text = input.trim();
  const result = response?.source === text && response.session === session ? response : null;
  const tooLong = text.length > 500;
  const valid = !!session && !!text && !tooLong;

  const translate = useCallback(async () => {
    if (!valid || active.current) return;
    clearTimeout(timer.current);
    const started = performance.now();
    const draft = { source: text, session };
    const hit = session.cache.get(text);
    if (hit) {
      session.cache.delete(text);
      session.cache.set(text, hit);
      setResult({ ...draft, status: 'done', text: hit, started, cached: true });
      return;
    }
    const request = Symbol();
    active.current = request;
    const isCurrent = () => active.current === request;
    setResult({ ...draft, status: 'pending' });
    try {
      const reply = await session.translate(text, isCurrent);
      if (isCurrent() && reply) setResult({ ...draft, status: 'done', text: reply, started, cached: false });
    } catch (error) {
      if (isCurrent()) setResult({ ...draft, status: 'error', message: error instanceof Error ? error.message : 'Offline translation failed. Try again.' });
    } finally {
      if (isCurrent()) active.current = null;
    }
  }, [session, text, valid]);

  useEffect(() => {
    setResult(previous => previous?.source === text && previous.session === session && previous.status === 'done' ? previous : null);
    if (valid && live) {
      if (session.cache.has(text)) void translate();
      else timer.current = setTimeout(translate, liveTranslationDelay);
    }
    return () => {
      clearTimeout(timer.current);
      active.current = null;
    };
  }, [session, text, live, valid, translate]);

  useEffect(() => {
    if (result?.status !== 'done' || result.cached || result.elapsed !== undefined) return;
    const frame = window.requestAnimationFrame(() => {
      const elapsed = Math.round(performance.now() - result.started);
      setResult(current => current === result ? { ...current, elapsed } : current);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [result]);

  const busy = result?.status === 'pending';
  return { result, busy, tooLong, canTranslate: valid && !busy, translate };
}
