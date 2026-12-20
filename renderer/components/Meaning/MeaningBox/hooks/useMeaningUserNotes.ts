import { useCallback, useState } from 'react';
import { useStoreData } from '../../../../hooks/useStoreData';
import { DEFAULT_OPENROUTER_MODEL, openRouterMessages } from '../../../../utils/openRouterConstants';
import { generateUserNoteWithAI } from '../../../../utils/generateUserNoteWithAI';
import {
  getUserNoteKey,
  type MiteiruUserEntry,
} from '../../../../hooks/useUserNotes';

export type UserNotesApi = Pick<
  ReturnType<typeof import("../../../../hooks/useUserNotes").useUserNotes>,
  "getUserNote" | "setUserNote" | "deleteUserNote" | "userNotes"
>;

/** Keys to remove on delete: the localized note and the legacy term-only one, whichever exist. */
export const getUserNoteKeysToDelete = (
  notes: Record<string, unknown>,
  noteKey: string,
  term: string,
): string[] => [noteKey, term].filter((key, index, keys) => Object.hasOwn(notes, key) && keys.indexOf(key) === index);

/** CRUD + OpenRouter AI generation for the My Notes panel. */
export const useMeaningUserNotes = (
  meaning: string,
  lang: string,
  notesApi: UserNotesApi,
) => {
  const [isGeneratingNote, setIsGeneratingNote] = useState(false);
  const { getUserNote, setUserNote, deleteUserNote, userNotes } = notesApi;
  const noteKey = getUserNoteKey(meaning, lang);
  const localizedNote = getUserNote(noteKey);
  const userNote = localizedNote ?? getUserNote(meaning);
  const [openRouterApiKey] = useStoreData('openrouter.apiKey', '');
  const [openRouterModel] = useStoreData('openrouter.model', DEFAULT_OPENROUTER_MODEL);

  const saveNote = useCallback(
    (entry: MiteiruUserEntry) => setUserNote(noteKey, entry),
    [noteKey, setUserNote],
  );

  const deleteNote = useCallback(async () => {
    await deleteUserNote(...getUserNoteKeysToDelete(userNotes, noteKey, meaning));
  }, [deleteUserNote, meaning, noteKey, userNotes]);

  const generateNoteWithAI = useCallback(async () => {
    if (!openRouterApiKey) {
      alert(openRouterMessages.missingApiKey);
      return;
    }

    setIsGeneratingNote(true);
    try {
      await setUserNote(noteKey, await generateUserNoteWithAI({
        term: meaning,
        lang,
        openRouterApiKey,
        openRouterModel,
      }));
    } catch (error) {
      console.error('AI note generation failed:', error);
      alert(`Failed to generate note: ${(error as Error).message}`);
    } finally {
      setIsGeneratingNote(false);
    }
  }, [lang, meaning, noteKey, openRouterApiKey, openRouterModel, setUserNote]);

  return {
    noteKey,
    userNote,
    isGeneratingNote,
    saveNote,
    deleteNote,
    generateNoteWithAI,
  };
};
