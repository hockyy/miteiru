import React, {useRef, useState} from 'react';
import {AudioLines, BookOpen, Captions, CircleCheck, Download, FileUp, FolderOpen, Languages, NotebookPen, RefreshCw, X} from 'lucide-react';
import {spokenRevision} from '../../../main/dictionary/studyPacks';
import {useDialogFocus} from '../../hooks/useDialogFocus';
import {useAppControls} from '../../hooks/useAppControls';
import type {LanguagePacksState} from '../../hooks/useLanguagePacks';
import {openFolder} from '../../platform/languagePacks';
import {captionModel, formatProgressSize, isCaptionPack, isTranslationPack as isTranslationId, packActionLabel, packRevisionLabel, packSize, packStateLabel, translationPackId, type LanguagePack} from '../../utils/languagePacks';
import {Button} from '../Utils/Button';
import {MediaTools, type MediaToolsProps} from './MediaTools';

export const isTranslationPack = (pack: LanguagePack) => isTranslationId(pack.id);

interface DownloadsProps {
  packs: LanguagePacksState;
  mediaTools?: MediaToolsProps;
}

export function DownloadsDialog({onClose, ...props}: DownloadsProps & {onClose: () => void}) {
  const dialog = useRef<HTMLDivElement>(null);
  useDialogFocus(dialog, {onEscape: onClose});
  return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-blue-950/45 p-2 backdrop-blur-sm sm:p-5"
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="downloads-title" tabIndex={-1}
      className="flex h-[min(48rem,94dvh)] w-full max-w-2xl flex-col overflow-y-auto overscroll-contain rounded-3xl border border-blue-200 bg-white text-blue-950 shadow-2xl outline-none">
      <header className="flex items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <h2 id="downloads-title" className="flex items-center gap-2.5 text-xl font-black tracking-tight">
          <span className="rounded-xl bg-blue-100 p-2 text-blue-700"><Download size={20} aria-hidden="true"/></span>
          Downloads
        </h2>
        <button type="button" aria-label="Close downloads" onClick={onClose}
          className="cursor-pointer rounded-full p-2 text-blue-900 transition-colors hover:bg-blue-100 focus-visible:outline-blue-600">
          <X size={20} aria-hidden="true"/>
        </button>
      </header>
      <LanguagesPanel {...props}/>
    </div>
  </div>;
}

function PackRow({pack, packs}: {pack: LanguagePack; packs: LanguagePacksState}) {
  const outdated = pack.state === 'outdated';
  const action = packActionLabel(pack);
  const installed = pack.state === 'installed' || outdated;
  const canRemove = installed && !!pack.dir;
  const downloading = packs.active?.packId === pack.id;
  useAppControls({
    scope: 'pack.' + pack.id, modal: 'downloads',
    state: {title: pack.title, status: pack.state, bytes: pack.bytes},
    actions: {
      install: !packs.busy && (pack.state === 'missing' || outdated) && {
        label: `${action} ${pack.title}`,
        confirm: `Install ${pack.title} (${packSize(pack.bytes)})? This may download files from GitHub.`,
        run: () => { void packs.installPack(pack.id); }
      },
      remove: !packs.busy && canRemove && pack.id !== 'spoken' && {
        label: 'Remove ' + pack.title,
        confirm: `Remove ${pack.title}? Reinstall it to use this data again.`,
        run: () => packs.remove(pack.id)
      },
      restore: !packs.busy && pack.canRollback && {
        label: 'Restore previous ' + pack.title,
        confirm: `Restore the previous version of ${pack.title}?`,
        run: () => packs.rollback(pack.id)
      }
    }
  });
  const confirmRemove = () => {
    const detail = pack.id.startsWith('notes-') ? 'Your saved notes will stay on this device.'
      : isCaptionPack(pack.id) ? 'Windows Live Captions and other installed models will still work.'
      : isTranslationPack(pack) ? 'Offline translation will be unavailable until you reinstall it.'
        : 'You can download it again any time.';
    if (window.confirm(`Remove ${pack.title}? ${detail}`)) void packs.remove(pack.id);
  };
  const restore = () => {
    if (window.confirm(`Restore the previous version of ${pack.title}? Your personal data will stay unchanged.`)) {
      void packs.rollback(pack.id);
    }
  };
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2.5 text-xs text-slate-600">
      <div className="min-w-0 flex-[1_1_16rem]">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <b className="text-sm text-blue-950">{pack.title}</b>
          <span className="font-medium text-blue-700">{pack.weightVersion ?? packRevisionLabel(pack)}</span>
        </div>
        {isCaptionPack(pack.id) && <p className="my-1">{captionModel(pack.id).description}</p>}
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2">
          {downloading ? <span className="font-bold text-blue-700">{packs.active.installing ? 'Installing…' : 'Downloading…'}</span>
            : <span className={outdated ? 'font-bold text-amber-800' : pack.state === 'missing' ? '' : 'inline-flex items-center gap-1 font-semibold text-emerald-700'}>
              {(pack.state === 'installed' || pack.state === 'bundled') && <CircleCheck size={13} aria-hidden="true"/>}
              {packStateLabel(pack.state, pack.local)}
            </span>}
          {!!pack.terms && <span>{pack.terms.toLocaleString()} terms</span>}
          <span className="tabular-nums">{packSize(pack.bytes)}</span>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!downloading && (pack.state === 'missing' || outdated) && (
          <Button type={outdated || isTranslationPack(pack) || isCaptionPack(pack.id) ? 'primary' : 'secondary'} size="small" disabled={packs.busy}
                  aria-label={`${action} ${pack.title}`}
                  onPress={() => packs.installPack(pack.id)}>
            {outdated ? <RefreshCw size={14} aria-hidden="true"/> : <Download size={14} aria-hidden="true"/>}
            {action}
          </Button>
        )}
        {pack.canRollback && (
          <Button type="link" size="small" disabled={packs.busy} aria-label={`Restore previous version of ${pack.title}`} onPress={restore}>
            Restore previous
          </Button>
        )}
        {canRemove && pack.id !== 'spoken' && (
          <Button type="link" size="small" className="text-slate-600 hover:text-red-700" disabled={packs.busy} aria-label={`Remove ${pack.title}`} onPress={confirmRemove}>
            Remove
          </Button>
        )}
      </div>
    </li>
  );
}

/** Progress stays in view even when another category is selected. */
function DownloadStatus({packs}: {packs: LanguagePacksState}) {
  const {active, status, error, readyMessage} = packs;
  if (active) {
    const name = status?.packs.find(pack => pack.id === active.packId)?.title ?? 'pack';
    const phase = active.progress?.phase === 'verify' ? 'Verifying' : active.installing ? 'Installing' : 'Downloading';
    const percent = Math.round(active.fraction * 100);
    return <div className="flex items-center gap-3 bg-blue-100 px-4 py-3 text-xs sm:px-6">
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2">
          <b role="status">{phase} {name}{active.packCount > 1 && ` · ${active.packIndex + 1} of ${active.packCount}`}</b>
          <span className="tabular-nums">
            {!active.installing && active.totalBytes > 0 && `${formatProgressSize(active.doneBytes, active.totalBytes)} · `}{percent}%
          </span>
        </div>
        <div role="progressbar" aria-label={`${phase} ${name}`} aria-valuenow={percent}
          className="h-1.5 overflow-hidden rounded-full bg-white">
          <div className="h-full rounded-full bg-blue-700 transition-[width]" style={{width: `${percent}%`}}/>
        </div>
      </div>
      {active.cancelable && <Button type="secondary" size="small" aria-label={`Cancel ${name} ${active.installing ? 'installation' : 'download'}`} onPress={packs.cancel}>Cancel</Button>}
    </div>;
  }
  if (error) return <div className="flex items-center justify-between gap-2 bg-red-50 px-4 py-2 text-xs font-semibold text-red-800 sm:px-6">
    <span role="alert">{error.message}</span>
    <Button type="link" size="small" onPress={packs.dismissError}>Dismiss</Button>
  </div>;
  return readyMessage && <p role="status" className="bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-800 sm:px-6">{readyMessage}</p>;
}

/** All categories start visible. Filtering never changes the language or the current download. */
export function LanguagesPanel({packs, mediaTools}: DownloadsProps) {
  const {status, busy} = packs;
  const [filter, setFilter] = useState('All');
  const available = status?.manifestFound ? status.packs : [];
  const translation = available.filter(isTranslationPack);
  const captions = available.filter(pack => isCaptionPack(pack.id));
  const notes = available.filter(pack => pack.id.startsWith('notes-'));
  const dictionaries = available.filter(pack => !isTranslationPack(pack) && !isCaptionPack(pack.id) && !pack.id.startsWith('notes-'));
  const spoken = dictionaries.find(pack => pack.id === 'spoken');
  const reload = spoken?.installedRevision && spoken.installedRevision !== spokenRevision();
  const list = (items: LanguagePack[]) => (
    <ul className="divide-y divide-blue-100 rounded-xl border border-blue-100 bg-white shadow-xs">
      {items.map(pack => <PackRow key={pack.id} pack={pack} packs={packs}/>)}
    </ul>
  );
  const groups = [
    {
      label: 'Translation', title: 'Offline translation', icon: Languages,
      content: translation.length > 0 && <>
        <p>Translate English in <b>Study a text → Tools → Translate</b>. Each translator runs on your CPU. Your text stays on this computer, with no API key needed.</p>
        {list(translation)}
        {translation.some(pack => pack.id === translationPackId('zh-CN')) &&
          <p>For Mandarin, choose <b>Chinese</b> on Home. One pack covers both Simplified and Traditional Chinese.</p>}
      </>,
    },
    {
      label: 'Live captions', title: 'Live captions', icon: AudioLines,
      content: captions.length > 0 && <>
        <p>Windows Live Captions works without these downloads. For selected apps, system audio or a microphone, choose <b>one</b> model below. Each pack works on its own and keeps audio on this PC.</p>
        {list(captions)}
      </>,
    },
    {
      label: 'Dictionaries', title: 'Dictionaries', icon: BookOpen,
      content: dictionaries.length > 0 && <>
        <p>Download once from GitHub to look up words offline.</p>
        {list(dictionaries)}
        {reload && <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-yellow-100 p-2 font-semibold">
          <span>Reload to use the updated spoken dictionary.</span>
          <Button size="small" disabled={busy} onPress={() => window.location.reload()}>Reload now</Button>
        </div>}
      </>,
    },
    {
      label: 'Study notes', title: 'Optional study notes', icon: NotebookPen,
      content: notes.length > 0 && <>
        {notes.some(pack => pack.id === 'notes-en') &&
          <p>Choose <b>English dictionary and notes</b> to click words in English translations and explore meanings, tenses and related words offline.</p>}
        {notes.some(pack => pack.id !== 'notes-en') &&
          <p>Japanese, Mandarin and Cantonese notes add grammar, usage and translated examples to <b>My Notes</b>. Your own notes always appear first.</p>}
        {list(notes)}
        <p>AI-assisted examples can contain mistakes. You can edit and save your own copy.</p>
      </>,
    },
    {
      label: 'Media tools', title: 'Optional media tools', icon: Captions,
      content: mediaTools && <MediaTools {...mediaTools}/>,
    },
  ].filter(group => group.content);
  const selected = groups.some(group => group.label === filter) ? filter : 'All';
  useAppControls({
    scope: 'packs', modal: 'downloads',
    state: {
      filter: selected, busy, status: packs.error?.message ?? packs.readyMessage,
      active: packs.active && {id: packs.active.packId, fraction: packs.active.fraction},
    },
    actions: {
      filter: groups.length > 1 && {
        label: 'Filter downloads', args: {category: {type: 'string', enum: ['All', ...groups.map(group => group.label)]}},
        run: ({category}) => setFilter(category)
      },
      cancel: packs.active?.cancelable && {
        label: 'Cancel download', confirm: 'Cancel the current download?', run: packs.cancel
      },
      check: !busy && (!!notes.length || !!spoken) && {
        label: 'Check for study pack updates', confirm: 'Check GitHub for study pack updates?', run: packs.checkUpdates
      },
      installFile: !busy && status?.manifestFound && {
        label: 'Install from a file', confirm: 'Choose a language pack to install using the native file picker?',
        run: packs.installFromFile
      },
      retry: !busy && !status && {label: 'Refresh pack status', run: packs.refresh},
      dismissError: !!packs.error && {label: 'Dismiss download error', run: packs.dismissError},
      checkTools: !!mediaTools && !mediaTools.toolsCheckInProgress && ['All', 'Media tools'].includes(selected) && {
        label: 'Check for optional media tools', run: mediaTools.onRefreshTools
      }
    }
  });
  return <>
    {groups.length > 1 && <div role="group" aria-label="Filter downloads" className="flex flex-wrap gap-1 px-3 pb-3 sm:px-6">
      {['All', ...groups.map(group => group.label)].map(label => (
        <button key={label} type="button" aria-pressed={selected === label} onClick={() => setFilter(label)}
          className="cursor-pointer rounded-full px-2.5 py-1.5 text-xs font-bold text-blue-900 hover:bg-blue-50 aria-pressed:bg-blue-700 aria-pressed:text-white sm:px-3">
          {label}
        </button>
      ))}
    </div>}
    <DownloadStatus packs={packs}/>
    <div key={selected} role="region" tabIndex={0} aria-label="Available downloads"
      className="min-h-36 flex-1 space-y-5 overflow-y-auto overscroll-contain border-y border-blue-100 bg-blue-50/60 px-3 py-4 text-xs leading-relaxed text-slate-600 focus-visible:outline-offset-[-2px] sm:px-6 [&::-webkit-scrollbar]:block! [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-blue-300">
      {!status && <div className="flex flex-wrap items-center gap-2">
        <p role="status">Waiting for the list of language packs…</p>
        <Button type="secondary" size="small" disabled={busy} onPress={packs.refresh}>Retry</Button>
      </div>}
      {status && !available.length && <p>No additional language packs are available in this build.</p>}
      {groups.filter(group => selected === 'All' || selected === group.label).map(({label, title, icon: Icon, content}) =>
        <section key={label} className="space-y-1.5">
          <h3 className="flex items-center gap-2 text-base font-black text-blue-950">
            <Icon size={18} className="text-blue-700" aria-hidden="true"/>{title}
          </h3>
          {content}
        </section>)}
    </div>
    {status?.manifestFound && <footer className="flex flex-wrap items-center gap-2 px-3 py-3 sm:px-6">
      <Button type="secondary" size="small" disabled={busy} onPress={packs.installFromFile}>
        <FileUp size={14} aria-hidden="true"/>Install from a file…
      </Button>
      {(notes.length > 0 || spoken) && (
        <Button type="secondary" size="small" disabled={busy} onPress={packs.checkUpdates}
          title="Check GitHub for new spoken dictionary and study note revisions">
          <RefreshCw size={14} aria-hidden="true"/>{packs.checking ? 'Checking…' : 'Check for pack updates'}
        </Button>
      )}
      <Button type="link" size="small" className="text-blue-800 sm:ml-auto" onPress={() => { void openFolder(status.root).catch(() => undefined); }}>
        <FolderOpen size={14} aria-hidden="true"/>Open folder
      </Button>
    </footer>}
  </>;
}
