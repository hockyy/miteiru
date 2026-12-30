import React from 'react';
import {Undo2} from 'lucide-react';
import {formatTimeUntil, type Difficulty, type FlashDeck, type LastGrade} from '../../utils/flashcards';
import {formatKeys} from '../../utils/platform';
import {MEANING_KBD, UI_ACTION_BTN} from '../UI/miteiruUiTheme';

const GRADED: Record<Difficulty, string> = {hard: 'Hard', good: 'Good', easy: 'Easy', banish: 'Banished'};

/**
 * One line that is always there while there are cards, so the card below never jumps when a grade can be
 * undone. Without a grade it shows the keys.
 */
export function GradeLine({lang, last, message, failed, canUndo, onUndo}: {
  lang: string; last: LastGrade | null; message: string; failed: boolean; canUndo: boolean; onUndo: () => void;
}) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-3 border-t border-blue-200 bg-white px-4 py-1.5 text-sm text-blue-950">
      <p role="status" className="min-w-0 leading-snug [overflow-wrap:anywhere]">
        {message ? <span className={failed ? 'font-semibold text-red-800' : 'font-semibold'}>{message}</span>
          : last ? <>
            <strong lang={lang}>{last.word}</strong>
            {' · '}{GRADED[last.difficulty]}{' · '}back in {formatTimeUntil(last.due, Date.now())}
          </> : <span className="text-blue-800">Space shows the answer, 1 to 4 grade it.</span>}
      </p>
      {last && (
        <button type="button" className={`${UI_ACTION_BTN} shrink-0`} disabled={!canUndo} onClick={onUndo}
          aria-label={`Undo ${GRADED[last.difficulty]} for ${last.word}`} title="Bring this card back with its old review date">
          <Undo2 size={14} aria-hidden="true"/> Undo
          {/* A message takes the word's place on the line, so say which grade this takes back. */}
          {message && <span lang={lang} className="max-w-32 truncate">{last.word}</span>}
          <kbd className={`${MEANING_KBD} ml-0.5 font-sans`}>{formatKeys(['Ctrl', 'Z'])}</kbd>
        </button>
      )}
    </div>
  );
}

/** Both counts stay visible, so a smaller deck never hides that other words are waiting. */
export function DeckChoice({deck, due, disabled, onDeck}: {
  deck: FlashDeck; due: Record<FlashDeck, number>; disabled: boolean; onDeck: (deck: FlashDeck) => void;
}) {
  return (
    <div role="group" aria-label="Words to review" className="flex rounded-xl border border-blue-200 bg-white p-0.5">
      {([['all', 'All'], ['learning', 'Learning']] as const).map(([choice, name]) => (
        <button key={choice} type="button" aria-pressed={deck === choice} disabled={disabled} onClick={() => onDeck(choice)}
          title={choice === 'all' ? 'Learning and Known words' : 'Only words you are still learning'}
          className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold text-blue-900 transition-colors hover:bg-yellow-100 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-60 aria-pressed:bg-yellow-200">
          {name}
          <span className="tabular-nums font-semibold text-blue-800">{due[choice]}<span className="sr-only"> due</span></span>
        </button>
      ))}
    </div>
  );
}
