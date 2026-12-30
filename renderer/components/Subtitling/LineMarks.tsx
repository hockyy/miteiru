import React from 'react';
import {Volume1} from 'lucide-react';
import type {Note, TileView} from '../../../main/subtitling/types';
import {markAnswer, noteAdvice} from '../../utils/subtitling';

/** One dot for every beat, so the length of a word can be heard before its sounds are known. */
export function Beats({count, className = 'bg-blue-300'}: {count: number; className?: string}) {
  return <span className="inline-flex items-center gap-1" aria-hidden="true">
    {Array.from({length: Math.min(count, 14)}, (_, i) => <span key={i} className={`size-1.5 rounded-full ${className}`}/>)}
  </span>;
}

const tileShape = 'inline-flex min-h-11 items-center gap-2 rounded-xl border px-3 py-1 text-lg font-bold leading-tight transition-[transform,background-color] motion-safe:animate-[subtitling-tile_.32s_ease-out_backwards]';

/**
 * The line as blanks to fill. What the learner caught is shown in their own writing. A blank gives up its first sound,
 * then the word, one press at a time.
 */
export function Tiles({tiles, disabled, onHint, onPlay, active, onHover}: {
  tiles: TileView[]; disabled: boolean; onHint: (index: number) => void; onPlay: (tile: TileView) => void;
  active: number[]; onHover: (words: number[]) => void;
}) {
  return <ol className="flex flex-wrap gap-2" aria-label="Words in this line">
    {tiles.map((tile, index) => {
      const {state, beats, mine, sound, word} = tile;
      const delay = {animationDelay: `${Math.min(index, 12) * 35}ms`};
      const beatText = `${beats} ${beats === 1 ? 'beat' : 'beats'}`;
      if (state === 'caught') return <li key={index}>
        <button type="button" lang="ja" style={delay} title="Hear this word" onClick={() => onPlay(tile)}
          aria-label={`Word ${index + 1}, caught: ${mine}`}
          className={`${tileShape} border-emerald-300 bg-emerald-50 text-emerald-950 shadow-[0_2px_0_0_#a7f3d0] hover:-translate-y-0.5`}>{mine}</button>
      </li>;
      if (state === 'free') return <li key={index}>
        <span style={delay} title="A name or a word in Latin letters. Write it as you like." className={`${tileShape} border-blue-100 bg-blue-50 text-sm text-blue-700`}>any spelling</span>
      </li>;
      const near = state === 'close';
      return <li key={index}>
        <button type="button" lang="ja" style={delay} disabled={disabled || !!word} onClick={() => onHint(index)}
          onMouseEnter={() => onHover([index])} onMouseLeave={() => onHover([])} onFocus={() => onHover([index])} onBlur={() => onHover([])}
          title={word ? undefined : sound ? 'Open this word' : 'Show the first sound'}
          aria-label={`Word ${index + 1}, ${near ? 'almost' : 'still open'}, ${beatText}${word ? `: ${word.text}` : sound ? `, starts with ${sound}. Open the word` : '. Show the first sound'}`}
          className={`${tileShape} ${word ? 'border-yellow-300 bg-yellow-100 text-blue-950 shadow-[0_2px_0_0_#fde68a]'
            : near ? 'border-amber-300 bg-amber-50 text-amber-950 enabled:hover:bg-amber-100' : 'border-dashed border-blue-300 bg-white text-blue-900 enabled:hover:bg-yellow-50'}
            ${active.includes(index) ? 'ring-2 ring-blue-500' : ''} ${word ? '' : 'enabled:cursor-pointer'}`}>
          {word ? <span className="flex flex-col items-center">
            {word.reading && word.reading !== word.text && <span className="text-[11px] font-semibold text-blue-800">{word.reading}</span>}
            {word.text}
          </span> : <>
            {sound && <span>{sound}</span>}
            <Beats count={sound ? beats - 1 : beats} className={near ? 'bg-amber-400' : 'bg-blue-300'}/>
          </>}
        </button>
      </li>;
    })}
  </ol>;
}

/** The learner's answer with a mark at every note. A gap shows how many beats are still missing there. */
export function MarkedAnswer({text, notes, active, onHover}: {text: string; notes: Note[]; active: number[]; onHover: (notes: number[]) => void}) {
  return <p lang="ja" className="text-xl font-semibold leading-[1.9] text-blue-950 [overflow-wrap:anywhere]">
    {markAnswer(text, notes).map((piece, i) => {
      if (!piece.notes.length) return <React.Fragment key={i}>{piece.text}</React.Fragment>;
      const on = piece.notes.some(index => active.includes(index));
      const soft = piece.notes.every(index => notes[index].soft);
      const hover = {onMouseEnter: () => onHover(piece.notes), onMouseLeave: () => onHover([])};
      const ring = on ? 'ring-2 ring-blue-500' : '';
      if (piece.gap) {
        // A missing mora and a missing っ or ん can occupy the same gap but have separate advice.
        const beats = piece.notes.reduce((sum, index) => sum + notes[index].beats, 0);
        const label = beats ? `Listen for ${beats} ${beats === 1 ? 'beat' : 'beats'} here` : 'Something is missing here';
        return <span key={i} {...hover} role="img" lang="en" aria-label={label}
          className={`mx-1 inline-flex h-6 items-center rounded-md border border-dashed px-1.5 align-middle ${soft ? 'border-blue-300 bg-blue-50' : 'border-rose-400 bg-rose-50'} ${ring}`}>
          <Beats count={Math.max(1, beats)} className={soft ? 'bg-blue-300' : 'bg-rose-400'}/>
        </span>;
      }
      return <mark key={i} {...hover} className={`rounded-sm box-decoration-clone px-0.5 underline underline-offset-[6px] ${ring} ${soft
        ? 'bg-yellow-100 text-blue-950 decoration-yellow-500 decoration-2' : 'bg-rose-100 text-rose-950 decoration-rose-500 decoration-wavy'}`}>{piece.text}</mark>;
    })}
  </p>;
}

/** At most this many at once. More would be a list to read, not something to listen for. */
export const NOTES_SHOWN = 4;

export function Notes({notes, attempt, active, onHover, onPlay}: {
  notes: Note[]; attempt: string; active: number[]; onHover: (notes: number[]) => void; onPlay: (note: Note) => void;
}) {
  const shown = notes.slice(0, NOTES_SHOWN);
  if (!shown.length) return null;
  return <ul className="grid gap-2 @min-[620px]:grid-cols-2">
    {shown.map((note, index) => {
      const [title, detail] = noteAdvice(note.kind, attempt.slice(note.from, note.to), note.beats);
      return <li key={index} onMouseEnter={() => onHover([index])} onMouseLeave={() => onHover([])}
        className={`flex items-start gap-3 rounded-xl border bg-white p-3 ${note.soft ? 'border-yellow-200' : 'border-blue-200'} ${active.includes(index) ? 'ring-2 ring-blue-500' : ''}`}>
        <span aria-hidden="true" className={`mt-1.5 size-2 shrink-0 rounded-full ${note.soft ? 'bg-yellow-400' : 'bg-rose-500'}`}/>
        <span className="min-w-0 flex-1 text-blue-950">
          <span className="block font-extrabold">{title}</span>
          <span className="block text-sm leading-snug text-blue-900">{detail}</span>
        </span>
        {!note.soft && <button type="button" onClick={() => onPlay(note)} onFocus={() => onHover([index])} onBlur={() => onHover([])}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 py-1.5 text-xs font-bold text-blue-900 hover:bg-yellow-100"
          title={index === 0 ? 'Hear this part slowly (Alt + H while typing)' : 'Hear just this part, slowly'}
          aria-keyshortcuts={index === 0 ? 'Alt+H H' : undefined} aria-label={`Hear this part slowly: ${title}`}>
          <Volume1 size={15} aria-hidden="true"/> Hear it
        </button>}
      </li>;
    })}
    {notes.length > NOTES_SHOWN && <li className="self-center px-1 text-sm font-semibold text-blue-800">and {notes.length - NOTES_SHOWN} more after these</li>}
  </ul>;
}
