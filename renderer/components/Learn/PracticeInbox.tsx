import React, { useState } from 'react';
import { CheckCircle2, Clock, Ear, History, Trash2 } from 'lucide-react';
import type { PracticeItem } from '../../../main/mcp/practiceInbox';
import type { usePracticeInbox } from '../../hooks/usePracticeInbox';
import { useAppControls } from '../../hooks/useAppControls';
import { canOpenPracticeItem } from '../../hooks/useTranslationPractice';
import { getPracticeLanguages } from '../../utils/translationPractice';
import { UI_ACTION_BTN, UI_HINT_TEXT, UI_SECTION, UI_SECTION_LABEL } from '../UI';
import { Button } from '../Utils/Button';
import { CopyButton } from '../Utils/CopyButton';
import { SentAnswers } from './PracticeTryCard';

export type InboxState = ReturnType<typeof usePracticeInbox>;
const assistantRequest = 'Please check my Miteiru practice inbox. Call list_practice_requests, then use answer_practice_request for each pending exercise. Include the word mappings and explain the edits.';
export const isWaiting = (item: PracticeItem) => !item.generated && !item.feedback;
// Replies are kept until the learner removes them. Only the newest stay here, and History pages through the rest.
const RECENT_REPLIES = 50;

export function PracticeInbox({inbox, onOpen, onRemoved, onOpenSettings, onHistory, visible = true, hasDraft}: {
  inbox: InboxState; onOpenSettings: () => void; onHistory: () => void;
  /** `approved` when the learner has already agreed that this may replace an unsaved draft. */
  onOpen: (item: PracticeItem, approved?: boolean) => void;
  /** The card behind this view may still show what was removed. */
  onRemoved: (id: string) => void;
  visible?: boolean; hasDraft?: (direction: boolean) => boolean;
}) {
  const [removing, setRemoving] = useState('');
  const locked = inbox.saving;
  const replies = inbox.items.filter(item => !isWaiting(item));
  const older = new Set(replies.slice(RECENT_REPLIES));
  const rows = inbox.items.filter(item => !older.has(item));
  // Counts and ids only. The request id finds one waiting reply, even after the assistant reconnects.
  const items = rows.map(({id, requestId = id, type, toEnglish, generated, feedback, earlier = []}) => {
    const ready = !!(generated || feedback);
    return { id, type, toEnglish, ready, tries: type === 'check' ? earlier.length + 1 : 0, ...(!ready && { requestId }) };
  });
  // A waiting check holds an answer and its earlier reviews. A waiting sentence or word map has nothing to show yet.
  const openable = rows.filter(canOpenPracticeItem).map(item => item.id);
  const removalPending = items.some(item => item.id === removing);
  const remove = async (id: string) => { if (await inbox.remove(id)) onRemoved(id); };
  useAppControls(!visible ? null : {
    scope: 'inbox',
    state: {
      items, queuedId: inbox.queuedId || null, loading: inbox.loading, saving: inbox.saving, failed: !!inbox.error, removalPending,
    },
    actions: {
      open: !locked && !removalPending && openable.length > 0 && {
        label: 'Open a ready sentence or review in Practice, or resume a check that is still waiting (ready: false).',
        args: { id: { type: 'string', enum: openable } },
        confirm: hasDraft ? ({id}) => {
          const item = items.find(row => row.id === id);
          if (item && hasDraft(item.toEnglish)) return 'Open this card? It may replace an unsaved draft in Practice.';
        } : undefined,
        run: ({id}) => {
          const item = rows.find(row => row.id === id);
          if (!item || !canOpenPracticeItem(item)) throw new Error('The practice reply is not ready.');
          onOpen(item, true);
        },
      },
      requestRemoval: !locked && !removalPending && items.length > 0 && {
        label: 'Show the removal decision in Inbox. Only the learner can approve removal.',
        args: { id: { type: 'string', enum: items.map(item => item.id) } },
        run: ({id}) => setRemoving(id),
      },
    },
  });
  return (
    <section className={`${UI_SECTION} divide-y divide-blue-200`}>
      <div className="space-y-2.5 bg-blue-50 pb-3 @min-[540px]:pb-5">
        <h2 className={`${UI_SECTION_LABEL} @min-[540px]:px-5`}>Assistant inbox</h2>
        <p className="px-3 text-sm leading-relaxed text-blue-900 @min-[540px]:px-5">
          Keep Miteiru open and ask Astra or another connected MCP assistant to check your inbox.
          Only requests you queue are shared. Replies appear here automatically.
        </p>
        <div className="flex flex-wrap gap-2 px-3 @min-[540px]:px-5">
          <CopyButton text={assistantRequest} label="Copy request for assistant"
            className="border-blue-200 bg-white font-semibold text-blue-800 hover:bg-yellow-100" />
          <Button size="small" type="secondary" onPress={onOpenSettings}>Connection settings</Button>
          <Button size="small" type="secondary" disabled={locked} onPress={onHistory}><History size={15} aria-hidden="true" /> History</Button>
        </div>
        {inbox.otherCount > 0 && <p className={`${UI_HINT_TEXT} px-3 @min-[540px]:px-5`}>
          {inbox.otherCount} more in other languages. Switch languages on Home to review or remove them.
        </p>}
      </div>
      {!inbox.items.length && <p role="status" className="p-5 text-sm text-blue-800">
        {inbox.loading ? 'Loading inbox…' : 'No requests for this language yet. Choose Assistant inbox in Practice to add one.'}
      </p>}
      {rows.map(item => {
        const pair = getPracticeLanguages(item.lang, item.toEnglish);
        const ready = item.generated || item.feedback;
        const tries = (item.earlier?.length ?? 0) + 1;
        const sent = [...(item.earlier ?? []), ...(item.superseded ?? [])].sort((a, b) => a.createdAt - b.createdAt);
        return <div key={item.id} className="grid gap-2 p-3 @min-[540px]:grid-cols-[minmax(0,1fr)_auto] @min-[540px]:items-center @min-[540px]:gap-4 @min-[540px]:p-5">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-bold">
              <span role="status">
                {ready ? <span className="flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-1 text-emerald-800">
                  <CheckCircle2 size={14} aria-hidden="true" /> Ready
                </span> : <span className="flex items-center gap-1 rounded-md bg-yellow-100 px-2 py-1 text-blue-900">
                  <Clock size={14} aria-hidden="true" /> Waiting
                </span>}
              </span>
              {tries > 1 && <span className="rounded-md bg-blue-100 px-2 py-1 tabular-nums text-blue-900">{tries} tries</span>}
              <span>{pair?.source} → {pair?.target} · {item.type === 'map' ? 'Word by word' : item.type === 'check' ? 'Review' : 'Sentence'}</span>
            </div>
            <p className="line-clamp-2 font-semibold" lang={item.toEnglish && (item.generated || item.sentence) ? item.lang : 'en'}>
              {item.generated || item.sentence || `${item.level} sentence request`}
            </p>
            {item.attempt && <p className="line-clamp-1 text-sm text-blue-900" lang={item.toEnglish ? 'en' : item.lang}>
              {item.spoken && <><Ear size={14} className="mr-1 inline align-[-2px] text-blue-700" aria-hidden="true" /><span className="sr-only" lang="en">Heard: </span></>}
              {item.attempt}
            </p>}
            <p className={UI_HINT_TEXT}>{new Date(item.createdAt).toLocaleString()}</p>
            {sent.length > 0 && <details className="text-sm">
              <summary className="w-fit cursor-pointer rounded-sm font-bold text-blue-800 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">
                Earlier answers ({sent.length})
              </summary>
              <SentAnswers answers={sent} lang={item.toEnglish ? 'en' : item.lang} />
            </details>}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {removing === item.id ? <>
              <span className="text-xs font-bold text-red-800">{sent.length ? `Remove this sentence and all ${sent.length + 1} answers?` : 'Remove request?'}</span>
              <button type="button" className={UI_ACTION_BTN} disabled={locked} onClick={() => setRemoving('')}>Keep</button>
              <Button type="danger" size="small" disabled={locked} onPress={() => void remove(item.id)}>Remove</Button>
            </> : <>
              {canOpenPracticeItem(item) && <Button size="small" type={ready ? 'primary' : 'secondary'} disabled={locked} onPress={() => onOpen(item)}>
                {item.feedback ? 'Review' : item.generated ? 'Translate' : 'Resume'}
              </Button>}
              <button type="button" aria-label="Remove request" className={UI_ACTION_BTN} disabled={locked} onClick={() => setRemoving(item.id)}>
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </>}
          </div>
        </div>;
      })}
      {older.size > 0 && <div className="flex flex-wrap items-center gap-2 bg-blue-50 p-3 text-sm text-blue-900 @min-[540px]:px-5">
        <p className="min-w-0 flex-1 basis-60">This shows your {RECENT_REPLIES} newest replies. {older.size} older {older.size === 1 ? 'one is' : 'ones are'} in History.</p>
        <Button size="small" type="secondary" disabled={locked} onPress={onHistory}>Open History</Button>
      </div>}
    </section>
  );
}
