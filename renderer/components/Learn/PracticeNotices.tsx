import React, { useState } from 'react';
import { LoaderCircle, X } from 'lucide-react';
import { UI_ACTION_BTN } from '../UI';
import { Button } from '../Utils/Button';

const box = 'flex flex-wrap items-center gap-2 rounded-xl border p-3 text-sm';

function SaveAgain({onSave}: { onSave: () => Promise<boolean> }) {
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const save = async () => {
    setSaving(true);
    setFailed(!await onSave());
    setSaving(false);
  };
  return (
    <div role="alert" className={`${box} border-red-200 bg-red-50 text-red-900`}>
      <p className="min-w-0 flex-1 basis-60">
        <strong>Not saved.</strong> {failed ? 'If this keeps happening, free some disk space or remove old records in History.'
          : 'Miteiru is holding your paid result, but closing the app would lose it.'} Saving again is free.
      </p>
      <Button size="small" disabled={saving} onPress={() => void save()}>Save again</Button>
    </div>
  );
}

/** A paid result outlives the card that asked for it, so these follow the learner through Practice, Inbox and History. */
export function PracticeNotices({running, saveFailed, notice, noticeFailed, onSave, onHistory, onDismiss}: {
  /** A paid request is still running for a card that is not on screen. */
  running: boolean;
  saveFailed: boolean; onSave: () => Promise<boolean>;
  /** How a request ended after its card was left. */
  notice: string; noticeFailed: boolean;
  /** Absent while History is already open. */
  onHistory?: () => void;
  onDismiss: () => void;
}) {
  return <>
    {saveFailed && <SaveAgain onSave={onSave} />}
    {running && <p role="status" className={`${box} border-blue-200 bg-white text-blue-900`}>
      <LoaderCircle size={16} className="shrink-0 text-blue-700 motion-safe:animate-spin" aria-hidden="true" />
      <span className="min-w-0 flex-1">An OpenRouter request is still running. Its result will be saved to History.</span>
    </p>}
    {notice && <div role={noticeFailed ? 'alert' : 'status'}
      className={`${box} ${noticeFailed ? 'border-red-200 bg-red-50 text-red-900' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>
      <p className="min-w-0 flex-1 basis-48">{noticeFailed && <strong>An OpenRouter request failed. </strong>}{notice}</p>
      {onHistory && (!noticeFailed || /history/i.test(notice)) && <Button type="secondary" size="small" onPress={onHistory}>Open History</Button>}
      <button type="button" className={UI_ACTION_BTN} aria-label="Dismiss" onClick={onDismiss}><X size={14} aria-hidden="true" /></button>
    </div>}
  </>;
}
