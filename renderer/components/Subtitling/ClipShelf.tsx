import React from 'react';
import {ArrowLeft, Check, FolderOpen, Play, RefreshCw, TriangleAlert} from 'lucide-react';
import type {ClipCard, Shelf} from '../../../main/subtitling/types';
import {clockTime, editableTracks, trackNames} from '../../utils/subtitling';
import {UI_HEADER_COLORS, UI_HINT_TEXT, UI_PAGE_BG, UI_SECTION} from '../UI';
import {Button} from '../Utils/Button';
import {trackColors} from './Timeline';

const headerButton = 'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-sm font-bold text-blue-900 hover:bg-yellow-100 focus-visible:outline-blue-600';

function Progress({card}: {card: ClipCard}) {
  return <dl className="space-y-1.5">
    {editableTracks(card.translationOnly).map(track => <div key={track} className="flex items-center gap-2 text-xs font-semibold text-blue-900">
      <dt className="w-20">{trackNames[track]}</dt>
      <dd className="flex flex-1 items-center gap-2">
        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-blue-100"><span className={`block h-full rounded-full ${trackColors[track].dot}`} style={{width: `${card.done[track] / Math.max(1, card.lines) * 100}%`}}/></span>
        <span className="w-10 text-right tabular-nums text-blue-800">{card.done[track]}/{card.lines}</span>
      </dd>
    </div>)}
  </dl>;
}

function Card({card, busy, onOpen}: {card: ClipCard; busy: boolean; onOpen: () => void}) {
  const started = card.updatedAt !== null;
  const finished = card.lines > 0 && !card.remaining;
  const action = () => {
    if (!started) return card.translationOnly ? 'Start translating' : 'Start dictation';
    if (!finished) return `Continue at line ${card.next} · ${trackNames[card.track]} · ${card.remaining} left`;
    if (card.translationOnly) return 'All lines translated';
    return card.missed ? `Finished. ${card.missed} ${card.missed === 1 ? 'line' : 'lines'} to hear again` : 'Finished, all by ear';
  };
  if (card.problem) return <li className={`${UI_SECTION} space-y-2 p-4`}>
    <h2 className="font-extrabold text-blue-950 [overflow-wrap:anywhere]">{card.title}</h2>
    <p className="flex items-start gap-2 text-sm text-blue-900"><TriangleAlert size={16} className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true"/> {card.problem}</p>
  </li>;
  return <li>
    <button type="button" disabled={busy} onClick={onOpen}
      className="group flex h-full w-full cursor-pointer flex-col gap-3 rounded-2xl border border-blue-200 bg-white p-4 text-left shadow-[0_3px_0_0_#bfdbfe] transition-transform enabled:hover:-translate-y-0.5 enabled:hover:border-blue-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:opacity-60">
      <span className="flex items-start gap-3">
        <span aria-hidden="true" className={`flex size-11 shrink-0 items-center justify-center rounded-full transition-colors ${finished ? 'bg-emerald-600 text-white' : started ? 'bg-yellow-200 text-blue-950' : 'bg-blue-700 text-white'} group-hover:bg-blue-800 group-hover:text-white`}>
          {finished ? <Check size={20}/> : <Play size={18} className="translate-x-px fill-current"/>}
        </span>
        <span className="min-w-0 flex-1">
          <span lang="ja" className="line-clamp-2 text-base font-extrabold leading-snug text-blue-950 [overflow-wrap:anywhere]">{card.title}</span>
          <span className="mt-0.5 block text-xs font-semibold text-blue-800">{[card.people.join(', '), `${card.lines} lines`, clockTime(card.seconds * 1000)].filter(Boolean).join(' · ')}</span>
        </span>
      </span>
      {started ? <Progress card={card}/> : <span className={UI_HINT_TEXT}>Not started</span>}
      <span className="mt-auto text-sm font-extrabold text-blue-700">{action()}</span>
    </button>
  </li>;
}

export function ClipShelf({shelf, busy, error, blocked, onHome, onOpen, onChoose, onStandard, onRefresh}: {
  shelf: Shelf | null; busy: string; error: string; blocked?: string;
  onHome: () => void; onOpen: (id: string) => void; onChoose: () => void; onStandard: () => void; onRefresh: () => void;
}) {
  const empty = shelf && !shelf.clips.length;
  return <main className={`${UI_PAGE_BG} !p-0`}>
    <header className={`${UI_HEADER_COLORS} flex items-center gap-2 px-3 py-2`}>
      <button type="button" className={headerButton} onClick={onHome}><ArrowLeft size={17} aria-hidden="true"/> Home</button>
      {shelf?.folder && <span className="ml-auto flex min-w-0 items-center gap-1">
        <span className="truncate text-sm font-semibold text-blue-900">{shelf.folder}</span>
        <button type="button" className={headerButton} disabled={!!busy} onClick={onRefresh} title="Look for new clips" aria-label="Look for new clips"><RefreshCw size={16} className={busy === 'shelf' ? 'motion-safe:animate-spin' : ''} aria-hidden="true"/></button>
        <button type="button" className={headerButton} disabled={!!busy} onClick={onChoose}><FolderOpen size={17} aria-hidden="true"/> <span className="hidden min-[560px]:inline">Change folder</span></button>
      </span>}
    </header>
    <div className="mx-auto max-w-5xl space-y-5 px-4 py-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-black tracking-tight text-blue-950">Subtitle a clip</h1>
        <p className="max-w-[60ch] text-base font-medium text-blue-900">Translate the Japanese into English or Indonesian, one line at a time. Then watch the clip with your own subtitles.</p>
      </div>
      {(error || blocked) && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-900">{error || blocked}</p>}
      {!shelf && !error && <p role="status" className="text-sm font-semibold text-blue-800">Looking for clips…</p>}
      {shelf?.missing && <div className={`${UI_SECTION} space-y-3 p-5`}>
        <p className="font-extrabold text-blue-950">“{shelf.folder}” can’t be found.</p>
        <p className="text-sm text-blue-900">If it’s on another drive, connect it and look again. Your subtitles are safe in Miteiru.</p>
        <div className="flex flex-wrap gap-2"><Button disabled={!!busy} onPress={onRefresh}>Look again</Button><Button type="secondary" disabled={!!busy} onPress={onChoose}>Choose a folder</Button>
          <Button type="secondary" disabled={!!busy} onPress={onStandard}>Use Documents</Button></div>
      </div>}
      {empty && !shelf.missing && <div className={`${UI_SECTION} space-y-4 p-6`}>
        <h2 className="text-lg font-extrabold text-blue-950">{shelf.folder ? 'No clips in this folder yet' : 'Bring some clips'}</h2>
        <p className="max-w-[60ch] text-sm leading-relaxed text-blue-900">A clip is two files with the same name: a video and its timed Japanese lines. Put them in <strong className="font-extrabold">Documents › Miteiru › Subtitling</strong>, or choose a folder of your own.</p>
        <p className="flex flex-wrap gap-2 text-sm font-bold text-blue-950"><span className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1">funny-clip.mp4</span><span className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1">funny-clip.huf</span></p>
        <div className="flex flex-wrap gap-2"><Button disabled={!!busy} onPress={onChoose}><FolderOpen size={17} aria-hidden="true"/> Choose a folder</Button><Button type="secondary" disabled={!!busy} onPress={onRefresh}>Look again</Button></div>
      </div>}
      {shelf && !empty && <ul className="grid gap-4 min-[640px]:grid-cols-2 min-[980px]:grid-cols-3">
        {shelf.clips.map(card => <Card key={card.id} card={card} busy={!!busy || !!blocked} onOpen={() => onOpen(card.id)}/>)}
      </ul>}
      {!!shelf?.unpaired.length && <details className="text-sm text-blue-900">
        <summary className="cursor-pointer font-bold">{shelf.unpaired.length} {shelf.unpaired.length === 1 ? 'file is' : 'files are'} missing a partner</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">{shelf.unpaired.slice(0, 30).map(name => <li key={name} className="[overflow-wrap:anywhere]">{name}</li>)}</ul>
      </details>}
      <p className={UI_HINT_TEXT}>Your subtitles stay on this PC. The clips are never changed.</p>
    </div>
  </main>;
}
