import { useCallback, useMemo } from 'react';
import { GrammarLine, GrammarNotesDatabase, GrammarUserData } from '../types/jpGrammar';
import { emptyGrammarUserData, normalizeGrammarUserData } from '../utils/aiGrammarPrompts';
import { useStoreData } from './useStoreData';

const GRAMMAR_NOTES_STORE_KEY = 'user.grammarNotes';
type RawDatabase = Record<string, unknown>;

function readDatabase(value: unknown): RawDatabase {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Cannot read saved grammar notes.');
  }
  return value as RawDatabase;
}

function normalizeNotes(notes: RawDatabase): GrammarNotesDatabase {
  return Object.fromEntries(Object.entries(notes)
    .filter(([, note]) => note && typeof note === 'object' && !Array.isArray(note))
    .map(([id, value]) => [id, normalizeGrammarUserData(value)]));
}

export const loadGrammarNotesFromStore = async (): Promise<GrammarNotesDatabase> =>
  normalizeNotes(readDatabase(await window.miteiruStore.get(GRAMMAR_NOTES_STORE_KEY, {})));

export const hasGeneratedGrammarNotes = (note?: GrammarUserData | null) =>
  !!(note?.examples.length || note?.usageNote || note?.funFact || note?.relatedGrammar.length);

export const hasGrammarStudyData = (note?: GrammarUserData | null) =>
  !!note?.lines?.length || hasGeneratedGrammarNotes(note);

export const sameGrammarLine = (a: GrammarLine, b: GrammarLine) =>
  a.sentence === b.sentence && a.start === b.start && a.end === b.end;

// A popup and the study panel can save at the same time. Serialize edits across
// both, read the latest successful write and leave all untouched records intact.
let pending = Promise.resolve();
export const useGrammarNotes = () => {
  const [stored, save, loaded, readFailed] = useStoreData<RawDatabase>(
    GRAMMAR_NOTES_STORE_KEY, {}, readDatabase, {requireSuccessfulIO: true},
  );
  const grammarNotes = useMemo(() => normalizeNotes(stored), [stored]);
  const getGrammarNote = useCallback((id: string): GrammarUserData | null =>
    Object.hasOwn(grammarNotes, id) ? grammarNotes[id] : null, [grammarNotes]);

  const update = useCallback((id: string, change: (note: GrammarUserData) => GrammarUserData) => {
    const write = pending.then(async () => {
      const database = readDatabase(await window.miteiruStore.get(GRAMMAR_NOTES_STORE_KEY, {}));
      const raw = database[id];
      const note = normalizeGrammarUserData(raw);
      if (raw !== undefined && (!raw || typeof raw !== 'object' || Array.isArray(raw)
          || ('lines' in raw && (!Array.isArray(raw.lines) || raw.lines.length !== note.lines?.length)))) {
        throw new Error('This grammar note could not be read safely.');
      }
      const next = change(note);
      const updated = { ...database };
      if (hasGrammarStudyData(next)) updated[id] = { ...next, updatedAt: Date.now() };
      else delete updated[id];
      await save(updated);
    });
    pending = write.catch(() => undefined);
    return write;
  }, [save]);

  // AI actions operate only on generated material, including when an older
  // request finishes after the learner has saved or removed a line.
  const setGrammarNote = useCallback((id: string, entry: GrammarUserData) =>
    update(id, note => ({...normalizeGrammarUserData(entry), lines: note.lines})), [update]);
  const deleteGrammarNote = useCallback((id: string) =>
    update(id, note => ({...emptyGrammarUserData(), lines: note.lines})), [update]);

  const saveLine = useCallback((id: string, line: GrammarLine, addOnly = false) => update(id, note => {
    const { sentence, meaning, start, end } = line;
    const item = {sentence, meaning: meaning.trim(), start, end};
    const lines = note.lines ?? [];
    const index = lines.findIndex(other => sameGrammarLine(other, item));
    // A second click in a different panel must not replace an existing personal translation.
    if (index >= 0 && addOnly) return note;
    return { ...note, lines: index < 0 ? [item, ...lines] : lines.map((old, i) => i === index ? item : old) };
  }), [update]);
  const removeLine = useCallback((id: string, line: GrammarLine) => update(id, note => ({
    ...note, lines: note.lines?.filter(other => !sameGrammarLine(other, line)),
  })), [update]);

  return {
    grammarNotes, isLoading: !loaded, readFailed, getGrammarNote,
    setGrammarNote, deleteGrammarNote, saveLine, removeLine,
  };
};
