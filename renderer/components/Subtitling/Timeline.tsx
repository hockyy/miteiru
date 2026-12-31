import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {Check, EyeOff} from 'lucide-react';
import type {LineSummary, Track} from '../../../main/subtitling/types';
import {type PlaybackClock, usePlaybackTick} from '../../utils/playbackClock';
import {clockTime, isMissed, trackNames, TRACKS} from '../../utils/subtitling';

const GUTTER = 134;
const ROW = 30;
const RULER = 20;
/** Below this, a one-second line is too narrow to click. Long clips scroll instead. */
const MIN_PX_PER_SECOND = 22;

/** Colours of the three tracks, here and on the track tabs. */
export const trackColors: Record<Track, {done: string; draft: string; empty: string; dot: string}> = {
  ja: {done: 'border-blue-700 bg-blue-600 text-white', draft: 'border-blue-300 bg-blue-100 text-blue-950', empty: 'border-blue-200 bg-white', dot: 'bg-blue-600'},
  en: {done: 'border-emerald-700 bg-emerald-600 text-white', draft: 'border-emerald-300 bg-emerald-100 text-emerald-950', empty: 'border-emerald-200 bg-white', dot: 'bg-emerald-600'},
  id: {done: 'border-rose-700 bg-rose-600 text-white', draft: 'border-rose-300 bg-rose-100 text-rose-950', empty: 'border-rose-200 bg-white', dot: 'bg-rose-600'},
};

function Playhead({clock, scale}: {clock: PlaybackClock; scale: number}) {
  const ref = useRef<HTMLDivElement>(null);
  const place = (seconds: number) => { if (ref.current) ref.current.style.transform = `translateX(${seconds * scale}px)`; };
  usePlaybackTick(clock, place);
  useLayoutEffect(() => place(clock.get()));
  return <div ref={ref} aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 z-[3] w-0.5 bg-red-500">
    <span className="absolute -left-[5px] top-0 size-3 rounded-b-full rounded-t-sm bg-red-500"/>
  </div>;
}

/** The Japanese source sets the timing. In dictation practice the learner fills that track too. */
export function Timeline({lines, current, track, clock, disabled, translationOnly, blind, coverPending, onGo}: {
  translationOnly?: boolean;
  blind?: boolean;
  coverPending?: boolean;
  lines: LineSummary[]; current: string; track: Track; clock: PlaybackClock; disabled: boolean; onGo: (line: string, track: Track) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    // Measure after layout. Setting state inside the observer would resize what it is watching.
    let frame = 0;
    const watch = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => setWidth(element.clientWidth)); });
    watch.observe(element);
    return () => { cancelAnimationFrame(frame); watch.disconnect(); };
  }, []);
  const end = Math.max(1000, ...lines.map(line => line.endMs)) + 400;
  const scale = Math.max(MIN_PX_PER_SECOND, (width - 12) / (end / 1000));
  const x = (ms: number) => ms / 1000 * scale;
  const active = lines.find(line => line.id === current);
  const middle = useRef<number | null>(null);
  middle.current = active ? (x(active.startMs) + x(active.endMs)) / 2 : null;
  // Only a new line moves the view. A resize or an edit leaves it where the learner put it.
  useEffect(() => {
    if (!current || middle.current === null || !scroller.current) return;
    scroller.current.scrollTo({left: middle.current - scroller.current.clientWidth / 2,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
  }, [current]);
  const step = [1, 2, 5, 10, 15, 30, 60].find(seconds => seconds * scale >= 56) ?? 120;

  return <section aria-label="Subtitle tracks" className="flex shrink-0 border-t border-blue-200 bg-white [@media(max-height:470px)]:hidden" style={{height: RULER + ROW * 3 + 14}}>
    <div className="shrink-0 border-r border-blue-200 bg-blue-50" style={{width: GUTTER, paddingTop: RULER}}>
      {TRACKS.map(key => {
        if (translationOnly && key === 'ja') return <div key={key}
          className="flex items-center gap-2 px-3 text-xs leading-tight font-bold text-blue-900" style={{height: ROW}}>
          <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${trackColors.ja.dot}`}/> Japanese source
        </div>;
        const done = lines.filter(line => line.drafts[key].done).length;
        return <button key={key} type="button" disabled={disabled} aria-pressed={track === key} onClick={() => onGo(current, key)}
          className="flex w-full cursor-pointer items-center gap-2 px-3 text-left text-xs font-bold text-blue-900 hover:bg-yellow-100 aria-pressed:bg-yellow-100" style={{height: ROW}}>
          <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${trackColors[key].dot}`}/>
          <span className="min-w-0 flex-1 truncate">{key === 'id' ? 'Indo' : trackNames[key]}</span>
          <span className="font-semibold tabular-nums text-blue-800">{done}/{lines.length}</span>
        </button>;
      })}
    </div>
    <div ref={scroller} className="relative min-w-0 flex-1 overflow-x-auto overflow-y-hidden"
      onWheel={event => { if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) event.currentTarget.scrollLeft += event.deltaY; }}>
      <div className="relative h-full" style={{width: Math.max(width, x(end))}}>
        {Array.from({length: Math.floor(end / 1000 / step) + 1}, (_, i) => <span key={i} aria-hidden="true"
          className="absolute top-0 border-l border-blue-100 pl-1 text-[10px] font-semibold tabular-nums leading-5 text-blue-700" style={{left: i * step * scale, height: '100%'}}>
          {clockTime(i * step * 1000)}
        </span>)}
        {active && <div aria-hidden="true" className="absolute inset-y-0 rounded-md bg-yellow-100 ring-1 ring-yellow-300"
          style={{left: x(active.startMs) - 3, width: x(active.endMs - active.startMs) + 6}}/>}
        {TRACKS.map((key, row) => <div key={key} role="group" aria-label={`${trackNames[key]} track`}>
          {lines.map(line => {
            const {text, subtitle} = line.drafts[key];
            const source = translationOnly && key === 'ja';
            const done = !source && line.drafts[key].done;
            const colors = trackColors[key];
            // Trying a finished line again: the earlier answer is right there in the learner's own words.
            // The next line's earlier translation would give away its meaning, even in a hover title.
            const target = line.drafts[track];
            const hidden = (blind && line.id === current) || (coverPending && (!target.done || target.retry));
            const otherTranslation = hidden && key !== 'ja' && key !== track;
            const own = otherTranslation ? '' : text.trim();
            const covered = !own && !!subtitle;
            const here = line.id === current && key === track;
            const missed = !source && key === 'ja' && isMissed(line);
            return <button key={line.id} type="button" disabled={disabled} onClick={() => onGo(line.id, source ? track : key)} aria-current={here || undefined}
              aria-label={source ? `Line ${line.number}, Japanese source, ${own}`
                : `Line ${line.number}, ${trackNames[key]}, ${covered ? 'covered while you try again' : done ? missed ? 'opened' : 'done' : own ? 'draft' : 'empty'}`}
              title={own || `Line ${line.number}`}
              className={`absolute z-[1] flex cursor-pointer items-center gap-1 overflow-hidden rounded-md border px-1.5 text-left text-[11px] font-semibold leading-none
                ${done ? colors.done : own ? colors.draft : `${colors.empty} border-dashed`} ${here ? 'z-[2] outline-2 outline-offset-1 outline-blue-900' : ''}`}
              style={{left: x(line.startMs), width: Math.max(12, x(line.endMs - line.startMs) - 2), top: RULER + row * ROW + 3, height: ROW - 6}}>
              {covered ? <EyeOff size={12} className="shrink-0" aria-hidden="true"/> : missed ? <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-yellow-300"/> : done && <Check size={11} strokeWidth={3.5} className="shrink-0" aria-hidden="true"/>}
              <span lang={key} className="min-w-0 truncate">{own}</span>
            </button>;
          })}
        </div>)}
        <Playhead clock={clock} scale={scale}/>
      </div>
    </div>
  </section>;
}
