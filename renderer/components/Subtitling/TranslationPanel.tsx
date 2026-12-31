import React, {type ReactNode, type RefObject, useState} from 'react';
import {ArrowRight, CheckCircle2, Clapperboard, Clock, Gauge, Languages, Lightbulb, MessageCircleQuestion, PencilLine, Repeat2} from 'lucide-react';
import type {LineView, SubtitleReview, Translation} from '../../../main/subtitling/types';
import {type OptionalTranslation, readingSpeed, trackNames} from '../../utils/subtitling';
import {MarkedLine} from '../Learn/PracticeReview';
import {UI_ACTION_BTN, UI_HINT_TEXT, UI_SECTION} from '../UI';
import {Button} from '../Utils/Button';
import {CopyButton} from '../Utils/CopyButton';
import {field, onEnter} from './JapanesePanel';

interface Props {
  line: LineView;
  lang: Translation;
  text: string;
  busy: boolean;
  input: RefObject<HTMLTextAreaElement | null>;
  onText: (text: string) => void;
  onCompare: () => void;
  onAgain: () => void;
  onJudge: (verdict: 'works' | 'again') => void;
  onAsk: () => void;
  onWithdraw: () => void;
  onJapanese: () => void;
  onNext?: () => void;
  optional?: OptionalTranslation;
  onWatch?: () => void;
  onMore?: () => void;
  renderLine: (text: string) => ReactNode;
}

const paces = {
  easy: ['Easy to read in time', 'text-emerald-800'],
  quick: ['A bit quick to read', 'text-blue-900'],
  rushed: ['Hard to read in time. Try fewer words', 'text-amber-900'],
} as const;

/** Whether a viewer can read it before it's gone. A subtitler's craft, not a mark for the translation. */
function Pace({text, durationMs, lang}: {text: string; durationMs: number; lang: Translation}) {
  const speed = readingSpeed(text, durationMs, lang);
  if (!speed) return <p className={UI_HINT_TEXT}>On screen for {(durationMs / 1000).toFixed(1)} s</p>;
  const [words, color] = paces[speed.pace];
  return <p className={`flex items-center gap-1.5 text-xs font-semibold ${color}`} title={`${speed.perSecond} characters a second`}>
    <Gauge size={15} aria-hidden="true"/> {words}
  </p>;
}

const box = 'text-lg font-semibold leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]';

function Review({review, number, lang}: {review: SubtitleReview; number: number; lang: Translation}) {
  const {attempt, feedback: {correct, translation, explanation, changes}} = review;
  return <article className="space-y-3 rounded-xl border border-blue-200 bg-white p-4">
    <h3 className={`flex items-center gap-2 text-sm font-extrabold ${correct ? 'text-emerald-800' : 'text-blue-900'}`}>
      {correct ? <CheckCircle2 size={17} aria-hidden="true"/> : <PencilLine size={17} aria-hidden="true"/>}
      {correct ? 'This works' : 'A suggestion'}{number > 1 && <span className="font-semibold text-blue-800">Review {number}</span>}
    </h3>
    <p className="flex items-start gap-2 text-sm leading-relaxed text-blue-950"><Lightbulb size={17} className="mt-0.5 shrink-0 fill-yellow-200 text-blue-800" aria-hidden="true"/> {explanation}</p>
    <div>
      <h4 className="text-xs font-bold text-blue-800">You sent</h4>
      <p lang={lang} className={box}><MarkedLine text={attempt} side="original" changes={changes}/></p>
    </div>
    {!correct && <div>
      <h4 className="text-xs font-bold text-blue-800">Suggested</h4>
      <p lang={lang} className={box}><MarkedLine text={translation} side="replacement" changes={changes}/></p>
    </div>}
    {changes.length > 0 && <ul className="space-y-1.5 border-t border-blue-100 pt-3 text-sm leading-snug text-blue-900">
      {changes.map((change, index) => <li key={index} className="flex gap-2"><span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 rounded-full bg-blue-500"/>{change.explanation}</li>)}
    </ul>}
  </article>;
}

export function TranslationPanel({line, lang, text, busy, input, onText, onCompare, onAgain, onJudge, onAsk, onWithdraw, onJapanese, onNext, optional, onWatch, onMore, renderLine}: Props) {
  const own = line.translations[lang];
  const name = trackNames[lang];
  const [earlier, setEarlier] = useState(false);
  const reviews = [...own.reviews].reverse();
  const written = !!text.trim();
  const changed = own.waiting && own.waiting.attempt !== text.trim();
  const finished = own.compared;
  const retry = own.verdict === 'again' && text.trim() === own.text.trim();
  const submit = () => {
    if (!written || busy) return;
    if (retry) onAgain();
    else if (finished) onNext?.();
    else onCompare();
  };
  // A fresh review speaks for itself. Offer another one only for a version it hasn't seen.
  const reviewed = !own.waiting && reviews[0]?.attempt === text.trim();
  return <>
    <section className={UI_SECTION}>
      {line.answer && <div role="group" aria-label="Japanese source" lang="ja" className="border-b border-blue-100">{renderLine(line.answer.text)}</div>}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-yellow-200 bg-yellow-100 px-4 py-2 text-blue-900">
        <label htmlFor="subtitling-translation" className="flex items-center gap-2 text-sm font-extrabold"><Languages size={17} aria-hidden="true"/> Your {name} subtitle</label>
        {!retry && (finished || reviews.length > 0) && <Button type="secondary" size="small" disabled={busy} onPress={onAgain}><Repeat2 size={15} aria-hidden="true"/> Start over</Button>}
      </div>
      {!line.answer && <p className="border-b border-blue-100 bg-blue-50 px-4 py-2.5 text-sm font-semibold text-blue-900">
        The Japanese is still covered. Translate by ear, or <button type="button" className="cursor-pointer font-extrabold text-blue-700 underline underline-offset-2 hover:text-blue-900" onClick={onJapanese}>finish it first</button>.
      </p>}
      <div className="space-y-2 p-4">
        <textarea id="subtitling-translation" ref={input} lang={lang} rows={1} maxLength={1000} spellCheck={false} className={field} value={text}
          onChange={event => onText(event.target.value)} onKeyDown={onEnter(submit)}
          placeholder={lang === 'en' ? 'Say it the way you’d say it' : 'Tulis seperti kamu ngomong'}/>
        <Pace text={text} durationMs={line.endMs - line.startMs} lang={lang}/>
      </div>
      {!finished && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-blue-200 bg-blue-50 px-4 py-3">
        <p className={`${UI_HINT_TEXT} mr-auto`}>{own.offered ? 'The clip’s own version stays covered until you’ve written yours.' : 'This clip has no ' + name + ' version to compare with.'}</p>
        <Button disabled={busy || !written} onPress={onCompare}>{own.offered ? 'Compare' : 'Done'} <ArrowRight size={16} aria-hidden="true"/></Button>
      </div>}
    </section>

    {finished && <section className={`${UI_SECTION} divide-y divide-blue-100`} aria-label="Compare">
      {own.reference && <div className="grid gap-px bg-blue-100 @min-[620px]:grid-cols-2">
        <div className="bg-white p-4"><h2 className="text-xs font-bold text-blue-800">Yours</h2><p lang={lang} className={box}>{text}</p></div>
        <div className="bg-white p-4"><h2 className="text-xs font-bold text-blue-800">The clip’s</h2><p lang={lang} className={box}>{own.reference}</p></div>
      </div>}
      <div className="flex flex-wrap items-center gap-2 bg-blue-50 px-4 py-3">
        {own.reference && <>
          <p className="mr-1 text-sm font-semibold text-blue-950">Same meaning? Different words are fine.</p>
          <Button type="secondary" size="small" aria-pressed={own.verdict === 'works'} disabled={busy} onPress={() => onJudge('works')}
            className="aria-pressed:border-emerald-300 aria-pressed:bg-emerald-100 aria-pressed:text-emerald-950">Yes</Button>
          <Button type="secondary" size="small" aria-pressed={own.verdict === 'again'} disabled={busy} onPress={() => onJudge('again')}
            className="aria-pressed:border-yellow-300 aria-pressed:bg-yellow-200">Not quite</Button>
        </>}
        {retry && <Button disabled={busy} onPress={onAgain}><Repeat2 size={15} aria-hidden="true"/> Try again</Button>}
        {onNext && <Button className="ml-auto" type={retry ? 'secondary' : 'primary'} disabled={busy} onPress={onNext}>
          {optional?.track === lang ? `Next in ${name}` : 'Next line'} <ArrowRight size={16} aria-hidden="true"/>
        </Button>}
      </div>
      {onWatch && !retry && <div className="flex flex-wrap items-center gap-2 bg-emerald-50 px-4 py-3">
        <p role="status" className="mr-auto flex items-center gap-1.5 text-sm font-bold text-emerald-900"><CheckCircle2 size={16} aria-hidden="true"/>
          {optional ? `${name} complete` : 'Both translations complete'}
        </p>
        {optional && onMore && <Button type="secondary" size="small" disabled={busy} onPress={onMore}>
          {optional.remaining === 1 ? `Try 1 line in ${trackNames[optional.track]}` : `Try ${optional.remaining} lines in ${trackNames[optional.track]}`}
        </Button>}
        <Button size="small" disabled={busy} onPress={onWatch}><Clapperboard size={16} aria-hidden="true"/> Watch with my subtitles</Button>
      </div>}
    </section>}

    {(written || own.waiting) && !reviewed && <section className={`${UI_SECTION} space-y-2 p-4`} aria-label="Review">
      {own.waiting ? <>
        <p role="status" className="flex items-center gap-2 text-sm font-extrabold text-blue-900"><Clock size={17} className="motion-safe:animate-pulse" aria-hidden="true"/> Waiting for your assistant</p>
        <p className="text-sm leading-relaxed text-blue-900">{own.waiting.attempt
          ? <>You sent <q lang={lang} className="font-semibold">{own.waiting.attempt}</q>. The review appears here, also after a restart.</>
          : 'Your earlier subtitle is still in the inbox. Its review stays covered until you finish this version.'}</p>
        <div className="flex flex-wrap gap-2">
          <CopyButton label="Copy request for assistant" className="border-blue-200 bg-white font-semibold text-blue-800 hover:bg-yellow-100"
            text={`Please review my subtitle in Miteiru. Call list_practice_requests with the id ${own.waiting.id}, then answer_practice_request with the same id.`}/>
          {written && changed && <button type="button" className={UI_ACTION_BTN} disabled={busy || !line.answer} onClick={onAsk}>Send the new version instead</button>}
          <button type="button" className={UI_ACTION_BTN} disabled={busy} onClick={onWithdraw}>Take it back</button>
        </div>
      </> : <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="min-w-0 flex-1 basis-60 text-sm leading-snug text-blue-900">
          {line.answer ? <>{reviews.length ? 'Changed it? ' : 'Want another opinion? '}Send this subtitle and the Japanese line to your <strong className="font-extrabold">assistant inbox</strong>. Nothing leaves Miteiru until you do.</>
            : 'You can ask for a review once the Japanese is finished.'}
        </p>
        <Button type="secondary" size="small" disabled={busy || !line.answer} onPress={onAsk}><MessageCircleQuestion size={16} aria-hidden="true"/> Ask for a review</Button>
      </div>}
    </section>}
    {own.covered > 0 && <p className={`${UI_HINT_TEXT} px-1`}>{own.covered === 1 ? 'Your review comes' : `Your ${own.covered} reviews come`} back when {line.answer ? 'you finish this translation' : 'the Japanese is finished again'}.</p>}
    {reviews[0] && <Review review={reviews[0]} number={reviews.length} lang={lang}/>}
    {reviews.length > 1 && <>
      <button type="button" className={UI_ACTION_BTN} aria-expanded={earlier} onClick={() => setEarlier(!earlier)}>{earlier ? 'Hide' : 'Show'} {reviews.length - 1} earlier {reviews.length === 2 ? 'review' : 'reviews'}</button>
      {earlier && reviews.slice(1).map((review, index) => <Review key={review.id} review={review} number={reviews.length - 1 - index} lang={lang}/>)}
    </>}
  </>;
}
