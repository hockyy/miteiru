/**
 * Client for the Rust language pack commands (src-tauri/src/sys/langpack.rs). Importing this file is
 * safe anywhere: nothing talks to Tauri until a function is called.
 */
import {Channel, invoke} from '@tauri-apps/api/core';
import {cantoneseSpellingAliases, isStudyNote, japaneseSpellingAliases, mandarinVariants, type StudyNote} from '../../main/dictionary/studyPacks';
import {japaneseCount, japaneseDayKey} from '../../main/language/japaneseNumbers';
import type {LanguagePack, LanguagePackProgress, LanguagePackStatus} from '../utils/languagePacks';
import type {Region} from '../utils/radicals/data';

export type {LanguagePack, LanguagePackProgress, LanguagePackStatus};

export const langpackStatus = (): Promise<LanguagePackStatus> => invoke<LanguagePackStatus>('langpack_status');

export const langpackCheckUpdates = (): Promise<LanguagePackStatus> => invoke('langpack_check_updates');

export const langpackRollback = (id: string): Promise<null> => invoke('langpack_rollback', {id});

export interface CharacterWord {
  term: string;
  definition: string;
  sentence: string;
  meaning?: string;
}

/** At most three previews from the installed notes, never the personal store. */
export const langpackCharacterWords = async (region: Region, glyph: string): Promise<CharacterWord[]> => {
  if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return [];
  return invoke('langpack_character_words', {region, glyph});
};

/** A local indexed read only. It never starts a download or uses a learner's API key. */
export const langpackNote = async (lang: string, term: string): Promise<(StudyNote & {matchedTerm?: string}) | null> => {
  if (!term || !['ja', 'yue', 'zh', 'zh-CN', 'zh-TW', 'zh-Hans', 'zh-Hant'].includes(lang) ||
      typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return null;
  let value = await invoke('langpack_note', {lang, term});
  // Manual search and Shift-click can bypass the tokenizer's dictionary form.
  // Only fall back for a missing pack entry. Personal edits keep their own key.
  if (value == null) {
    const key = lang === 'ja' ? japaneseCount(term)?.basicForm ?? japaneseDayKey(term) ?? japaneseSpellingAliases.get(term)
      : lang === 'yue' ? cantoneseSpellingAliases.get(term) : lang.startsWith('zh') ? mandarinVariants.get(term) : undefined;
    if (key && key !== term) value = await invoke('langpack_note', {lang, term: key});
  }
  return isStudyNote(value) ? value : null;
};

const withProgress = (onProgress?: (progress: LanguagePackProgress) => void) => {
  const channel = new Channel<LanguagePackProgress>();
  if (onProgress) channel.onmessage = onProgress;
  return channel;
};

export const langpackInstall = (id: string, onProgress?: (progress: LanguagePackProgress) => void): Promise<LanguagePack> =>
  invoke<LanguagePack>('langpack_install', {id, onProgress: withProgress(onProgress)});

export const langpackInstallFile = (path: string, onProgress?: (progress: LanguagePackProgress) => void): Promise<LanguagePack> =>
  invoke<LanguagePack>('langpack_install_file', {path, onProgress: withProgress(onProgress)});

export const langpackCancel = (id: string): Promise<null> => invoke<null>('langpack_cancel', {id});

export const langpackRemove = (id: string): Promise<null> => invoke<null>('langpack_remove', {id});

/** The file picker for "Install from a file…": the chosen path, or null when cancelled. */
export const pickLanguagePackFile = async (): Promise<string | null> => {
  const picked = await invoke<string[] | null>('dialog_open', {
    options: {
      title: 'Choose a Miteiru language pack',
      filters: [{name: 'Miteiru language pack', extensions: ['mtrpack']}],
      multiple: false,
      directory: false,
    },
  });
  return picked && picked.length > 0 ? picked[0] : null;
};

/** Opens a folder in the file manager. */
export const openFolder = async (path: string): Promise<void> => {
  await invoke('shell_open_path', {path});
};
