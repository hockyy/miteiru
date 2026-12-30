import React, {type ReactNode, type RefObject, useState} from 'react';
import {ArrowRight, CheckCircle2, Ear, Eye, Repeat2} from 'lucide-react';
import type {LineView, Note, TileView, Translation} from '../../../main/subtitling/types';
import {kanaPreview, noteAdvice, trackNames} from '../../utils/subtitling';
import {UI_ACTION_BTN, UI_HINT_TEXT, UI_SECTION} from '../UI';
import {Button} from '../Utils/Button';
import {MarkedAnswer, Notes, NOTES_SHOWN, Tiles} from './LineMarks';

export const field = 'block w-full resize-none rounded-lg border border-blue-300 bg-white px-3 py-2 text-xl font-semibold leading-relaxed text-blue-950 [field-sizing:content] min-h-[3.4rem] max-h-40 placeholder:text-base placeholder:font-medium placeholder:text-blue-500 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-yellow-200';

/** Enter finishes a subtitle, as in a chat. While an input method is choosing kanji, Enter belongs to it. */
export const onEnter = (run: () => void, disabled = false) => (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
  if (event.key !== 'Enter' || event.shiftKey || event.altKey || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
  event.preventDefault();
  if (!disabled && !event.repeat) run();
};

interface Props {
  line: LineView;
  text: string;
  busy: boolean;
  input: RefObject<HTMLTextAreaElement | null>;
  onText: (text: string) => void;
  onCheck: () => void;
  onHint: (word: number) => void;
  onReveal: () => void;
  onAgain: () => void;
  onAccept: () => void;
  onPlay: (part: {startMs: number; endMs: number}) => void;
  onTranslate: (lang: Translation) => void;
  onNext?: () => void;
  /** Hearing missed lines again: the next one is the point, not another translation. */
  drilling?: boolean;
  /** The language translated into last, offered first. */
  preferred: Translation;
  /** The clip's line with readings, drawn by Miteiru's own subtitle renderer. */
  renderLine: (text: string) => ReactNode;
}

function summaryOf(caught: number, total: number, tries: number, gaps: number) {
  if (tries && caught === total) return 'Every word is there, and something extra';
  if (!tries) return `${total} ${total === 1 ? 'word' : 'words'} to find`;
  if (!caught) return gaps === 1 ? 'Close. One thing to fix' : 'Listen again and try the first word';
  return `${caught} of ${total} words caught`;
}

function Listening({line, text, busy, input, onText, onCheck, onHint, onReveal, onPlay}: Props) {
  const {check, checked = '', tries} = line.ja;
  const checkDisabled = busy || !text.trim();
  const [active, setActive] = useState<number[]>([]);
  const kana = kanaPreview(text);
  const notes = check?.notes ?? [];
  const words = [...new Set(active.flatMap(index => notes[index]?.words ?? []))];
  const hoverWords = (indexes: number[]) => setActive(notes.flatMap((note, index) => index < NOTES_SHOWN && note.words.some(word => indexes.includes(word)) ? [index] : []));
  const last = tries.at(-1);
  const before = tries.at(-2);
  return <>
    <section className={UI_SECTION}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-yellow-200 bg-yellow-100 px-4 py-2 text-blue-900">
        <label htmlFor="subtitling-ja" className="flex items-center gap-2 text-sm font-extrabold"><Ear size={17} aria-hidden="true"/> What do you hear?</label>
        <span className="text-xs font-semibold">Kana, kanji or romaji</span>
      </div>
      <div className="space-y-2 p-4">
        <textarea id="subtitling-ja" ref={input} lang="ja" rows={1} spellCheck={false} autoComplete="off" autoCapitalize="off" className={field}
          value={text} maxLength={1000} onChange={event => onText(event.target.value)} onKeyDown={onEnter(onCheck, checkDisabled)}
          placeholder="きょうは…  or  kyou wa…"/>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p lang="ja" aria-live="off" className="min-w-0 flex-1 basis-40 text-base font-semibold text-blue-800 [overflow-wrap:anywhere]">{kana}</p>
          {kana && <button type="button" className={UI_ACTION_BTN} onClick={() => { onText(kana); input.current?.focus(); }}>Write it in kana</button>}
          {!check && !text.trim() && <Button type="secondary" disabled={busy} onPress={onCheck}>Show me the blanks</Button>}
          <Button disabled={checkDisabled} onPress={onCheck}>Check <ArrowRight size={16} aria-hidden="true"/></Button>
        </div>
      </div>
    </section>
    {check && <section className={`${UI_SECTION} divide-y divide-blue-100`} aria-label="What you caught">
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 role="status" className="text-lg font-extrabold text-blue-950">{summaryOf(check.caught, check.total, tries.length, notes.filter(note => !note.soft).length)}</h2>
          {last && before && last.caught !== before.caught && <p className={`text-sm font-bold ${last.caught > before.caught ? 'text-emerald-800' : 'text-blue-800'}`}>
            {last.caught > before.caught ? `${last.caught - before.caught} more than last time` : `${before.caught} last time`}</p>}
        </div>
        <Tiles tiles={check.tiles} disabled={busy} onHint={onHint} onPlay={(tile: TileView) => onPlay(tile)} active={words} onHover={hoverWords}/>
        {check.tiles.some(tile => tile.state === 'missed' || tile.state === 'close') && <p className={UI_HINT_TEXT}>Dots are beats. Press a blank for its first sound, and again for the word.</p>}
      </div>
      {checked.trim() && notes.length > 0 && <div className="space-y-3 p-4">
        <div>
          <h3 className="text-xs font-bold text-blue-800">Your answer</h3>
          <MarkedAnswer text={checked} notes={notes.slice(0, NOTES_SHOWN)} active={active} onHover={setActive}/>
        </div>
        <Notes notes={notes} attempt={checked} active={active} onHover={setActive} onPlay={(note: Note) => onPlay(note)}/>
      </div>}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-blue-50 px-4 py-3">
        <p className={UI_HINT_TEXT}>{checked.trim() && notes.some(note => !note.soft)
          ? <>Press <kbd className="font-bold">Alt + H</kbd> while typing to hear the first correction slowly.</>
          : 'Listen, change your answer, then check again.'}</p>
        <Button type="secondary" size="small" disabled={busy} onPress={onReveal}><Eye size={15} aria-hidden="true"/> Show the line</Button>
      </div>
    </section>}
  </>;
}

const endings = {
  caught: ['Caught by ear', 'border-emerald-200 bg-emerald-100 text-emerald-950'],
  helped: ['Got there with a hint', 'border-yellow-200 bg-yellow-100 text-blue-950'],
  shown: ['Here’s the line', 'border-yellow-200 bg-yellow-100 text-blue-950'],
} as const;

function Finished({line, text, busy, input, onText, onAgain, onAccept, onTranslate, onNext, drilling, preferred, renderLine}: Props) {
  const {check, checked = '', tries, ending} = line.ja;
  const [active, setActive] = useState<number[]>([]);
  const [title, tone] = endings[ending ?? 'shown'];
  const answer = line.answer!.text;
  const notes = check?.notes ?? [];
  const differs = checked.trim() !== '' && checked.trim() !== answer.trim() && notes.length > 0;
  const other: Translation = preferred === 'en' ? 'id' : 'en';
  return <section className={UI_SECTION} aria-label="The line">
    <div className={`flex flex-wrap items-center gap-2 border-b px-4 py-2 ${tone}`}>
      <h2 role="status" className="flex items-center gap-2 text-sm font-extrabold">
        {ending === 'shown' ? <Eye size={17} aria-hidden="true"/> : <CheckCircle2 size={17} aria-hidden="true"/>} {title}
      </h2>
      {tries.length > 0 && <span className="text-xs font-semibold">{tries.length > 1 ? `${tries.length} tries` : ending === 'caught' && 'First try'}</span>}
      <Button type="secondary" size="small" className="ml-auto" disabled={busy} onPress={onAgain}><Repeat2 size={15} aria-hidden="true"/> Try it again</Button>
    </div>
    {renderLine(answer)}
    {differs && <div className="space-y-3 border-t border-blue-100 p-4">
      <div>
        <h3 className="text-xs font-bold text-blue-800">You wrote</h3>
        <MarkedAnswer text={checked} notes={notes.slice(0, NOTES_SHOWN)} active={active} onHover={setActive}/>
      </div>
      <ul className="space-y-1 text-sm text-blue-900">
        {notes.slice(0, NOTES_SHOWN).map((note, index) => <NoteLine key={index} note={note} attempt={checked} on={active.includes(index)}/>)}
      </ul>
      {ending !== 'caught' && <button type="button" className={UI_ACTION_BTN} disabled={busy} onClick={onAccept}
        title="Files and checks can be wrong. You decide what you heard.">Mine was right</button>}
    </div>}
    <div className="space-y-2 border-t border-blue-100 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor="subtitling-ja" className="text-sm font-extrabold text-blue-900">My Japanese subtitle</label>
        {text.trim() !== answer.trim() && <button type="button" className={UI_ACTION_BTN} onClick={() => onText(answer)}>Use the clip’s line</button>}
      </div>
      <textarea id="subtitling-ja" ref={input} lang="ja" rows={1} spellCheck={false} maxLength={1000} className={field} value={text}
        onChange={event => onText(event.target.value)} onKeyDown={onEnter(() => drilling && onNext ? onNext() : onTranslate(preferred), busy)}/>
    </div>
    <div className="flex flex-wrap items-center gap-2 border-t border-blue-200 bg-blue-50 px-4 py-3">
      {drilling && onNext ? <Button className="ml-auto" disabled={busy} onPress={onNext}>Next line <ArrowRight size={16} aria-hidden="true"/></Button> : <>
        <Button disabled={busy} onPress={() => onTranslate(preferred)}>Put it in {trackNames[preferred]} <ArrowRight size={16} aria-hidden="true"/></Button>
        <Button type="secondary" disabled={busy} onPress={() => onTranslate(other)}>{trackNames[other]}</Button>
        {onNext && <Button type="secondary" className="ml-auto" disabled={busy} onPress={onNext}>Next line</Button>}
      </>}
    </div>
  </section>;
}

function NoteLine({note, attempt, on}: {note: Note; attempt: string; on: boolean}) {
  const [title, detail] = noteAdvice(note.kind, attempt.slice(note.from, note.to), note.beats);
  return <li className={`rounded-md px-1 ${on ? 'bg-yellow-100' : ''}`}><strong className="font-extrabold">{title}.</strong> {detail}</li>;
}

export function JapanesePanel(props: Props) {
  return props.line.ja.open || !props.line.answer ? <Listening {...props}/> : <Finished {...props}/>;
}
