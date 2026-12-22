import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight, ArrowRightLeft, BookOpen, BookOpenText, LoaderCircle, PencilLine, Plus, Sparkles, WholeWord,
} from 'lucide-react';
import { useTranslationPractice } from '../../hooks/useTranslationPractice';
import { languageCodes } from '../../languages/manifest';
import { formatKeys, hasCtrlModifier } from '../../utils/platform';
import type { PracticeLevel } from '../../utils/translationPractice';
import { MEANING_KBD, UI_ACTION_BTN, UI_COLUMN_BG, UI_FIELD_INPUT, UI_HINT_TEXT, UI_SECTION, UI_SELECT } from '../UI';
import { Button } from '../Utils/Button';
import { PracticeDictionary } from './PracticeDictionary';
import { EnglishDictionary } from './EnglishDictionary';
import { PracticeInbox, type InboxState } from './PracticeInbox';
import { PracticeReview } from './PracticeReview';

export type PracticeView = 'closed' | 'practice' | 'inbox';

interface Props {
  open: boolean;
  view: PracticeView;
  onView: (view: PracticeView) => void;
  inbox: InboxState;
  onLookup: (word: string) => void;
  lang: string;
  openRouterApiKey: string;
  openRouterModel: string;
  selectedLine: string;
  onOpenSettings: () => void;
  onMoveToAnalyzer: (text: string) => void;
}

const field = `${UI_FIELD_INPUT} block resize-y text-base leading-relaxed placeholder:text-sm @min-[540px]:text-lg`;

export function TranslationPractice(props: Props) {
  const { open, lang, onOpenSettings, onMoveToAnalyzer, inbox, view, onView } = props;
  const selectedLine = props.selectedLine.trim();
  const [pendingLine, setPendingLine] = useState('');
  const [provider, setProvider] = useState<'assistant' | 'openrouter' | null>(null);
  const [dictionaryFor, setDictionaryFor] = useState('');
  const viaInbox = provider ? provider === 'assistant' : !props.openRouterApiKey.trim();
  const inInbox = view === 'inbox';
  const practice = useTranslationPractice(props);
  const { languages, toEnglish, level, sentence, attempt, feedback, busy, error, setupMessage } = practice;
  const sourceRef = useRef<HTMLTextAreaElement>(null);
  const attemptRef = useRef<HTMLTextAreaElement>(null);
  const reviewRef = useRef<HTMLDivElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const confirmReplace = toEnglish && !!pendingLine && pendingLine === selectedLine;
  const previousBusy = useRef(busy);
  const sourceLang = toEnglish ? lang : languageCodes.english;
  const targetLang = toEnglish ? languageCodes.english : lang;

  useEffect(() => {
    if (open && !inInbox && !busy && !error) {
      if (keepRef.current) keepRef.current.focus();
      else if (feedback) reviewRef.current?.focus();
      else if (previousBusy.current === 'generating' || sourceRef.current?.value) attemptRef.current?.focus();
      else sourceRef.current?.focus();
    }
    previousBusy.current = busy;
  }, [open, inInbox, busy, error, feedback, toEnglish]);

  useEffect(() => {
    if (confirmReplace) keepRef.current?.focus();
  }, [confirmReplace]);

  if (!open) return null;
  const locked = !!busy || inbox.saving;
  const ready = !!languages && !locked && (viaInbox || !setupMessage);
  const canCheck = ready && !!sentence.trim() && !!attempt.trim();
  const showDictionary = toEnglish && !!dictionaryFor && dictionaryFor === sentence;
  async function submit(type: 'generate' | 'check' | 'map') {
    setPendingLine('');
    if (!viaInbox) return type === 'check' ? practice.check() : type === 'map' ? practice.mapWords() : practice.generate();
    if (await inbox.enqueue({ lang, toEnglish, type, level, sentence, attempt })) onView('inbox');
  }
  const generate = (
    <Button type={feedback ? 'primary' : 'secondary'} size={feedback ? 'medium' : 'small'}
      disabled={!ready} onPress={() => void submit('generate')}>
      <Sparkles size={15} aria-hidden="true" />
      {viaInbox ? 'Request a sentence' : feedback ? 'Next sentence' : 'Give me a sentence'}
    </Button>
  );
  return (
    <div className={`${UI_COLUMN_BG} @container h-full min-h-0 overflow-y-auto text-blue-950 [overflow-wrap:anywhere] [&_button:enabled]:cursor-pointer [&_button:focus-visible]:ring-2 [&_button:focus-visible]:ring-blue-500 [&_button:focus-visible]:ring-offset-2`}>
      <div className={`mx-auto space-y-3 p-3 @min-[540px]:p-5 ${!inInbox && feedback ? 'max-w-6xl' : 'max-w-3xl'}`}>
        {(inInbox || viaInbox) && inbox.error &&
          <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">{inbox.error}</p>}
        {(busy || inbox.saving) && (
          <div role="status" className={`${UI_SECTION} sticky top-2 z-10 flex flex-wrap items-center gap-2 px-3 py-2 text-sm font-bold text-blue-900`}>
            <LoaderCircle size={16} className="motion-safe:animate-spin" aria-hidden="true" />
            <span className="min-w-0 flex-1">{busy === 'checking' ? 'Checking your translation…' : busy === 'mapping'
              ? 'Matching words…' : busy === 'generating' ? 'Writing a sentence…' : 'Saving request…'}</span>
            {busy && <Button type="secondary" size="small" onPress={practice.cancel}>Cancel</Button>}
          </div>
        )}
        {inInbox ? <PracticeInbox inbox={inbox} busy={!!busy} onOpenSettings={onOpenSettings} onOpen={item => {
          setPendingLine('');
          practice.openItem(item);
          setProvider('assistant');
          onView('practice');
        }} /> : <>
          {languages && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" onClick={() => { setPendingLine(''); practice.swapDirection(); }} disabled={locked}
                title="Switch direction. Each direction keeps its own draft."
                aria-label={`Switch to ${languages.target} → ${languages.source}`}
                className="inline-flex items-center gap-2 rounded-lg border border-yellow-200 bg-yellow-100 px-3 py-2 text-sm font-bold text-blue-900 enabled:hover:bg-yellow-200 disabled:opacity-50">
                {languages.source} <ArrowRightLeft size={16} className="shrink-0 text-blue-800" aria-hidden="true" /> {languages.target}
              </button>
              <div className="flex min-w-0 items-center gap-2">
                <label htmlFor="practice-provider" className="shrink-0 text-xs font-bold text-blue-800">Review with</label>
                <select id="practice-provider" className={`${UI_SELECT} max-w-40`} disabled={locked}
                  value={viaInbox ? 'assistant' : 'openrouter'}
                  onChange={e => { practice.cancel(); setProvider(e.target.value === 'assistant' ? 'assistant' : 'openrouter'); }}>
                  <option value="assistant">Assistant inbox</option><option value="openrouter">OpenRouter</option>
                </select>
              </div>
            </div>
          )}
          {setupMessage && (!viaInbox || !languages) && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-yellow-200 bg-yellow-100 p-3 text-sm text-blue-950">
              <span className="min-w-0 flex-1">{setupMessage}</span>
              {languages && <Button type="secondary" size="small" onPress={onOpenSettings}>Open settings</Button>}
            </div>
          )}
          {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">{error}</p>}
          {languages && selectedLine && (confirmReplace ? (
            <div className="space-y-2 rounded-xl border border-yellow-200 bg-yellow-100 p-3 text-sm text-blue-950">
              <p role="alert" className="font-bold">Replace your current draft with this line from Read?</p>
              <p lang={lang} className="line-clamp-2">{selectedLine}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={UI_ACTION_BTN} ref={keepRef} onClick={() => {
                  setPendingLine('');
                  (reviewRef.current || attemptRef.current)?.focus();
                }}>Keep draft</button>
                <Button type="danger" size="small" disabled={locked} onPress={() => {
                  practice.setSentence(selectedLine);
                  practice.setAttempt('');
                  setPendingLine('');
                  attemptRef.current?.focus();
                }}>Replace draft</Button>
              </div>
            </div>
          ) : (
            <button type="button" disabled={locked} title={selectedLine}
              className={`${UI_SECTION} flex w-full items-center gap-3 px-3 py-2 text-left enabled:hover:bg-yellow-100 disabled:opacity-50`}
              onClick={() => {
                if (practice.loadSelectedLine(selectedLine)) attemptRef.current?.focus();
                else setPendingLine(selectedLine);
              }}>
              <BookOpenText size={18} className="shrink-0 text-blue-700" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-bold text-blue-800">Use selected line from Read</span>
                <span lang={lang} className="block truncate text-sm font-semibold">{selectedLine}</span>
              </span>
              <ArrowRight size={16} className="shrink-0 text-blue-700" aria-hidden="true" />
            </button>
          ))}
          {feedback ? (
            <div ref={reviewRef} tabIndex={-1} className="space-y-3 outline-none">
              <div className="flex flex-wrap items-center gap-2">
                <Button type="secondary" size="small" disabled={locked} onPress={practice.revise}>
                  <PencilLine size={15} aria-hidden="true" /> {feedback.attempt ? 'Edit & retry' : 'Try translating'}
                </Button>
                <Button type="secondary" size="small" disabled={locked} onPress={() => { setPendingLine(''); practice.reset(); }}>
                  <Plus size={15} aria-hidden="true" /> My own sentence
                </Button>
                <div className="@min-[530px]:ml-auto">{generate}</div>
              </div>
              <PracticeReview key={targetLang} feedback={feedback} sourceLang={sourceLang} targetLang={targetLang}
                onLookup={props.onLookup}
                onMoveToAnalyzer={() => onMoveToAnalyzer(toEnglish ? feedback.sentence : feedback.translation)} />
            </div>
          ) : languages && (
            <div className={UI_SECTION}>
              <div className="space-y-2.5 border-b border-blue-200 p-3 @min-[540px]:p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="mr-auto text-sm font-extrabold text-blue-900" htmlFor="practice-source">{languages.source} sentence</label>
                  <div className="flex max-w-full flex-wrap items-center gap-2">
                    <select className={`${UI_SELECT} max-w-32`} value={level} aria-label="Generated sentence level"
                      disabled={locked} onChange={e => practice.setLevel(e.target.value as PracticeLevel)}>
                      <option>Beginner</option><option>Intermediate</option><option>Advanced</option>
                    </select>
                    {generate}
                  </div>
                </div>
                <textarea id="practice-source" ref={sourceRef} lang={sourceLang} className={field} rows={3}
                  placeholder="Type or paste a sentence, or get one above." value={sentence}
                  readOnly={locked} onChange={e => { setPendingLine(''); practice.setSentence(e.target.value); }} />
                <div className="flex flex-wrap items-start gap-2">
                  <button type="button" className={UI_ACTION_BTN} disabled={!ready || !sentence.trim()}
                    title="Show a translation with each English word matched in context. Your attempt stays private."
                    onClick={() => submit('map')}>
                    <WholeWord size={15} aria-hidden="true" /> {viaInbox ? 'Request word map' : 'Show word map'}
                  </button>
                  {toEnglish ? (
                    <button type="button" className={UI_ACTION_BTN} disabled={!sentence.trim()}
                      aria-expanded={showDictionary} onClick={() => setDictionaryFor(showDictionary ? '' : sentence)}>
                      <BookOpen size={15} aria-hidden="true" /> {showDictionary ? 'Hide dictionary' : 'Offline dictionary'}
                    </button>
                  ) : lang === languageCodes.japanese && <EnglishDictionary text={sentence} onLookup={props.onLookup} />}
                </div>
                {showDictionary && <div className="max-h-[32vh] overflow-y-auto rounded-lg border border-blue-200 px-2">
                  <PracticeDictionary lang={lang} text={sentence} onLookup={props.onLookup} />
                </div>}
              </div>
              <div className="space-y-2 p-3 @min-[540px]:p-5">
                <label className="block text-sm font-extrabold text-blue-900" htmlFor="practice-attempt">Your {languages.target} translation</label>
                <textarea id="practice-attempt" ref={attemptRef} lang={targetLang} className={field} rows={3}
                  placeholder={`Try it in ${languages.target}…`} value={attempt} spellCheck={false}
                  readOnly={locked} onChange={e => { setPendingLine(''); practice.setAttempt(e.target.value); }}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && hasCtrlModifier(e) && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229 && canCheck) {
                      e.preventDefault();
                      if (!e.repeat) void submit('check');
                    }
                  }} />
                <p className={`${UI_HINT_TEXT} leading-relaxed`}>
                  Missing a word? Leave it in {languages.source}. Mixed languages and rough drafts are welcome.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-blue-200 bg-blue-50 px-3 py-3 @min-[540px]:px-5">
                {(sentence || attempt) && <Button type="secondary" size="small" disabled={locked} className="mr-auto"
                  onPress={() => { setPendingLine(''); practice.reset(); sourceRef.current?.focus(); }}>Clear</Button>}
                <kbd className={`${MEANING_KBD} hidden @min-[400px]:inline`}>{formatKeys(['Ctrl', 'Enter'])}</kbd>
                <Button disabled={!canCheck} onPress={() => void submit('check')}>
                  {viaInbox ? 'Send to inbox' : 'Check translation'} <ArrowRight size={16} aria-hidden="true" />
                </Button>
              </div>
            </div>
          )}
          {languages && !feedback && <p className={`${UI_HINT_TEXT} px-1 leading-relaxed`}>
            {viaInbox ? 'Ask your connected assistant to check the inbox after you send a request.' : 'Requests use your saved OpenRouter model.'}
          </p>}
        </>}
      </div>
    </div>
  );
}
