import React, { useState } from 'react';
import { CheckCircle2, Clock, Trash2 } from 'lucide-react';
import type { PracticeItem } from '../../../main/mcp/practiceInbox';
import type { usePracticeInbox } from '../../hooks/usePracticeInbox';
import { getPracticeLanguages } from '../../utils/translationPractice';
import { UI_ACTION_BTN, UI_SECTION } from '../UI';
import { Button } from '../Utils/Button';
import { CopyButton } from '../Utils/CopyButton';

export type InboxState = ReturnType<typeof usePracticeInbox>;
const assistantRequest = 'Please check my Miteiru practice inbox. Call list_practice_requests, then use answer_practice_request for each pending exercise. Include the word mappings and explain the edits.';

export function PracticeInbox({inbox, onOpen, onOpenSettings}: {
  inbox: InboxState; onOpen: (item: PracticeItem) => void; onOpenSettings: () => void;
}) {
  const [removing, setRemoving] = useState('');
  return (
    <section className={`${UI_SECTION} divide-y divide-blue-100`}>
      <div className="space-y-2 bg-blue-50/50 p-4">
        <h2 className="font-extrabold">Assistant inbox</h2>
        <p className="text-sm text-slate-700">
          Keep Miteiru open and ask Astra or another connected MCP assistant to check your inbox.
          Only requests you queue are shared. Replies appear here automatically.
        </p>
        <div className="flex flex-wrap gap-2">
          <CopyButton text={assistantRequest} label="Copy request for assistant" />
          <Button size="small" type="secondary" onPress={onOpenSettings}>Connection settings</Button>
        </div>
        {inbox.otherCount > 0 && <p className="text-xs text-slate-600">
          {inbox.otherCount} more in other languages. Switch languages on Home to review or remove them.
        </p>}
      </div>
      {!inbox.items.length && <p role="status" className="p-5 text-sm text-slate-600">
        {inbox.loading ? 'Loading inbox…' : 'No requests for this language yet. Choose Assistant inbox in Practice to add one.'}
      </p>}
      {inbox.items.map(item => {
        const pair = getPracticeLanguages(item.lang, item.toEnglish);
        const ready = item.generated || item.feedback;
        return <div key={item.id} className="flex flex-wrap items-center gap-3 p-4">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
              {ready ? <span className="flex items-center gap-1 text-emerald-800"><CheckCircle2 size={14} /> Ready</span>
                : <span className="flex items-center gap-1 text-amber-800"><Clock size={14} /> Waiting</span>}
              {pair?.source} → {pair?.target} · {item.type === 'map' ? 'Word by word' : item.type === 'check' ? 'Review' : 'Sentence'}
              <span className="font-normal text-slate-600">{new Date(item.createdAt).toLocaleString()}</span>
            </div>
            <p className="line-clamp-2 font-semibold [overflow-wrap:anywhere]">
              {item.generated || item.sentence || `${item.level} sentence request`}
            </p>
            {item.attempt && <p className="line-clamp-1 text-sm text-slate-700">{item.attempt}</p>}
          </div>
          {removing === item.id ? <>
            <button type="button" className={UI_ACTION_BTN} onClick={() => setRemoving('')}>Keep</button>
            <Button type="danger" size="small" disabled={inbox.saving} onPress={() => void inbox.remove(item.id)}>Remove</Button>
          </> : <>
            {ready && <Button size="small" onPress={() => onOpen(item)}>{item.feedback ? 'Review' : 'Translate'}</Button>}
            <button type="button" aria-label="Remove request" className={UI_ACTION_BTN} onClick={() => setRemoving(item.id)}>
              <Trash2 size={14} />
            </button>
          </>}
        </div>;
      })}
    </section>
  );
}
