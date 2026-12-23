import React, {useEffect, useRef, useState} from "react";
import {BookOpen, Lightbulb, Pencil, X} from "lucide-react";
import {useDialogFocus} from "../../hooks/useDialogFocus";
import {getUserNoteKey, normalizeUserNoteEntry, useUserNotes} from "../../hooks/useUserNotes";
import {englishDefinition, englishKey, englishWords, type EnglishEntry, type EnglishSelection} from "../../utils/englishDefinitions";
import {UI_ACTION_BTN, UI_ACTION_BTN_PRIMARY, UI_TEXTAREA} from "../UI/miteiruUiTheme";
import {CopyButton} from "../Utils/CopyButton";

function PersonalNote({term, editing, onEdit}: {term: string; editing: boolean; onEdit: (value: boolean) => void}) {
  const {getUserNote, setUserNote, deleteUserNote, isLoading, readFailed} = useUserNotes();
  const key = getUserNoteKey(term, "en");
  const saved = getUserNote(key);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      if (draft.trim()) await setUserNote(key, normalizeUserNoteEntry({...saved, usageNote: draft}));
      else await deleteUserNote(key);
      onEdit(false);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  };
  if (readFailed) return <p role="alert">Couldn’t load personal notes.</p>;
  if (!editing) return <div className="flex items-start justify-between gap-3">
    {saved?.usageNote && <p className="whitespace-pre-wrap text-sm">{saved.usageNote}</p>}
    <button type="button" className={UI_ACTION_BTN + " shrink-0"} disabled={isLoading}
      onClick={() => { setDraft(saved?.usageNote ?? ""); setError(false); onEdit(true); }}>
      <Pencil size={13} aria-hidden/>{saved ? "Edit my note" : "Add my note"}
    </button>
  </div>;
  return <div className="space-y-2">
    <textarea autoFocus aria-label="My English note" className={UI_TEXTAREA} rows={2} value={draft}
      placeholder="A reminder or an example in your own words" disabled={saving} onChange={e => setDraft(e.target.value)}/>
    {error && <p role="alert" className="text-sm text-red-800">Couldn’t save your note. Please try again.</p>}
    <div className="flex justify-end gap-2">
      <button type="button" disabled={saving} className={UI_ACTION_BTN} onClick={() => onEdit(false)}>Cancel</button>
      <button type="button" disabled={saving || (!saved && !draft.trim())} className={UI_ACTION_BTN_PRIMARY} onClick={save}>
        {saving ? "Saving…" : draft.trim() ? "Save note" : "Delete my note"}
      </button>
    </div>
  </div>;
}

function Definition({term}: {term: string}) {
  const [entry, setEntry] = useState<EnglishEntry>();
  useEffect(() => {
    let current = true;
    englishDefinition(term).then(result => { if (current) setEntry(result); });
    return () => { current = false; };
  }, [term]);
  if (!entry) return <p role="status">Looking up word…</p>;
  const {note, senses, headword} = entry;
  const dictionary = senses.length > 0 && <div className="space-y-2">
    {headword !== term && <p className="text-sm text-blue-700">From <b>{headword}</b></p>}
    {senses.map(([part, meaning, example], i) => <div key={i}>
      <span className="mr-2 rounded bg-blue-100 px-1.5 py-0.5 text-xs font-bold text-blue-800">{part}</span>
      {meaning}
      {example && <p className="mt-1 text-sm italic text-blue-800">“{example}”</p>}
    </div>)}
    <p className="text-xs text-blue-700">WordNet 3.1 · Princeton University</p>
  </div>;
  if (!note) return dictionary || <p>{entry.unavailable
    ? "Couldn’t open the offline dictionary. Try again."
    : "No English entry found. This may be a name or a made-up word."}</p>;
  return <>
    <p className="text-lg font-semibold leading-snug">{note.definition}</p>
    <div className="flex items-start gap-2 rounded-xl border border-yellow-200 bg-yellow-50 px-3 py-2.5">
      <Lightbulb className="mt-0.5 shrink-0 text-amber-700" size={17} aria-hidden/>
      <p className="text-sm leading-relaxed">{note.note}</p>
    </div>
    {dictionary && <details className="space-y-2 text-sm">
      <summary className="cursor-pointer font-bold text-blue-800">Other dictionary meanings</summary>
      {dictionary}
    </details>}
  </>;
}

/** Keep the clicked cue available even if playback continues behind the card. */
export function EnglishMeaning({selection, onClose}: {selection: EnglishSelection; onClose: () => void}) {
  const ref = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState(selection);
  const [editing, setEditing] = useState(false);
  const {text, start, end} = selected;
  const surface = text.slice(start, end);
  const term = englishKey(surface);
  const close = () => editing ? setEditing(false) : onClose();
  useDialogFocus(ref, {onEscape: close});
  const context: React.ReactNode[] = [];
  let cursor = 0;
  for (const word of englishWords(text)) {
    context.push(text.slice(cursor, word.start));
    context.push(<button type="button" key={word.start} disabled={editing}
      aria-pressed={start === word.start} onClick={() => setSelected({text, start: word.start, end: word.end})}
      className="rounded font-semibold hover:bg-blue-200 focus-visible:outline-blue-800 aria-pressed:bg-yellow-200 aria-pressed:text-blue-950">
      {word.surface}
    </button>);
    cursor = word.end;
  }
  context.push(text.slice(cursor));
  return <div className="fixed inset-0 z-[21] flex items-center justify-center bg-blue-950/25 p-3" onClick={close}>
    <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label="English dictionary" lang="en"
      onClick={e => e.stopPropagation()}
      className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-2xl border border-blue-200 bg-white text-blue-950 shadow-xl outline-none [overflow-wrap:anywhere]">
      <div className="border-b border-blue-100 bg-blue-50 px-5 pb-4 pt-3">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-sm font-bold text-blue-800"><BookOpen size={16} aria-hidden/>English dictionary</span>
          <button type="button" className="rounded-lg p-1.5 hover:bg-blue-200" onClick={close}
            aria-label={editing ? "Cancel editing" : "Close dictionary"}><X size={18} aria-hidden/></button>
        </div>
        <p className="mt-2 whitespace-pre-line leading-relaxed text-blue-900">{context}</p>
      </div>
      <div className="space-y-3 px-5 py-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-2xl font-extrabold">{surface}</h2>
          <CopyButton key={term} text={surface} label="Copy word" className="border-blue-200 text-blue-800 hover:bg-blue-50"/>
        </div>
        <div className="space-y-3" aria-live="polite"><Definition key={term} term={term}/></div>
        <PersonalNote key={term} term={term} editing={editing} onEdit={setEditing}/>
      </div>
    </div>
  </div>;
}
