import { useEffect, useState } from 'react';
import type { JpGrammarEntry } from '../types/jpGrammar';
import { fetchJpGrammarCatalog } from '../utils/jpGrammarCatalog';

export function useGrammarCatalog(enabled: boolean) {
  const [entries, setEntries] = useState<JpGrammarEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    fetchJpGrammarCatalog().then(catalog => {
      if (active) setEntries(catalog.entries);
    }, () => {
      if (active) setError('Could not load the Japanese grammar catalog.');
    });
    return () => { active = false; };
  }, [enabled, attempt]);
  return {
    entries, error, loading: enabled && !entries.length && !error,
    retry: () => { setError(null); setAttempt(value => value + 1); },
  };
}
