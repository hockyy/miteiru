import {useLayoutEffect, useState} from 'react';
import {flushSync} from 'react-dom';
import type {LiveCaptionsApiState} from '../types/liveCaptions';

/** Windows Live Captions can outlive the page that started it, including on flashcards.
 * Only an explicit idle state is safe. A failed bridge needn't mean the microphone is off. */
export function useCaptioning(active: boolean): boolean | null {
  const [captioning, setCaptioning] = useState<boolean | null>(null);
  useLayoutEffect(() => {
    setCaptioning(null);
    if (!active || window.miteiru?.platform !== 'win32') return;
    let closed = false;
    let last: boolean | null = null;
    const update = (state?: LiveCaptionsApiState) => {
      if (closed) return;
      const guarded = state?.running !== false || !!state.latestError ||
        (state.state !== 'stopped' && state.state !== 'unsupported');
      // Stop a pending WAV before the next native reply can start it, even if React batches events.
      if (guarded && last === false) flushSync(() => setCaptioning(true));
      else setCaptioning(guarded);
      last = guarded;
    };
    let offState: () => void;
    let offError: () => void;
    try {
      const api = window.miteiru.liveCaptions;
      offState = api.onState(update);
      offError = api.onError?.(() => update());
      // A notification while the initial request is in flight supersedes that snapshot.
      void api.getState().then(state => { if (last === null) update(state); }, () => { if (last === null) update(); });
    } catch {
      update();
    }
    return () => {
      closed = true;
      offState?.();
      offError?.();
    };
  }, [active]);
  return active ? captioning : null;
}
