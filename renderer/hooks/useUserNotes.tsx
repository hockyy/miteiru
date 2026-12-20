import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  type ReactNode,
} from 'react';
import { useStoreData } from './useStoreData';

const USER_NOTES_STORE_KEY = 'user.notes';

export interface UserNoteExample {
  sentence: string;
  meaning: string;
}

export interface MiteiruUserEntry {
  /** Short English gloss — primary definition for Anki when set */
  definition: string;
  examples: UserNoteExample[];
  usageNote: string;
  /** A usage pattern, collocation or grammar explanation. Older notes may omit it. */
  grammar?: string;
  /** Optional short trivia for study / Anki */
  funFact: string;
  relatedTerms: string[];
  /** Keep the chosen spelling on a copied Mandarin lesson, even if its pack is removed. */
  exampleFocus?: {term: string; script: 'zh-Hans' | 'zh-Hant'};
}

export interface UserNotesDatabase {
  [term: string]: MiteiruUserEntry;
}

/** Stable storage key that keeps identical terms isolated by source language. */
export const getUserNoteKey = (term: string, lang: string): string =>
  `localized:${encodeURIComponent(lang)}:${encodeURIComponent(term)}`;

/** Reads a localized note, with legacy term-only notes as a compatibility fallback. */
export const getLocalizedUserNote = (
  notes: UserNotesDatabase,
  term: string,
  lang: string,
): MiteiruUserEntry | null => notes[getUserNoteKey(term, lang)] ?? (Object.hasOwn(notes, term) ? notes[term] : null);

export const normalizeUserNoteExample = (value: unknown): UserNoteExample | null => {
  if (typeof value === 'string') {
    const sentence = value.trim();
    return sentence ? { sentence, meaning: '' } : null;
  }

  if (!value || typeof value !== 'object') {
    return null;
  }

  const record = value as { sentence?: unknown; text?: unknown; meaning?: unknown };
  const sentence = typeof record.sentence === 'string'
    ? record.sentence.trim()
    : typeof record.text === 'string'
      ? record.text.trim()
      : '';
  const meaning = typeof record.meaning === 'string' ? record.meaning.trim() : '';

  return sentence || meaning ? { sentence, meaning } : null;
};

export const normalizeUserNoteEntry = (value: unknown): MiteiruUserEntry => {
  if (!value || typeof value !== 'object') {
    return {
      definition: '',
      usageNote: '',
      funFact: '',
      examples: [],
      relatedTerms: [],
    };
  }

  const record = value as {
    definition?: unknown;
    usageNote?: unknown;
    grammar?: unknown;
    funFact?: unknown;
    examples?: unknown;
    relatedTerms?: unknown;
    exampleFocus?: {term?: unknown; script?: unknown};
  };

  const examples = Array.isArray(record.examples)
    ? record.examples
      .map((example) => normalizeUserNoteExample(example))
      .filter((example): example is UserNoteExample => Boolean(example?.sentence?.trim()))
    : [];

  const relatedTerms = Array.isArray(record.relatedTerms)
    ? record.relatedTerms
      .map((term) => (typeof term === 'string' ? term.trim() : ''))
      .filter(Boolean)
    : [];

  const focus = record.exampleFocus;
  return {
    definition: typeof record.definition === 'string' ? record.definition.trim() : '',
    usageNote: typeof record.usageNote === 'string' ? record.usageNote.trim() : '',
    ...(typeof record.grammar === 'string' && record.grammar.trim() ? {grammar: record.grammar.trim()} : {}),
    funFact: typeof record.funFact === 'string' ? record.funFact.trim() : '',
    examples,
    relatedTerms,
    ...(typeof focus?.term === 'string' && focus.term.trim() && focus.term.length <= 100 &&
      (focus.script === 'zh-Hans' || focus.script === 'zh-Hant')
      ? {exampleFocus: {term: focus.term.trim(), script: focus.script}} : {}),
  };
};

/** True when a saved note has any exportable study content. */
export const hasUserNoteContent = (entry: MiteiruUserEntry | null | undefined): boolean => {
  if (!entry) {
    return false;
  }
  return Boolean(
    entry.definition?.trim()
    || entry.usageNote?.trim()
    || entry.grammar?.trim()
    || entry.funFact?.trim()
    || entry.examples?.length
    || entry.relatedTerms?.length,
  );
};

type UserNotesContextValue = {
  userNotes: UserNotesDatabase;
  isLoading: boolean;
  readFailed: boolean;
  getUserNote: (term: string) => MiteiruUserEntry | null;
  setUserNote: (term: string, entry: MiteiruUserEntry) => Promise<void>;
  deleteUserNote: (...terms: string[]) => Promise<void>;
  hasUserNote: (term: string) => boolean;
};

const UserNotesContext = createContext<UserNotesContextValue | null>(null);

type RawNotes = Record<string, unknown>;

const readNotes = (value: unknown): RawNotes => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Could not read the personal notes database.');
  }
  return value as RawNotes;
};

/** Migrate only for display. Keep every untouched note in its original form on disk. */
export const normalizeNotesDatabase = (value: unknown): UserNotesDatabase => {
  return Object.fromEntries(Object.entries(readNotes(value))
    .filter(([, note]) => note && typeof note === 'object')
    .map(([key, note]) => [key, normalizeUserNoteEntry(note)]));
};

const useUserNotesState = (): UserNotesContextValue => {
  const [stored, setUserNotesRaw, isLoaded, readFailed] = useStoreData<RawNotes>(
    USER_NOTES_STORE_KEY, {}, readNotes, {requireSuccessfulIO: true},
  );
  const userNotes = useMemo(() => normalizeNotesDatabase(stored), [stored]);
  const userNotesRef = useRef(stored);
  userNotesRef.current = stored;
  const pending = useRef(Promise.resolve());
  const isLoading = !isLoaded;

  // Serialize edits against the latest successful save, including two changes in one render.
  const saveUserNotes = useCallback((change: (notes: RawNotes) => void) => {
    if (!isLoaded) return Promise.reject(new Error('Personal notes are still loading.'));
    const write = pending.current.then(async () => {
      const notes = {...userNotesRef.current};
      change(notes);
      await setUserNotesRaw(notes);
      userNotesRef.current = notes;
    });
    pending.current = write.catch(() => undefined);
    return write;
  }, [isLoaded, setUserNotesRaw]);

  const getUserNote = useCallback((term: string): MiteiruUserEntry | null => (
    Object.hasOwn(userNotes, term) ? userNotes[term] : null
  ), [userNotes]);

  const setUserNote = useCallback((term: string, entry: MiteiruUserEntry) => (
    saveUserNotes(notes => { notes[term] = normalizeUserNoteEntry(entry); })
  ), [saveUserNotes]);

  const deleteUserNote = useCallback((...terms: string[]) => (
    saveUserNotes(notes => { terms.forEach(term => delete notes[term]); })
  ), [saveUserNotes]);

  // Check if a term has a note
  const hasUserNote = useCallback((term: string): boolean => {
    return Object.hasOwn(userNotes, term);
  }, [userNotes]);

  return {
    userNotes,
    isLoading,
    readFailed,
    getUserNote,
    setUserNote,
    deleteUserNote,
    hasUserNote,
  };
};

export const UserNotesProvider = ({ children }: { children: ReactNode }) => {
  const value = useUserNotesState();
  return (
    <UserNotesContext.Provider value={value}>
      {children}
    </UserNotesContext.Provider>
  );
};

export const useUserNotes = (): UserNotesContextValue => {
  const context = useContext(UserNotesContext);
  if (!context) {
    throw new Error('useUserNotes must be used within UserNotesProvider');
  }
  return context;
};
