import React, {useEffect, useRef} from 'react';
import {Clapperboard, Download, PencilLine, Play, Repeat2} from 'lucide-react';
import type {LineSummary, Track} from '../../../main/subtitling/types';
import {type PlaybackClock, usePlaybackValue} from '../../utils/playbackClock';
import {clockTime, isMissed, lineDone, trackNames, TRACKS} from '../../utils/subtitling';
import {UI_ACTION_BTN, UI_HINT_TEXT, UI_SECTION} from '../UI';
import {Button} from '../Utils/Button';
import {trackColors} from './Timeline';

/** The line on screen now, or -1 between lines. Overlapping lines show the later one. */
export const useLineAt = (clock: PlaybackClock, lines: LineSummary[]) => usePlaybackValue(clock, seconds =>
  lines.findLastIndex(line => seconds * 1000 >= line.startMs && seconds * 1000 < line.endMs));

interface Props {
  title: string;
  translationOnly?: boolean;
  lines: LineSummary[];
  clock: PlaybackClock;
  shown: Track[];
  ended: boolean;
  onShown: (tracks: Track[]) => void;
  onPlay: (fromMs?: number) => void;
  onEdit: (line: string) => void;
  onSave: (track: Track) => void;
  onRedo?: () => void;
  onClose: () => void;
}

/** The reward: the whole clip with the learner's own subtitles on it, and the way back to any line that isn't right yet. */
export function WatchPanel({title, translationOnly, lines, clock, shown, ended, onShown, onPlay, onEdit, onSave, onRedo, onClose}: Props) {
  const at = useLineAt(clock, lines);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    list.current?.children[at]?.scrollIntoView({block: 'nearest', behavior: 'smooth'});
  }, [at]);
  const completed = lines.filter(translationOnly ? lineDone : line => line.ending === 'caught').length;
  const missed = translationOnly ? 0 : lines.filter(isMissed).length;
  const written = (track: Track) => lines.filter(line => line.drafts[track].subtitle).length;
  return <section className={`${UI_SECTION} flex min-h-0 flex-1 flex-col`} aria-label="Watch with your subtitles">
    <div className="flex flex-wrap items-center gap-2 border-b border-yellow-200 bg-yellow-100 px-4 py-2">
      <h2 className="mr-auto flex items-center gap-2 text-sm font-extrabold text-blue-900"><Clapperboard size={17} aria-hidden="true"/> Subtitles</h2>
      <div role="group" aria-label="Subtitles on the video" className="flex flex-wrap gap-1">
        {TRACKS.map(track => <button key={track} type="button" aria-pressed={shown.includes(track)} disabled={!written(track)}
          onClick={() => onShown(shown.includes(track) ? shown.filter(item => item !== track) : TRACKS.filter(item => item === track || shown.includes(item)))}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-2.5 text-xs font-bold text-blue-900 opacity-70 hover:bg-yellow-50 disabled:cursor-default disabled:opacity-40 aria-pressed:border-blue-700 aria-pressed:opacity-100">
          <span aria-hidden="true" className={`size-2 rounded-full ${trackColors[track].dot}`}/>{translationOnly && track === 'ja' ? 'Japanese source' : trackNames[track]}
        </button>)}
      </div>
    </div>
    {ended && <div className="space-y-3 border-b border-blue-100 bg-blue-50 p-4" role="status">
      <p className="text-lg font-extrabold text-blue-950">That was “{title}”{translationOnly ? '.' : ', subtitled by you.'}</p>
      <p className="text-sm font-semibold text-blue-900">{completed} of {lines.length} lines {translationOnly ? 'translated' : 'caught by ear'}{missed > 0 && `, ${missed} opened with help`}.</p>
      <div className="flex flex-wrap gap-2">
        <Button size="small" onPress={() => onPlay(0)}><Play size={15} aria-hidden="true"/> Watch again</Button>
        {!!missed && onRedo && <Button type="secondary" size="small" onPress={onRedo}><Repeat2 size={15} aria-hidden="true"/> {missed === 1 ? 'Practice the one you opened' : `Practice the ${missed} you opened`}</Button>}
      </div>
    </div>}
    <ol ref={list} className="min-h-0 flex-1 overflow-y-auto p-2">
      {lines.map((line, index) => {
        const texts = TRACKS.map(track => [track, line.drafts[track].subtitle] as const).filter(([, text]) => text);
        return <li key={line.id} className={`group flex items-start gap-3 rounded-lg px-2 py-2 ${index === at ? 'bg-yellow-100' : ''}`}>
          <button type="button" onClick={() => onPlay(line.startMs)} title="Play from here"
            className="mt-0.5 shrink-0 cursor-pointer rounded-md px-1.5 py-0.5 text-xs font-bold tabular-nums text-blue-800 hover:bg-yellow-200">{clockTime(line.startMs)}</button>
          <div className="min-w-0 flex-1 text-blue-950 [overflow-wrap:anywhere]">
            {texts.length ? texts.map(([track, text]) => <p key={track} lang={track} className={track === 'ja' ? 'font-bold' : 'text-sm font-medium text-blue-900'}>{text}</p>)
              : <p className={UI_HINT_TEXT}>Not written yet</p>}
          </div>
          <button type="button" className={`${UI_ACTION_BTN} shrink-0`} onClick={() => onEdit(line.id)} aria-label={`Edit line ${line.number}`}><PencilLine size={13} aria-hidden="true"/> Edit</button>
        </li>;
      })}
    </ol>
    <div className="flex flex-wrap items-center gap-2 border-t border-blue-200 bg-blue-50 px-4 py-3">
      <Button type="secondary" onPress={onClose}>Back to the lines</Button>
      <span className="ml-auto flex flex-wrap gap-2">
        {TRACKS.filter(track => written(track)).map(track => <button key={track} type="button" className={`${UI_ACTION_BTN} py-1.5`} onClick={() => onSave(track)}
          title={translationOnly && track === 'ja' ? 'Save the Japanese source as an .srt file' : `Save your ${trackNames[track]} subtitles as an .srt file`}><Download size={14} aria-hidden="true"/> {trackNames[track]} .srt</button>)}
      </span>
    </div>
  </section>;
}
