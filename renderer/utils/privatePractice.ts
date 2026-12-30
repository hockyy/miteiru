import type { PrivatePracticeInput, PrivatePracticeRecord } from '../../main/practice/history';
import { matchesFeedback } from '../../main/practice/historyValidation';
import { aiResultCache, AiResultError, isAbortError } from './aiResultCache';
import { readThinkingSetting, type streamOpenRouterCompletion } from './openRouterClient';
import { openRouterStatusMessage } from './openRouterConstants';
import {
  feedbackMessages, parsePracticeFeedback, parsePracticeSentence, parseWordMap, sentenceMessages, wordMapMessages,
  type PracticeLanguages, type PracticeLevel,
} from './translationPractice';

type Action = 'generating' | 'checking' | 'mapping';
interface Request {
  action: Action;
  card: string;
  historyId: string;
  lang: string;
  toEnglish: boolean;
  level: PracticeLevel;
  languages: PracticeLanguages;
  sentence: string;
  attempt: string;
  apiKey: string;
  model: string;
  freshMap?: boolean;
}

export interface PrivatePracticeResult {
  card: string;
  input: PrivatePracticeInput;
  record?: PrivatePracticeRecord;
}

// Renderer lifetime, independent of the Study page. Only parsed results survive a failed write.
interface Write {
  input: PrivatePracticeInput;
  onlyIfRemoved?: boolean;
  discarded?: boolean;
}
interface Job {
  action: Action;
  controller: AbortController;
  saving: boolean;
  write: Write;
  removed?: PrivatePracticeRecord;
}
const running = new Map<string, Job>();
const unsaved = new Map<string, Write>();
const listeners = new Set<() => void>();
let retrying = false;
let notice = { historyNotice: '', noticeFailed: false };

export function practiceWorkPending(): boolean {
  return running.size > 0 || unsaved.size > 0;
}

export function subscribePracticeWork(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function changed() {
  listeners.forEach(listener => listener());
}

export function practiceWork(card: string) {
  return { busy: running.get(card)?.action ?? null, saveFailed: unsaved.size > 0, ...notice };
}

export function reportPracticeNotice(historyNotice: string, noticeFailed = false) {
  notice = { historyNotice, noticeFailed };
  changed();
}

/** Only carry known, user-facing messages across pages. Provider errors can quote private input. */
export function practiceFailure(cause: unknown) {
  if (cause instanceof AiResultError) return cause.message;
  if (cause instanceof Error && [401, 402, 429].some(code => openRouterStatusMessage(code) === cause.message)) return cause.message;
  return 'The private practice request failed. Try again.';
}

export function cancelPrivatePractice(card: string) {
  const job = running.get(card);
  // The paid result has already arrived. Keep the close guard until its durable write finishes.
  if (job?.saving) return false;
  job?.controller.abort();
  running.delete(card);
  changed();
  return true;
}

function included(record: PrivatePracticeRecord, input: PrivatePracticeInput) {
  if (input.type === 'generate') return record.generated;
  const matches = matchesFeedback(input.feedback);
  return input.type === 'check' ? record.tries.some(entry => matches(entry.feedback))
    : !!record.map && (matches(record.map) || record.earlierMaps?.some(matches));
}

/** Only a confirmed removal can authorize a fresh row. Never replay a result included in that removal. */
export function detachPrivatePractice(id: string, record?: PrivatePracticeRecord) {
  const discarded = new Set<string>();
  if (!id || (record && record.id !== id)) return discarded;
  function detach(card: string, write: Write, job?: Job) {
    const { input } = write;
    if (input.id ? input.id !== id : !record || input.lang !== record.lang
      || input.toEnglish !== record.toEnglish || input.sentence !== record.sentence) return;
    if (job && !job.saving) {
      if (input.type === 'generate') return;
      job.removed = record;
    } else if (record && included(record, input)) {
      write.discarded = true;
      discarded.add(card);
      unsaved.delete(card);
      return;
    }
    if (input.type !== 'generate') {
      input.id = id;
      write.onlyIfRemoved = true;
    }
  }
  running.forEach((job, card) => detach(card, job.write, job));
  unsaved.forEach((write, card) => detach(card, write));
  if (discarded.size) changed();
  return discarded;
}

const topics = [
  'a small surprise', 'food and cooking', 'a missed train', 'an animal', 'making plans',
  'weekend errands', 'the environment', 'a favor for a friend', 'a hobby', 'a change of weather',
  'life at work', 'a family trip', 'a lost item', 'a childhood memory', 'a new neighbor',
];
let lastTopic = -1;

function practiceInput({ action, historyId, lang, toEnglish, level, sentence }: Request): PrivatePracticeInput {
  const type = action === 'generating' ? 'generate' : action === 'mapping' ? 'map' : 'check';
  const id = type === 'generate' ? undefined : historyId || undefined;
  return { lang, toEnglish, level, type, sentence, ...(id && { id }) };
}

async function requestResult(request: Request, input: PrivatePracticeInput, complete: typeof streamOpenRouterCompletion, signal: AbortSignal) {
  const { action, languages, attempt, apiKey, model } = request;
  const { id, type, lang, toEnglish, level, sentence } = input;
  // A hand-typed sentence can already have ten tries even when opened without a record ID.
  try {
    if (type === 'generate') await window.backend.invoke('practice-history:check', undefined, type);
    else await window.backend.invoke('practice-history:check', id, type, { lang, toEnglish, sentence });
  } catch (cause) {
    // The history handler supplies a sanitized capacity, access or recovery message.
    throw new AiResultError(cause instanceof Error ? cause.message : String(cause));
  }
  if (signal.aborted) return;
  if (type === 'generate') {
    // A fresh exercise never sends the learner's draft or reuses a cached sentence.
    lastTopic = (lastTopic + 1 + Math.floor(Math.random() * (topics.length - 1))) % topics.length;
    const raw = await complete(apiKey, model, sentenceMessages(languages, level, topics[lastTopic]), { signal });
    const next = parsePracticeSentence(raw);
    if (!next || next === sentence) throw new AiResultError('Could not get a new sentence. Try again.');
    return { ...input, sentence: next };
  }

  const mapOnly = type === 'map';
  const thinking = await readThinkingSetting();
  // Notes carry offsets into the exact unnormalized text. A word map never includes a draft answer.
  const key = JSON.stringify(['practice', action, model, lang, sentence, mapOnly ? '' : attempt, toEnglish, thinking]);
  const requestFeedback = async ({ signal }: { signal: AbortSignal }) => {
    const messages = mapOnly ? wordMapMessages(languages, sentence) : feedbackMessages(languages, sentence, attempt);
    const raw = await complete(apiKey, model, messages, { signal, thinking });
    const feedback = mapOnly ? parseWordMap(raw, sentence) : parsePracticeFeedback(raw, sentence, attempt);
    if (!feedback) throw new AiResultError(mapOnly
      ? 'Could not read the word map. Try requesting it again.'
      : 'Could not read the feedback. Check your translation again.');
    return feedback;
  };
  // "New word map" asks for another interpretation even with identical settings.
  input.feedback = mapOnly && request.freshMap ? await requestFeedback({ signal })
    : await aiResultCache.run(key, requestFeedback, { signal });
  return input;
}

async function save(card: string, write: Write): Promise<PrivatePracticeResult | undefined> {
  const { input } = write;
  try {
    const record: PrivatePracticeRecord = write.onlyIfRemoved
      ? await window.backend.invoke('practice-history:save', input, true)
      : await window.backend.invoke('practice-history:save', input);
    if (write.discarded) return;
    if (!record?.id) throw new Error('Missing save acknowledgement.');
    unsaved.delete(card);
    return { card, input, record };
  } catch {
    if (write.discarded) return;
    unsaved.set(card, write);
    return { card, input };
  }
}

export async function runPrivatePractice(request: Request, complete: typeof streamOpenRouterCompletion) {
  const { card, action } = request;
  if (running.has(card)) return;
  const job: Job = { action, controller: new AbortController(), saving: false, write: { input: practiceInput(request) } };
  const { signal } = job.controller;
  running.set(card, job);
  reportPracticeNotice('');
  try {
    const input = await requestResult(request, job.write.input, complete, signal);
    if (!input || signal.aborted || (job.removed && included(job.removed, input))) return;
    job.write.input = input;
    job.saving = true;
    return await save(card, job.write);
  } catch (cause) {
    if (!signal.aborted && !isAbortError(cause)) throw cause;
  } finally {
    if (running.get(card) === job) running.delete(card);
    changed();
  }
}

/** Prefer the result on this card, then the oldest failure left behind by navigation. Never call the model. */
export async function retryPrivatePracticeSave(preferred: string) {
  if (retrying || !unsaved.size) return;
  const card = unsaved.has(preferred) ? preferred : unsaved.keys().next().value;
  retrying = true;
  try {
    return await save(card, unsaved.get(card));
  } finally {
    retrying = false;
    changed();
  }
}
