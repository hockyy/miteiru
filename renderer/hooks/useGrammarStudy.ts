import { useEffect, useMemo, useState } from 'react';
import type { GrammarLevelFilter, GrammarStudyEntry, JpGrammarEntry } from '../types/jpGrammar';
import { filterGrammarByLevel, getAdjacentGrammar, pickRandomGrammar, searchGrammarEntries } from '../utils/jpGrammarCatalog';
import { useGrammarCatalog } from './useGrammarCatalog';
import { hasGrammarStudyData, useGrammarNotes } from './useGrammarNotes';

export type GrammarRequest = { entry: JpGrammarEntry | null };

export function useGrammarStudy(request: GrammarRequest) {
  const catalog = useGrammarCatalog(true);
  const notes = useGrammarNotes();
  const [query, setQuery] = useState('');
  const [level, setLevel] = useState<GrammarLevelFilter>('all');
  const [savedOnly, setSavedOnly] = useState(false);
  const [current, select] = useState<JpGrammarEntry | null>(request.entry);

  useEffect(() => {
    setQuery('');
    setLevel('all');
    setSavedOnly(false);
    select(request.entry);
  }, [request]);

  const filtered = useMemo(() => {
    const entries = filterGrammarByLevel(catalog.entries, level);
    return searchGrammarEntries(savedOnly
      ? entries.filter(entry => hasGrammarStudyData(notes.getGrammarNote(entry.id)))
      : entries, query);
  }, [catalog.entries, level, savedOnly, notes.getGrammarNote, query]);

  const userData = current && notes.getGrammarNote(current.id);
  const entry: GrammarStudyEntry | null = current && {
    ...current, userData: hasGrammarStudyData(userData) ? userData : null,
  };

  function searchRelated(form: string) {
    setLevel('all');
    setSavedOnly(false);
    setQuery(form);
    select(null);
  }

  return {
    catalog, notes, filtered, entry, select, searchRelated,
    query, setQuery: (value: string) => { setQuery(value); select(null); },
    level, setLevel: (value: GrammarLevelFilter) => { setLevel(value); select(null); },
    savedOnly, setSavedOnly: (value: boolean) => { setSavedOnly(value); select(null); },
    previous: current && getAdjacentGrammar(filtered, current.id, -1),
    next: current && getAdjacentGrammar(filtered, current.id, 1),
    pickRandom: () => select(pickRandomGrammar(filtered)),
  };
}
