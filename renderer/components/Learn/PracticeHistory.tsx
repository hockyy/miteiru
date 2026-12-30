import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, Ear, Lock, Trash2, Users } from 'lucide-react';
import type { PrivatePracticeRecord } from '../../../main/practice/history';
import { useAppControls } from '../../hooks/useAppControls';
import { type HistoryEntry, type HistoryFilter, historyRows, practiceHistory, usePracticeHistory } from '../../hooks/usePracticeHistory';
import { getPracticeLanguages } from '../../utils/translationPractice';
import { UI_ACTION_BTN, UI_HINT_TEXT, UI_SECTION, UI_SECTION_LABEL } from '../UI';
import { Button } from '../Utils/Button';
import type { InboxState } from './PracticeInbox';

const PAGE_SIZE = 25;
const filters: { id: HistoryFilter; label: string; empty: string }[] = [
  { id: 'practiced', label: 'Practiced', empty: 'Nothing practiced yet. Your reviews and word maps will collect here.' },
  { id: 'retry', label: 'To retry', empty: 'Nothing to retry.' },
  { id: 'assistant', label: 'Assistant', empty: 'Nothing from an assistant yet.' },
  { id: 'private', label: 'Private', empty: 'Nothing from OpenRouter yet. Its results are saved only on this PC.' },
  { id: 'unanswered', label: 'Unanswered', empty: 'No sentences are waiting for your answer.' },
];
/** The list and page History was left on in each language, until Miteiru closes. */
const places = new Map<string, { show: HistoryFilter; page: number }>();
/** Choose where History opens next. Going back to the retry list keeps its page. A result that was just saved is on the first page. */
export function placeHistory(lang: string, show: 'practiced' | 'retry') {
  if (show === 'practiced' || places.get(lang)?.show !== show) places.set(lang, { show, page: 1 });
}
const badge = 'inline-flex items-center gap-1 rounded-md px-2 py-0.5';
const alertBox = 'border-b border-red-200 bg-red-50 p-3 text-sm text-red-900 @min-[540px]:px-5';

function removalQuestion({sentence, reviews, replaced, maps, waiting}: HistoryEntry) {
  const parts = [
    reviews > 0 && (reviews === 1 ? 'its review' : `all ${reviews} reviews`),
    maps > 0 && (maps === 1 ? 'its word map' : `all ${maps} word maps`), waiting && 'the answer still waiting for review',
    replaced > 0 && (replaced === 1 ? 'the answer you replaced' : `the ${replaced} answers you replaced`),
  ].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1');
  const line = Array.from(sentence);
  return `Remove this sentence${parts && ` with ${parts}`}? This can’t be undone.\n\n${line.length > 120 ? `${line.slice(0, 120).join('')}…` : sentence}`;
}

function HistoryRow({entry, number, lang, retry, disabled, onOpen, onRemove}: {
  entry: HistoryEntry; number: number; lang: string; retry: boolean; disabled: boolean; onOpen: (mapOnly: boolean) => void; onRemove: () => void;
}) {
  const { toEnglish, sentence, answer, reviews, maps, waiting, record } = entry;
  const time = new Date(retry ? entry.triedAt : entry.at);
  const pair = getPracticeLanguages(lang, toEnglish);
  const facts = [
    reviews > 0 && `${reviews} review${reviews === 1 ? '' : 's'}`, maps > 0 && (maps === 1 ? 'word map' : `${maps} word maps`),
    waiting && 'answer waiting', entry.unanswered && 'not answered yet',
  ].filter(Boolean).join(' · ');
  const action = retry ? 'Try again' : waiting ? 'Resume' : reviews ? 'Review' : maps ? 'Word map' : 'Translate';
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3 @min-[540px]:px-5">
      <span className="min-w-8 self-start rounded-md bg-yellow-100 px-1.5 py-0.5 text-center text-sm font-extrabold tabular-nums text-blue-900">{number}</span>
      <div className="min-w-0 flex-1 basis-60 space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-bold">
          {record
            ? <span className={`${badge} bg-blue-100 text-blue-900`}><Lock size={12} aria-hidden="true" /> Private · OpenRouter</span>
            : <span className={`${badge} text-blue-900 ring-1 ring-inset ring-blue-300`}><Users size={12} aria-hidden="true" /> Assistant</span>}
          <span>{pair?.source} → {pair?.target}</span>
          {facts && <span className="text-blue-800">{facts}</span>}
          <span className={UI_HINT_TEXT}>{retry && 'Last try '}<time dateTime={time.toISOString()}>{time.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</time></span>
        </div>
        <p className="line-clamp-2 font-semibold" lang={toEnglish ? lang : 'en'}>{sentence}</p>
        {answer && <p className="line-clamp-1 text-sm text-blue-900" lang={toEnglish ? 'en' : lang}>
          {entry.spoken && <><Ear size={14} className="mr-1 inline align-[-2px] text-blue-700" aria-hidden="true" /><span className="sr-only" lang="en">Heard: </span></>}
          {answer}
          {entry.works && <><CheckCircle2 size={14} className="ml-1 inline align-[-2px] text-emerald-700" aria-hidden="true" /><span className="sr-only" lang="en"> Works</span></>}
        </p>}
      </div>
      <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
        <Button type="secondary" size="small" aria-label={`${action} number ${number}`} disabled={disabled} onPress={() => onOpen(false)}>{action}</Button>
        {!retry && reviews > 0 && maps > 0 && <Button type="secondary" size="small" aria-label={`Word map number ${number}`} disabled={disabled} onPress={() => onOpen(true)}>Word map</Button>}
        <button type="button" aria-label={`Remove number ${number}`} title="Remove from this PC" className={UI_ACTION_BTN} disabled={disabled} onClick={onRemove}>
          <Trash2 size={14} aria-hidden="true" />
        </button>
      </div>
    </li>
  );
}

/** Everything practiced, from both stores. Only ids, row numbers and which store they come from reach a snapshot.
 * To retry leaves out even those, because its rows say which sentences the learner got wrong. */
export function PracticeHistory({lang, inbox, visible = true, hasDraft, back, onClose, onOpen, onRemoved}: {
  lang: string; inbox: InboxState; visible?: boolean; hasDraft?: (direction: boolean) => boolean;
  /** Where the learner came from. */
  back: string; onClose: () => void;
  /** `approved` when the learner has already agreed that this may replace an unsaved draft. `retry` keeps the suggestion covered. */
  onOpen: (entry: HistoryEntry, mapOnly?: boolean, approved?: boolean, retry?: boolean) => void;
  /** The card behind this view may still show what was removed. A private record comes along, so that a failed save it
   * already contains is given up too. */
  onRemoved: (id: string, record?: PrivatePracticeRecord) => void;
}) {
  const history = usePracticeHistory(lang);
  const [{ show, page: requested }, setPlace] = useState(() => places.get(lang) ?? { show: filters[0].id, page: 1 });
  const heading = useRef<HTMLHeadingElement>(null);
  const entries = useMemo(() => practiceHistory(inbox.items, history.records), [inbox.items, history.records]);
  const filter = filters.find(({ id }) => id === show);
  const matching = useMemo(() => historyRows(entries, show), [entries, show]);
  const pages = Math.max(1, Math.ceil(matching.length / PAGE_SIZE));
  const page = Math.min(requested, pages);
  const first = (page - 1) * PAGE_SIZE + 1;
  const rows = matching.slice(first - 1, first - 1 + PAGE_SIZE);
  const last = first + rows.length - 1;
  const retry = show === 'retry';
  const ids = rows.map(({ id }) => id).join(' ');
  // A number means one sentence only while exactly these rows are on screen.
  const { token } = useMemo(() => ({ show, page, ids, token: crypto.randomUUID() }), [show, page, ids]);
  const language = getPracticeLanguages(lang, true)?.source;
  const locked = history.busy || inbox.saving;
  const loading = history.loading || inbox.loading;
  const go = (id: HistoryFilter, next = 1) => {
    const place = { show: id, page: next };
    places.set(lang, place);
    setPlace(place);
  };
  const turn = (next: number) => { go(show, next); heading.current?.focus(); };
  const status = { loading, failed: !!(history.error || history.unreadable || inbox.error), unreadable: history.unreadable };
  const draftDecision = (entry?: HistoryEntry) => entry && hasDraft(entry.toEnglish)
    ? 'Open this sentence? It may replace an unsaved draft in Practice.' : undefined;

  // A list that got shorter ends on an earlier page. Stay there, even if it grows again.
  useEffect(() => {
    if (loading || requested <= pages) return;
    places.set(lang, { show, page: pages });
    setPlace({ show, page: pages });
  }, [lang, loading, pages, requested, show]);

  // The button that opened this view is gone. Leave focus alone if the learner is working in another panel.
  useEffect(() => {
    const { activeElement, body } = heading.current?.ownerDocument ?? {};
    if (!activeElement || activeElement === body) heading.current?.focus();
  }, []);

  useAppControls(!visible ? null : {
    scope: 'history',
    state: retry
      ? { filter: show, token, page, pages, first: rows.length ? first : null, last: rows.length ? last : null, ...status }
      : { filter: show, page, pages, ...status, items: rows.map((entry, index) => ({ id: entry.id, number: first + index, private: !!entry.record })) },
    actions: {
      filter: {
        label: 'Choose which practice to list.', args: { show: { type: 'string', enum: filters.map(({ id }) => id) } },
        run: args => go(args.show),
      },
      page: pages > 1 && {
        label: 'Show another page of this list.', args: { page: { type: 'integer', minimum: 1, maximum: pages } },
        run: args => { go(show, args.page); heading.current?.scrollIntoView(); },
      },
      open: !locked && rows.length > 0 && (retry ? {
        label: 'Open one sentence to try again, by the number the learner sees beside it. Its suggested translation stays covered. '
          + 'If token is rejected, the list has changed: inspect and check the number with the learner again.',
        args: { token: { type: 'string', enum: [token] }, number: { type: 'integer', minimum: first, maximum: last } },
        confirm: hasDraft ? ({number}) => draftDecision(rows[number - first]) : undefined,
        run: ({number}) => onOpen(rows[number - first], false, true, true),
      } : {
        label: 'Open one row in Practice by its id. The learner sees its number on screen, and its text stays in the window. '
          + 'Set map to open the newest word map of a private row that also has reviews.',
        args: { id: { type: 'string', enum: rows.map(({ id }) => id) }, map: { type: 'boolean', optional: true } },
        confirm: hasDraft ? ({id}) => draftDecision(rows.find(row => row.id === id)) : undefined,
        run: ({id, map}) => {
          const entry = rows.find(row => row.id === id);
          if (map && !entry.record?.map) throw new Error('This row has no separate word map. Open it without map.');
          onOpen(entry, map, true);
        },
      }),
      close: { label: `Go back to ${back}.`, run: onClose },
    },
  });

  const remove = async (entry: HistoryEntry) => {
    if (!window.confirm(removalQuestion(entry))) return;
    if (!await (entry.record ? history.remove(entry.record) : inbox.remove(entry.id))) return;
    onRemoved(entry.id, entry.record);
    heading.current?.focus();
  };
  return (
    <section aria-labelledby="practice-history" className={UI_SECTION}>
      <div className={`${UI_SECTION_LABEL} flex flex-wrap items-center gap-3 @min-[540px]:px-5`}>
        <Button type="secondary" size="small" className="py-1.5" onPress={onClose}><ArrowLeft size={14} aria-hidden="true" /> {back}</Button>
        <h2 id="practice-history" ref={heading} tabIndex={-1} className="text-sm font-bold outline-none">
          Practice history{language && ` · ${language}`}
        </h2>
      </div>
      <div className="space-y-3 border-b border-blue-200 bg-blue-50 p-3 @min-[540px]:px-5">
        <p className="text-sm leading-relaxed text-blue-900">
          Your sentences, answers and reviews stay on this PC until you remove them. Connected assistants can’t read the private ones.
        </p>
        <div role="group" aria-label="Show" className="flex flex-wrap gap-1.5">
          {filters.map(({id, label}) => <button key={id} type="button" aria-pressed={show === id} onClick={() => go(id)}
            className="rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-xs font-bold text-blue-900 transition-colors hover:bg-yellow-100 aria-pressed:border-blue-700 aria-pressed:bg-blue-700 aria-pressed:text-white">
            {label}{history.loaded && <span className="tabular-nums"> {historyRows(entries, id).length}</span>}
          </button>)}
        </div>
        {retry && <p className="text-sm leading-relaxed text-blue-900">
          Sentences whose last answer needs work, oldest first. Each opens with the suggested translation covered.
        </p>}
      </div>
      {history.unreadable && <div role="alert" className={`${alertBox} space-y-2`}>
        <p>Miteiru can’t read your private practice history. The file hasn’t been changed. OpenRouter practice is paused, so you don’t pay for a result that can’t be saved.</p>
        <Button type="secondary" size="small" disabled={locked} onPress={() => void history.recover()}>Set it aside and start a new one</Button>
      </div>}
      {history.error && <div role="alert" className={`${alertBox} flex flex-wrap items-center gap-2`}>
        <p className="min-w-0 flex-1 basis-60">{history.error}</p>
        <Button type="secondary" size="small" disabled={locked} onPress={() => void history.reload()}>Reload</Button>
      </div>}
      {inbox.error && <p role="alert" className={alertBox}>{inbox.error}</p>}
      {rows.length > 0 ? <ol start={first} className="divide-y divide-blue-200">
        {rows.map((entry, index) => <HistoryRow key={entry.id} entry={entry} number={first + index} lang={lang} retry={retry} disabled={locked}
          onOpen={mapOnly => onOpen(entry, mapOnly, false, retry)} onRemove={() => void remove(entry)} />)}
      </ol> : (loading || !(history.error || history.unreadable)) && <p role="status" className="p-5 text-sm text-blue-800">{loading ? 'Loading history…' : filter.empty}</p>}
      {pages > 1 && <nav aria-label="History pages" className="flex items-center justify-between gap-2 border-t border-blue-200 bg-blue-50 p-3 @min-[540px]:px-5">
        <button type="button" className={UI_ACTION_BTN} disabled={page === 1} onClick={() => turn(page - 1)}>← Previous</button>
        <span className="text-xs font-bold tabular-nums text-blue-900">Page {page} of {pages}</span>
        <button type="button" className={UI_ACTION_BTN} disabled={page === pages} onClick={() => turn(page + 1)}>Next →</button>
      </nav>}
    </section>
  );
}
