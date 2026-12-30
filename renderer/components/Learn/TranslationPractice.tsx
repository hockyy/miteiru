import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, ArrowRightLeft, BookOpen, BookOpenText, Clock, EyeOff, History, ImagePlus, LoaderCircle, Lock, PencilLine, Plus, Repeat2, Sparkles, WholeWord,
} from 'lucide-react';
import type { PracticeItem } from '../../../main/mcp/practiceInbox';
import type { PrivatePracticeRecord } from '../../../main/practice/history';
import { MAX_TRIES } from '../../hooks/usePracticeHistory';
import { useTranslationPractice } from '../../hooks/useTranslationPractice';
import { useAppControls } from '../../hooks/useAppControls';
import { languageCodes } from '../../languages/manifest';
import { formatKeys, hasCtrlModifier } from '../../utils/platform';
import { practiceSheetText } from '../../utils/infographicReview';
import { practiceWorkPending } from '../../utils/privatePractice';
import type { PracticeFeedback, PracticeLevel } from '../../utils/translationPractice';
import { MEANING_KBD, UI_ACTION_BTN, UI_COLUMN_BG, UI_FIELD_INPUT, UI_HINT_TEXT, UI_SECTION, UI_SELECT } from '../UI';
import { Button } from '../Utils/Button';
import { PracticeDictionary } from './PracticeDictionary';
import { EnglishDictionary } from './EnglishDictionary';
import { fitsSheet, MAX_SHEET_SOURCE } from './InfographicSheets';
import { placeHistory, PracticeHistory } from './PracticeHistory';
import { PracticeInbox, type InboxState } from './PracticeInbox';
import { PracticeNotices } from './PracticeNotices';
import { PracticeReview } from './PracticeReview';
import { CoveredTry, FixedSentence, MapPicker, ReplacedAnswers, TryPicker, WaitingTry } from './PracticeTryCard';

export type PracticeView = 'closed' | 'practice' | 'inbox' | 'history';

interface Props {
  open: boolean;
  visible?: boolean;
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
  /** Study sheets shared with assistants, listed below the exercises in Inbox. */
  sheets?: React.ReactNode;
  /** Open a private study sheet made from the review or word map on screen. Absent where sheets aren't available. */
  onInfographic?: (feedback: PracticeFeedback, toEnglish: boolean) => Promise<boolean>;
  /** A word popup or another window lies over Practice. */
  covered?: boolean;
  /** Live captions are listening, or about to. */
  captioning?: boolean;
  /** Saved word levels, and the write that never lowers one. */
  getSavedLevel?: (word: string) => number | undefined;
  onSaveWord?: (word: string) => Promise<'saved' | 'unchanged'>;
}

const field = `${UI_FIELD_INPUT} block resize-y text-base leading-relaxed placeholder:text-sm @min-[540px]:text-lg`;

export function TranslationPractice(props: Props) {
  const { open, lang, onOpenSettings, onMoveToAnalyzer, inbox, view, onView } = props;
  const selectedLine = props.selectedLine.trim();
  const [pendingLine, setPendingLine] = useState('');
  const [provider, setProvider] = useState<'assistant' | 'openrouter' | null>(null);
  const [historyFrom, setHistoryFrom] = useState<PracticeView>('practice');
  const [retryOf, setRetryOf] = useState<{ sentence: string; toEnglish: boolean } | null>(null);
  const [dictionaryFor, setDictionaryFor] = useState('');
  const inInbox = view === 'inbox';
  const inHistory = view === 'history';
  const onCardView = !inInbox && !inHistory;
  const practice = useTranslationPractice(props);
  const {
    languages, toEnglish, level, sentence, attempt, feedback, busy, error, setupMessage, phase, card, tries, peeking,
    waiting, editingWaiting, shownTry, shownReview, reviewReady, historyId, inboxId, maps, shownMap,
  } = practice;
  const row = inbox.items.find(item => item.id === inboxId);
  // A saved card stays with its own store. Only an unsaved one follows the learner's choice of provider.
  const savedId = historyId || row?.id;
  const viaInbox = savedId ? !historyId : provider ? provider === 'assistant' : !props.openRouterApiKey.trim();
  // A sentence opened from To retry leads back to that list, whichever provider reviews it next.
  const fromRetry = !!retryOf && retryOf.toEnglish === toEnglish && retryOf.sentence.trim() === sentence.trim();
  // Peek and the picker bring back a whole review. The answer in progress stays in the hook meanwhile.
  const editing = phase === 'edit' && !shownReview;
  const covered = phase === 'again' && !shownReview;
  const awaiting = phase === 'waiting' && !shownReview;
  const newExercise = editing && !editingWaiting;
  // Focus follows what is on screen. A reply that lands behind it changes the phase but moves nothing.
  const screen = shownMap ? 'map' : shownReview ? 'review' : phase;
  const [reviewTab, setReviewTab] = useState({ row: '', tab: 'Notes' });
  const paneRef = useRef<HTMLDivElement>(null);
  const sourceRef = useRef<HTMLTextAreaElement>(null);
  const attemptRef = useRef<HTMLTextAreaElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const editSource = useRef(false);
  // A line from Read could be the covered translation itself. Offer it only beside an editor or a review.
  const readLine = newExercise || (shownReview && !waiting && !editingWaiting) ? selectedLine : '';
  const confirmReplace = toEnglish && !!pendingLine && pendingLine === readLine;
  const before = useRef({ open: false, busy });
  const sourceLang = toEnglish ? lang : languageCodes.english;
  const targetLang = toEnglish ? languageCodes.english : lang;

  useEffect(() => {
    const { open: wasOpen, busy: wasBusy } = before.current;
    before.current = { open: open && onCardView, busy };
    if (!open || !onCardView || busy || error) return;
    // A review can land while the learner types in another panel. Only opening Practice takes focus from there.
    const pane = paneRef.current;
    const focused = pane?.ownerDocument.activeElement;
    if (wasOpen && focused && focused !== pane.ownerDocument.body && !pane.contains(focused)) return;
    if (keepRef.current) keepRef.current.focus();
    else if (screen === 'review' || screen === 'map' || screen === 'waiting') cardRef.current?.focus();
    else if (!editSource.current && (!newExercise || wasBusy === 'generating' || sourceRef.current?.value)) attemptRef.current?.focus();
    else sourceRef.current?.focus();
    editSource.current = false;
  }, [open, onCardView, busy, error, screen, newExercise, toEnglish]);

  useEffect(() => {
    if (confirmReplace) keepRef.current?.focus();
  }, [confirmReplace]);

  const locked = !!busy || inbox.saving;
  const ready = !!languages && !locked && (viaInbox || !setupMessage);
  // A sentence keeps at most this many reviewed tries, and an Inbox row as many answers replaced before a review.
  const full = tries.length >= MAX_TRIES;
  const canReplace = !waiting || practice.superseded.length < MAX_TRIES;
  // The next answer belongs to this record: a retry, or a new version of the one still waiting.
  const onCard = covered || editingWaiting;
  const canCheck = ready && (editing || covered) && !!sentence.trim() && !!attempt.trim();
  const canSend = canCheck && !(onCard && (full || !canReplace));
  const overReview = shownMap > 0 && phase === 'review' && tries.length > 0;
  const canRetry = phase === 'review' && !shownMap && tries.length > 0 && !full;
  // Lead with another try until an answer works, then with the next sentence. The learner decides either way.
  // A review that arrived behind an older one comes before both.
  const retryFirst = phase === 'again' || (canRetry && !reviewReady && !feedback?.correct);
  const nextFirst = !!shownReview && !retryFirst && !reviewReady && !overReview;
  const showDictionary = toEnglish && !!dictionaryFor && dictionaryFor === sentence;
  async function submit(type: 'generate' | 'check' | 'map') {
    setPendingLine('');
    if (!viaInbox) return type === 'check' ? practice.check() : type === 'map' ? practice.mapWords() : practice.generate();
    // A new version of a waiting answer replaces it in the same row, whoever sends it.
    if (type === 'check' && editingWaiting) return practice.sendTry(attempt, false);
    const saved = await inbox.enqueue({ lang, toEnglish, type, level, sentence, attempt });
    if (saved) onView('inbox');
    return saved;
  }
  // On screen, a retry joins its Inbox row and waits on this card. The practice.submit action opens Inbox for it instead.
  const sendAnswer = () => {
    if (!viaInbox || !covered) return submit('check');
    setPendingLine('');
    return practice.sendTry(attempt, false);
  };
  // A sheet uses exactly the review or word map on screen, never a review looked at behind a new try. What the learner
  // is typing, and which store the card belongs to, stay as they are.
  const sheetResult = props.onInfographic && (shownMap > 0 || phase === 'review' || phase === 'waiting') ? shownReview : null;
  const sheetText = sheetResult ? practiceSheetText(sheetResult, toEnglish) : '';
  const makeSheet = () => props.onInfographic(sheetResult, toEnglish);
  // The number on the picker. A result with nothing to pick from counts as 1.
  const sheetNumber = shownMap || Math.max(shownTry, 0) + 1;
  const swap = () => { setPendingLine(''); practice.swapDirection(); };
  const reset = () => { setPendingLine(''); practice.reset(); };
  const sayAgain = () => { setPendingLine(''); practice.again(); };
  // Going back to the sent answer, or to its review if that arrived meanwhile, drops only the unsent edit.
  const cancelEdit = () => { if (row) practice.openItem(row); };
  // An edited sentence leaves its record. It stays with the reviewer on screen, so a private one never moves to Inbox unasked.
  const keepReviewer = () => setProvider(viaInbox ? 'assistant' : 'openrouter');
  const editSentence = () => { editSource.current = true; keepReviewer(); practice.setSentence(sentence); };
  const count = tries.length + (waiting ? 1 : 0);
  const canPick = !covered && !shownMap && (count > 1 || reviewReady);
  const canPickMap = shownMap > 0 && maps.length > 1;
  // A map saved with this sentence is already paid for, so it opens without a key, a model or a request. It lies over
  // the editor, the covered retry or the review, and closing it brings that back unchanged.
  const canOpenMap = practice.hasSavedMap && !shownMap;
  const openMap = () => { setPendingLine(''); practice.openSavedMap(); };
  // An answer behind the map is out of sight, so nothing beside the map may drop it.
  const answerBehind = shownMap > 0 && practice.typedAnswer && !!attempt.trim();
  // Nothing moves between the stores, so a saved card goes on as a new record with the other provider.
  function switchDecision(next: string) {
    if (!savedId || (next === 'assistant') === viaInbox) return;
    return viaInbox
      ? `Continue with OpenRouter? This starts a separate private record. What’s saved so far stays in History.${waiting ? ' The answer you sent stays in Inbox for its review.' : ''}`
      : 'Continue with the assistant inbox? This starts a separate record. What’s saved so far stays private in History, and nothing is shared until you send it.';
  }
  function changeProvider(next: 'assistant' | 'openrouter') {
    if ((next === 'assistant') !== viaInbox) practice.switchProvider();
    setProvider(next);
  }
  const useReadLine = () => {
    if (practice.loadSelectedLine(selectedLine)) attemptRef.current?.focus();
    else setPendingLine(selectedLine);
  };

  const visible = open && onCardView && props.visible !== false;
  const hasDraft = (direction: boolean) => practice.hasUnsavedDraft(inbox.items, direction);
  const unsaved = hasDraft(false) || hasDraft(true);
  /** Open a card from Inbox or History. An assistant's request has already asked about an unsaved draft. The learner's own
   * click keeps the answer they are writing if this is its card, and asks before any other card replaces it. A retry keeps
   * that answer whoever opens it, and never shows the suggestion. */
  function openSaved({item, record}: { item?: PracticeItem; record?: PrivatePracticeRecord }, mapOnly = false, approved = false, retry = false) {
    const direction = (item ?? record).toEnglish;
    const same = direction === toEnglish && sentence.trim() === (item ? item.generated || item.sentence : record.sentence);
    const here = item ? item.id === inboxId || (same && !savedId && !!item.generated) : record.id === historyId;
    const draft = (!approved || (retry && here)) && hasDraft(direction);
    // The word map of the sentence being written always opens, with the unsent answer kept behind it.
    const keeps = same && (item ? item.type === 'map' : !inboxId && !!record.map && (mapOnly || !record.tries.length));
    if (draft && !here && !keeps && !window.confirm('Open this card? It replaces the unsaved draft in Practice.')) return;
    setPendingLine('');
    if (!draft || keeps || !here) {
      if (item) practice.openItem(item, retry);
      else practice.openPrivate(record, mapOnly, retry);
    } else if (retry && (peeking || answerBehind)) practice.peek();
    setRetryOf(retry ? { sentence: (item ?? record).sentence, toEnglish: direction } : null);
    // To retry mixes both stores, so its cards leave alone the provider chosen for new sentences.
    if (!retry) setProvider(item ? 'assistant' : 'openrouter');
    onView('practice');
  }
  /** What the learner removes leaves its card too. An answer they haven't sent stays. Ids are unique across both stores. */
  function forget(id: string, record?: PrivatePracticeRecord) {
    if (id === savedId && practice.typedAnswer) keepReviewer();
    practice.detachInbox(id);
    practice.detachPrivate(id, record);
  }
  function openHistory() {
    setHistoryFrom(view);
    practice.dismissNotice();
    onView('history');
  }
  const openNewest = () => { placeHistory(lang, 'practiced'); openHistory(); };
  const backToRetry = () => { placeHistory(lang, 'retry'); openHistory(); };
  const editable = visible && !locked && !!languages && !confirmReplace;
  const requestTypes = ['generate'];
  if ((editing || covered || shownMap > 0) && sentence.trim()) requestTypes.push('map');
  if (canCheck) requestTypes.push('check');
  function submitDecision({type}: Record<string, string>) {
    if (!viaInbox) {
      if (type === 'generate') return 'Request a paid sentence from OpenRouter and replace the current exercise?';
      if (type === 'map') return practice.hasSavedMap
        ? 'This sentence already has a saved word map, which is free to open. Send it to OpenRouter for another paid one?'
        : 'Send this sentence to OpenRouter for a paid word map?';
      return 'Send this sentence and attempt to OpenRouter for a paid review?';
    }
    if (type === 'check') return 'Share this sentence and attempt with connected assistants for review?'
      + (editingWaiting && waiting ? '\nThis replaces the answer that is waiting for review.' : '');
    if (type === 'map') return 'Share this sentence with connected assistants for a word map?';
  }
  // Sharing a learner's sentence and giving up an answer they typed or already queued stay their decisions.
  const tryDecision = [
    !practice.sentenceCleared && 'Share this sentence and your answer with connected assistants for review? '
      + 'This also covers later tries on this card, until you edit the sentence or leave the card.',
    historyId && 'This starts a separate record. Your private tries stay in History and aren’t shared.',
    practice.typedAnswer && 'Replace the answer you typed?',
    waiting && 'Replace the answer that is waiting for review?',
  ].filter(Boolean).join('\n');
  const closeMap = 'Close the word map and return to the answer or review behind it, unchanged.';
  // Keep the navigation guard mounted for drafts behind Read, Inbox, History or the opposite direction.
  // Leaving is safe during a paid request, because its result is saved to History. Only closing Miteiru loses it.
  // Never put the attempt, the sentence, a provider error or a completed answer in a snapshot.
  useAppControls(!visible && !unsaved && !locked && !practice.saveFailed ? null : {
    scope: 'practice',
    dirty: inbox.saving ? 'a practice request being saved' : unsaved ? 'an unsaved practice draft' : undefined,
    state: visible ? {
      visible, toEnglish, level, languages, provider: viaInbox ? 'assistant' : 'openrouter',
      hasSentence: !!sentence, hasAttempt: !!attempt, busy, saving: inbox.saving, ready,
      failed: !!error || practice.saveFailed || (viaInbox && !!inbox.error), replaceDecision: confirmReplace,
      // Which store has this card. A private record's id appears only in History, where the learner sees its number.
      dictionary: newExercise && showDictionary, inboxId: inboxId || null, saved: practice.saved,
      phase, card, requestId: practice.requestId || null, spoken: practice.spoken, peeking,
      // A reply can land behind an edit or an older review. These say so without its content.
      waiting, reviewReady, tries: count, shownTry: (shownReview || awaiting) && !shownMap && count ? shownTry + 1 : null,
      maps: maps.length, shownMap: shownMap || null,
      feedback: shownReview && {
        correct: shownReview.correct, changes: shownReview.changes.length, words: shownReview.words.length,
        hasExplanation: !!shownReview.explanation,
      },
    } : { visible },
    actions: {
      draft: editable && !feedback && {
        label: 'Fill Practice for the assistant inbox (English source by default). Submit separately.',
        args: {
          sentence: { type: 'string', maxLength: 5000 },
          attempt: { type: 'string', maxLength: 5000, optional: true },
          toEnglish: { type: 'boolean', optional: true },
        },
        confirm: unsaved ? args => {
          if (hasDraft(args.toEnglish ?? false)) return 'Replace the unsaved practice draft?';
        } : undefined,
        run: args => {
          if (!args.sentence.trim()) throw new Error('Enter a sentence to practice.');
          setPendingLine('');
          setProvider('assistant');
          practice.setAssistantDraft(args.sentence, args.attempt, args.toEnglish);
        },
      },
      submit: editable && ready && {
        label: viaInbox ? 'Queue a practice request in Inbox.' : 'Send a practice request to OpenRouter.',
        args: { type: { type: 'string', enum: requestTypes } },
        confirm: !viaInbox || (!practice.assistantDraft && requestTypes.length > 1) ? submitDecision : undefined,
        run: async ({type}) => {
          // OpenRouter may stream for a while. Keep the cancel control usable during the request.
          if (!viaInbox) { void submit(type); return; }
          if (type === 'check' && editingWaiting && !canSend) throw new Error('This sentence has no room for another answer. Wait for the review or start a new sentence.');
          if (await submit(type) === false) throw new Error('The practice request could not be saved. Check Inbox.');
        },
      },
      try: editable && !!sentence.trim() && !full && canReplace && {
        label: 'Send the learner’s answer to the sentence on this card and wait here for its review. Pass their exact words, '
          + 'mistakes included, with spoken true for speech. If card is rejected, inspect and check they answered the sentence now shown.',
        args: {
          card: { type: 'string', enum: [card] },
          attempt: { type: 'string', minLength: 1, maxLength: 5000 },
          spoken: { type: 'boolean', optional: true },
        },
        confirm: tryDecision || undefined,
        run: async args => {
          if (!args.attempt.trim()) throw new Error('Enter the learner’s answer.');
          setPendingLine('');
          setProvider('assistant');
          if (!await practice.sendTry(args.attempt, !!args.spoken)) throw new Error('The answer could not be saved. Inspect the app.');
        },
      },
      again: editable && canRetry && {
        label: 'Say it again. Covers the suggested translation and starts an empty answer.', run: sayAgain,
      },
      peek: editable && (phase === 'again' || (editingWaiting && tries.length > 0)) && {
        label: shownMap ? closeMap : phase !== 'again' ? peeking ? 'Return to the answer being edited.' : 'Show the last review, keeping the answer being edited.'
          : peeking ? 'Cover the review again, keeping the answer in progress.' : 'Peek at the covered review, keeping the answer in progress.',
        run: practice.peek,
      },
      showTry: editable && canPick && {
        label: `Show one try at this sentence, counting from 1.${waiting ? ` Try ${count} is still waiting for its review.` : ''}`,
        args: { number: { type: 'integer', minimum: 1, maximum: count } },
        run: ({number}) => practice.showTry(number - 1),
      },
      openMap: editable && canOpenMap && {
        label: 'Open the word map saved with this sentence. Free, and nothing is sent. The answer or review behind it is kept.', run: openMap,
      },
      showMap: editable && canPickMap && {
        label: 'Show one saved word map of this sentence, counting from 1, oldest first.',
        args: { number: { type: 'integer', minimum: 1, maximum: maps.length } }, run: ({number}) => practice.showMap(number),
      },
      // The notice for this follows the learner through Practice, Inbox and History, so its action does too.
      saveAgain: open && props.visible !== false && practice.saveFailed && {
        label: 'Try again to save a finished OpenRouter result on this PC. Free, and nothing is sent.',
        run: async () => { if (!await practice.saveAgain()) throw new Error('The result is still not saved. Miteiru keeps it while it stays open.'); },
      },
      infographic: editable && !props.covered && fitsSheet(sheetText) && {
        label: 'Make a new private study sheet from the review or word map on screen and open its editor. Nothing is shared or requested, '
          + 'and an English answer stays out of it. Give number as shownTry, as shownMap for a word map, or as 1 when both are null.',
        args: { card: { type: 'string', enum: [card] }, number: { type: 'integer', minimum: sheetNumber, maximum: sheetNumber } },
        run: async () => { if (!await makeSheet()) throw new Error('The study sheet was not created. Check Miteiru.'); },
      },
      swap: editable && { label: 'Switch translation direction, keeping both drafts.', run: swap },
      provider: editable && {
        label: 'Select a review provider. A saved card goes on as a separate record.',
        args: { provider: { type: 'string', enum: ['assistant', 'openrouter'] } },
        confirm: savedId ? args => switchDecision(args.provider) : undefined,
        run: args => changeProvider(args.provider),
      },
      history: visible && !!languages && !inbox.saving && {
        label: 'Show practice history: every saved sentence and review, by number. It reopens on the list it was left on, such as To retry. '
          + 'Their text stays in the window.', run: openHistory,
      },
      level: editable && newExercise && {
        label: 'Select the generated sentence level.',
        args: { level: { type: 'string', enum: ['Beginner', 'Intermediate', 'Advanced'] } },
        run: args => practice.setLevel(args.level),
      },
      useRead: editable && !!readLine && {
        label: 'Use the selected Read line in Practice.', run: useReadLine,
        confirm: hasDraft(true) ? 'Load the selected line into Practice? This may clear unsaved feedback.' : undefined,
      },
      dictionary: editable && newExercise && toEnglish && !!sentence.trim() && {
        label: 'Toggle the offline dictionary.', run: () => setDictionaryFor(showDictionary ? '' : sentence),
      },
      revise: editable && (!!feedback || (phase === 'waiting' && canReplace)) && {
        label: shownMap ? closeMap : waiting ? 'Edit the answer that is waiting for review. It stays queued until another is sent.' : 'Return to the translation editor.',
        run: practice.revise,
        confirm: !shownMap && hasDraft(toEnglish) ? 'Clear the current review and edit the translation?' : undefined,
      },
      clear: editable && !!(sentence || attempt) && {
        label: 'Clear the current exercise.', confirm: 'Clear the current practice draft?', run: reset,
      },
      cancel: visible && !!busy && {
        label: 'Cancel the current OpenRouter request.', confirm: 'Cancel this OpenRouter request?', run: practice.cancel,
      },
    },
  });
  if (!open) return null;
  // On a card from To retry, going back is free and leads. A new sentence can cost money.
  const newLeads = nextFirst && !fromRetry;
  const generate = (
    <Button type={newLeads ? 'primary' : 'secondary'} size={newLeads ? 'medium' : 'small'}
      disabled={!ready} onPress={() => void submit('generate')}>
      <Sparkles size={15} aria-hidden="true" />
      {viaInbox ? 'Request a sentence' : !shownReview ? 'Give me a sentence' : fromRetry ? 'New sentence · paid' : 'Next sentence'}
    </Button>
  );
  const picker = canPick ? <TryPicker tries={tries} waiting={waiting} ready={reviewReady} onShow={practice.showTry}
    shown={shownReview || awaiting ? shownTry : -1} /> : canPickMap && <MapPicker count={maps.length} shown={shownMap} onShow={practice.showMap} />;
  const cardProps = { languages, sourceLang, targetLang, number: tries.length + 1, disabled: locked };
  return (
    <div ref={paneRef} className={`${UI_COLUMN_BG} @container h-full min-h-0 overflow-y-auto text-blue-950 [overflow-wrap:anywhere] [&_button:enabled]:cursor-pointer [&_button:focus-visible]:ring-2 [&_button:focus-visible]:ring-blue-500 [&_button:focus-visible]:ring-offset-2`}>
      <div className={`mx-auto space-y-3 p-3 @min-[540px]:p-5 ${onCardView && shownReview ? 'max-w-6xl' : 'max-w-3xl'}`}>
        <p role="status" className="sr-only">
          {onCardView && (reviewReady ? `Try ${tries.length} ready.` : awaiting ? 'Waiting for review.' : phase === 'review' && !shownMap && tries.length > 0 && 'Review ready.')}
        </p>
        {/* The hook renders this again whenever a paid request starts, ends or fails to save. */}
        <PracticeNotices running={practiceWorkPending() && !busy && !practice.saveFailed} saveFailed={practice.saveFailed}
          notice={practice.historyNotice} noticeFailed={practice.noticeFailed} onSave={practice.saveAgain}
          onHistory={inHistory ? undefined : openNewest} onDismiss={practice.dismissNotice} />
        {(inInbox || (onCardView && viaInbox)) && inbox.error &&
          <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">{inbox.error}</p>}
        {(busy || (inbox.saving && !inHistory && !practice.requestId)) && (
          <div role="status" className={`${UI_SECTION} sticky top-2 z-10 flex flex-wrap items-center gap-2 px-3 py-2 text-sm font-bold text-blue-900`}>
            <LoaderCircle size={16} className="motion-safe:animate-spin" aria-hidden="true" />
            <span className="min-w-0 flex-1">{busy === 'checking' ? 'Checking your translation…' : busy === 'mapping'
              ? 'Matching words…' : busy === 'generating' ? 'Writing a sentence…' : 'Saving request…'}
              {busy && <span className={`${UI_HINT_TEXT} block`}>You can leave this card. The result is saved to History.</span>}</span>
            {busy && <Button type="secondary" size="small" onPress={practice.cancel}>Cancel</Button>}
          </div>
        )}
        {inHistory ? <PracticeHistory visible={props.visible} lang={lang} inbox={inbox} hasDraft={unsaved ? hasDraft : undefined}
          back={historyFrom === 'inbox' ? 'Inbox' : 'Practice'} onClose={() => onView(historyFrom)}
          onOpen={openSaved} onRemoved={forget} />
        : inInbox ? <><PracticeInbox visible={props.visible} hasDraft={unsaved ? hasDraft : undefined} inbox={inbox} onOpenSettings={onOpenSettings}
          onHistory={openHistory} onOpen={(item, approved) => openSaved({item}, false, approved)} onRemoved={forget} />{props.sheets}</> : <>
          {languages && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" onClick={swap} disabled={locked}
                title="Switch direction. Each direction keeps its own draft."
                aria-label={`Switch to ${languages.target} → ${languages.source}`}
                className="inline-flex items-center gap-2 rounded-lg border border-yellow-200 bg-yellow-100 px-3 py-2 text-sm font-bold text-blue-900 enabled:hover:bg-yellow-200 disabled:opacity-50">
                {languages.source} <ArrowRightLeft size={16} className="shrink-0 text-blue-800" aria-hidden="true" /> {languages.target}
              </button>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <label htmlFor="practice-provider" className="shrink-0 text-xs font-bold text-blue-800">Review with</label>
                <div className="w-40">
                  <select id="practice-provider" className={UI_SELECT} disabled={locked}
                    value={viaInbox ? 'assistant' : 'openrouter'}
                    onChange={e => {
                      const next = e.target.value === 'assistant' ? 'assistant' : 'openrouter';
                      const question = switchDecision(next);
                      if (!question || window.confirm(question)) changeProvider(next);
                    }}>
                    <option value="assistant">Assistant inbox</option><option value="openrouter">OpenRouter</option>
                  </select>
                </div>
                <button type="button" className={`${UI_ACTION_BTN} py-1.5`} disabled={inbox.saving} onClick={openHistory}>
                  <History size={15} aria-hidden="true" /> History
                </button>
              </div>
            </div>
          )}
          {setupMessage && (!viaInbox || !languages) && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-yellow-200 bg-yellow-100 p-3 text-sm text-blue-950">
              <span className="min-w-0 flex-1">{setupMessage}</span>
              {languages && <Button type="secondary" size="small" onPress={onOpenSettings}>Open settings</Button>}
            </div>
          )}
          {error && <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">
            <p className="min-w-0 flex-1 basis-60">{error}</p>
            {/history/i.test(error) && <Button type="secondary" size="small" onPress={openHistory}>Open History</Button>}
          </div>}
          {languages && readLine && (confirmReplace ? (
            <div className="space-y-2 rounded-xl border border-yellow-200 bg-yellow-100 p-3 text-sm text-blue-950">
              <p role="alert" className="font-bold">Replace your current draft with this line from Read?</p>
              <p lang={lang} className="line-clamp-2">{readLine}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={UI_ACTION_BTN} ref={keepRef} onClick={() => {
                  setPendingLine('');
                  (cardRef.current || attemptRef.current)?.focus();
                }}>Keep draft</button>
                <Button type="danger" size="small" disabled={locked} onPress={() => {
                  practice.setSentence(readLine);
                  practice.setAttempt('');
                  setPendingLine('');
                  attemptRef.current?.focus();
                }}>Replace draft</Button>
              </div>
            </div>
          ) : (
            <button type="button" disabled={locked} title={readLine}
              className={`${UI_SECTION} flex w-full items-center gap-3 px-3 py-2 text-left enabled:hover:bg-yellow-100 disabled:opacity-50`}
              onClick={useReadLine}>
              <BookOpenText size={18} className="shrink-0 text-blue-700" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-bold text-blue-800">Use selected line from Read</span>
                <span lang={lang} className="block truncate text-sm font-semibold">{readLine}</span>
              </span>
              <ArrowRight size={16} className="shrink-0 text-blue-700" aria-hidden="true" />
            </button>
          ))}
          {shownReview ? (
            <div ref={cardRef} tabIndex={-1} role="group" aria-label={shownMap ? 'Word map' : 'Translation review'} className="space-y-3 outline-none">
              <div className="flex flex-wrap items-center gap-2">
                {phase === 'again' && <Button disabled={locked} onPress={practice.peek}>
                  <EyeOff size={16} aria-hidden="true" /> Cover again
                </Button>}
                {editingWaiting && <Button disabled={locked} onPress={practice.peek}>
                  <PencilLine size={16} aria-hidden="true" /> Back to my answer
                </Button>}
                {phase === 'waiting' && <Button disabled={locked} onPress={() => practice.showTry(tries.length)}>
                  <Clock size={16} aria-hidden="true" /> Back to waiting answer
                </Button>}
                {phase === 'review' && reviewReady && <Button disabled={locked} onPress={() => practice.showTry(tries.length - 1)}>Show try {tries.length}</Button>}
                {overReview && <Button disabled={locked} onPress={practice.revise}>
                  <ArrowLeft size={16} aria-hidden="true" /> Back to review
                </Button>}
                {canRetry && <Button type={retryFirst ? 'primary' : 'secondary'} size={retryFirst ? 'medium' : 'small'}
                  title="Cover the suggested translation and try from memory" disabled={locked} onPress={sayAgain}>
                  <Repeat2 size={16} aria-hidden="true" /> Say it again
                </Button>}
                {feedback && !full && !overReview && shownTry === tries.length - 1 && <Button type={answerBehind ? 'primary' : 'secondary'}
                  size={answerBehind ? 'medium' : 'small'} disabled={locked} onPress={practice.revise}>
                  <PencilLine size={15} aria-hidden="true" /> {feedback.attempt ? 'Edit & retry' : answerBehind ? 'Back to my answer' : 'Try translating'}
                </Button>}
                {canOpenMap && <Button type="secondary" size="small" disabled={locked} onPress={openMap}
                  title="Open the word map saved with this sentence. It’s free.">
                  <WholeWord size={15} aria-hidden="true" /> Show word map
                </Button>}
                {shownMap > 0 && <Button type="secondary" size="small" disabled={!ready} onPress={() => void submit('map')}
                  title="Ask OpenRouter for another word map. The saved ones stay.">
                  <WholeWord size={15} aria-hidden="true" /> New word map · paid
                </Button>}
                {sheetText && (fitsSheet(sheetText) ? <Button type="secondary" size="small" disabled={locked} onPress={() => void makeSheet()}
                  title={toEnglish && sheetResult.attempt ? 'Uses the Japanese sentence and the suggested English, not your answer.' : undefined}>
                  <ImagePlus size={15} aria-hidden="true" /> Make a study sheet
                </Button> : <span className={UI_HINT_TEXT}>Study sheets fit up to {MAX_SHEET_SOURCE} characters.</span>)}
                {!editingWaiting && !answerBehind && <Button type="secondary" size="small" disabled={locked} onPress={reset}>
                  <Plus size={15} aria-hidden="true" /> My own sentence
                </Button>}
                {!waiting && !editingWaiting && !answerBehind && <div className="flex flex-wrap items-center gap-2 @min-[530px]:ml-auto">
                  {generate}
                  {fromRetry && <Button type={nextFirst ? 'primary' : 'secondary'} size={nextFirst ? 'medium' : 'small'}
                    disabled={inbox.saving} onPress={backToRetry}>
                    <ArrowLeft size={16} aria-hidden="true" /> Back to retry list
                  </Button>}
                </div>}
              </div>
              {(picker || practice.saved === 'private') && <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                {picker}
                {practice.saved === 'private' && <p className={`${UI_HINT_TEXT} flex items-center gap-1 px-1`}>
                  <Lock size={13} aria-hidden="true" /> Saved privately on this PC
                </p>}
              </div>}
              {full && !shownMap && <p className={`${UI_HINT_TEXT} px-1`}>This sentence has {MAX_TRIES} saved tries. Choose another sentence to keep practicing.</p>}
              {/* Each try starts clean, but keeps the chosen tool so notes or word links can be compared. */}
              <PracticeReview visible={visible} covered={props.covered} captioning={props.captioning}
                getSavedLevel={props.getSavedLevel} onSaveWord={props.onSaveWord} key={tries[shownTry]?.id ?? `${targetLang} ${shownMap}`} feedback={shownReview} sourceLang={sourceLang} targetLang={targetLang}
                spoken={tries.length ? tries[shownTry]?.spoken : practice.spoken}
                initialTab={savedId && reviewTab.row === savedId ? reviewTab.tab : undefined}
                onTab={tab => setReviewTab({ row: savedId ?? '', tab })}
                onLookup={props.onLookup}
                onMoveToAnalyzer={() => onMoveToAnalyzer(toEnglish ? shownReview.sentence : shownReview.translation)} />
              <ReplacedAnswers answers={practice.superseded} lang={targetLang} />
            </div>
          ) : languages && (awaiting ? (
            <div ref={cardRef} tabIndex={-1} role="group" aria-label="Answer waiting for review" className="space-y-3 outline-none">
              {picker}
              <WaitingTry {...cardProps} sentence={sentence} attempt={attempt} spoken={practice.spoken} requestId={practice.requestId}
                onEdit={canReplace ? practice.revise : undefined} onReset={reset} />
              <ReplacedAnswers answers={practice.superseded} lang={targetLang} />
            </div>
          ) : <>
            {editingWaiting && picker}
            <div className={UI_SECTION}>
              {covered ? <CoveredTry {...cardProps} previous={practice.previous} spoken={tries.at(-1)?.spoken} onPeek={practice.peek}
                onMap={canOpenMap ? openMap : undefined} onEditSentence={editSentence} />
              : editingWaiting ? <FixedSentence {...cardProps} sentence={sentence} onEditSentence={editSentence} />
              : <div className="space-y-2.5 border-b border-blue-200 p-3 @min-[540px]:p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="mr-auto text-sm font-extrabold text-blue-900" htmlFor="practice-source">{languages.source} sentence</label>
                  <div className="flex max-w-full flex-wrap items-center gap-2">
                    <div className="w-32">
                      <select className={UI_SELECT} value={level} aria-label="Generated sentence level"
                        disabled={locked} onChange={e => practice.setLevel(e.target.value as PracticeLevel)}>
                        <option>Beginner</option><option>Intermediate</option><option>Advanced</option>
                      </select>
                    </div>
                    {generate}
                  </div>
                </div>
                <textarea id="practice-source" ref={sourceRef} lang={sourceLang} className={field} rows={3}
                  placeholder="Type or paste a sentence, or get one above." value={sentence}
                  readOnly={locked} onChange={e => { setPendingLine(''); practice.setSentence(e.target.value); }} />
                <div className="flex flex-wrap items-start gap-2">
                  {canOpenMap ? <button type="button" className={UI_ACTION_BTN} disabled={locked} onClick={openMap}
                    title="Open the word map saved with this sentence. It’s free, and your answer stays here.">
                    <WholeWord size={15} aria-hidden="true" /> Show word map
                  </button> : <button type="button" className={UI_ACTION_BTN} disabled={!ready || !sentence.trim()} onClick={() => submit('map')}
                    title="Show a translation with each English word matched in context. Your attempt stays private.">
                    <WholeWord size={15} aria-hidden="true" /> {viaInbox ? 'Request word map' : 'Show word map'}
                  </button>}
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
              </div>}
              <div className="space-y-2 p-3 @min-[540px]:p-5">
                <label className="block text-sm font-extrabold text-blue-900" htmlFor="practice-attempt">Your {languages.target} translation</label>
                <textarea id="practice-attempt" ref={attemptRef} lang={targetLang} className={field} rows={3}
                  placeholder={`Try it in ${languages.target}…`} value={attempt} spellCheck={false}
                  readOnly={locked} onChange={e => { setPendingLine(''); practice.setAttempt(e.target.value); }}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && hasCtrlModifier(e) && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229 && canSend) {
                      e.preventDefault();
                      if (!e.repeat) void sendAnswer();
                    }
                  }} />
                <p className={`${UI_HINT_TEXT} leading-relaxed`}>
                  {covered && viaInbox && 'Say it to your connected assistant, or type it here. '}
                  Missing a word? Leave it in {languages.source}. Mixed languages and rough drafts are welcome.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-blue-200 bg-blue-50 px-3 py-3 @min-[540px]:px-5">
                {newExercise && (sentence || attempt) && <Button type="secondary" size="small" disabled={locked} className="mr-auto"
                  onPress={() => { reset(); sourceRef.current?.focus(); }}>Clear</Button>}
                {editingWaiting && row && <Button type="secondary" size="small" disabled={locked} className="mr-auto" onPress={cancelEdit}>
                  {waiting ? 'Keep the sent answer' : `Discard edit and show try ${tries.length}`}
                </Button>}
                <kbd className={`${MEANING_KBD} hidden @min-[400px]:inline`}>{formatKeys(['Ctrl', 'Enter'])}</kbd>
                <Button disabled={!canSend} onPress={() => void sendAnswer()}>
                  {!viaInbox ? 'Check translation' : onCard ? 'Send for review' : 'Send to inbox'} <ArrowRight size={16} aria-hidden="true" />
                </Button>
              </div>
            </div>
          </>)}
          {languages && (editing || covered) && <p className={`${UI_HINT_TEXT} px-1 leading-relaxed`}>
            {!viaInbox ? 'Requests use your saved OpenRouter model. Each result is saved only on this PC.'
              : editingWaiting ? waiting ? 'The answer you sent is still waiting. Sending this one replaces it and shares it with connected assistants.'
                : `Try ${tries.length} was reviewed while you were editing. Sending this shares it as another try.`
              : covered ? 'Sending shares this sentence, this answer and later tries on this card with connected assistants.'
              : 'Ask your connected assistant to check the inbox after you send a request.'}
          </p>}
        </>}
      </div>
    </div>
  );
}
