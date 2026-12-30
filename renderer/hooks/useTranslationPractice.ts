import { useCallback, useEffect, useRef, useState } from 'react';
import type { PracticeItem } from '../../main/mcp/practiceInbox';
import { aiResultCache, AiResultError, isAbortError } from '../utils/aiResultCache';
import { openRouterMessages, readThinkingSetting, streamOpenRouterCompletion } from '../utils/openRouterClient';
import {
  feedbackMessages, getPracticeLanguages, parsePracticeFeedback, parsePracticeSentence,
  parseWordMap, type PracticeFeedback, type PracticeLevel, sentenceMessages, wordMapMessages,
} from '../utils/translationPractice';

interface PracticeOptions {
  open: boolean;
  lang: string;
  openRouterApiKey: string;
  openRouterModel: string;
}

const topics = [
  'a small surprise', 'food and cooking', 'a missed train', 'an animal', 'making plans',
  'weekend errands', 'the environment', 'a favor for a friend', 'a hobby', 'a change of weather',
  'life at work', 'a family trip', 'a lost item', 'a childhood memory', 'a new neighbor',
];

// Permission to send a draft without disclosing learner input lasts only until the first local edit.
const emptyDraft = { sentence: '', attempt: '', feedback: null as PracticeFeedback | null, assistantDraft: false, inboxId: '' };

function unsaved(draft: typeof emptyDraft, toEnglish: boolean, items: PracticeItem[]) {
  if (!draft.sentence && !draft.attempt) return false;
  return !items.some(item => item.toEnglish === toEnglish && (item.generated || item.sentence) === draft.sentence
    && item.attempt === draft.attempt && (!draft.feedback || item.id === draft.inboxId));
}

export function useTranslationPractice(
  { open, lang, openRouterApiKey, openRouterModel }: PracticeOptions,
  complete = streamOpenRouterCompletion,
) {
  const [level, setLevel] = useState<PracticeLevel>('Beginner');
  const [toEnglish, setToEnglish] = useState(false);
  const [draft, setDraft] = useState(emptyDraft);
  const [otherDirection, setOtherDirection] = useState(emptyDraft);
  const [busy, setBusy] = useState<'generating' | 'checking' | 'mapping' | null>(null);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  const lastTopic = useRef(-1);
  const languages = getPracticeLanguages(lang, toEnglish);
  const setupMessage = !languages ? 'Choose a language on Home to start practicing.'
    : !openRouterApiKey.trim() ? openRouterMessages.missingApiKey
    : !openRouterModel.trim() ? openRouterMessages.missingModel : '';

  const cancel = useCallback(() => {
    request.current?.abort();
    request.current = null;
    setBusy(null);
    setError('');
  }, []);

  useEffect(() => {
    cancel();
    return () => request.current?.abort();
  }, [open, lang, openRouterApiKey, openRouterModel, cancel]);

  function edit(patch: Partial<typeof draft>) {
    cancel();
    setDraft(current => ({ ...current, ...patch, feedback: null, assistantDraft: false, inboxId: '' }));
  }

  function swapDirection() {
    cancel();
    setDraft(otherDirection);
    setOtherDirection(draft);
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
    cancel();
    if (direction !== toEnglish) setOtherDirection(draft);
    setToEnglish(direction);
    setDraft(next);
  }

  function openItem(item: PracticeItem) {
    if (item.lang !== lang || (!item.generated && !item.feedback)) return;
    const local = item.toEnglish === toEnglish ? draft : otherDirection;
    setLevel(item.level);
    // A word map contains no attempt. Keep the draft the learner did not share.
    const attempt = item.type === 'map' && local.sentence.trim() === item.sentence ? local.attempt : item.attempt;
    replaceDraft({ ...emptyDraft, inboxId: item.id, sentence: item.generated || item.sentence, attempt, feedback: item.feedback ?? null }, item.toEnglish);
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
        if (!signal.aborted) setDraft({ ...emptyDraft, sentence: next });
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
        if (!signal.aborted) setDraft({ ...emptyDraft, sentence, attempt, feedback });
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
    hasUnsavedDraft: (items: PracticeItem[], direction: boolean) => unsaved(direction === toEnglish ? draft : otherDirection, direction, items),
    setAssistantDraft: (sentence: string, attempt = '', direction = false) =>
      replaceDraft({ ...emptyDraft, sentence: sentence.trim(), attempt: attempt.trim(), assistantDraft: true }, direction),
    setSentence: (sentence: string) => edit({ sentence }),
    setAttempt: (attempt: string) => edit({ attempt }),
    reset: () => edit(emptyDraft),
    revise: () => edit({}),
    generate: () => run('generating'),
    mapWords: () => run('mapping'),
    check: () => run('checking'),
  };
}
