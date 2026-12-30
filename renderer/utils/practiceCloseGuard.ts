import type {LiveCaptionsApiState} from '../types/liveCaptions';

type CaptionStatus = Pick<LiveCaptionsApiState, 'running' | 'state' | 'hasHistory'>;
export type CaptionCloseState = 'idle' | 'active' | 'history' | 'unknown';

/** Keep only the reason to hold a close. No caption text or source information. */
export function captionCloseState({running, state, hasHistory}: CaptionStatus): CaptionCloseState {
  if (running || state === 'running' || state === 'starting') return 'active';
  return hasHistory ? 'history' : 'idle';
}

interface ClosePort {
  // Tauri holds a requested close while this listener exists. Releasing
  // the listener and requesting close again needs no destroy permission.
  listen: (handler: () => void) => Promise<() => void>;
  pending: () => boolean;
  subscribe: (changed: () => void) => () => void;
  ask: () => boolean;
  flush: () => Promise<void>;
  close: () => Promise<void>;
  failed: () => void;
}

/** Remain attached across navigation only while a draft or paid exercise is at risk. */
export function guardPracticeClose(port: ClosePort) {
  let mounted = true;
  let closing = false;
  let revision = 0;
  let listening: Promise<() => void> | undefined;

  async function release() {
    const current = listening;
    listening = undefined;
    if (current) await (await current)();
  }

  async function requested() {
    if (!mounted || closing) return;
    const before = revision;
    closing = true;
    let requestedClose = false;
    try {
      if (port.pending() && !port.ask()) return;
      // A new request, failed write or completed result invalidates the
      // decision. Never discard a result that arrived behind the prompt.
      await port.flush();
      if (!mounted || before !== revision) return;
      await release();
      if (mounted && before === revision) {
        await port.close();
        requestedClose = true;
      }
    } catch {
      port.failed();
    } finally {
      closing = false;
      // A normal Tauri close posts an event. Reinstalling the listener
      // before that event runs would intercept our own confirmed close.
      if (!requestedClose || before !== revision) refresh();
    }
  }

  function refresh() {
    ++revision;
    if (closing || !mounted) return;
    if (!port.pending()) {
      void release().catch(port.failed);
    } else if (!listening) {
      const registered = port.listen(() => { void requested(); });
      listening = registered;
      void registered.catch(() => {
        if (registered === listening) {
          listening = undefined;
          port.failed();
        }
      });
    }
  }
  const unsubscribe = port.subscribe(refresh);
  refresh();
  return () => {
    mounted = false;
    unsubscribe();
    void release().catch(port.failed);
  };
}
