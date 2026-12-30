import { useCallback, useEffect, useRef, useState } from 'react';
import type { PracticeItem } from '../../main/mcp/practiceInbox';
import type { PrivatePracticeRecord } from '../../main/practice/history';

const unreadable = (error: string) => error.includes('Cannot read private practice history.');

export const MAX_TRIES = 10;
export type HistoryFilter = 'practiced' | 'retry' | 'assistant' | 'private' | 'unanswered';

/** One Inbox row or one private record, never both. The stores stay separate, even for the same sentence. */
export interface HistoryEntry {
  id: string;
  at: number;
  /** Time of the last reviewed answer, independent of later maps and pending answers. */
  triedAt: number;
  toEnglish: boolean;
  sentence: string;
  /** The newest answer, and whether its review accepted it. */
  answer: string;
  spoken: boolean;
  works: boolean;
  reviews: number;
  /** Answers sent again before their review. They go with the row. */
  replaced: number;
  maps: number;
  waiting: boolean;
  unanswered: boolean;
  item?: PracticeItem;
  record?: PrivatePracticeRecord;
}

const sentenceKey = (toEnglish: boolean, sentence: string) => `${toEnglish} ${sentence.trim()}`;

export function practiceHistory(items: PracticeItem[], records: PrivatePracticeRecord[]): HistoryEntry[] {
  const answeredInInbox = new Set(items.filter(item => item.type === 'check')
    .map(item => sentenceKey(item.toEnglish, item.sentence)));
  const answeredInPrivate = new Set(records.filter(record => record.tries.length > 0)
    .map(record => sentenceKey(record.toEnglish, record.sentence)));
  const entries = items.map((item): HistoryEntry => {
    const { id, createdAt, toEnglish, type, attempt, spoken, generated, feedback, earlier = [], superseded = [] } = item;
    const checked = type === 'check' && !!feedback;
    return {
      id, item, at: createdAt, toEnglish, sentence: generated || item.sentence, answer: attempt, spoken: !!spoken,
      triedAt: checked ? createdAt : earlier.at(-1)?.createdAt ?? 0,
      works: checked && feedback.correct, reviews: earlier.length + (checked ? 1 : 0), replaced: superseded.length,
      maps: type === 'map' && feedback ? 1 : 0, waiting: type === 'check' && !feedback,
      unanswered: !!generated && !answeredInInbox.has(sentenceKey(toEnglish, generated)),
    };
    // A request still waiting for its first reply belongs to Inbox alone.
  }).filter(({ item, reviews, maps }) => reviews > 0 || maps > 0 || !!item.generated);
  for (const record of records) {
    const { id, updatedAt, toEnglish, sentence, tries, map, earlierMaps = [] } = record;
    const last = tries.at(-1);
    entries.push({
      id, record, at: updatedAt, toEnglish, sentence, answer: last?.attempt ?? '', spoken: !!last?.spoken,
      triedAt: last?.createdAt ?? 0,
      works: !!last?.feedback.correct, reviews: tries.length, replaced: 0, maps: map ? earlierMaps.length + 1 : 0, waiting: false,
      unanswered: !tries.length && !map && !answeredInPrivate.has(sentenceKey(toEnglish, sentence)),
    });
  }
  return entries.sort((a, b) => b.at - a.at);
}

/** Only To retry changes the newest-first order from practiceHistory. */
export function historyRows(entries: HistoryEntry[], filter: HistoryFilter): HistoryEntry[] {
  switch (filter) {
    case 'practiced': return entries.filter(entry => entry.reviews > 0 || entry.maps > 0);
    case 'retry': return entries
      .filter(entry => entry.reviews > 0 && !entry.works && !entry.waiting && entry.reviews < MAX_TRIES)
      .sort((a, b) => a.triedAt - b.triedAt || a.id.localeCompare(b.id));
    case 'assistant': return entries.filter(entry => !!entry.item);
    case 'private': return entries.filter(entry => !!entry.record);
    case 'unanswered': return entries.filter(entry => entry.unanswered);
  }
}

const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

/** Private records are read only while History is on screen, and removed only by the learner. */
export function usePracticeHistory(lang: string) {
  const [records, setRecords] = useState<PrivatePracticeRecord[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState('');
  // A refresh can land right after a refusal, and must not hide why it was refused.
  const [refusal, setRefusal] = useState('');
  const latest = useRef(0);

  const load = useCallback(async () => {
    const ticket = ++latest.current;
    try {
      const rows: PrivatePracticeRecord[] = await window.backend.invoke('practice-history:list', lang);
      if (ticket !== latest.current) return;
      setRecords(rows);
      setLoaded(true);
      setLoadError('');
    } catch (cause) {
      if (ticket === latest.current) setLoadError(message(cause));
    } finally {
      if (ticket === latest.current) setLoading(false);
    }
  }, [lang]);

  useEffect(() => {
    const unsubscribe = window.backend.on('practice-history:changed', load);
    void load();
    return () => {
      latest.current++;
      unsubscribe();
    };
  }, [load]);

  async function run(channel: string, ...args: unknown[]) {
    if (busy) return false;
    setBusy(true);
    setRefusal('');
    let failure = '';
    try {
      await window.backend.invoke(channel, ...args);
    } catch (cause) {
      failure = message(cause);
      setRefusal(failure);
    }
    // A record can change after it was listed. Show what is saved now, also after a refusal.
    await load();
    setBusy(false);
    return !failure;
  }

  return {
    records, loaded, loading, busy, unreadable: unreadable(loadError),
    error: [refusal, loadError].find(error => error && !unreadable(error)) ?? '',
    reload: () => { setRefusal(''); return load(); },
    remove: ({ id, updatedAt }: PrivatePracticeRecord) => run('practice-history:remove', id, updatedAt),
    recover: async () => window.confirm('Set the unreadable history file aside and start a new one?\n\n'
      + 'The old file stays on this PC, but its practice won’t show in Miteiru.') && run('practice-history:recover'),
  };
}
