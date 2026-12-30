import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PracticeAttempt, PracticeItem, PracticeTry } from '../../main/mcp/practiceInbox';
import type { usePracticeInbox } from './usePracticeInbox';
import { aiResultCache, AiResultError, isAbortError } from '../utils/aiResultCache';
import { openRouterMessages, readThinkingSetting, streamOpenRouterCompletion } from '../utils/openRouterClient';
import {
  feedbackMessages, getPracticeLanguages, parsePracticeFeedback, parsePracticeSentence,
  parseWordMap, type PracticeFeedback, type PracticeLevel, sentenceMessages, wordMapMessages,
} from '../utils/translationPractice';

interface PracticeOptions {
  open: boolean;
  visible?: boolean;
  view?: 'closed' | 'practice' | 'inbox';
  inbox?: ReturnType<typeof usePracticeInbox>;
  lang: string;
  openRouterApiKey: string;
  openRouterModel: string;
}

type Phase = 'edit' | 'waiting' | 'review' | 'again';

const topics = [
  'a small surprise', 'food and cooking', 'a missed train', 'an animal', 'making plans',
  'weekend errands', 'the environment', 'a favor for a friend', 'a hobby', 'a change of weather',
  'life at work', 'a family trip', 'a lost item', 'a childhood memory', 'a new neighbor',
];

// Only an untouched practice.draft can bypass confirmation for the older practice.submit route.
const emptyDraft = {
  sentence: '', attempt: '', feedback: null as PracticeFeedback | null, assistantDraft: false, inboxId: '',
  phase: 'edit' as Phase, requestId: '', tries: [] as PracticeTry[], spoken: false, peeking: false,
  sentenceCleared: false, typedAnswer: false, superseded: [] as PracticeAttempt[],
  // An edit can diverge from the sent answer. A null selection follows the newest try, including a waiting one.
  waitingAttempt: '', pickedTry: null as number | null, reviewReady: false,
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

function unsaved(draft: typeof emptyDraft, toEnglish: boolean, items: PracticeItem[]) {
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
  const [busy, setBusy] = useState<'generating' | 'checking' | 'mapping' | null>(null);
  const [error, setError] = useState('');
  const [card, setCard] = useState(() => crypto.randomUUID());
  const currentCard = useRef(card);
  const newCard = useCallback(() => {
    currentCard.current = crypto.randomUUID();
    setCard(currentCard.current);
  }, []);
  const active = open && visible && view === 'practice';
  const request = useRef<AbortController | null>(null);
  const lastTopic = useRef(-1);
  const languages = getPracticeLanguages(lang, toEnglish);
  const setupMessage = !languages ? 'Choose a language on Home to start practicing.'
    : !openRouterApiKey.trim() ? openRouterMessages.missingApiKey
    : !openRouterModel.trim() ? openRouterMessages.missingModel : '';

  const stopModel = useCallback(() => {
    request.current?.abort();
    request.current = null;
    setBusy(null);
    setError('');
  }, []);

  const cancel = useCallback(() => {
    stopModel();
    newCard();
    setDraft(leaveCard);
  }, [stopModel, newCard]);

  useEffect(() => {
    stopModel();
    return () => request.current?.abort();
  }, [open, lang, openRouterApiKey, openRouterModel, stopModel]);

  useLayoutEffect(() => {
    if (!active) cancel();
    else newCard();
    return () => { currentCard.current = ''; };
  }, [active, lang, cancel, newCard]);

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
    stopModel();
    newCard();
    setDraft(current => {
      const attempt = patch.attempt ?? current.attempt;
      if (patch.sentence !== undefined) {
        return { ...emptyDraft, attempt, typedAnswer: !!attempt, sentence: patch.sentence };
      }
      const again = !!current.requestId && (current.phase === 'review' || current.phase === 'again');
      return {
        ...(current.requestId ? current : emptyDraft), sentence: current.sentence, attempt, feedback: null,
        phase: again ? 'again' : 'edit', sentenceCleared: current.sentenceCleared,
        pickedTry: null, reviewReady: !again && current.reviewReady,
        assistantDraft: false, typedAnswer: !!attempt, spoken: false, peeking: false,
      };
    });
  }

  function swapDirection() {
    stopModel();
    newCard();
    setDraft(otherDirection);
    setOtherDirection(leaveCard(draft));
    setToEnglish(!toEnglish);
  }

  /** Bring a line from Read into the study-language draft without losing edits in either direction. */
  function loadSelectedLine(line: string): boolean {
    const sentence = line.trim();
    if (!sentence || request.current) return false;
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

  function replaceDraft(next: typeof draft, direction: boolean) {
    stopModel();
    newCard();
    if (direction !== toEnglish) setOtherDirection(leaveCard(draft));
    setToEnglish(direction);
    setDraft(next);
  }

  function openItem(item: PracticeItem) {
    if (item.lang !== lang || !canOpenPracticeItem(item)) return;
    const local = item.toEnglish === toEnglish ? draft : otherDirection;
    setLevel(item.level);
    // A word map contains no attempt. Keep the draft the learner did not share.
    const attempt = item.type === 'map' && local.sentence.trim() === item.sentence ? local.attempt : item.attempt;
    replaceDraft(item.type === 'check' ? checkDraft(item, false) : {
      ...emptyDraft, inboxId: item.id, sentence: item.generated || item.sentence, attempt, typedAnswer: !!attempt,
      sentenceCleared: !!item.generated, feedback: item.feedback ?? null, phase: item.feedback ? 'review' : 'edit',
    }, item.toEnglish);
  }

  function again() {
    if (draft.phase !== 'review' || !draft.feedback?.attempt) return;
    edit({ attempt: '' });
  }

  const waiting = !!draft.waitingAttempt;
  // The editor stays attached even if the sent answer is graded before the learner finishes typing.
  const editingWaiting = draft.phase === 'edit' && !!draft.requestId;
  const latestTry = draft.tries.length - (waiting ? 0 : 1);
  const shownTry = draft.pickedTry ?? latestTry;
  const shownReview = draft.phase === 'review' || draft.phase === 'waiting' || draft.peeking
    ? draft.tries[shownTry]?.feedback ?? draft.feedback : null;

  function showTry(index: number) {
    if (!Number.isInteger(index) || index < 0 || index > latestTry || currentCard.current !== card) return;
    setDraft(current => ({
      ...current, pickedTry: index === latestTry ? null : index,
      peeking: (current.phase === 'again' || editingWaiting) && index < current.tries.length,
      reviewReady: current.reviewReady && index !== latestTry,
    }));
  }

  function peek() {
    if (draft.peeking) setDraft(current => ({ ...current, peeking: false, pickedTry: null }));
    else showTry(draft.tries.length - 1);
  }

  async function sendTry(answer: string, spoken: boolean): Promise<boolean> {
    const sentence = draft.sentence.trim();
    const attempt = answer.trim();
    if (!active || !languages || !sentence || !attempt || !inbox || inbox.saving || request.current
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
    if (!open || setupMessage || request.current) return;
    const sentence = draft.sentence.trim();
    const attempt = draft.attempt.trim();
    if (action === 'checking' && (!sentence || !attempt)) return;
    if (action === 'mapping' && !sentence) return;

    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setBusy(action);
    setError('');
    try {
      if (action === 'generating') {
        // A fresh exercise never sends the learner's draft or reuses a cached sentence.
        const index = Math.floor(Math.random() * (topics.length - 1));
        lastTopic.current = (lastTopic.current + 1 + index) % topics.length;
        const messages = sentenceMessages(languages, level, topics[lastTopic.current]);
        const raw = await complete(openRouterApiKey, openRouterModel, messages, { signal });
        const next = parsePracticeSentence(raw);
        if (!next || next === sentence) throw new AiResultError('Could not get a new sentence. Try again.');
        if (!signal.aborted) replaceDraft({ ...emptyDraft, sentence: next }, toEnglish);
      } else {
        const mapOnly = action === 'mapping';
        const thinking = await readThinkingSetting();
        // Unlike plain translations, the cached notes carry offsets into the exact (unnormalized) text.
        const key = JSON.stringify(['practice', action, openRouterModel, lang, sentence, mapOnly ? '' : attempt, toEnglish, thinking]);
        const feedback = await aiResultCache.run(key, async ({ signal }) => {
          const messages = mapOnly ? wordMapMessages(languages, sentence) : feedbackMessages(languages, sentence, attempt);
          const raw = await complete(openRouterApiKey, openRouterModel, messages, { signal, thinking });
          const result = mapOnly ? parseWordMap(raw, sentence) : parsePracticeFeedback(raw, sentence, attempt);
          if (!result) throw new AiResultError(mapOnly
            ? 'Could not read the word map. Try requesting it again.'
            : 'Could not read the feedback. Check your translation again.');
          return result;
        }, { signal });
        if (!signal.aborted) replaceDraft({ ...emptyDraft, sentence, attempt, feedback, phase: 'review' }, toEnglish);
      }
    } catch (cause) {
      if (!signal.aborted && !isAbortError(cause)) {
        setError(cause instanceof Error && cause.message ? cause.message : 'The request failed. Try again.');
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(null);
      }
    }
  }

  return {
    ...draft, languages, toEnglish, swapDirection, level, setLevel, busy, error, setupMessage, cancel, openItem, loadSelectedLine,
    card, again, sendTry, previous: draft.tries.at(draft.feedback ? -2 : -1)?.feedback ?? null,
    waiting, editingWaiting, shownTry, shownReview, showTry, peek,
    hasUnsavedDraft: (items: PracticeItem[], direction: boolean) => unsaved(direction === toEnglish ? draft : otherDirection, direction, items),
    setAssistantDraft: (sentence: string, attempt = '', direction = false) =>
      replaceDraft({ ...emptyDraft, sentence: sentence.trim(), attempt: attempt.trim(), assistantDraft: true, sentenceCleared: true }, direction),
    setSentence: (sentence: string) => edit({ sentence }),
    setAttempt: (attempt: string) => edit({ attempt }),
    reset: () => edit(emptyDraft),
    revise: () => edit({}),
    generate: () => run('generating'),
    mapWords: () => run('mapping'),
    check: () => run('checking'),
  };
}
