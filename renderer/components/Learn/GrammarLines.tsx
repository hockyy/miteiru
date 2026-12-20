import React, { useState } from 'react';
import type { useGrammarNotes } from '../../hooks/useGrammarNotes';
import type { GrammarLine, JpGrammarEntry } from '../../types/jpGrammar';
import { UI_ACTION_BTN, UI_ACTION_BTN_PRIMARY, UI_FIELD_INPUT, UI_SECTION } from '../UI';
import { GrammarLevel, HighlightedLine } from './GrammarInLine';

type Notes = ReturnType<typeof useGrammarNotes>;

function LineForm({entry, notes, line, onDone}: {
  entry: JpGrammarEntry;
  notes: Notes;
  line?: GrammarLine;
  onDone: () => void;
}) {
  const [sentence, setSentence] = useState(line?.sentence ?? '');
  const [meaning, setMeaning] = useState(line?.meaning ?? '');
  const [range, setRange] = useState([line?.start ?? 0, line?.end ?? 0]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [start, end] = range;
  const selected = sentence.slice(start, end).trim();

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!selected || busy) return;
    setBusy(true);
    setError('');
    try {
      await notes.saveLine(entry.id, { sentence, start, end, meaning });
      onDone();
    } catch {
      setError('Could not save this example. Try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="space-y-2" onSubmit={save}>
      {!line && <>
        <label className="block text-xs font-semibold text-blue-900">
          Your sentence
          <textarea className={UI_FIELD_INPUT} lang="ja" value={sentence} rows={3}
            onChange={event => {
              const text = event.target.value;
              const index = text.indexOf(entry.form);
              setSentence(text);
              setRange(index < 0 ? [0, 0] : [index, index + entry.form.length]);
            }}
            onSelect={event => {
              const {selectionStart, selectionEnd} = event.currentTarget;
              if (selectionStart < selectionEnd) setRange([selectionStart, selectionEnd]);
            }} />
        </label>
        <p className="text-xs text-blue-800">Select the part to hide during practice.</p>
        {selected && <HighlightedLine line={{sentence, start, end, meaning}} />}
      </>}
      <label className="block text-xs font-semibold text-blue-900">
        Translation (optional)
        <input className={UI_FIELD_INPUT} value={meaning} onChange={event => setMeaning(event.target.value)} />
      </label>
      {error && <p role="alert" className="text-xs text-red-800">{error}</p>}
      <div className="flex gap-2">
        <button className={UI_ACTION_BTN_PRIMARY} disabled={!selected || busy} type="submit">Save</button>
        <button className={UI_ACTION_BTN} disabled={busy} type="button" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

function SavedLine({entry, notes, line, onAnalyze}: {
  entry: JpGrammarEntry;
  notes: Notes;
  line: GrammarLine;
  onAnalyze: (text: string) => void;
}) {
  const [mode, setMode] = useState<'view' | 'edit' | 'remove'>('view');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const reset = () => { setMode('view'); setError(''); };

  async function remove() {
    setBusy(true);
    try {
      await notes.removeLine(entry.id, line);
    } catch {
      setError('Could not remove this line. Try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2 rounded-lg border border-indigo-200 bg-white p-2">
      <HighlightedLine line={line} />
      {mode === 'edit' ? <LineForm entry={entry} notes={notes} line={line} onDone={reset} /> : <>
        {line.meaning && <p className="text-sm text-slate-700">{line.meaning}</p>}
        {error && <p role="alert" className="text-xs text-red-800">{error}</p>}
        <div className="flex flex-wrap items-center gap-1.5">
          {mode === 'remove' ? <>
            <span className="text-xs text-blue-950">Remove this line?</span>
            <button className={UI_ACTION_BTN} type="button" disabled={busy} onClick={remove}>Yes, remove</button>
            <button className={UI_ACTION_BTN} type="button" disabled={busy} onClick={reset}>Cancel</button>
          </> : <>
            <button className={UI_ACTION_BTN} type="button" onClick={() => onAnalyze(line.sentence)}>Analyze</button>
            <button className={UI_ACTION_BTN} type="button" onClick={() => setMode('edit')}>
              {line.meaning ? 'Edit translation' : 'Add translation'}
            </button>
            <button className={UI_ACTION_BTN} type="button" onClick={() => setMode('remove')}>Remove</button>
          </>}
        </div>
      </>}
    </div>
  );
}

export function GrammarLines({entry, notes, onAnalyze}: {
  entry: JpGrammarEntry;
  notes: Notes;
  onAnalyze: (text: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const lines = notes.getGrammarNote(entry.id)?.lines ?? [];
  return (
    <section className="space-y-2 border-t border-indigo-200 pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h5 className="text-xs font-bold text-indigo-800">My lines ({lines.length})</h5>
        {!adding && <button type="button" className={UI_ACTION_BTN} onClick={() => setAdding(true)}
          disabled={notes.readFailed || notes.isLoading}>Add my own line</button>}
      </div>
      {adding && <LineForm entry={entry} notes={notes} onDone={() => setAdding(false)} />}
      {lines.map(line => <SavedLine key={JSON.stringify([line.sentence, line.start, line.end])}
        entry={entry} notes={notes} line={line} onAnalyze={onAnalyze} />)}
    </section>
  );
}

export type GrammarPracticeItem = { entry: JpGrammarEntry; line: GrammarLine };

export function GrammarPractice({items, onFinish, onStudy}: {
  items: GrammarPracticeItem[]; onFinish: () => void; onStudy?: (point: JpGrammarEntry) => void;
}) {
  const [index, setIndex] = useState(0);
  const [revealed, reveal] = useState(false);
  const [hint, showHint] = useState(false);
  const {entry, line} = items[index];
  const last = index === items.length - 1;
  return (
    <section className={`${UI_SECTION} space-y-3 p-4 text-sm text-blue-950`} aria-label="Grammar practice">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-bold">Line {index + 1} of {items.length}</span>
        <button type="button" className={UI_ACTION_BTN} onClick={onFinish}>End practice</button>
      </div>
      <p>What fits in the gap?</p>
      <div aria-live="polite" className="space-y-2">
        <HighlightedLine line={line} hide={!revealed} />
        {revealed && <p><GrammarLevel entry={entry} /> <strong lang="ja">{entry.form}</strong> {entry.reading}</p>}
        {(hint || revealed) && <p>{entry.meaning}</p>}
        {revealed && line.meaning && <p>{line.meaning}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {!revealed ? <>
          <button className={UI_ACTION_BTN_PRIMARY} type="button" onClick={() => reveal(true)}>Show answer</button>
          {!hint && <button className={UI_ACTION_BTN} type="button" onClick={() => showHint(true)}>Hint</button>}
        </> : <button className={UI_ACTION_BTN_PRIMARY} type="button" onClick={() => {
          if (last) { onFinish(); return; }
          reveal(false);
          showHint(false);
          setIndex(value => value + 1);
        }}>{last ? 'Finish' : 'Next line'}</button>}
        {revealed && onStudy && <button type="button" className={UI_ACTION_BTN} onClick={() => onStudy(entry)}>
          Study this point
        </button>}
      </div>
    </section>
  );
}
