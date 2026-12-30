import React, {useEffect, useRef, useState} from "react";
import {NotebookPen, Pencil} from "lucide-react";
import {getUserNoteKey, normalizeUserNoteEntry, useUserNotes, type MiteiruUserEntry} from "../../hooks/useUserNotes";
import {formatKeys, hasCtrlModifier} from "../../utils/platform";
import {MEANING_KBD, UI_FIELD_INPUT} from "../UI/miteiruUiTheme";
import {Button} from "../Utils/Button";
import {useAppControls} from "../../hooks/useAppControls";

// Text typed but not saved yet, by note. Esc, another word or a closed card never throws it away.
const drafts = new Map<string, string>();

interface EnglishPersonalNoteProps {
  /** The word on screen, and the key its note is saved under. Mount this once per term. */
  word: string;
  term: string;
  editing: boolean;
  onEdit: (editing: boolean) => void;
}

/** The learner's own note on the word on screen. It needs no dictionary, so any word can have one. */
export function EnglishPersonalNote({word, term, editing, onEdit}: EnglishPersonalNoteProps) {
  const {getUserNote, setUserNote, deleteUserNote, isLoading, readFailed} = useUserNotes();
  const key = getUserNoteKey(term, "en");
  const saved = getUserNote(key);
  const savedText = saved?.usageNote ?? "";
  const [draft, setDraft] = useState(drafts.get(key));
  const [removed, setRemoved] = useState<MiteiruUserEntry>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const text = draft ?? savedText;
  const unsaved = !!draft?.trim() && draft.trim() !== savedText;
  const keep = (value?: string) => {
    if (value === undefined) drafts.delete(key);
    else drafts.set(key, value);
    setDraft(value);
  };
  const write = async (change: () => Promise<void>, failure: string, undo?: MiteiruUserEntry) => {
    setBusy(true);
    setProblem("");
    try {
      await change();
      keep();
      setRemoved(undo);
      // By now the card may be on another word, with that word's editor open.
      if (mounted.current) onEdit(false);
    } catch {
      setProblem(failure);
    } finally {
      setBusy(false);
    }
  };
  const save = () => write(() => setUserNote(key, normalizeUserNoteEntry({...saved, usageNote: text})),
    "Couldn’t save your note. Your text is still here. Please try again.");
  const open = () => {
    if (!unsaved) keep();
    setProblem("");
    onEdit(true);
  };
  const writable = !isLoading && !readFailed && !busy;
  const hasDraft = draft !== undefined && draft !== savedText;
  useAppControls({
    scope: 'englishNote', modal: editing ? 'english.editor' : 'english',
    dirty: hasDraft ? 'Unsaved English note' : undefined,
    state: {editing, unsaved, busy, readFailed, problem, saved: !!saved},
    actions: {
      edit: !editing && writable && {
        label: 'Edit your English note',
        confirm: hasDraft && !unsaved ? 'Discard the current blank or whitespace-only draft?' : undefined,
        run: open,
      },
      draft: editing && writable && {
        label: 'Set draft note text', args: {text: {type: 'string', maxLength: 2000}},
        confirm: 'Change the draft of your English note?',
        run: ({text}) => keep(text),
      },
      save: editing && writable && !!text.trim() && {
        label: 'Save English note', confirm: 'Save this English note and replace any existing copy?', run: save,
      },
      cancel: writable && (editing || unsaved) && {
        label: 'Cancel editing and discard draft', confirm: hasDraft ? 'Discard this unsaved English note?' : undefined,
        run: () => { keep(); onEdit(false); },
      },
      delete: editing && writable && !!saved && {
        label: 'Delete your note', confirm: 'Delete your saved English note and discard unsaved changes?',
        run: () => write(() => deleteUserNote(key), 'Could not delete your note.', saved),
      },
      undo: !editing && writable && !!removed && !hasDraft && !saved && {
        label: 'Undo deletion', run: () => write(() => setUserNote(key, removed), 'Could not restore your note.'),
      },
    },
  });

  if (readFailed) return <p role="alert" className="text-sm text-red-800">
    Couldn’t load your notes. Editing is off to protect them. Reopen Miteiru to try again.
  </p>;

  const alert = problem && <p role="alert" className="text-sm font-medium text-red-800">{problem}</p>;

  if (editing) return <div className="space-y-2">
    <label className="block space-y-1 text-sm font-bold text-blue-900">
      <span>My note on {word}</span>
      <textarea autoFocus rows={2} value={text} disabled={busy} onChange={event => keep(event.target.value)}
        placeholder="A reminder or an example in your own words"
        className={UI_FIELD_INPUT + " field-sizing-content block max-h-40 min-h-16 resize-y leading-relaxed"}
        onFocus={({currentTarget: field}) => field.setSelectionRange(field.value.length, field.value.length)}
        onKeyDown={event => {
          if (event.key !== "Enter" || !hasCtrlModifier(event) || event.nativeEvent.isComposing) return;
          event.preventDefault();
          if (text.trim() && !busy) void save();
        }}/>
    </label>
    {alert}
    <div className="flex flex-wrap items-center gap-2">
      <Button size="small" disabled={busy || !text.trim()} onPress={save}>{busy ? "Saving…" : "Save note"}</Button>
      <Button type="secondary" size="small" disabled={busy} onPress={() => { keep(); onEdit(false); }}>Cancel</Button>
      <kbd className={MEANING_KBD + " font-sans"}>{formatKeys(["Ctrl", "Enter"])}</kbd>
      {saved && <Button type="link" className="ml-auto text-red-700 hover:text-red-800" disabled={busy}
        onPress={() => write(() => deleteUserNote(key), "Couldn’t delete your note. Please try again.", saved)}>Delete note</Button>}
    </div>
  </div>;

  return <div className="space-y-2">
    {unsaved || savedText ? <div className="flex items-start gap-3 rounded-xl border border-yellow-200 bg-yellow-50 px-3 py-2">
      <div className="min-w-0 flex-1">
        <h3 className="text-xs font-bold text-blue-800">{unsaved ? "Unsaved note" : "My note"}</h3>
        <p className="max-h-24 overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed">{unsaved ? draft : savedText}</p>
      </div>
      <div className="flex shrink-0 gap-1.5">
        {unsaved && <Button type="link" className="text-blue-800" onPress={() => keep()}>Discard</Button>}
        <Button type="secondary" size="small" onPress={open}>
          <Pencil size={13} aria-hidden="true"/>{unsaved ? "Continue" : "Edit"}
        </Button>
      </div>
    </div> : <div className="flex flex-wrap items-center gap-2">
      <Button type="secondary" size="small" disabled={isLoading} onPress={open}>
        <NotebookPen size={14} aria-hidden="true"/>Add a note
      </Button>
      {removed && <p role="status" className="text-sm text-blue-800">
        Note deleted.{" "}
        <Button type="link" className="font-bold text-blue-800" disabled={busy}
          onPress={() => write(() => setUserNote(key, removed), "Couldn’t restore your note. Please try again.")}>Undo</Button>
      </p>}
    </div>}
    {alert}
  </div>;
}
