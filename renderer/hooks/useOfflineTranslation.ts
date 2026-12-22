import { useCallback, useEffect, useState } from 'react';
import { useOfflineDraft } from './useOfflineDraft';

/** Check for the optional English → Japanese runtime without submitting any text. */
export function useOfflineTranslation(enabled: boolean, input: string, installed?: boolean, live = false) {
  const [ready, setReady] = useState<boolean | null>(null);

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

  const invoke = useCallback((text: string) => window.backend.invoke('translation:offline', text), []);
  const draft = useOfflineDraft(input, enabled && ready ? invoke : null, live);
  function warm() {
    // Start loading when the learner focuses the field, without sending any draft text.
    if (enabled && ready && !draft.busy) void window.backend.invoke('translation:offline-warm').catch(() => undefined);
  }
  return { ready: enabled ? ready : null, ...draft, warm };
}
