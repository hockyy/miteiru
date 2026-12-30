import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, Ear, Lock, Trash2, Users } from 'lucide-react';
import type { PrivatePracticeRecord } from '../../../main/practice/history';
import { useAppControls } from '../../hooks/useAppControls';
import { type HistoryEntry, practiceHistory, usePracticeHistory } from '../../hooks/usePracticeHistory';
import { getPracticeLanguages } from '../../utils/translationPractice';
import { UI_ACTION_BTN, UI_HINT_TEXT, UI_SECTION, UI_SECTION_LABEL } from '../UI';
import { Button } from '../Utils/Button';
import type { InboxState } from './PracticeInbox';

const PAGE_SIZE = 25;
const filters: { id: string; label: string; empty: string; match: (entry: HistoryEntry) => boolean }[] = [
  { id: 'practiced', label: 'Practiced', empty: 'Nothing practiced yet. Your reviews and word maps will collect here.', match: entry => entry.reviews > 0 || entry.maps > 0 },
  { id: 'assistant', label: 'Assistant', empty: 'Nothing from an assistant yet.', match: entry => !!entry.item },
  { id: 'private', label: 'Private', empty: 'Nothing from OpenRouter yet. Its results are saved only on this PC.', match: entry => !!entry.record },
  { id: 'unanswered', label: 'Unanswered', empty: 'No sentences are waiting for your answer.', match: entry => entry.unanswered },
];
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

function HistoryRow({entry, number, lang, disabled, onOpen, onRemove}: {
  entry: HistoryEntry; number: number; lang: string; disabled: boolean; onOpen: (mapOnly: boolean) => void; onRemove: () => void;
}) {
  const { at, toEnglish, sentence, answer, reviews, maps, waiting, record } = entry;
  const pair = getPracticeLanguages(lang, toEnglish);
  const facts = [
    reviews > 0 && `${reviews} review${reviews === 1 ? '' : 's'}`, maps > 0 && (maps === 1 ? 'word map' : `${maps} word maps`),
    waiting && 'answer waiting', entry.unanswered && 'not answered yet',
  ].filter(Boolean).join(' · ');
  const action = waiting ? 'Resume' : reviews ? 'Review' : maps ? 'Word map' : 'Translate';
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
          <time className={UI_HINT_TEXT} dateTime={new Date(at).toISOString()}>{new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</time>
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
        {reviews > 0 && maps > 0 && <Button type="secondary" size="small" aria-label={`Word map number ${number}`} disabled={disabled} onPress={() => onOpen(true)}>Word map</Button>}
        <button type="button" aria-label={`Remove number ${number}`} title="Remove from this PC" className={UI_ACTION_BTN} disabled={disabled} onClick={onRemove}>
          <Trash2 size={14} aria-hidden="true" />
        </button>
      </div>
    </li>
  );
}

/** Everything practiced, from both stores. Only ids, row numbers and which store they come from reach a snapshot. */
export function PracticeHistory({lang, inbox, visible = true, hasDraft, back, onClose, onOpen, onRemoved}: {
  lang: string; inbox: InboxState; visible?: boolean; hasDraft?: (direction: boolean) => boolean;
  /** Where the learner came from. */
  back: string; onClose: () => void;
  /** `approved` when the learner has already agreed that this may replace an unsaved draft. */
  onOpen: (entry: HistoryEntry, mapOnly?: boolean, approved?: boolean) => void;
  /** The card behind this view may still show what was removed. A private record comes along, so that a failed save it
   * already contains is given up too. */
  onRemoved: (id: string, record?: PrivatePracticeRecord) => void;
}) {
  const history = usePracticeHistory(lang);
  const [show, setShow] = useState(filters[0].id);
  const [requested, setPage] = useState(1);
  const heading = useRef<HTMLHeadingElement>(null);
  const entries = useMemo(() => practiceHistory(inbox.items, history.records), [inbox.items, history.records]);
  const filter = filters.find(({ id }) => id === show);
  const matching = entries.filter(filter.match);
  const pages = Math.max(1, Math.ceil(matching.length / PAGE_SIZE));
  const page = Math.min(requested, pages);
  const first = (page - 1) * PAGE_SIZE + 1;
  const rows = matching.slice(first - 1, first - 1 + PAGE_SIZE);
  const language = getPracticeLanguages(lang, true)?.source;
  const locked = history.busy || inbox.saving;
  const loading = history.loading || inbox.loading;
  const choose = (id: string) => { setShow(id); setPage(1); };
  const turn = (next: number) => { setPage(next); heading.current?.focus(); };

  // The button that opened this view is gone. Leave focus alone if the learner is working in another panel.
  useEffect(() => {
    const { activeElement, body } = heading.current?.ownerDocument ?? {};
    if (!activeElement || activeElement === body) heading.current?.focus();
  }, []);

  useAppControls(!visible ? null : {
    scope: 'history',
    state: {
      filter: show, page, pages, loading, failed: !!(history.error || history.unreadable || inbox.error), unreadable: history.unreadable,
      items: rows.map((entry, index) => ({ id: entry.id, number: first + index, private: !!entry.record })),
    },
    actions: {
      filter: {
        label: 'Choose which practice to list.', args: { show: { type: 'string', enum: filters.map(({ id }) => id) } },
        run: args => choose(args.show),
      },
      page: pages > 1 && {
        label: 'Show another page, newest first.', args: { page: { type: 'integer', minimum: 1, maximum: pages } },
        run: args => { setPage(args.page); heading.current?.scrollIntoView(); },
      },
      open: !locked && rows.length > 0 && {
        label: 'Open one row in Practice by its id. The learner sees its number on screen, and its text stays in the window. '
          + 'Set map to open the newest word map of a private row that also has reviews.',
        args: { id: { type: 'string', enum: rows.map(({ id }) => id) }, map: { type: 'boolean', optional: true } },
        confirm: hasDraft ? ({id}) => {
          const entry = rows.find(row => row.id === id);
          if (entry && hasDraft(entry.toEnglish)) return 'Open this row? It may replace an unsaved draft in Practice.';
        } : undefined,
        run: ({id, map}) => {
          const entry = rows.find(row => row.id === id);
          if (map && !entry.record?.map) throw new Error('This row has no separate word map. Open it without map.');
          onOpen(entry, map, true);
        },
      },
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
          {filters.map(({id, label, match}) => <button key={id} type="button" aria-pressed={show === id} onClick={() => choose(id)}
            className="rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-xs font-bold text-blue-900 transition-colors hover:bg-yellow-100 aria-pressed:border-blue-700 aria-pressed:bg-blue-700 aria-pressed:text-white">
            {label}{history.loaded && <span className="tabular-nums"> {entries.filter(match).length}</span>}
          </button>)}
        </div>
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
        {rows.map((entry, index) => <HistoryRow key={entry.id} entry={entry} number={first + index} lang={lang} disabled={locked}
          onOpen={mapOnly => onOpen(entry, mapOnly)} onRemove={() => void remove(entry)} />)}
      </ol> : (loading || !(history.error || history.unreadable)) && <p role="status" className="p-5 text-sm text-blue-800">{loading ? 'Loading history…' : filter.empty}</p>}
      {pages > 1 && <nav aria-label="History pages" className="flex items-center justify-between gap-2 border-t border-blue-200 bg-blue-50 p-3 @min-[540px]:px-5">
        <button type="button" className={UI_ACTION_BTN} disabled={page === 1} onClick={() => turn(page - 1)}>← Newer</button>
        <span className="text-xs font-bold tabular-nums text-blue-900">Page {page} of {pages}</span>
        <button type="button" className={UI_ACTION_BTN} disabled={page === pages} onClick={() => turn(page + 1)}>Older →</button>
      </nav>}
    </section>
  );
}
