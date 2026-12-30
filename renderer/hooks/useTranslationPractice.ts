import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PracticeAttempt, PracticeItem, PracticeTry } from '../../main/mcp/practiceInbox';
import type { PrivatePracticeRecord } from '../../main/practice/history';
import { matchesFeedback } from '../../main/practice/historyValidation';
import { MAX_TRIES } from './usePracticeHistory';
import type { usePracticeInbox } from './usePracticeInbox';
import { openRouterMessages, streamOpenRouterCompletion } from '../utils/openRouterClient';
import {
  cancelPrivatePractice, detachPrivatePractice, practiceFailure, practiceWork, reportPracticeNotice, retryPrivatePracticeSave, runPrivatePractice,
  subscribePracticeWork, type PrivatePracticeResult,
} from '../utils/privatePractice';
import { getPracticeLanguages, type PracticeFeedback, type PracticeLevel } from '../utils/translationPractice';

interface PracticeOptions {
  open: boolean;
  visible?: boolean;
  view?: 'closed' | 'practice' | 'inbox' | 'history';
  inbox?: ReturnType<typeof usePracticeInbox>;
  lang: string;
  openRouterApiKey: string;
  openRouterModel: string;
}

type Phase = 'edit' | 'waiting' | 'review' | 'again';

// Only an untouched practice.draft can bypass confirmation for the older practice.submit route.
const emptyDraft = {
  sentence: '', attempt: '', feedback: null as PracticeFeedback | null, assistantDraft: false, inboxId: '',
  phase: 'edit' as Phase, requestId: '', tries: [] as PracticeTry[], spoken: false, peeking: false,
  sentenceCleared: false, typedAnswer: false, superseded: [] as PracticeAttempt[],
  // An edit can diverge from the sent answer. A null selection follows the newest try, including a waiting one.
  waitingAttempt: '', pickedTry: null as number | null, reviewReady: false,
  // This association outlives a view change. The public card token must still rotate on every return.
  historyId: '', maps: [] as PracticeFeedback[], previewMap: null as PracticeFeedback | null, failedCard: '',
  pending: null as { card: string; lang: string; toEnglish: boolean; saved?: PrivatePracticeResult } | null,
};

export function canOpenPracticeItem(item: PracticeItem) {
  return item.type === 'check' || !!(item.generated || item.feedback);
}

function reviewedTry({ id, requestId, createdAt, attempt, spoken, feedback }: PracticeItem): PracticeTry {
  return { id: requestId ?? id, createdAt, attempt, spoken, feedback };
}

function checkDraft(item: PracticeItem, sentenceCleared: boolean): typeof emptyDraft {
  const { sentence, attempt, spoken, feedback } = item;
  const tries = [...(item.earlier ?? [])];
  if (feedback) tries.push(reviewedTry(item));
  return {
    ...emptyDraft, sentence, attempt, sentenceCleared, spoken: !!spoken, feedback: feedback ?? null,
    inboxId: item.id, requestId: item.requestId ?? item.id, tries, superseded: item.superseded ?? [],
    phase: feedback ? 'review' : 'waiting', waitingAttempt: feedback ? '' : attempt,
  };
}

function leaveCard(current: typeof emptyDraft) {
  // Returning to the same card reconnects to its request, but permission to share ends on leaving.
  return { ...current, sentenceCleared: false };
}

function savedMaps(record: PrivatePracticeRecord) {
  return record.map ? [...(record.earlierMaps ?? []), record.map] : [];
}

function privateDraft(record: PrivatePracticeRecord, mapOnly: boolean, localAttempt = ''): typeof emptyDraft {
  const tries = mapOnly ? [] : record.tries;
  const feedback = tries.at(-1)?.feedback ?? null;
  const attempt = feedback?.attempt || localAttempt;
  return {
    ...emptyDraft, historyId: record.id, sentence: record.sentence, tries, feedback, attempt,
    maps: savedMaps(record), previewMap: !feedback ? record.map ?? null : null,
    phase: feedback ? 'review' : 'edit', typedAnswer: !!attempt && !feedback?.attempt,
  };
}

function paidDraft({ card, input, record }: PrivatePracticeResult, original: typeof emptyDraft): typeof emptyDraft {
  const { sentence, type, feedback } = input;
  if (type === 'generate') return { ...emptyDraft, sentence, historyId: record?.id ?? '', failedCard: record ? '' : card };
  if (type === 'map') {
    // A map covers the editor or review. A free save must not change which one the learner is reading.
    const maps = record ? savedMaps(record) : [...original.maps];
    if (!record && !maps.some(matchesFeedback(feedback))) maps.push(feedback);
    const selected = original.failedCard === card ? original.previewMap : feedback;
    const base = original.historyId || original.failedCard ? original
      : { ...emptyDraft, attempt: original.attempt, typedAnswer: !!original.attempt };
    return {
      ...base, sentence, maps, previewMap: selected ? maps.find(matchesFeedback(selected)) ?? maps.at(-1) : null,
      historyId: record?.id ?? input.id ?? '', failedCard: record ? '' : card, pending: null, sentenceCleared: false,
    };
  }
  const attempt = feedback.attempt;
  if (record) {
    const next = privateDraft(record, false);
    // A cache hit selects the original number without reordering the history.
    const matches = matchesFeedback(feedback);
    const index = record.tries.findIndex(entry => matches(entry.feedback));
    if (index >= 0 && index !== record.tries.length - 1) next.pickedTry = index;
    if (original.failedCard === card && original.previewMap) next.previewMap = next.maps.find(matchesFeedback(original.previewMap)) ?? null;
    return next;
  }
  // Show a valid paid result even if the disk write failed. Its retry payload stays in the runner.
  return {
    ...emptyDraft, historyId: input.id ?? '', failedCard: card, sentence, attempt, feedback, phase: 'review',
    tries: [...(input.id ? original.tries : []), { id: card, createdAt: Date.now(), attempt, feedback }],
    maps: input.id ? original.maps : [],
  };
}

// Only reconcile the editor that sent this request. Background completion never opens a review over another view.
function savedInBackground(current: typeof emptyDraft, result: PrivatePracticeResult) {
  const { input, record, card } = result;
  if (input.type === 'generate' || !record || current.pending?.card !== card || current.pending.lang !== input.lang
    || current.pending.toEnglish !== input.toEnglish || current.historyId !== (input.id ?? '')
    || current.sentence.trim() !== input.sentence || current.inboxId) return current;
  if (input.type === 'map') {
    // The next Show word map must be free, even if this first map finished behind History.
    const maps = savedMaps(record);
    const previewMap = current.previewMap ? maps.find(matchesFeedback(current.previewMap)) ?? null : null;
    return { ...current, historyId: record.id, maps, previewMap, pending: null };
  }
  if (current.attempt.trim() !== input.feedback.attempt) return current;
  // It is no longer an unsaved answer. Reveal the review only on returning to this exact editor.
  return { ...current, historyId: record.id, typedAnswer: false, pending: { ...current.pending, saved: result } };
}

function hasUnsentAnswer(draft: typeof emptyDraft) {
  if (draft.pending?.saved) return false;
  const sent = draft.waitingAttempt || draft.tries.at(-1)?.attempt;
  return !!draft.attempt.trim() && draft.attempt !== sent;
}

function unsaved(draft: typeof emptyDraft, toEnglish: boolean, items: PracticeItem[]) {
  if (draft.failedCard) return true;
  if (draft.historyId) return hasUnsentAnswer(draft);
  if (!draft.sentence && !draft.attempt) return false;
  if (draft.phase === 'again' && !draft.attempt.trim() && items.some(item => item.id === draft.inboxId)) return false;
  return !items.some(item => item.toEnglish === toEnglish && (item.generated || item.sentence) === draft.sentence
    && item.attempt === draft.attempt && (!(draft.feedback || draft.requestId) || item.id === draft.inboxId));
}

export function useTranslationPractice(
  { open, visible = true, view = 'practice', inbox, lang, openRouterApiKey, openRouterModel }: PracticeOptions,
  complete = streamOpenRouterCompletion,
) {
  const [level, setLevel] = useState<PracticeLevel>('Beginner');
  const [toEnglish, setToEnglish] = useState(false);
  const [draft, setDraft] = useState(emptyDraft);
  const [otherDirection, setOtherDirection] = useState(emptyDraft);
  const [, refreshWork] = useState(0);
  useLayoutEffect(() => subscribePracticeWork(() => refreshWork(version => version + 1)), []);
  const [error, setError] = useState('');
  const [card, setCard] = useState(() => crypto.randomUUID());
  const currentCard = useRef(card);
  const attached = useRef('');
  const newCard = useCallback(() => {
    attached.current = '';
    currentCard.current = crypto.randomUUID();
    setCard(currentCard.current);
    setError('');
  }, []);
  const active = open && visible && view === 'practice';
  const pendingCard = draft.pending?.lang === lang && draft.pending.toEnglish === toEnglish ? draft.pending.card : '';
  const work = practiceWork(pendingCard || card);
  const busy = active ? work.busy : null;
  const languages = getPracticeLanguages(lang, toEnglish);
  const setupMessage = !languages ? 'Choose a language on Home to start practicing.'
    : !openRouterApiKey.trim() ? openRouterMessages.missingApiKey
    : !openRouterModel.trim() ? openRouterMessages.missingModel : '';

  function cancel() {
    if (!active || currentCard.current !== card || !cancelPrivatePractice(pendingCard || card)) return;
    newCard();
    setDraft(current => ({ ...leaveCard(current), pending: null }));
  }

  useLayoutEffect(() => {
    if (!active) setDraft(leaveCard);
    newCard();
    return () => { currentCard.current = ''; };
  }, [active, lang, newCard]);

  useLayoutEffect(() => {
    attached.current = active ? pendingCard : '';
    return () => { attached.current = ''; };
  }, [active, pendingCard]);

  useLayoutEffect(() => {
    if (!active || !pendingCard || !draft.pending.saved) return;
    newCard();
    setDraft(paidDraft(draft.pending.saved, draft));
  }, [active, draft, newCard, pendingCard]);

  const row = inbox?.items.find(item => item.id === draft.inboxId);
  useEffect(() => {
    if (!active || !inbox || inbox.saving || !draft.waitingAttempt || currentCard.current !== card) return;
    if (!row && (inbox.loading || inbox.error)) return;
    if (row?.type !== 'check' || (row.requestId ?? row.id) !== draft.requestId || row.lang !== lang || row.toEnglish !== toEnglish
      || row.sentence !== draft.sentence || row.attempt !== draft.waitingAttempt) {
      newCard();
      setDraft({ ...emptyDraft, sentence: draft.sentence, attempt: draft.attempt, typedAnswer: !!draft.attempt });
    } else if (row.feedback) {
      newCard();
      // Preserve the exact review being read (including its object identity for focus), or the editor and its text.
      setDraft(current => ({
        ...current, waitingAttempt: '', tries: [...current.tries, reviewedTry(row)],
        phase: current.phase === 'waiting' ? 'review' : current.phase,
        feedback: current.phase === 'waiting' ? row.feedback : null,
        reviewReady: current.phase === 'edit' || current.pickedTry !== null,
      }));
    }
  }, [active, card, draft, inbox, lang, newCard, row, row?.feedback, row?.requestId, toEnglish]);

  function edit(patch: Partial<typeof draft>) {
    newCard();
    setDraft(current => {
      const attempt = patch.attempt ?? current.attempt;
      if (patch.sentence !== undefined) {
        const historyId = patch.sentence.trim() === current.sentence.trim() ? current.historyId : '';
        return { ...emptyDraft, attempt, typedAnswer: !!attempt, sentence: patch.sentence, historyId, maps: historyId ? current.maps : [] };
      }
      const again = current.tries.length > 0 && (current.phase === 'review' || current.phase === 'again');
      const failedMap = current.maps.length > 0 && current.failedCard && current.tries.at(-1)?.id !== current.failedCard;
      return {
        ...(current.requestId || current.historyId || again || failedMap ? current : emptyDraft), sentence: current.sentence, attempt, feedback: null,
        pending: null, previewMap: null, failedCard: failedMap ? current.failedCard : '',
        phase: again ? 'again' : 'edit', sentenceCleared: current.sentenceCleared,
        pickedTry: null, reviewReady: !again && current.reviewReady,
        assistantDraft: false, typedAnswer: !!attempt, spoken: false, peeking: false,
      };
    });
  }

  function swapDirection() {
    newCard();
    setDraft(otherDirection);
    setOtherDirection(leaveCard(draft));
    setToEnglish(!toEnglish);
  }

  /** Bring a line from Read into the study-language draft without losing edits in either direction. */
  function loadSelectedLine(line: string): boolean {
    const sentence = line.trim();
    if (!sentence || busy) return false;
    const target = toEnglish ? draft : otherDirection;
    if (!toEnglish) swapDirection();
    if (target.sentence.trim() === sentence) {
      edit({ sentence });
      return true;
    }
    if (target.sentence.trim() || target.attempt.trim()) return false;
    edit({ sentence, attempt: '' });
    return true;
  }

  function replaceDraft(next: typeof draft, direction: boolean, covered = false) {
    newCard();
    if (direction !== toEnglish) setOtherDirection(leaveCard(draft));
    setToEnglish(direction);
    // Never render the saved suggestion, even briefly, on the way to a covered retry.
    setDraft(covered && next.phase === 'review' && next.tries.length > 0 && next.tries.length < MAX_TRIES ? {
      ...next, phase: 'again', attempt: '', feedback: null, spoken: false,
      peeking: false, sentenceCleared: false, typedAnswer: false,
    } : next);
  }

  function openItem(item: PracticeItem, covered = false) {
    if (item.lang !== lang || !canOpenPracticeItem(item)) return;
    const local = item.toEnglish === toEnglish ? draft : otherDirection;
    setLevel(item.level);
    // A word map contains no attempt. Keep the draft the learner did not share.
    const attempt = item.type === 'map' && local.sentence.trim() === item.sentence && (!local.historyId || local.typedAnswer)
      ? local.attempt : item.attempt;
    replaceDraft(item.type === 'check' ? checkDraft(item, false) : {
      ...emptyDraft, inboxId: item.id, sentence: item.generated || item.sentence, attempt, typedAnswer: !!attempt,
      sentenceCleared: !!item.generated, feedback: item.feedback ?? null, phase: item.feedback ? 'review' : 'edit',
    }, item.toEnglish, covered);
  }

  function openPrivate(record: PrivatePracticeRecord, mapOnly = false, covered = false) {
    if (record.lang !== lang || (mapOnly && !record.map)) return;
    const local = record.toEnglish === toEnglish ? draft : otherDirection;
    const keepAttempt = record.map && (mapOnly || !record.tries.length) && (local.typedAnswer || local.assistantDraft)
      && !local.inboxId && local.sentence.trim() === record.sentence;
    setLevel(record.level);
    replaceDraft(privateDraft(record, mapOnly, keepAttempt ? local.attempt : ''), record.toEnglish, covered);
  }

  function switchProvider() {
    replaceDraft({ ...emptyDraft, sentence: draft.sentence, attempt: draft.attempt, typedAnswer: !!draft.attempt }, toEnglish);
  }

  // Removal can complete after the lists have refreshed. Only the draft still knows what was last sent.
  function detach(store: 'historyId' | 'inboxId', id: string, discarded?: Set<string>) {
    if (!id) return;
    const linked = (current: typeof draft) => current[store] === id || discarded?.has(current.failedCard);
    const withoutRecord = (current: typeof draft) => {
      if (!linked(current)) return current;
      if (!hasUnsentAnswer(current) && (!current.failedCard || discarded?.has(current.failedCard))) return emptyDraft;
      return { ...emptyDraft, sentence: current.sentence, attempt: current.attempt, typedAnswer: !!current.attempt };
    };
    if (linked(draft)) newCard();
    setDraft(withoutRecord);
    setOtherDirection(withoutRecord);
  }

  function again() {
    if (draft.phase !== 'review' || !draft.feedback?.attempt) return;
    edit({ attempt: '' });
  }

  const waiting = !!draft.waitingAttempt;
  // The editor stays attached even if the sent answer is graded before the learner finishes typing.
  const editingWaiting = draft.phase === 'edit' && !!draft.requestId;
  const latestTry = draft.tries.length - (waiting ? 0 : 1);
  const shownTry = draft.previewMap ? -1 : draft.pickedTry ?? latestTry;
  const shownReview = draft.previewMap ?? (draft.phase === 'review' || draft.phase === 'waiting' || draft.peeking
    ? draft.tries[shownTry]?.feedback ?? draft.feedback : null);
  const shownMap = draft.previewMap ? draft.maps.indexOf(draft.previewMap) + 1 : 0;
  const hasSavedMap = draft.maps.length > 0;

  function openSavedMap() {
    if (!active || !hasSavedMap || busy || currentCard.current !== card) return;
    setDraft(current => ({ ...current, previewMap: current.maps.at(-1) }));
  }

  function showMap(index: number) {
    if (!active || !shownMap || !Number.isInteger(index) || index < 1 || index > draft.maps.length
      || currentCard.current !== card) return;
    setDraft(current => ({ ...current, previewMap: current.maps[index - 1] }));
  }

  function revise() {
    if (draft.previewMap) setDraft(current => ({ ...current, previewMap: null }));
    else edit({});
  }

  function showTry(index: number) {
    if (!Number.isInteger(index) || index < 0 || index > latestTry || currentCard.current !== card) return;
    if (busy) newCard();
    setDraft(current => ({
      ...current, pending: null, previewMap: null, pickedTry: index === latestTry ? null : index,
      peeking: (current.phase === 'again' || editingWaiting) && index < current.tries.length,
      reviewReady: current.reviewReady && index !== latestTry,
    }));
  }

  function peek() {
    if (draft.peeking || draft.previewMap) setDraft(current => ({ ...current, peeking: false, previewMap: null, pickedTry: null }));
    else showTry(draft.tries.length - 1);
  }

  async function sendTry(answer: string, spoken: boolean): Promise<boolean> {
    const sentence = draft.sentence.trim();
    const attempt = answer.trim();
    if (!active || !languages || !sentence || !attempt || !inbox || inbox.saving || practiceWork(pendingCard || card).busy
      || currentCard.current !== card) return false;
    const saved = await inbox.queueTry({ lang, toEnglish, type: 'check', level, sentence, attempt, spoken },
      draft.requestId ? draft.inboxId : undefined, draft.requestId || undefined);
    if (!saved) return false;
    if (currentCard.current === card) {
      newCard();
      setDraft(checkDraft(saved, true));
    }
    return true;
  }

  async function run(action: NonNullable<typeof busy>) {
    if (!active || setupMessage || currentCard.current !== card || practiceWork(pendingCard || card).busy) return;
    const sentence = draft.sentence.trim();
    const attempt = draft.attempt.trim();
    if (action === 'checking' && (!sentence || !attempt)) return;
    if (action === 'mapping' && !sentence) return;

    attached.current = card;
    setDraft(current => ({ ...current, pending: { card, lang, toEnglish } }));
    setError('');
    try {
      const result = await runPrivatePractice({
        action, card, historyId: draft.historyId, lang, toEnglish, level, languages, sentence, attempt,
        apiKey: openRouterApiKey, model: openRouterModel, freshMap: hasSavedMap,
      }, complete);
      if (!result) return;
      if (attached.current === card && (!result.input.id || result.input.id === draft.historyId)) replaceDraft(paidDraft(result, draft), toEnglish);
      else if (result.record) {
        setDraft(current => savedInBackground(current, result));
        setOtherDirection(current => savedInBackground(current, result));
        reportPracticeNotice('Saved to History.');
      }
    } catch (cause) {
      if (attached.current === card) setError(practiceFailure(cause));
      else reportPracticeNotice(practiceFailure(cause), true);
    }
  }

  async function saveAgain() {
    const result = await retryPrivatePracticeSave(draft.failedCard);
    if (!result?.record) return false;
    // Retrying from another view must never open the result over a different draft.
    const acknowledge = (current: typeof draft) => {
      if (current.failedCard !== result.card) return savedInBackground(current, result);
      const next = paidDraft(result, current);
      return { ...next, pickedTry: current.pickedTry ?? next.pickedTry };
    };
    if (currentCard.current === card && draft.failedCard === result.card) newCard();
    else reportPracticeNotice('Saved to History.');
    setDraft(acknowledge);
    setOtherDirection(acknowledge);
    return true;
  }

  // A saved map may still have an unsent answer underneath. Keep that navigation guard independent.
  const saved: 'private' | 'inbox' | null = draft.failedCard ? null
    : draft.historyId && (draft.feedback || draft.previewMap || !hasUnsentAnswer(draft)) ? 'private'
    : row && !unsaved(draft, toEnglish, [row]) ? 'inbox' : null;

  return {
    ...draft, languages, toEnglish, swapDirection, level, setLevel, busy, error, setupMessage, cancel, openItem, loadSelectedLine,
    openPrivate, detachPrivate: (id: string, record?: PrivatePracticeRecord) => {
      detach('historyId', id, detachPrivatePractice(id, record));
    },
    detachInbox: (id: string) => detach('inboxId', id),
    switchProvider, saved, saveAgain, saveFailed: work.saveFailed, historyNotice: work.historyNotice,
    noticeFailed: work.noticeFailed, dismissNotice: () => reportPracticeNotice(''),
    card, again, sendTry, previous: draft.tries.at(draft.feedback ? -2 : -1)?.feedback ?? null,
    waiting, editingWaiting, shownTry, shownReview, showTry, shownMap, showMap, hasSavedMap, openSavedMap, peek,
    feedback: draft.previewMap ?? draft.feedback,
    phase: draft.previewMap && draft.phase !== 'again' ? 'review' as const : draft.phase,
    peeking: draft.peeking || (!!draft.previewMap && draft.phase === 'again'),
    hasUnsavedDraft: (items: PracticeItem[], direction: boolean) => unsaved(direction === toEnglish ? draft : otherDirection, direction, items),
    setAssistantDraft: (sentence: string, attempt = '', direction = false) =>
      replaceDraft({ ...emptyDraft, sentence: sentence.trim(), attempt: attempt.trim(), assistantDraft: true, sentenceCleared: true }, direction),
    setSentence: (sentence: string) => edit({ sentence }),
    setAttempt: (attempt: string) => edit({ attempt }),
    reset: () => edit(emptyDraft),
    revise,
    generate: () => run('generating'),
    mapWords: () => run('mapping'),
    check: () => run('checking'),
  };
}
