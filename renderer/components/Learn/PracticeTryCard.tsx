import React from 'react';
import { CheckCircle2, Clock, Ear, Eye, EyeOff, PencilLine, Plus, WholeWord } from 'lucide-react';
import type { PracticeAttempt, PracticeTry } from '../../../main/mcp/practiceInbox';
import type { PracticeFeedback, PracticeLanguages } from '../../utils/translationPractice';
import { UI_ACTION_BTN, UI_HINT_TEXT, UI_SECTION, UI_SELECT } from '../UI';
import { Button } from '../Utils/Button';
import { CopyButton } from '../Utils/CopyButton';
import { AnswerHeading, categories, MarkedLine, practiceLine } from './PracticeReview';

interface CardProps {
  languages: PracticeLanguages;
  sourceLang: string;
  targetLang: string;
  /** Which try at this sentence this is, counting from 1. */
  number: number;
  disabled: boolean;
}

function SentenceHeading({languages, number, children}: Pick<CardProps, 'languages' | 'number'> & { children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <h2 className="text-sm font-extrabold text-blue-900">{languages.source} sentence</h2>
      {number > 1 && <span className="rounded-md bg-yellow-100 px-2 py-0.5 text-xs font-bold tabular-nums text-blue-900">Try {number}</span>}
      {children}
    </div>
  );
}

/** The answer below belongs to this sentence. Changing the sentence starts another exercise, so it takes a separate step. */
export function FixedSentence({languages, sourceLang, number, disabled, sentence, onEditSentence}: Omit<CardProps, 'targetLang'> & {
  sentence: string; onEditSentence: () => void;
}) {
  return (
    <section className="border-b border-blue-200 p-3 @min-[540px]:p-5">
      <SentenceHeading languages={languages} number={number}>
        <button type="button" className={`${UI_ACTION_BTN} ml-auto`} disabled={disabled} onClick={onEditSentence}
          title="Start another exercise with a changed sentence">
          <PencilLine size={13} aria-hidden="true" /> Edit sentence
        </button>
      </SentenceHeading>
      <p lang={sourceLang} className={practiceLine}>{sentence}</p>
    </section>
  );
}

/** A queued answer keeps its card, so the learner can check what was heard before the review lands here. */
export function WaitingTry({languages, sourceLang, targetLang, number, disabled, sentence, attempt, spoken, requestId, onEdit, onReset}: CardProps & {
  sentence: string; attempt: string; spoken: boolean; requestId: string; onEdit?: () => void; onReset: () => void;
}) {
  return (
    <article className={`${UI_SECTION} divide-y divide-blue-200`}>
      <section className="p-3 @min-[540px]:p-5">
        <SentenceHeading languages={languages} number={number} />
        <p lang={sourceLang} className={practiceLine}>{sentence}</p>
      </section>
      <section className="p-3 @min-[540px]:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <AnswerHeading spoken={spoken} />
          <span className="flex items-center gap-1 rounded-md bg-yellow-100 px-2 py-1 text-xs font-bold text-blue-900">
            <Clock size={14} className="motion-safe:animate-pulse" aria-hidden="true" /> Waiting for review
          </span>
        </div>
        <p lang={targetLang} className={practiceLine}>{attempt}</p>
      </section>
      <div className="flex flex-wrap items-center gap-2 bg-blue-50 p-3 @min-[540px]:px-5">
        <p className="basis-full text-sm leading-relaxed text-blue-900">
          {spoken && onEdit && 'Misheard? Say it again, or edit the answer. '}
          Your assistant’s review appears here. You can leave and resume this card from Inbox.
          {!onEdit && ' You’ve replaced this answer 10 times, so wait for its review before sending another.'}
        </p>
        {onEdit && <Button type="secondary" size="small" disabled={disabled} onPress={onEdit}>
          <PencilLine size={15} aria-hidden="true" /> Edit answer
        </Button>}
        <Button type="secondary" size="small" disabled={disabled} onPress={onReset}>
          <Plus size={15} aria-hidden="true" /> My own sentence
        </Button>
        <CopyButton label="Copy request for assistant"
          text={`Please review my waiting answer in Miteiru. Call list_practice_requests with the id ${requestId}, then answer_practice_request with the same id.`}
          className="border-blue-200 bg-white font-semibold text-blue-800 hover:bg-yellow-100 @min-[540px]:ml-auto" />
      </div>
    </article>
  );
}

/** The last review without its fix. Nothing here may contain the translation, a reading or an explanation. */
export function CoveredTry({languages, sourceLang, targetLang, number, disabled, previous, spoken, onPeek, onMap, onEditSentence}: CardProps & {
  previous: PracticeFeedback; spoken?: boolean; onPeek: () => void; onEditSentence: () => void;
  /** Present when a word map is saved with this sentence. */
  onMap?: () => void;
}) {
  // An accepted answer is itself the translation, so it is covered too.
  const {sentence, attempt, correct} = previous;
  const changes = correct ? [] : previous.changes;
  const kinds = [...new Set(changes.map(change => change.kind))];
  return (
    <div className="divide-y divide-blue-200 border-b border-blue-200">
      <section className="p-3 @min-[540px]:p-5">
        <SentenceHeading languages={languages} number={number}>
          <button type="button" className={`${UI_ACTION_BTN} ml-auto`} disabled={disabled} onClick={onEditSentence}>
            <PencilLine size={13} aria-hidden="true" /> Edit sentence
          </button>
        </SentenceHeading>
        <p lang={sourceLang} className={practiceLine}><MarkedLine text={sentence} side="source" changes={changes} /></p>
      </section>
      <section className="space-y-3 p-3 @min-[540px]:p-5">
        {!correct && <div>
          <AnswerHeading spoken={spoken} label={spoken ? 'Heard last time' : 'Your last try'} />
          <p lang={targetLang} className={practiceLine}><MarkedLine text={attempt} side="original" changes={changes} /></p>
          {kinds.length > 0 && <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs font-semibold text-blue-800">
            Look again at
            {kinds.map(kind => <span key={kind} className={`rounded-md px-2 py-0.5 font-extrabold ${categories[kind][1]}`}>{categories[kind][0]}</span>)}
          </p>}
        </div>}
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-blue-300 bg-blue-50 px-3 py-2">
          <EyeOff size={16} className="shrink-0 text-blue-700" aria-hidden="true" />
          <p className="min-w-0 flex-1 basis-40 text-sm font-semibold text-blue-900">
            {correct ? 'Your last answer worked. Peek to see its review.' : 'The suggested translation is covered while you try again.'}
          </p>
          <Button type="secondary" size="small" aria-label="Peek at the last review" disabled={disabled} onPress={onPeek}>
            <Eye size={15} aria-hidden="true" /> Peek
          </Button>
          {onMap && <Button type="secondary" size="small" disabled={disabled} onPress={onMap}
            title="Open the word map saved with this sentence. It’s free, and your answer stays here.">
            <WholeWord size={15} aria-hidden="true" /> Show word map
          </Button>}
        </div>
      </section>
    </div>
  );
}

/** What the learner sent earlier. An answer replaced before its reply has no review, but stays in their history. */
export function SentAnswers({answers, lang}: { answers: (PracticeAttempt & Partial<PracticeTry>)[]; lang: string }) {
  return (
    <ol className="divide-y divide-blue-100">
      {answers.map(({id, createdAt, attempt, spoken, feedback}) => (
        <li key={id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2">
          <p lang={lang} className="min-w-0 flex-1 basis-56 whitespace-pre-wrap font-medium text-blue-950 [overflow-wrap:anywhere]">
            {spoken && <><Ear size={14} className="mr-1 inline align-[-2px] text-blue-700" aria-hidden="true" /><span className="sr-only" lang="en">Heard: </span></>}
            {attempt}
          </p>
          <span className={UI_HINT_TEXT}>
            {!feedback ? 'No review' : feedback.correct ? 'Works' : 'Reviewed'} · <time dateTime={new Date(createdAt).toISOString()}>{new Date(createdAt).toLocaleString()}</time>
          </span>
        </li>
      ))}
    </ol>
  );
}

export function ReplacedAnswers({answers, lang}: { answers: PracticeAttempt[]; lang: string }) {
  if (!answers.length) return null;
  return (
    <section aria-labelledby="practice-replaced" className={UI_SECTION}>
      <div className="flex flex-wrap items-baseline gap-x-2 border-b border-blue-200 bg-blue-50 px-3 py-2 @min-[540px]:px-5">
        <h2 id="practice-replaced" className="text-sm font-extrabold text-blue-900">Replaced answers</h2>
        <p className={UI_HINT_TEXT}>You sent another answer before these were reviewed.</p>
      </div>
      <div className="px-3 py-1 @min-[540px]:px-5"><SentAnswers answers={answers} lang={lang} /></div>
    </section>
  );
}

const numberButton = 'inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-lg border px-2 text-sm font-bold tabular-nums transition-colors aria-pressed:border-yellow-300 aria-pressed:bg-yellow-100 aria-pressed:ring-1 aria-pressed:ring-yellow-300';
const plainNumber = 'border-blue-200 bg-white text-blue-900 hover:bg-yellow-100';

/** Every word map saved for this sentence, oldest first. There is no limit, so a long list becomes a menu. */
export function MapPicker({count, shown, onShow}: {
  count: number;
  /** Counting from 1, like onShow. */
  shown: number; onShow: (number: number) => void;
}) {
  const numbers = Array.from({ length: count }, (_, index) => index + 1);
  return (
    <div role="group" aria-label="Word maps of this sentence" className="flex flex-wrap items-center gap-1.5 px-1">
      <span className="mr-0.5 text-xs font-bold text-blue-800" aria-hidden="true">Word maps</span>
      {count > 10 ? <div className="w-28">
        <select id="practice-map" aria-label="Word map" className={UI_SELECT} value={shown} onChange={e => onShow(Number(e.target.value))}>
          {numbers.map(number => <option key={number} value={number}>{number} of {count}</option>)}
        </select>
      </div> : numbers.map(number => (
        <button key={number} type="button" aria-pressed={number === shown} aria-label={`Word map ${number}`} onClick={() => onShow(number)}
          className={`${numberButton} ${plainNumber}`}>{number}</button>
      ))}
    </div>
  );
}

/** Tries share one Inbox row. Each review stays here, next to an answer that is still waiting for one. */
export function TryPicker({tries, waiting, ready, shown, onShow}: {
  tries: PracticeTry[]; waiting: boolean;
  /** The newest review arrived while something else was on screen. */
  ready: boolean;
  /** Zero-based, or -1 while an answer is being edited. */
  shown: number; onShow: (index: number) => void;
}) {
  return (
    <div role="group" aria-label="Tries at this sentence" className="flex flex-wrap items-center gap-1.5 px-1">
      <span className="mr-0.5 text-xs font-bold text-blue-800" aria-hidden="true">Tries</span>
      {tries.map(({id, feedback}, index) => {
        const landed = ready && index === tries.length - 1;
        return (
          <button key={id} type="button" aria-pressed={index === shown} onClick={() => onShow(index)}
            aria-label={`Try ${index + 1}${landed ? ' ready' : ''}${feedback.correct ? ', works' : ''}`}
            className={`${numberButton} ${landed ? 'border-emerald-300 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-300 hover:bg-emerald-100' : plainNumber}`}>
            {landed ? `Try ${index + 1} ready` : index + 1}{feedback.correct && <CheckCircle2 size={14} className="text-emerald-700" aria-hidden="true" />}
          </button>
        );
      })}
      {waiting && <button type="button" aria-pressed={shown === tries.length} onClick={() => onShow(tries.length)}
        aria-label={`Try ${tries.length + 1}, waiting for review`} className={`${numberButton} ${plainNumber}`}>
        {tries.length + 1} <Clock size={13} aria-hidden="true" /> waiting
      </button>}
    </div>
  );
}
