import React, { useState } from 'react';
import { hasGrammarStudyData } from '../../hooks/useGrammarNotes';
import type { useGrammarStudy } from '../../hooks/useGrammarStudy';
import { UI_ACTION_BTN, UI_SECTION } from '../UI';
import { GrammarLevel } from './GrammarInLine';

export function GrammarStudyResults({study}: {study: ReturnType<typeof useGrammarStudy>}) {
  const {filtered, select, notes, catalog, savedOnly, query} = study;
  const [limit, setLimit] = useState(30);
  if (catalog.loading) return null;
  if (catalog.error) return (
    <div role="alert" className="space-y-2 p-3 text-sm text-red-800">
      <p>{catalog.error}</p>
      <button type="button" className={UI_ACTION_BTN} onClick={catalog.retry}>Try again</button>
    </div>
  );
  if (!filtered.length) return (
    <p className={`${UI_SECTION} p-4 text-sm text-blue-900`}>
      {savedOnly && !query
        ? 'No saved points here yet. Open a pattern in a Japanese line and choose “Save line”.'
        : 'No matching grammar. Try a shorter search or another level.'}
    </p>
  );
  return (
    <div className={`${UI_SECTION} divide-y divide-blue-100`}>
      {filtered.slice(0, limit).map(entry => (
        <button type="button" key={entry.id} onClick={() => select(entry)}
          className="block w-full space-y-0.5 px-3 py-2 text-left hover:bg-yellow-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-700">
          <span className="flex flex-wrap items-center gap-1.5">
            <GrammarLevel entry={entry} />
            <strong lang="ja" className="text-sm text-blue-950">{entry.form}</strong>
            {hasGrammarStudyData(notes.getGrammarNote(entry.id)) &&
              <span className="text-xs font-medium text-green-800">Saved</span>}
          </span>
          <span className="block text-xs text-slate-600">{entry.reading}</span>
          <span className="block text-sm text-blue-950">{entry.meaning}</span>
        </button>
      ))}
      {filtered.length > limit && <div className="p-3">
        <button className={UI_ACTION_BTN} type="button" onClick={() => setLimit(value => value + 30)}>Show more</button>
      </div>}
    </div>
  );
}
