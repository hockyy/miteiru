import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, ArrowRightLeft, BookOpen, Inbox, Languages, LoaderCircle, PencilLine, Plus, Sparkles, WholeWord,
} from 'lucide-react';
import { useTranslationPractice } from '../../hooks/useTranslationPractice';
import { languageCodes } from '../../languages/manifest';
import { formatKeys, hasCtrlModifier } from '../../utils/platform';
import type { PracticeLevel } from '../../utils/translationPractice';
import { UI_ACTION_BTN, UI_SECTION, UI_SELECT } from '../UI';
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
  onClose: () => void;
  onOpenSettings: () => void;
  onMoveToAnalyzer: (text: string) => void;
}

const primary = 'inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-bold text-white hover:bg-blue-800 disabled:opacity-50';
const field = 'block w-full resize-y rounded-lg border border-blue-200 bg-blue-50/40 px-3 py-2 text-lg leading-relaxed placeholder:text-base placeholder:text-slate-500 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-100';

export function TranslationPractice(props: Props) {
  const { open, lang, selectedLine, onClose, onOpenSettings, onMoveToAnalyzer, inbox, view, onView } = props;
  const [provider, setProvider] = useState<'assistant' | 'openrouter' | null>(null);
  const [dictionaryFor, setDictionaryFor] = useState('');
  const viaInbox = provider ? provider === 'assistant' : !props.openRouterApiKey.trim();
  const inInbox = view === 'inbox';
  const practice = useTranslationPractice(props);
  const { languages, toEnglish, level, sentence, attempt, feedback, busy, error, setupMessage } = practice;
  const sourceRef = useRef<HTMLTextAreaElement>(null);
  const attemptRef = useRef<HTMLTextAreaElement>(null);
  const reviewRef = useRef<HTMLDivElement>(null);
  const previousBusy = useRef(busy);
  const sourceLang = toEnglish ? lang : languageCodes.english;
  const targetLang = toEnglish ? languageCodes.english : lang;

  useEffect(() => {
    if (open && !inInbox && !busy && !error) {
      if (feedback) reviewRef.current?.focus();
      else if (previousBusy.current === 'generating' || sourceRef.current?.value) attemptRef.current?.focus();
      else sourceRef.current?.focus();
    }
    previousBusy.current = busy;
  }, [open, inInbox, busy, error, feedback, toEnglish]);

  if (!open) return null;
  const ready = !!languages && !busy && !inbox.saving && (viaInbox || !setupMessage);
  const canCheck = ready && !!sentence.trim() && !!attempt.trim();
  const showDictionary = toEnglish && !!dictionaryFor && dictionaryFor === sentence;
  async function submit(type: 'generate' | 'check' | 'map') {
    if (!viaInbox) return type === 'check' ? practice.check() : type === 'map' ? practice.mapWords() : practice.generate();
    if (await inbox.enqueue({ lang, toEnglish, type, level, sentence, attempt })) onView('inbox');
  }
  const generate = (
    <button type="button" className={feedback ? primary : UI_ACTION_BTN} disabled={!ready} onClick={() => submit('generate')}>
      <Sparkles size={15} aria-hidden="true" />
      {viaInbox ? 'Request a sentence' : feedback ? 'Next sentence' : 'Give me a sentence'}
    </button>
  );
  return (
    <main className="h-screen w-full overflow-y-auto bg-blue-50 text-blue-950 [&_button:enabled]:cursor-pointer [&_button:focus-visible]:ring-2 [&_button:focus-visible]:ring-blue-600 [&_button:focus-visible]:ring-offset-2">
      <header className="border-b border-blue-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-3">
          <Button size="small" type="secondary" onPress={onClose} disabled={inbox.saving}>
            <ArrowLeft size={15} aria-hidden="true" /> Study a text
          </Button>
          <h1 className="flex items-center gap-2 text-lg font-black">
            <Languages size={21} className="text-blue-700" aria-hidden="true" /> Translation practice
          </h1>
          {!inInbox && languages && (
            <button type="button" onClick={practice.swapDirection} disabled={!!busy}
              title="Switch direction. Each direction keeps its own draft."
              aria-label={`Switch to ${languages.target} → ${languages.source}`}
              className="flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-sm font-bold text-blue-900 hover:bg-blue-100">
              {languages.source} <ArrowRightLeft size={16} aria-hidden="true" /> {languages.target}
            </button>
          )}
          <Button type="secondary" size="small" disabled={!!busy || inbox.saving}
            onPress={() => onView(inInbox ? 'practice' : 'inbox')}>
            {inInbox ? <><PencilLine size={15} /> Practice</> : <><Inbox size={15} /> Inbox ({inbox.items.length})</>}
          </Button>
        </div>
      </header>
      <div className={`mx-auto space-y-4 px-5 py-5 ${!inInbox && feedback ? 'max-w-6xl' : 'max-w-3xl'}`}>
        {(inInbox || viaInbox) && inbox.error &&
          <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">{inbox.error}</p>}
        {inInbox ? <PracticeInbox inbox={inbox} onOpenSettings={onOpenSettings} onOpen={item => {
          practice.openItem(item);
          setProvider('assistant');
          onView('practice');
        }} /> : <>
        {!feedback && languages && <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="practice-provider" className="text-sm font-bold">Review with</label>
          <select id="practice-provider" className={`${UI_SELECT} max-w-44`} disabled={!!busy || inbox.saving}
            value={viaInbox ? 'assistant' : 'openrouter'}
            onChange={e => { practice.cancel(); setProvider(e.target.value === 'assistant' ? 'assistant' : 'openrouter'); }}>
            <option value="assistant">Assistant inbox</option><option value="openrouter">OpenRouter</option>
          </select>
          <p className="text-xs font-semibold text-slate-600">{viaInbox
            ? 'Ask your connected assistant to pick up queued requests.'
            : 'Uses your saved OpenRouter model.'}</p>
        </div>}
        {setupMessage && (!viaInbox || !languages) && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
            <span className="min-w-0 flex-1">{setupMessage}</span>
            {languages && <Button type="secondary" size="small" onPress={onOpenSettings}>Open settings</Button>}
          </div>
        )}
        {busy && (
          <div role="status" className="flex items-center justify-center gap-2 rounded-xl bg-white p-3 text-sm font-bold text-blue-900">
            <LoaderCircle size={17} className="motion-safe:animate-spin" aria-hidden="true" />
            {busy === 'checking' ? 'Checking your translation…' : busy === 'mapping' ? 'Matching words…' : 'Writing a sentence…'}
            <Button type="secondary" size="small" onPress={practice.cancel}>Cancel</Button>
          </div>
        )}
        {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">{error}</p>}
        {feedback ? (
          <div ref={reviewRef} tabIndex={-1} className="space-y-4 outline-none">
            <div className="flex flex-wrap items-center gap-2">
              <Button type="secondary" disabled={!!busy} onPress={practice.revise}>
                <PencilLine size={16} aria-hidden="true" /> {feedback.attempt ? 'Edit & retry' : 'Try translating'}
              </Button>
              <Button type="secondary" disabled={!!busy} onPress={practice.reset}>
                <Plus size={16} aria-hidden="true" /> My own sentence
              </Button>
              <div className="ml-auto">{generate}</div>
            </div>
            <PracticeReview key={targetLang} feedback={feedback} sourceLang={sourceLang} targetLang={targetLang}
              onLookup={props.onLookup}
              onMoveToAnalyzer={() => onMoveToAnalyzer(toEnglish ? feedback.sentence : feedback.translation)} />
          </div>
        ) : languages && (
          <div className={UI_SECTION}>
            <div className="space-y-2 border-b border-blue-100 p-5">
              <div className="flex flex-wrap items-center gap-2">
                <label className="mr-auto font-extrabold" htmlFor="practice-source">{languages.source} sentence</label>
                {toEnglish && !!selectedLine.trim() && (
                  <button type="button" className={UI_ACTION_BTN} disabled={!!busy}
                    onClick={() => { practice.setSentence(selectedLine); practice.setAttempt(''); attemptRef.current?.focus(); }}>
                    Use selected line
                  </button>
                )}
                <select className={`${UI_SELECT} max-w-32`} value={level} aria-label="Generated sentence level"
                  disabled={!!busy} onChange={e => practice.setLevel(e.target.value as PracticeLevel)}>
                  <option>Beginner</option><option>Intermediate</option><option>Advanced</option>
                </select>
                {generate}
              </div>
              <textarea id="practice-source" ref={sourceRef} lang={sourceLang} className={field} rows={3}
                placeholder="Type or paste your own sentence, or get one above." value={sentence}
                readOnly={!!busy} onChange={e => practice.setSentence(e.target.value)} />
              <div className="flex flex-wrap gap-2">
                <button type="button" className={UI_ACTION_BTN} disabled={!ready || !sentence.trim()}
                  title="Show the translation and match each English word. Your attempt stays private."
                  onClick={() => submit('map')}>
                  <WholeWord size={15} aria-hidden="true" /> {viaInbox ? 'Request word map' : 'Word by word'}
                </button>
                {toEnglish && <button type="button" className={UI_ACTION_BTN} disabled={!sentence.trim()}
                  aria-expanded={showDictionary} onClick={() => setDictionaryFor(showDictionary ? '' : sentence)}>
                  <BookOpen size={15} aria-hidden="true" /> {showDictionary ? 'Hide dictionary' : 'Offline dictionary'}
                </button>}
              </div>
              {!toEnglish && lang === languageCodes.japanese && <EnglishDictionary text={sentence} onLookup={props.onLookup} />}
              {showDictionary && <div className="max-h-[32vh] overflow-y-auto rounded-lg border border-blue-100 px-2">
                <PracticeDictionary lang={lang} text={sentence} onLookup={props.onLookup} />
              </div>}
            </div>
            <div className="space-y-2 p-5">
              <label className="block font-extrabold" htmlFor="practice-attempt">Your {languages.target} translation</label>
              <textarea id="practice-attempt" ref={attemptRef} lang={targetLang} className={field} rows={3}
                placeholder={`Try it in ${languages.target}…`} value={attempt} spellCheck={false}
                readOnly={!!busy} onChange={e => practice.setAttempt(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && hasCtrlModifier(e) && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229 && canCheck) {
                    e.preventDefault();
                    if (!e.repeat) void submit('check');
                  }
                }} />
              <p className="text-sm text-slate-600">
                Missing a word? Leave it in {languages.source}. Mixed languages and rough drafts are welcome.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-blue-100 bg-blue-50/60 px-5 py-3">
              {(sentence || attempt) && <Button type="secondary" size="small" disabled={!!busy} className="mr-auto"
                onPress={() => { practice.reset(); sourceRef.current?.focus(); }}>Clear</Button>}
              <kbd className="text-xs font-semibold text-slate-600">{formatKeys(['Ctrl', 'Enter'])}</kbd>
              <button type="button" disabled={!canCheck} className={primary} onClick={() => submit('check')}>
                {viaInbox ? 'Send to inbox' : 'Check translation'} <ArrowRight size={16} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
        </>}
      </div>
    </main>
  );
}
