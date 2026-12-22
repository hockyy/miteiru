import React, {useRef, useState} from 'react';
import {ArrowUp, History, Plus, Trash2, X} from 'lucide-react';
import {UI_ACTION_BTN, UI_ACTION_BTN_PRIMARY, UI_SECTION, UI_SECTION_LABEL} from '../UI';
import {CopyButton} from '../Utils/CopyButton';

interface LiveCaptionHistoryProps {
  entries: {id: number; text: string; time: number}[];
  onRead?: (text: string) => void;
  onClear: () => void;
  onClose: () => void;
  dark?: boolean;
}

const clock = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const darkButton = 'inline-flex items-center justify-center gap-1 rounded-lg border border-white/20 bg-white/10 px-2 py-1 text-xs font-bold text-white hover:bg-white/20';

export function LiveCaptionHistory({entries, onRead, onClear, onClose, dark = false}: LiveCaptionHistoryProps) {
  const [confirming, setConfirming] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const action = dark ? darkButton : UI_ACTION_BTN;
  const copy = dark ? 'border-white/20 bg-white/10 text-white hover:bg-white/20'
    : 'border-blue-200 bg-white font-bold text-blue-900 hover:bg-yellow-100';
  const secondary = dark ? 'text-white/75' : 'text-blue-800';

  return (
    <section aria-label="Caption history"
      className={`@container w-full min-w-0 text-left [&_button]:cursor-pointer [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-offset-2 ${dark
        ? 'overflow-hidden rounded-xl border border-white/20 bg-black/90 text-white shadow-2xl [&_button:focus-visible]:outline-white'
        : `${UI_SECTION} text-blue-950 [&_button:focus-visible]:outline-blue-600`}`}>
      <div className={`flex items-center gap-2 ${dark ? 'border-b border-white/15 bg-white/10 px-3 py-2 text-sm font-bold' : UI_SECTION_LABEL}`}>
        <History size={16} aria-hidden="true" />
        <h3>Caption history</h3>
        <span className={`rounded-md px-1.5 text-xs tabular-nums ${dark ? 'bg-white/15' : 'bg-white text-blue-800'}`}>{entries.length}</span>
        <button type="button" className={`ml-auto rounded-md p-1 ${dark ? 'hover:bg-white/15' : 'hover:bg-yellow-200'}`}
          aria-label="Close caption history" onClick={() => { setConfirming(false); onClose(); }}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      {entries.length ? <>
        <div className={`flex flex-wrap items-center gap-1.5 border-b px-2 py-2 ${dark ? 'border-white/15' : 'border-blue-200 bg-blue-50'}`}>
          {confirming ? <>
            <span role="alert" className="mr-auto text-xs font-bold">Clear history?</span>
            <button type="button" className={action} onClick={() => setConfirming(false)}>Cancel</button>
            <button type="button" className="rounded-lg bg-red-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-red-700"
              onClick={() => { setConfirming(false); setScrolled(false); onClear(); }}>Clear all</button>
          </> : <>
            <CopyButton label="Copy all" text={entries.map(entry => entry.text).join('\n')} className={copy} />
            <button type="button" className={action} onClick={() => setConfirming(true)}>
              <Trash2 size={13} aria-hidden="true" /> Clear
            </button>
            {scrolled && <button type="button" className={`ml-auto ${action}`} onClick={() => list.current?.scrollTo({top: 0})}>
              <ArrowUp size={13} aria-hidden="true" /> Latest
            </button>}
          </>}
        </div>
        {/* Stable row keys let the browser anchor an older caption as new lines arrive or recent ones change. */}
        <ol ref={list} aria-label="Captions, newest first" tabIndex={0}
          onScroll={event => setScrolled(event.currentTarget.scrollTop > 24)}
          className={`max-h-[min(45vh,24rem)] divide-y overflow-y-auto overscroll-contain focus-visible:-outline-offset-2 ${dark ? 'divide-white/15' : 'divide-blue-100'}`}>
          {entries.slice().reverse().map(({id, text, time}) => (
            <li key={id} className={`space-y-1.5 px-3 py-2 ${dark ? 'first:bg-white/5' : 'first:bg-blue-50/50'}`}>
              <div className="flex flex-wrap items-center gap-1.5">
                <time dateTime={new Date(time).toISOString()} className={`mr-auto text-xs font-semibold tabular-nums ${secondary}`}>{clock.format(time)}</time>
                <CopyButton text={text} className={copy} />
                {onRead && <button type="button" className={dark ? darkButton : UI_ACTION_BTN_PRIMARY} onClick={() => onRead(text)}>
                  <Plus size={13} className="mr-1 hidden @min-[300px]:block" aria-hidden="true" /> Add to Read
                </button>}
              </div>
              <p dir="auto" className="select-text whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere] @min-[420px]:text-base">{text}</p>
            </li>
          ))}
        </ol>
      </> : <p role="status" className="px-3 py-4 text-sm">No captions yet.</p>}
      <p className={`border-t px-3 py-2 text-xs ${secondary} ${dark ? 'border-white/15' : 'border-blue-100 bg-blue-50'}`}>
        This session only. Recent captions may change.
      </p>
    </section>
  );
}
