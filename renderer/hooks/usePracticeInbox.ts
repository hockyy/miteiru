import { useEffect, useMemo, useRef, useState } from 'react';
import type { PracticeItem, PracticeSubmission } from '../../main/mcp/practiceInbox';

type Edit = (items: PracticeItem[]) => PracticeItem[];
type Session = { saving: boolean; pending: Edit[] | null };
const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

export function usePracticeInbox(lang: string) {
  const [all, setAll] = useState<PracticeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [queuedId, setQueuedId] = useState('');
  const session = useRef<Session | null>(null);
  const items = useMemo(() => all.filter(item => item.lang === lang).sort((a, b) => b.createdAt - a.createdAt), [all, lang]);

  useEffect(() => {
    const current: Session = { saving: false, pending: null };
    session.current = current;
    const refresh = async () => {
      if (session.current !== current) return;
      // A snapshot can arrive after a newer list or a successful local edit.
      const edits: Edit[] = [];
      current.pending = edits;
      setLoading(true);
      try {
        const rows: PracticeItem[] = await window.backend.invoke('practice:list');
        if (current.pending !== edits) return;
        if (!Array.isArray(rows)) throw new Error('Could not read the practice inbox.');
        setAll(edits.reduce((snapshot, edit) => edit(snapshot), rows));
        setLoadError('');
      } catch (cause) {
        if (current.pending === edits) setLoadError(message(cause));
      } finally {
        if (current.pending === edits) {
          current.pending = null;
          setLoading(false);
        }
      }
    };
    const unsubscribe = window.backend.on('practice:changed', refresh);
    void refresh();
    return () => {
      session.current = null;
      current.pending = null;
      unsubscribe();
    };
  }, []);

  async function save(run: () => Promise<Edit>): Promise<boolean> {
    const current = session.current;
    if (!current || current.saving) return false;
    current.saving = true;
    setSaving(true);
    setSaveError('');
    try {
      const edit = await run();
      if (session.current !== current) return false;
      current.pending?.push(edit);
      setAll(edit);
      return true;
    } catch (cause) {
      if (session.current === current) setSaveError(message(cause));
      return false;
    } finally {
      current.saving = false;
      if (session.current === current) setSaving(false);
    }
  }

  async function queueTry(input: PracticeSubmission, rowId?: string, lastRequestId?: string): Promise<PracticeItem | null> {
    let item: PracticeItem;
    const saved = await save(async () => {
      const { lang, toEnglish, type, level, attempt, spoken } = input;
      item = rowId
        ? await window.backend.invoke('practice:try', rowId, lastRequestId, { attempt, spoken })
        : await window.backend.invoke('practice:enqueue', {
          lang, toEnglish, type, level,
          sentence: type === 'generate' ? '' : input.sentence,
          attempt: type === 'check' ? attempt : '',
          ...(type === 'check' && spoken !== undefined ? { spoken } : {}),
        });
      if (!item?.id || (rowId && (item.id !== rowId || !item.requestId || item.requestId === lastRequestId))) {
        throw new Error('Could not add the practice request.');
      }
      // An answer or even another retry can reach this window before the save returns.
      return rows => {
        const prior = rows.find(row => row.id === item.id);
        if (prior && (prior.requestId ?? prior.id) !== lastRequestId) return rows;
        if (rowId && !prior) return rows;
        return [item, ...rows.filter(row => row.id !== item.id)];
      };
    });
    if (!saved) return null;
    setQueuedId(item.requestId ?? item.id);
    return item;
  }

  const enqueue = async (input: PracticeSubmission) => !!await queueTry(input);

  const remove = (id: string) => save(async () => {
    if (!await window.backend.invoke('practice:remove', id)) throw new Error('Could not remove the practice request.');
    return rows => rows.filter(row => row.id !== id);
  });

  return { items, otherCount: all.length - items.length, error: saveError || loadError, loading, saving, queuedId, queueTry, enqueue, remove };
}
