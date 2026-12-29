import React, {useEffect} from 'react';
import {Download} from 'lucide-react';
import {useLanguagePacks} from '../../hooks/useLanguagePacks';
import {CAPTIONS_PACK_ID, captionModel, formatProgressSize, formatSize, packActionLabel} from '../../utils/languagePacks';
import {UI_ACTION_BTN} from '../UI';

/** Only mounted while local caption files are missing. Installing never starts capture. */
export function LiveCaptionPack({dark, packId = CAPTIONS_PACK_ID, onInstalled, compact}: {
  dark: boolean;
  packId?: string;
  onInstalled: () => void;
  compact?: boolean;
}) {
  const {status, active, busy, error, installPack, cancel} = useLanguagePacks();
  const pack = status?.packs.find(item => item.id === packId);
  const progress = active?.packId === packId ? active : null;
  const installed = pack?.state === 'installed' && !progress;

  // Also catch a download that finished while this panel was closed. Leave this
  // component mounted during device refresh so a broken pack cannot cause a loop.
  useEffect(() => {
    if (installed) onInstalled();
  }, [installed, onInstalled]);

  return (
    <div className={`space-y-1.5 rounded-lg border p-2 leading-relaxed ${dark ? 'border-white/15 bg-white/5' : 'border-blue-200 bg-white'}`}>
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="font-bold">{compact ? 'One-time install' : `${captionModel(packId).label} · Local captions`}</span>
        {progress ? progress.cancelable && (
          <button type="button" className="cursor-pointer font-bold underline underline-offset-2" onClick={cancel}>Cancel</button>
        ) : pack && !installed && pack.state !== 'bundled' && (
          <button type="button" disabled={busy} onClick={() => installPack(pack.id)}
            className={dark ? 'inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 font-bold text-slate-950 hover:bg-blue-100 disabled:opacity-60' : `${UI_ACTION_BTN} cursor-pointer`}>
            <Download size={14} aria-hidden="true"/>
            {error ? 'Retry' : packActionLabel(pack)} · {formatSize(pack.bytes)}
          </button>
        )}
      </div>
      {progress ? (
        <>
          <progress aria-label="Local captions installation" className="block h-1.5 w-full accent-blue-600" value={progress.fraction} max={1}/>
          <p>{progress.installing ? 'Installing…' : formatProgressSize(progress.doneBytes, progress.totalBytes)}</p>
        </>
      ) : error ? (
        <p role="alert" className={`select-text [overflow-wrap:anywhere] ${dark ? 'text-amber-200' : 'text-red-800'}`}>{error.message}</p>
      ) : installed ? (
        <p role="status">Installed. Checking audio sources…</p>
      ) : !pack || pack.state === 'bundled' ? (
        <p>Get the pack in Home → Downloads → Live captions or use Windows Live Captions.</p>
      ) : busy ? (
        <p>Waiting for another pack to finish.</p>
      ) : !compact && (
        <p>Install once to use this model. Windows Live Captions works without this pack.</p>
      )}
    </div>
  );
}
