import React from 'react';
import {spokenRevision} from '../../../main/dictionary/studyPacks';
import type {LanguagePacksState} from '../../hooks/useLanguagePacks';
import {openFolder} from '../../platform/languagePacks';
import {packRevisionLabel, packSize, packStateLabel, type LanguagePack} from '../../utils/languagePacks';
import {Button} from '../Utils/Button';
import {HOME_INNER_LABEL, HOME_INNER_PANEL} from './homeMenuTheme';

function PackRow({pack, packs}: {pack: LanguagePack; packs: LanguagePacksState}) {
  const outdated = pack.state === 'outdated';
  const installed = pack.state === 'installed' || outdated;
  const canRemove = installed && !!pack.dir;
  const downloading = packs.active?.packId === pack.id;
  const confirmRemove = () => {
    const detail = pack.id === 'spoken' ? 'Miteiru will use the built-in dictionary.'
      : pack.id.startsWith('notes-') ? 'Your saved notes will stay on this device.'
        : 'You can download it again any time.';
    if (window.confirm(`Remove ${pack.title}? ${detail}`)) void packs.remove(pack.id);
  };
  const restore = () => {
    if (window.confirm(`Restore the previous version of ${pack.title}? Your personal data will stay unchanged.`)) {
      void packs.rollback(pack.id);
    }
  };
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border-2 border-blue-300 bg-white px-3 py-2 text-xs text-blue-900">
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <b className="text-[13px]">{pack.title}</b>
          <span className="font-medium text-blue-700">{packRevisionLabel(pack)}</span>
        </div>
        <div className="mt-0.5 flex flex-wrap gap-x-2">
          <span className={outdated ? 'font-bold text-amber-800' : ''}>{packStateLabel(pack.state)}</span>
          {!!pack.terms && <span>{pack.terms.toLocaleString()} terms</span>}
          <span>{packSize(pack.bytes)}</span>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {downloading && packs.active?.cancelable ? (
          <Button type="link" size="small" aria-label={`Cancel ${pack.title} download`} onPress={packs.cancel}>Cancel</Button>
        ) : (pack.state === 'missing' || outdated) && (
          <Button type={outdated ? 'primary' : 'secondary'} size="small" disabled={packs.busy}
                  aria-label={`${outdated ? 'Update' : 'Download'} ${pack.title}`}
                  onPress={() => packs.installPack(pack.id)}>
            {outdated ? 'Update' : 'Download'}
          </Button>
        )}
        {pack.canRollback && (
          <Button type="link" size="small" disabled={packs.busy} aria-label={`Restore previous version of ${pack.title}`} onPress={restore}>
            Restore previous
          </Button>
        )}
        {canRemove && pack.id !== 'spoken' && (
          <Button type="link" size="small" disabled={packs.busy} aria-label={`Remove ${pack.title}`} onPress={confirmRemove}>
            Remove
          </Button>
        )}
      </div>
    </li>
  );
}

/** Notes never count toward the downloads required to play a video. */
export const LanguagesPanel = ({packs}: {packs: LanguagePacksState}) => {
  const {status, active, busy, error} = packs;
  if (!status) return null;
  const notes = status.packs.filter(pack => pack.id.startsWith('notes-'));
  const dictionaries = status.packs.filter(pack => !notes.includes(pack));
  const spoken = dictionaries.find(pack => pack.id === 'spoken');
  const reload = spoken?.installedRevision && spoken.installedRevision !== spokenRevision();
  const list = (items: LanguagePack[]) => (
    <ul className="grid gap-1.5">
      {items.map(pack => <PackRow key={pack.id} pack={pack} packs={packs} />)}
    </ul>
  );
  return (
    <details className={HOME_INNER_PANEL}>
      <summary className={`${HOME_INNER_LABEL} cursor-pointer rounded-t-2xl`}>Languages</summary>
      <div className="space-y-3 bg-blue-50 px-3 py-3 text-xs leading-relaxed text-blue-900">
        <p>Download dictionaries once from GitHub and use them offline.</p>
        {list(dictionaries)}
        {notes.length > 0 && (
          <div className="space-y-1.5">
            <h4 className="text-sm font-bold">Optional study notes</h4>
            <p>See grammar, usage and translated examples in My Notes. Your own notes always appear first. No API key needed.</p>
            {list(notes)}
            <p className="text-[11px] text-blue-800">AI-assisted examples can contain mistakes. You can edit and save your own copy.</p>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {(notes.length > 0 || spoken) && (
            <Button type="secondary" size="small" disabled={busy} onPress={packs.checkUpdates}
                    title="Check GitHub for new spoken dictionary and study note revisions">
              {packs.checking ? 'Checking…' : 'Check for pack updates'}
            </Button>
          )}
          <Button type="secondary" size="small" disabled={busy} onPress={packs.installFromFile}>
            Install from a file…
          </Button>
          <Button type="link" size="small" onPress={() => { void openFolder(status.root).catch(() => undefined); }}>
            Open folder
          </Button>
        </div>
        <div aria-live="polite" className="empty:hidden">
          {active ? (
            <div>
              <progress className="w-full" value={active.fraction} max={1} aria-label="Pack installation"/>
              {active.installing ? 'Installing…' : `Downloading… ${Math.round(active.fraction * 100)}%`}
            </div>
          ) : error ? <p className="font-bold text-red-800">{error.message}</p> : packs.readyMessage}
        </div>
        {reload && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-yellow-100 p-2 font-semibold">
            <span>Reload to use the updated spoken dictionary.</span>
            <Button size="small" disabled={busy} onPress={() => window.location.reload()}>Reload now</Button>
          </div>
        )}
      </div>
    </details>
  );
};
