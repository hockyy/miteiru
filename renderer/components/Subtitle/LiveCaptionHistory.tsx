import React, {useRef, useState} from 'react';
import {ArrowUp, Check, History, Plus, Search, Trash2, X} from 'lucide-react';
import {UI_ACTION_BTN, UI_ACTION_BTN_PRIMARY, UI_SECTION, UI_SECTION_LABEL} from '../UI';
import {CopyButton} from '../Utils/CopyButton';

interface LiveCaptionHistoryProps {
  entries: {id: number; text: string; time: number}[];
  onRead?: (text: string) => void;
  onClear: () => void;
  onClose?: () => void;
  dark?: boolean;
}

const clock = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const darkButton = 'inline-flex items-center justify-center gap-1 rounded-lg border border-white/20 bg-white/10 px-2 py-1 text-xs font-bold text-white hover:bg-white/20';

const searchKey = (text: string) => text.normalize('NFKC').toLowerCase().trim();

export function filterCaptionHistory(entries: LiveCaptionHistoryProps['entries'], query: string | null) {
  const term = searchKey(query ?? '');
  return term ? entries.filter(entry => searchKey(entry.text).includes(term)) : entries;
}

export function LiveCaptionHistory({entries, onRead, onClear, onClose, dark = false}: LiveCaptionHistoryProps) {
  const [confirming, setConfirming] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [query, setQuery] = useState<string | null>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const searching = query !== null;
  const filtering = !!query?.trim();
  const matches = filterCaptionHistory(entries, query);
  const updateSearch = (value: string | null) => {
    setQuery(value);
    list.current?.scrollTo({top: 0});
    setScrolled(false);
    if (value === null) searchButton.current?.focus();
  };
  const action = dark ? darkButton : UI_ACTION_BTN;
  const copy = dark ? 'border-white/20 bg-white/10 text-white hover:bg-white/20'
    : 'border-blue-200 bg-white font-bold text-blue-900 hover:bg-yellow-100';
  const secondary = dark ? 'text-white/75' : 'text-blue-800';

  return (
    <section aria-label="Caption history" onKeyDown={event => {
      if (event.target === searchBox.current) event.stopPropagation();
      if (searching && event.key === 'Escape') {
        event.stopPropagation();
        if (event.nativeEvent.isComposing) return;
        event.preventDefault();
        updateSearch(query ? '' : null);
      }
    }}
      className={`@container w-full min-w-0 text-left [&_button]:cursor-pointer [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-offset-2 ${dark
        ? 'overflow-hidden rounded-xl border border-white/20 bg-black/90 text-white shadow-2xl [&_button:focus-visible]:outline-white'
        : `${UI_SECTION} text-blue-950 [&_button:focus-visible]:outline-blue-600`}`}>
      <div className={`flex flex-wrap items-center gap-2 ${dark ? 'border-b border-white/15 bg-white/10 px-3 py-2 text-sm font-bold' : UI_SECTION_LABEL}`}>
        <h3 className="mr-auto flex items-center gap-2">
          <History size={16} aria-hidden="true" />
          Caption history
          <span className={`rounded-md px-1.5 text-xs tabular-nums ${dark ? 'bg-white/15' : 'bg-white text-blue-800'}`}>{entries.length}</span>
        </h3>
        {entries.length > 0 && <div className="order-last flex w-full flex-wrap items-center gap-1.5 @min-[450px]:order-none @min-[450px]:w-auto">
          {confirming ? <>
            <span role="alert" className="mr-auto text-xs font-bold">Clear history?</span>
            <button type="button" className={action} onClick={() => setConfirming(false)}>Cancel</button>
            <button type="button" className="rounded-lg bg-red-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-red-700"
              onClick={() => { setConfirming(false); setScrolled(false); onClear(); }}>Clear all</button>
          </> : <>
            <button ref={searchButton} type="button" aria-label={searching ? 'Close search' : 'Search caption history'}
              title={searching ? 'Close search' : 'Search caption history'} aria-expanded={searching}
              className={action} onClick={() => updateSearch(searching ? null : '')}>
              {searching ? <Check size={14} aria-hidden="true" /> : <Search size={14} aria-hidden="true" />}
              <span className="hidden @min-[300px]:inline @min-[450px]:hidden @min-[540px]:inline">{searching ? 'Done' : 'Search'}</span>
            </button>
            <CopyButton key={filtering ? 'matches' : 'all'} label={filtering ? 'Copy matches' : 'Copy all'}
              text={matches.map(entry => entry.text).join('\n')} className={copy} />
            {!searching && <button type="button" className={action} onClick={() => setConfirming(true)}>
              <Trash2 size={13} aria-hidden="true" /> Clear
            </button>}
            {scrolled && <button type="button" className={`ml-auto ${action}`} onClick={() => list.current?.scrollTo({top: 0})}>
              <ArrowUp size={13} aria-hidden="true" /> Latest
            </button>}
          </>}
        </div>}
        {onClose && <button type="button" className={`rounded-md p-1 ${dark ? 'hover:bg-white/15' : 'hover:bg-yellow-200'}`}
          aria-label="Close caption history" onClick={() => { setConfirming(false); onClose(); }}>
          <X size={16} aria-hidden="true" />
        </button>}
      </div>
      {searching && <div className={`flex flex-wrap items-center gap-2 border-b px-3 py-2 ${dark ? 'border-white/15' : 'border-blue-100'}`}>
        <div className={`flex min-w-0 flex-1 basis-32 items-center gap-1.5 rounded-lg border px-2 focus-within:ring-2 ${dark
          ? 'border-white/30 bg-white/10 focus-within:ring-white' : 'border-blue-200 bg-white focus-within:ring-blue-600'}`}>
          <Search size={14} aria-hidden="true" className="shrink-0" />
          <input ref={searchBox} autoFocus type="search" value={query} autoComplete="off" spellCheck={false}
            aria-label="Search captions" placeholder="Search captions" onChange={event => updateSearch(event.currentTarget.value)}
            className={`min-w-0 flex-1 bg-transparent py-1.5 text-sm outline-none [&::-webkit-search-cancel-button]:hidden ${dark ? 'placeholder:text-white/60' : 'placeholder:text-blue-700'}`} />
          {query && <button type="button" aria-label="Clear search" className="rounded-md p-1"
            onClick={() => { updateSearch(''); searchBox.current?.focus(); }}>
            <X size={14} aria-hidden="true" />
          </button>}
        </div>
        <span role="status" className={`text-xs font-bold tabular-nums ${secondary}`}>{matches.length} of {entries.length}</span>
      </div>}
      {/* Stable row keys let the browser anchor an older caption as new lines arrive or recent ones change. */}
      {matches.length ? (
        <ol ref={list} aria-label="Captions, newest first" tabIndex={0}
          onScroll={event => setScrolled(event.currentTarget.scrollTop > 24)}
          className={`max-h-[min(45vh,24rem)] divide-y overflow-y-auto overscroll-contain focus-visible:-outline-offset-2 ${dark ? 'divide-white/15' : 'divide-blue-100'}`}>
          {matches.slice().reverse().map(({id, text, time}) => (
            <li key={id} className={`grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5 px-3 py-2 @min-[540px]:grid-cols-[auto_1fr_auto] ${dark ? 'first:bg-white/5' : 'first:bg-blue-50/50'}`}>
              <time dateTime={new Date(time).toISOString()} className={`text-xs font-semibold tabular-nums ${secondary}`}>{clock.format(time)}</time>
              <p dir="auto" className="order-last col-span-2 select-text whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere] @min-[420px]:text-base @min-[540px]:order-none @min-[540px]:col-span-1">{text}</p>
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                <CopyButton text={text} className={copy} />
                {onRead && <button type="button" className={dark ? darkButton : UI_ACTION_BTN_PRIMARY} onClick={() => onRead(text)}>
                  <Plus size={13} className="mr-1 hidden @min-[300px]:block" aria-hidden="true" /> Add to Read
                </button>}
              </div>
            </li>
          ))}
        </ol>
      ) : <p role="status" className="px-3 py-4 text-sm">{filtering ? 'No matching captions.' : 'No captions yet.'}</p>}
      <p className={`border-t px-3 py-2 text-xs ${secondary} ${dark ? 'border-white/15' : 'border-blue-100 bg-blue-50'}`}>
        This session only. The last 100 lines stay here until you clear them or quit Miteiru.
      </p>
    </section>
  );
}
