import { useCallback, useEffect, useState } from 'react';
import { useOfflineDraft } from './useOfflineDraft';

type LocalLanguage = 'ja' | 'yue' | 'zh-CN' | 'zh-TW';
interface ModelInfo {
  language: LocalLanguage;
  version: string;
  modelSha256: string;
}
// The published Japanese worker uses the original no-language argument convention.
const languageArgs = (language: LocalLanguage) => language === 'ja' ? [] : [language];

/** A managed pack reports its own state. Probe local runtimes without sending the draft. */
export function useOfflineTranslation(language: LocalLanguage | null, input: string, installed?: boolean, live = false) {
  // Both Mandarin scripts use the same weights. Only the draft and its cache depend on the script.
  const pack = language === 'zh-TW' ? 'zh-CN' : language;
  const [probe, setProbe] = useState<{language: LocalLanguage; ready: boolean} | null>(null);
  const [info, setInfo] = useState<ModelInfo | null>(null);
  const ready = pack ? installed ?? (probe?.language === pack ? probe.ready : null) : null;

  useEffect(() => {
    setProbe(null);
    if (!pack || installed !== undefined) return;
    let current = true;
    window.backend.invoke('translation:offline-ready', ...languageArgs(pack)).then(
      found => { if (current) setProbe({language: pack, ready: found === true}); },
      () => { if (current) setProbe({language: pack, ready: false}); },
    );
    return () => { current = false; };
  }, [pack, installed]);

  useEffect(() => {
    setInfo(null);
    if (!pack || !ready) return;
    let current = true;
    // Optional metadata must never delay inference or make a legacy pack unavailable.
    window.backend.invoke('translation:offline-info', ...languageArgs(pack)).then(value => {
      if (current && typeof value?.version === 'string' && value.version && typeof value.modelSha256 === 'string') {
        setInfo({language: pack, version: value.version, modelSha256: value.modelSha256});
      }
    }).catch(() => undefined);
    return () => { current = false; };
  }, [pack, ready]);

  const invoke = useCallback((text: string) =>
    window.backend.invoke('translation:offline', text, ...languageArgs(language)), [language]);
  const draft = useOfflineDraft(input, ready ? invoke : null, live);
  function warm() {
    // Start loading when the learner focuses the field, without sending any draft text.
    if (language && ready && !draft.busy) void window.backend.invoke('translation:offline-warm', ...languageArgs(language)).catch(() => undefined);
  }
  return { ready, info: ready && info?.language === pack ? info : null, ...draft, warm };
}
