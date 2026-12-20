import React from 'react';
import type { useGrammarStudy } from '../../hooks/useGrammarStudy';
import { GrammarLevelFilter, JLPT_LEVELS } from '../../types/jpGrammar';
import { MiteiruPanel, UI_ACTION_BTN, UI_ACTION_BTN_PRIMARY, UI_FIELD_INPUT, UI_SELECT } from '../UI';

export function GrammarStudyControls({study, onClose, onPractice, onExamples}: {
  study: ReturnType<typeof useGrammarStudy>;
  onClose: () => void;
  onPractice?: () => void;
  onExamples?: () => void;
}) {
  const { catalog, filtered, query, setQuery, level, setLevel, savedOnly, setSavedOnly, pickRandom } = study;
  return (
    <MiteiruPanel label="Japanese grammar" headerAction={
      <button type="button" onClick={onClose} className={UI_ACTION_BTN} aria-label="Close grammar">Close</button>
    }>
      <div className="space-y-2">
        <input type="search" className={UI_FIELD_INPUT} value={query}
          placeholder="Japanese, romaji or English"
          aria-label="Search grammar" onChange={event => setQuery(event.target.value)} />
        <div className="flex flex-wrap items-center gap-1.5">
          <div>
            <select className={UI_SELECT} value={level} aria-label="JLPT level"
              onChange={event => setLevel(event.target.value as GrammarLevelFilter)}>
              <option value="all">All levels</option>
              {JLPT_LEVELS.map(value => <option key={value} value={value}>{value}</option>)}
            </select>
          </div>
          <button type="button" className={savedOnly ? UI_ACTION_BTN_PRIMARY : UI_ACTION_BTN}
            aria-pressed={savedOnly} onClick={() => setSavedOnly(!savedOnly)}>
            {savedOnly ? '✓ ' : ''}Saved
          </button>
          <button type="button" className={UI_ACTION_BTN} disabled={!filtered.length} onClick={pickRandom}>
            Random grammar
          </button>
          {onExamples && <button type="button" className={UI_ACTION_BTN}
            title="Practice up to ten examples from the current results" onClick={onExamples}>Practice examples</button>}
          {onPractice && <button type="button" className={UI_ACTION_BTN_PRIMARY} onClick={onPractice}>
            Practice lines
          </button>}
        </div>
        <p role="status" className="text-xs font-medium text-blue-800">
          {catalog.loading ? 'Loading…' : `${filtered.length} ${filtered.length === 1 ? 'point' : 'points'} · Offline`}
        </p>
      </div>
    </MiteiruPanel>
  );
}
