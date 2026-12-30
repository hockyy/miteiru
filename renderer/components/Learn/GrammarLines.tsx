import React, { useState } from 'react';
import type { useGrammarNotes } from '../../hooks/useGrammarNotes';
import { useAppControls } from '../../hooks/useAppControls';
import type { GrammarLine, JpGrammarEntry } from '../../types/jpGrammar';
import { practiceLessons } from '../../utils/jpGrammarPractice';
import { UI_ACTION_BTN, UI_ACTION_BTN_PRIMARY, UI_FIELD_INPUT, UI_SECTION } from '../UI';
import { GrammarLevel, HighlightedLine } from './GrammarInLine';
import { fitsSheet } from './InfographicSheets';

type Notes = ReturnType<typeof useGrammarNotes>;
type Mode = 'edit' | 'remove';
type Editor = {active: boolean; visible: boolean};
const bundledSentences = new Set(Object.values(practiceLessons).map(lesson => lesson.sentence.trim()));
const personal = (line: GrammarLine) => fitsSheet(line.sentence) && !bundledSentences.has(line.sentence.trim());

function LineForm({entry, notes, line, onDone, active, visible}: Editor & {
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
  const changed = sentence !== (line?.sentence ?? '') || meaning !== (line?.meaning ?? '');
  const editSentence = (text: string) => {
    const index = text.indexOf(entry.form);
    setSentence(text);
    setRange(index < 0 ? [0, 0] : [index, index + entry.form.length]);
  };

  async function save() {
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
  // The active editor owns the controls until save or cancel. A different grammar point
  // unmounts the form and would discard the draft, even if the panel was hidden manually.
  useAppControls(!active ? null : {
    scope: 'grammarLine', modal: true, dirty: changed || busy ? 'an unfinished grammar line' : undefined,
    state: {visible, editing: !!line, busy, failed: !!error, changed, selected: !!selected},
    actions: !visible || busy ? {} : {
      sentence: !line && {
        label: 'Enter a sentence for grammar practice.',
        args: {text: {type: 'string', maxLength: 5000}},
        confirm: sentence ? 'Replace the sentence and selection in this grammar draft?' : undefined,
        run: ({text}) => editSentence(text),
      },
      range: !line && !!sentence && {
        label: 'Choose the part to hide, using zero-based UTF-16 offsets with an exclusive end.',
        args: {
          start: {type: 'integer', minimum: 0, maximum: sentence.length - 1},
          end: {type: 'integer', minimum: 1, maximum: sentence.length},
        },
        confirm: selected ? 'Replace the selected practice range?' : undefined,
        run: args => {
          const boundary = (index: number) => !/[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(sentence.slice(index - 1, index + 1));
          if (!boundary(args.start) || !boundary(args.end) || !sentence.slice(args.start, args.end).trim()) {
            throw new Error('Select a nonempty range of complete characters.');
          }
          setRange([args.start, args.end]);
        },
      },
      translation: {
        label: 'Enter the optional translation.',
        args: {text: {type: 'string', maxLength: 5000}},
        confirm: meaning ? 'Replace the translation in this grammar draft?' : undefined,
        run: ({text}) => setMeaning(text),
      },
      save: !!selected && !notes.isLoading && !notes.readFailed && {
        label: 'Save the selected line and translation.',
        confirm: 'Save this grammar line and replace any translation already saved for it?', run: save,
      },
      cancel: {
        label: 'Cancel editing.', confirm: changed ? 'Discard this unfinished grammar line?' : undefined, run: onDone,
      },
    },
  });
  return (
    <form className="space-y-2" onSubmit={event => { event.preventDefault(); void save(); }}>
      {!line && <>
        <label className="block text-xs font-semibold text-blue-900">
          Your sentence
          <textarea className={UI_FIELD_INPUT} lang="ja" value={sentence} rows={3}
            disabled={busy} onChange={event => editSentence(event.target.value)}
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
        <input className={UI_FIELD_INPUT} disabled={busy} value={meaning} onChange={event => setMeaning(event.target.value)} />
      </label>
      {error && <p role="alert" className="text-xs text-red-800">{error}</p>}
      <div className="flex gap-2">
        <button className={UI_ACTION_BTN_PRIMARY} disabled={!selected || busy} type="submit">Save</button>
        <button className={UI_ACTION_BTN} disabled={busy} type="button" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

function SavedLine({entry, notes, line, onAnalyze, onStudySheet, mode, setMode, active, visible}: Editor & {
  entry: JpGrammarEntry;
  notes: Notes;
  line: GrammarLine;
  onAnalyze: (text: string) => void;
  onStudySheet?: (sentence: string) => void;
  mode?: Mode;
  setMode: (mode?: Mode) => void;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const reset = () => { setMode(); setError(''); };
  // Only the learner's own sentence may leave the catalog, never a bundled lesson example they saved.
  const canMakeSheet = !!onStudySheet && personal(line);

  async function remove() {
    setBusy(true);
    try {
      await notes.removeLine(entry.id, line);
      reset();
    } catch {
      setError('Could not remove this line. Try again.');
    } finally {
      setBusy(false);
    }
  }
  useAppControls(!active || mode !== 'remove' ? null : {
    scope: 'grammarRemoval', modal: true,
    state: {visible, busy, failed: !!error},
    actions: !visible || busy ? {} : {
      remove: !notes.isLoading && !notes.readFailed && {
        label: 'Remove this saved line.', confirm: 'Delete the selected saved grammar line and its translation?', run: remove,
      },
      cancel: {label: 'Keep this line.', run: reset},
    },
  });
  return (
    <div className="space-y-2 rounded-lg border border-indigo-200 bg-white p-2">
      <HighlightedLine line={line} />
      {mode === 'edit' ? <LineForm active={active} visible={visible} entry={entry} notes={notes} line={line} onDone={reset} /> : <>
        {line.meaning && <p className="text-sm text-slate-700">{line.meaning}</p>}
        {error && <p role="alert" className="text-xs text-red-800">{error}</p>}
        <div className="flex flex-wrap items-center gap-1.5">
          {mode === 'remove' ? <>
            <span className="text-xs text-blue-950">Remove this line?</span>
            <button className={UI_ACTION_BTN} type="button" disabled={busy} onClick={remove}>Yes, remove</button>
            <button className={UI_ACTION_BTN} type="button" disabled={busy} onClick={reset}>Cancel</button>
          </> : <>
            <button className={UI_ACTION_BTN} type="button" onClick={() => onAnalyze(line.sentence)}>Analyze</button>
            {canMakeSheet && <button className={UI_ACTION_BTN} type="button" onClick={() => onStudySheet(line.sentence)}>Study sheet</button>}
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

const lineKey = (line: GrammarLine) => JSON.stringify([line.sentence, line.start, line.end]);

export function GrammarLines({entry, notes, onAnalyze, onStudySheet, visible = true}: {
  entry: JpGrammarEntry;
  notes: Notes;
  onAnalyze: (text: string) => void;
  onStudySheet?: (sentence: string) => void;
  visible?: boolean;
}) {
  const lines = notes.getGrammarNote(entry.id)?.lines ?? [];
  // Multiple forms can be open by hand. Use the most recently opened one for MCP and
  // keep the rest mounted. Match by line identity so inserting another line never retargets an edit.
  const [editors, setEditors] = useState(new Map<string, Mode>());
  const setMode = (key: string, mode?: Mode) => setEditors(previous => {
    const next = new Map(previous);
    if (mode) next.set(key, mode);
    else next.delete(key);
    return next;
  });
  const keys = lines.map(lineKey);
  const active = [...editors.keys()].filter(key => !key || keys.includes(key)).at(-1);
  const adding = editors.has('');
  const add = () => setMode('', 'edit');
  const ready = !notes.readFailed && !notes.isLoading;
  const args = {index: {type: 'integer' as const, minimum: 0, maximum: lines.length - 1}};
  const sheetIndexes = ready && onStudySheet ? lines.flatMap((line, index) => personal(line) ? [index] : []) : [];
  useAppControls(!visible ? null : {
    scope: 'grammarLines',
    state: {count: lines.length, adding, selectedIndex: active ? keys.indexOf(active) : null, sheetIndexes},
    actions: {
      add: ready && !adding && {label: 'Add a personal grammar line.', run: add},
      infographic: !!sheetIndexes.length && {
        label: 'Make a private study sheet from a personal example. Choose a zero-based index in sheetIndexes.', args,
        run: async ({index}) => {
          if (!sheetIndexes.includes(index)) throw new Error('Choose an available personal line.');
          await onStudySheet(lines[index].sentence);
        },
      },
      edit: ready && lines.length > 0 && {
        label: 'Edit a saved translation by zero-based line index.', args, run: ({index}) => setMode(keys[index], 'edit'),
      },
      remove: ready && lines.length > 0 && {
        label: 'Show the removal decision for a saved line by zero-based index.', args,
        run: ({index}) => setMode(keys[index], 'remove'),
      },
      analyze: lines.length > 0 && {
        label: 'Open a saved sentence in Read by zero-based index.', args,
        confirm: 'Replace Read with this saved sentence? Google may translate it if auto-translate is on.',
        run: ({index}) => onAnalyze(lines[index].sentence),
      },
    },
  });
  return (
    <section className="space-y-2 border-t border-indigo-200 pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h5 className="text-xs font-bold text-indigo-800">My lines ({lines.length})</h5>
        {!adding && <button type="button" className={UI_ACTION_BTN} onClick={add}
          disabled={notes.readFailed || notes.isLoading}>Add my own line</button>}
      </div>
      {adding && <LineForm visible={visible} active={active === ''} entry={entry} notes={notes} onDone={() => setMode('')} />}
      {lines.map((line, index) => <SavedLine key={keys[index]} visible={visible} active={active === keys[index]}
        mode={editors.get(keys[index])} setMode={mode => setMode(keys[index], mode)}
        entry={entry} notes={notes} line={line} onAnalyze={onAnalyze} onStudySheet={onStudySheet} />)}
    </section>
  );
}

export type GrammarPracticeItem = { entry: JpGrammarEntry; line: GrammarLine };

export function GrammarPractice({items, onFinish, onStudy, visible = true}: {
  items: GrammarPracticeItem[]; onFinish: () => void; onStudy?: (point: JpGrammarEntry) => void;
  visible?: boolean;
}) {
  const [index, setIndex] = useState(0);
  const [revealed, reveal] = useState(false);
  const [hint, showHint] = useState(false);
  const {entry, line} = items[index];
  const last = index === items.length - 1;
  const next = () => {
    if (last) { onFinish(); return; }
    reveal(false);
    showHint(false);
    setIndex(value => value + 1);
  };
  useAppControls(!visible ? null : {
    scope: 'grammarPractice',
    state: {index, count: items.length, revealed, hint},
    actions: {
      hint: !hint && !revealed && {label: 'Show a hint.', run: () => showHint(true)},
      reveal: !revealed && {label: 'Show the answer.', run: () => reveal(true)},
      next: revealed && {label: last ? 'Finish.' : 'Next line.', run: next},
      study: revealed && !!onStudy && {label: 'Study the point.', run: () => onStudy(entry)},
      end: {label: 'End practice.', run: onFinish},
    },
  });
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
        </> : <button className={UI_ACTION_BTN_PRIMARY} type="button" onClick={next}>{last ? 'Finish' : 'Next line'}</button>}
        {revealed && onStudy && <button type="button" className={UI_ACTION_BTN} onClick={() => onStudy(entry)}>
          Study this point
        </button>}
      </div>
    </section>
  );
}
