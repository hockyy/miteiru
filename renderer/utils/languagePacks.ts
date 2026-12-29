/**
 * Pure helpers for on-demand language packs (the commands are in platform/languagePacks.ts).
 * A language needs every pack whose `languages` lists its plugin id; `missing` is the only state
 * that blocks it (`outdated` data still reads fine).
 */
import {languageModes} from '../languages/manifest';

export const TRANSLATION_PACK_ID = 'translation-en-ja-win-x64';
export const CAPTIONS_PACK_ID = 'captions-sensevoice-win-x64';
const captionModels = [
  {id: CAPTIONS_PACK_ID, label: 'SenseVoice Small', language: '',
    description: 'Standard model for Japanese, Cantonese and Mandarin.'},
  {id: 'captions-sensevoice-yue-win-x64', label: 'SenseVoice-s-Yue', language: 'yue',
    description: 'Tuned for spoken Cantonese. Uses Hong Kong characters without automatic punctuation.'},
  {id: 'captions-sensevoice-zh-win-x64', label: 'SenseVoice TW', language: 'zh',
    description: 'Tuned for Taiwanese Mandarin mixed with English. Uses Simplified Chinese without automatic punctuation.'},
  {id: 'captions-sensevoice-ja-win-x64', label: 'SenseVoice Cabin R2', language: 'ja',
    description: 'An experimental option for Japanese. Try it on a familiar voice to compare recognition.'},
];
export const captionModel = (id?: string) => captionModels.find(model => model.id === id) ?? captionModels[0];
export const isCaptionPack = (id: string) => captionModels.some(model => model.id === id);
export const alternativeCaptionPackId = (language: string) => captionModels.find(model => model.language && model.language === language)?.id;
const CANTONESE_PACK_ID = 'translation-en-yue-win-x64';
const MANDARIN_PACK_ID = 'translation-en-zh-win-x64';

export function translationPackId(lang: string) {
  if (lang === 'ja') return TRANSLATION_PACK_ID;
  if (lang === 'yue') return CANTONESE_PACK_ID;
  if (lang === 'zh-CN' || lang === 'zh-TW') return MANDARIN_PACK_ID;
}

export const isTranslationPack = (id: string) =>
  id === TRANSLATION_PACK_ID || id === CANTONESE_PACK_ID || id === MANDARIN_PACK_ID;

export type PackState = 'bundled' | 'installed' | 'outdated' | 'missing';

export interface LanguagePack {
  id: string;
  title: string;
  file: string;
  bytes: number;
  sha256: string;
  plugins: string[];
  languages: string[];
  state: PackState;
  dir: string | null;
  installedSha256: string | null;
  /** A portable archive is available beside the app. */
  local?: boolean;
  weightVersion?: string | null;
  revision?: number | null;
  installedRevision?: number | null;
  terms?: number | null;
  canRollback?: boolean;
}

export interface LanguagePackStatus {
  manifestFound: boolean;
  root: string;
  baseUrl: string;
  appVersion: string;
  packs: LanguagePack[];
  /** The installs running in Rust right now, which survive a reload of the page. */
  running: RunningInstall[];
}

export interface RunningInstall {
  id: string;
  /** The latest report; null until the first one. */
  progress: LanguagePackProgress | null;
}

export interface LanguagePackProgress {
  id: string;
  phase: 'download' | 'verify' | 'install';
  done: number;
  total: number;
}

export interface PackError {
  message: string;
  /** The raw error text, for "Details". */
  details: string | null;
}

/** Pack UI exists only when the build has a manifest; otherwise every language is available. */
export const hasPackUi = (status: LanguagePackStatus | null | undefined): status is LanguagePackStatus =>
  Boolean(status && status.manifestFound);

export const packsForLanguage = (status: LanguagePackStatus | null | undefined, pluginId: string): LanguagePack[] =>
  status ? status.packs.filter((pack) => pack.languages.includes(pluginId)) : [];

export const missingPacks = (status: LanguagePackStatus | null | undefined, pluginId: string): LanguagePack[] =>
  packsForLanguage(status, pluginId).filter((pack) => pack.state === 'missing');

export const isLanguageAvailable = (status: LanguagePackStatus | null | undefined, pluginId: string): boolean =>
  !hasPackUi(status) || missingPacks(status, pluginId).length === 0;

export const downloadBytes = (packs: readonly Pick<LanguagePack, 'bytes'>[]): number =>
  packs.reduce((sum, pack) => sum + (Number.isFinite(pack.bytes) ? pack.bytes : 0), 0);

const MB = 1024 * 1024;
const GB = 1024 * MB;

/** "33 MB", "0.6 MB" (one decimal under 10 MB), "1.2 GB". */
export const formatSize = (bytes: number): string => {
  const value = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (value >= GB) return `${(value / GB).toFixed(1)} GB`;
  const mb = value / MB;
  if (mb < 10) return `${mb.toFixed(1)} MB`;
  return `${Math.round(mb)} MB`;
};

export const packSize = (bytes: number) =>
  bytes > 0 && bytes < MB / 10 ? `${Math.ceil(bytes / 1024)} KB` : formatSize(bytes);

export const packRevisionLabel = (pack: LanguagePack) => {
  if (!pack.revision) return '';
  const current = pack.installedRevision ?? pack.revision;
  return pack.revision > current ? `r${current} → r${pack.revision}` : `r${current}`;
};

export const studyUpdateMessage = (status: LanguagePackStatus) => {
  const updates = status.packs.filter(pack => pack.revision && pack.state === 'outdated');
  if (!updates.length) return 'Installed study packs are up to date.';
  return `${updates.length} study pack update${updates.length === 1 ? '' : 's'} available.`;
};

// Where each phase sits inside one pack's share of the bar: the download is most of it,
// then the checksum, then writing the files (the last few percent).
const DOWNLOAD_SHARE = 0.9;
const VERIFY_END = 0.95;

const clamp01 = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

const withinPack = (progress: LanguagePackProgress): number => {
  const ratio = progress.total > 0 ? clamp01(progress.done / progress.total) : 0;
  switch (progress.phase) {
    case 'download': return ratio * DOWNLOAD_SHARE;
    case 'verify': return DOWNLOAD_SHARE + ratio * (VERIFY_END - DOWNLOAD_SHARE);
    case 'install': return VERIFY_END + ratio * (1 - VERIFY_END);
  }
};

/**
 * One bar over several packs installed in sequence, weighted by bytes. `index` is the pack being
 * installed now; the ones before it count as done.
 */
export const progressFraction = (
  progress: LanguagePackProgress | null | undefined,
  packs: readonly Pick<LanguagePack, 'bytes'>[],
  index: number,
): number => {
  if (packs.length === 0) return 0;
  const total = downloadBytes(packs);
  const current = Math.min(Math.max(index, 0), packs.length - 1);
  if (total <= 0) {
    // No sizes known: spread the packs evenly.
    return clamp01((current + (progress ? withinPack(progress) : 0)) / packs.length);
  }
  const finished = packs.slice(0, current).reduce((sum, pack) => sum + pack.bytes, 0);
  const now = progress ? packs[current].bytes * withinPack(progress) : 0;
  return clamp01((finished + now) / total);
};

/** Bytes downloaded so far across the sequence, for "12.3 of 33 MB". */
export const downloadedBytes = (
  progress: LanguagePackProgress | null | undefined,
  packs: readonly Pick<LanguagePack, 'bytes'>[],
  index: number,
): number => {
  if (packs.length === 0) return 0;
  const current = Math.min(Math.max(index, 0), packs.length - 1);
  const finished = packs.slice(0, current).reduce((sum, pack) => sum + pack.bytes, 0);
  if (!progress) return finished;
  const ratio = progress.phase === 'download' && progress.total > 0 ? clamp01(progress.done / progress.total) : 1;
  return finished + packs[current].bytes * ratio;
};

const PACK_NAMES: Record<string, string> = {
  japanese: 'Japanese',
  hanzi: 'Chinese character strokes',
  mandarin: 'Chinese',
  cantonese: 'Cantonese',
  vietnamese: 'Vietnamese',
};

const parseError = (message: string): { code: string; status: string; detail: string } => {
  const match = /^\s*([A-Z]{3,})(?:\s+(\d{3}))?\s*:?\s*([\s\S]*)$/.exec(message);
  return match
    ? {code: match[1], status: match[2] ?? '', detail: match[3].trim()}
    : {code: '', status: '', detail: message.trim()};
};

/**
 * One plain sentence for a language pack error ("<CODE>: <detail>"), with the raw text kept for
 * Details. Returns null when there is nothing to show (the learner cancelled).
 */
export const friendlyPackError = (message: string, languageName: string, appVersion?: string): PackError | null => {
  const raw = (message ?? '').trim();
  const {code, status, detail} = parseError(raw);
  switch (code) {
    case 'ECANCELED':
      return null;
    case 'ENETWORK':
      return {
        message: `Couldn't reach GitHub to download ${languageName}. Check the connection, then try again, or install it from a file.`,
        details: raw,
      };
    case 'EHTTP':
      return status === '404'
        ? {
          message: "This version's language downloads aren't on GitHub (yet). Install from a file, or try a released version.",
          details: raw,
        }
        : {
          message: `GitHub answered with an error${status ? ` (${status})` : ''} while downloading ${languageName}. Try again in a little while.`,
          details: raw,
        };
    case 'ECHECKSUM':
    case 'ESIZE':
      return {message: 'The download was damaged on the way. Try again.', details: raw};
    case 'EVERSION': {
      if (/notes-en\b/i.test(detail)) {
        return {message: 'This English dictionary belongs to another version. Download the matching one in Home → Downloads → Study notes.', details: raw};
      }
      if (/study|notes-|spoken/i.test(detail)) {
        return {message: 'That study pack revision is unavailable or incompatible. Check for pack updates first.', details: raw};
      }
      // Rust says "<file> is the <id> language pack, but not the version …".
      const packId = /the\s+([\w-]+)\s+language pack/i.exec(detail)?.[1] ?? '';
      if (isCaptionPack(packId)) {
        return {message: 'That caption pack is incompatible. Download the matching pack in Home → Downloads → Live captions.', details: raw};
      }
      if (isTranslationPack(packId)) {
        return {message: 'That translation pack does not match this build. Find compatible packs in Home → Downloads → Translation.', details: raw};
      }
      const packName = PACK_NAMES[packId.toLowerCase()] ?? languageName;
      const release = appVersion
        ? `Download the one for v${appVersion.replace(/^v/, '')} in Home → Downloads.`
        : 'Download the one for this version in Home → Downloads.';
      return {message: `That file is the ${packName} pack for a different version of Miteiru. ${release}`, details: raw};
    }
    case 'EBADPACK':
      return {message: "That file isn't a Miteiru language pack.", details: raw};
    case 'EBUSY':
      return {message: `${languageName} is already downloading.`, details: raw};
    case 'EIO':
      return {
        message: detail ? `Couldn't save the download: ${detail.replace(/\.$/, '')}.` : "Couldn't save the download.",
        details: raw,
      };
    default:
      return {message: `Couldn't install ${languageName}.`, details: raw || null};
  }
};

export const packActionLabel = (pack: LanguagePack) =>
  pack.state === 'outdated' ? 'Update' : pack.local ? 'Install' : 'Download';

/** The state as a word for the Languages list. */
export const packStateLabel = (state: PackState, local = false): string => {
  switch (state) {
    case 'bundled': return 'Built in';
    case 'installed': return 'Installed';
    case 'outdated': return 'Update available';
    case 'missing': return local ? 'Ready to install' : 'Not downloaded';
  }
};

/** "12.3 of 33 MB": the amount so far with one decimal, then the total. */
export const formatProgressSize = (done: number, total: number): string => {
  const soFar = Math.min(Math.max(done, 0), total > 0 ? total : done);
  const totalText = formatSize(total);
  if (total >= GB) return `${formatSize(soFar)} of ${totalText}`;
  return `${(soFar / MB).toFixed(1)} of ${totalText}`;
};

const languageNameOf = (pluginId: string): string =>
  languageModes.find((mode) => mode.pluginId === pluginId)?.englishName ?? pluginId;

const joinNames = (names: string[]): string =>
  names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/**
 * What to say after `installed` went in, from the refreshed status. A language is ready only when
 * every pack it needs is there: Chinese and Cantonese need the shared strokes pack and their own.
 */
export const installedMessage = (status: LanguagePackStatus | null | undefined, installed: Pick<LanguagePack, 'id' | 'title'>): string => {
  const pack = status?.packs.find((candidate) => candidate.id === installed.id);
  const title = pack?.title ?? installed.title;
  if (isCaptionPack(installed.id)) return `${captionModel(installed.id).label} is ready. Choose a source and model in Live captions, then press Start captions.`;
  if (installed.id === 'notes-en') return 'English dictionary ready. Click a word in the English translation to look it up.';
  if (installed.id.startsWith('notes-')) return `${title} are ready. Open a word to see examples in My Notes.`;
  const ready: string[] = [];
  const waiting: string[] = [];
  for (const pluginId of pack?.languages ?? []) {
    const missing = missingPacks(status, pluginId);
    if (missing.length === 0) ready.push(languageNameOf(pluginId));
    else waiting.push(`${languageNameOf(pluginId)} also needs ${joinNames(missing.map((m) => m.title))}.`);
  }
  if (waiting.length === 0) {
    return ready.length > 0 ? `${joinNames(ready)} ${ready.length > 1 ? 'are' : 'is'} ready.` : `${title} is ready.`;
  }
  const done = ready.length > 0 ? ` ${joinNames(ready)} ${ready.length > 1 ? 'are' : 'is'} ready.` : '';
  return `Installed ${title}.${done} ${waiting.join(' ')}`;
};

/** After a language's missing packs were installed: ready, or what it still lacks. */
export const languageReadyMessage = (status: LanguagePackStatus | null | undefined, pluginId: string, languageName: string): string => {
  const missing = missingPacks(status, pluginId);
  return missing.length === 0
    ? `${languageName} is ready.`
    : `${languageName} still needs ${joinNames(missing.map((m) => m.title))}.`;
};

/**
 * The language to label an install this page did not start with: the one picked on Home when the
 * pack serves it (the shared strokes pack lists Mandarin before Cantonese), else the pack's first.
 */
export const recoveredInstallLanguage = (
  pack: Pick<LanguagePack, 'languages'> | null | undefined,
  preferred?: string | null,
): string | null => {
  const languages = pack?.languages ?? [];
  if (preferred && languages.includes(preferred)) return preferred;
  return languages[0] ?? null;
};
