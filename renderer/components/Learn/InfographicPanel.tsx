/** Edit, preview and save one study sheet. Native prompts in the studio guard sharing, paid calls and lost edits. */
import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ImagePlus, LoaderCircle, Plus, Sparkles, Trash2, Users, Wrench, X } from 'lucide-react';
import type { Draft } from '../../../main/infographic/store';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import type { InfographicStudio } from '../../types/infographic';
import { UI_FIELD_INPUT, UI_HEADER_COLORS, UI_HINT_TEXT, UI_SECTION, UI_SECTION_LABEL, UI_SELECT, UI_TEXTAREA } from '../UI';
import { Button } from '../Utils/Button';
import { CopyButton } from '../Utils/CopyButton';
import { InfographicForm } from './InfographicForm';
import { InfographicPicture, InfographicPreview, type SheetProps } from './InfographicPreview';
import { fitsSheet, MAX_SHEET_SOURCE, requestText, sheetLength, SheetList, SheetPrivacy, SheetStatus } from './InfographicSheets';

const progress: Record<string, string> = {
  create: 'Creating the sheet…', open: 'Opening the sheet…', save: 'Saving…', generate: 'OpenRouter is writing. This can take a minute…',
  picture: 'Adding the picture…', remove: 'Deleting the sheet…', export: 'Saving the picture…',
};

function Notice({ message, children }: { message: string; children?: React.ReactNode }) {
  // Declining a prompt is the learner's own choice, not a failure.
  const declined = /^(Cancelled|No picture selected)/.test(message);
  return (
    <div role={declined ? 'status' : 'alert'} className={`flex flex-wrap items-center gap-2 rounded-xl border p-3 text-sm [overflow-wrap:anywhere] ${declined
      ? 'border-yellow-200 bg-yellow-100 text-blue-950' : 'border-red-200 bg-red-50 text-red-900'}`}>
      <span className="min-w-0 flex-1">{message}</span>{children}
    </div>
  );
}

function NewSheet({ studio }: { studio: InfographicStudio }) {
  const [source, setSource] = useState('');
  const [kind, setKind] = useState<Draft['kind'] | ''>('');
  const length = sheetLength(source);
  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 p-3 @min-[540px]:p-5">
      <form className={UI_SECTION} onSubmit={event => {
        event.preventDefault();
        if (fitsSheet(source) && !studio.busy) void studio.create(source.trim(), kind || undefined);
      }}>
        <h3 className={UI_SECTION_LABEL}>New study sheet</h3>
        <div className="space-y-4 p-3 @min-[540px]:p-5">
          <div>
            <label htmlFor="sheet-source" className="block text-sm font-extrabold text-blue-900">Japanese sentence, word or kanji</label>
            <input id="sheet-source" type="text" lang="ja" autoComplete="off" className={`${UI_FIELD_INPUT} mt-1.5 text-lg`} value={source}
              aria-describedby="sheet-source-hint" aria-invalid={length > MAX_SHEET_SOURCE} placeholder="部屋が散らかっている。"
              onChange={event => setSource(event.target.value)} />
            <p id="sheet-source-hint" className={`${UI_HINT_TEXT} mt-1 tabular-nums ${length > MAX_SHEET_SOURCE ? 'font-bold text-red-800' : ''}`}>
              {length} of {MAX_SHEET_SOURCE} characters{length > MAX_SHEET_SOURCE && '. Shorten it to fit one sheet.'}
            </p>
          </div>
          <fieldset>
            <legend className="text-sm font-extrabold text-blue-900">Layout</legend>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {([['', 'Choose for me'], ['sentence', 'Sentence'], ['word', 'Word'], ['kanji', 'One kanji']] as const).map(([value, label]) => (
                <label key={value} className="flex cursor-pointer items-center gap-2 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-sm font-bold text-blue-900 hover:bg-yellow-100 has-[:checked]:border-yellow-300 has-[:checked]:bg-yellow-100 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-blue-500">
                  <input type="radio" name="sheet-kind" value={value} checked={kind === value} onChange={() => setKind(value)} className="accent-blue-700" /> {label}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className={`${UI_HINT_TEXT} min-w-0 flex-1 basis-56 leading-relaxed`}>
              Private and saved on this computer. Miteiru fills in what its Japanese dictionary knows.
            </p>
            <button type="submit" className="miteiru-btn miteiru-btn--primary miteiru-btn--medium" disabled={!!studio.busy || !fitsSheet(source)}>Create sheet</button>
          </div>
        </div>
      </form>
      {studio.drafts.length > 0 && <section aria-label="Saved sheets" className={UI_SECTION}>
        <h3 className={UI_SECTION_LABEL}>Your sheets</h3>
        <SheetList drafts={studio.drafts} disabled={!!studio.busy} onOpen={id => void studio.select(id)} />
      </section>}
    </div>
  );
}

export function Assist({ studio, draft }: SheetProps) {
  const { busy, dirty, canGenerate } = studio;
  const [instruction, setInstruction] = useState('');
  const [includeFixes, setIncludeFixes] = useState(true);
  const count = draft.issues.length;
  const disabled = !!busy || dirty;
  const send = async (work: InfographicStudio['request']) => {
    if (await work(instruction.trim() || undefined, count > 0 && includeFixes)) setInstruction('');
  };
  if (draft.requestId) {
    return (
      <section aria-labelledby="sheet-assist" className={UI_SECTION}>
        <h3 id="sheet-assist" className={`${UI_SECTION_LABEL} flex items-center gap-2`}>
          <Users size={16} aria-hidden="true" className="text-blue-700" /> Waiting for your assistant
        </h3>
        <div className="space-y-2.5 p-3 text-sm leading-relaxed text-blue-950">
          {draft.instruction && <p>You asked for: <q>{draft.instruction}</q></p>}
          {draft.includeFixes && <p>Your assistant also received the list of pending fixes.</p>}
          <p>The reply will replace the text on this sheet. Saving an edit first withdraws the request.</p>
          <CopyButton text={requestText(draft.requestId)} label="Copy request for assistant"
            className="border-blue-200 bg-white font-semibold text-blue-800 hover:bg-yellow-100" />
        </div>
      </section>
    );
  }
  return (
    <section aria-labelledby="sheet-assist" className={UI_SECTION}>
      <h3 id="sheet-assist" className={`${UI_SECTION_LABEL} flex items-center gap-2`}>
        <Sparkles size={16} aria-hidden="true" className="text-blue-700" /> {draft.good ? 'Change it with AI' : 'Fill it in with AI'}
      </h3>
      <div className="space-y-2.5 p-3">
        <label className="block text-xs font-bold text-blue-900">
          What should it add or change? <span className="font-medium">Optional</span>
          <textarea rows={2} maxLength={2000} className={`${UI_FIELD_INPUT} mt-1 block resize-y`} value={instruction} disabled={disabled}
            placeholder="Explain the て form and keep the notes short." onChange={event => setInstruction(event.target.value)} />
        </label>
        {count > 0 && <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-sm text-amber-950">
          <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-blue-700" checked={includeFixes}
            disabled={disabled} onChange={event => setIncludeFixes(event.target.checked)} />
          <span><strong>Include pending fixes ({count})</strong>
            <span className="block text-xs leading-relaxed">{draft.raw !== undefined
              ? 'Ask for valid JSON from the saved fields. The broken reply stays out of the prompt.'
              : 'Ask AI to fix the highlighted fields along with any changes you enter above.'}</span>
          </span>
        </label>}
        <div className="flex flex-wrap gap-2">
          <Button size="small" className="py-1.5" disabled={disabled} onPress={() => void send(studio.request)}>Ask assistant</Button>
          {canGenerate && <Button type="secondary" size="small" className="py-1.5" disabled={disabled} onPress={() => void send(studio.generate)}>Generate with OpenRouter</Button>}
        </div>
        <p className={`${UI_HINT_TEXT} leading-relaxed`}>
          {dirty ? 'Save your edits first, so AI works from the latest version.'
            : `Sends this sheet’s text, never its picture. Asking an assistant also shares the sheet until you make it private.${canGenerate ? ' OpenRouter charges your account.' : ''}`}
        </p>
      </div>
    </section>
  );
}

/** A reply that isn't valid JSON never touches the sheet. Fix its text here, or drop it. */
function RepairReply({ studio, draft }: SheetProps) {
  const [text, setText] = useState(draft.raw ?? '');
  const edit = (next: string) => { setText(next); studio.setDirty(next !== draft.raw); };
  const drop = async () => {
    studio.setDirty(false);
    if (!await studio.commit({ op: 'restore' })) studio.setDirty(text !== draft.raw);
  };
  return (
    <section aria-labelledby="sheet-repair" className={UI_SECTION}>
      <h3 id="sheet-repair" className={`${UI_SECTION_LABEL} flex items-center gap-2`}>
        <Wrench size={16} aria-hidden="true" className="text-blue-700" /> Repair the last reply
      </h3>
      <div className="space-y-3 p-3">
        <p className="text-sm leading-relaxed text-blue-950">This reply isn’t valid JSON, so it hasn’t changed your sheet. Fix the text below, or keep the version you had.</p>
        <ul id="sheet-repair-issues" className="space-y-1 text-sm font-semibold text-red-900">
          {draft.issues.map((issue, index) => <li key={index}>{issue.message} <span className="font-medium">Expected {issue.expected}.</span></li>)}
        </ul>
        <textarea aria-label="Reply text" aria-describedby="sheet-repair-issues" rows={14} spellCheck={false} disabled={!!studio.busy}
          className={`${UI_TEXTAREA} block font-mono text-xs leading-relaxed`} value={text} onChange={event => edit(event.target.value)} />
        <div className="flex flex-wrap gap-2">
          <Button size="small" className="py-1.5" disabled={!!studio.busy || !text.trim()} onPress={() => void studio.commit({ op: 'candidate', raw: text })}>Save repaired reply</Button>
          <Button type="secondary" size="small" className="py-1.5" disabled={!!studio.busy} onPress={() => void drop()}>Keep my version</Button>
        </div>
      </div>
    </section>
  );
}

function EditSheet({ studio, draft }: SheetProps) {
  const { busy, dirty } = studio;
  const { issues } = draft;
  return (
    <div className="mx-auto max-w-3xl space-y-3 p-3 @min-[540px]:p-4">
      <Assist key={draft.id} studio={studio} draft={draft} />
      {draft.raw !== undefined ? <RepairReply key={`${draft.id}/${draft.revision}`} studio={studio} draft={draft} /> : <>
        {issues.length > 0 && <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
          <p role="status" className="min-w-0 flex-1 basis-56 font-semibold">
            {issues.length === 1 ? '1 field needs a fix' : `${issues.length} fields need a fix`} before you can save the picture.
          </p>
          {draft.good && <Button type="secondary" size="small" disabled={!!busy || dirty} onPress={() => void studio.commit({ op: 'restore' })}>Go back to the last working version</Button>}
        </div>}
        {/* The form follows new revisions itself, so saving never costs the learner their place. */}
        <InfographicForm key={draft.id} content={draft.candidate} issues={issues} disabled={!!busy} onDirty={studio.setDirty}
          onSave={next => studio.commit({ op: 'candidate', raw: JSON.stringify(next) })} />
      </>}
      <InfographicPicture key={`picture/${draft.id}`} studio={studio} draft={draft} />
      <div className="flex justify-end">
        <Button type="secondary" size="small" className="py-1.5" disabled={!!busy || dirty} onPress={() => void studio.remove()}>
          <Trash2 size={14} aria-hidden="true" /> Delete this sheet
        </Button>
      </div>
    </div>
  );
}

const tabs = [['edit', 'Edit'], ['preview', 'Preview']] as const;

function Studio({ studio }: { studio: InfographicStudio }) {
  const { draft, drafts, busy, dirty, error } = studio;
  const [tab, setTab] = useState<'edit' | 'preview'>('edit');
  const dialogRef = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  const editing = useRef<HTMLElement | null>(null);
  const composing = useRef(false);
  const titleId = useId();

  // Making the page inert drops its focus, so remember the button before that happens.
  useLayoutEffect(() => { opener.current = document.activeElement; }, []);
  // Esc also cancels a kana conversion. That must not close the sheet being typed.
  useDialogFocus(dialogRef, { onEscape: () => {
    if (composing.current) return;
    if (busy === 'generate') studio.cancel();
    else studio.close();
  } });
  useEffect(() => {
    // A button that disables itself leaves focus on the page. Study's shortcuts must not run behind the dialog.
    const hold = (event: KeyboardEvent) => { if (event.target === document.body) event.stopPropagation(); };
    window.addEventListener('keydown', hold, true);
    return () => {
      window.removeEventListener('keydown', hold, true);
      if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (document.activeElement !== document.body && document.activeElement !== dialog) return;
    // Saving disables the field being edited, which drops focus. Go back to it once it works again.
    const field = editing.current;
    if (!busy && field?.isConnected && !field.matches(':disabled')) field.focus({ preventScroll: true });
    else dialog?.focus({ preventScroll: true });
  }, [busy, draft]);

  const column = 'min-h-0 flex-1 overflow-y-auto';
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-blue-950/60 backdrop-blur-sm sm:p-4">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}
        onKeyDown={event => event.stopPropagation()}
        onFocusCapture={event => { if (event.target !== dialogRef.current) editing.current = event.target as HTMLElement; }}
        onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }}
        className="@container flex h-full w-full max-w-[1400px] flex-col overflow-hidden bg-blue-50 text-blue-950 shadow-2xl outline-none sm:rounded-2xl sm:border sm:border-blue-200 [&_button:enabled]:cursor-pointer">
        <header className={`${UI_HEADER_COLORS} flex flex-wrap items-center gap-2 px-3 py-2 @min-[700px]:px-4`}>
          <h2 id={titleId} className="flex items-center gap-2 text-base font-extrabold">
            <ImagePlus size={18} aria-hidden="true" className="text-blue-700" /> Study sheet
          </h2>
          {drafts.length > 0 && <select aria-label="Saved sheets" value={draft?.id ?? ''} disabled={!!busy}
            onChange={event => { if (event.target.value) void studio.select(event.target.value); }}
            className={`${UI_SELECT} order-last w-full text-sm font-semibold @min-[560px]:order-none @min-[560px]:w-56`}>
            {!draft && <option value="">New sheet</option>}
            {drafts.map(({ id, source }) => <option key={id} value={id} lang="ja">{source}</option>)}
          </select>}
          {draft && <Button type="secondary" size="small" className="py-1.5" disabled={!!busy} onPress={() => void studio.begin()}>
            <Plus size={14} aria-hidden="true" /> New
          </Button>}
          <Button type="secondary" size="small" className="ml-auto py-1.5" disabled={!!busy} onPress={studio.close}>
            <X size={15} aria-hidden="true" /> Close
          </Button>
        </header>
        {draft && <div className="flex flex-wrap items-center gap-2 border-b border-blue-200 bg-white px-3 py-2 @min-[700px]:px-4">
          <SheetStatus draft={draft} />
          {dirty && <span className="rounded-md bg-yellow-100 px-2 py-0.5 text-xs font-bold text-blue-900">Unsaved edits</span>}
          <span className="ml-auto flex flex-wrap items-center gap-2">
            <SheetPrivacy shared={draft.shared} />
            <Button type="secondary" size="small" disabled={!!busy || dirty}
              title={draft.shared ? 'Connected assistants can read and edit this sheet. Its picture stays on this computer.' : 'Let connected assistants read and edit this sheet. Its picture stays on this computer.'}
              onPress={() => void studio.commit({ op: 'share', shared: !draft.shared })}>
              {draft.shared ? 'Make private' : 'Share with assistants'}
            </Button>
          </span>
        </div>}
        {(error || busy) && <div className="border-b border-blue-200 bg-white p-2">
          {error ? <Notice message={error} /> : <div className="flex flex-wrap items-center gap-2 px-1 py-1 text-sm font-bold text-blue-900">
            <LoaderCircle size={16} className="motion-safe:animate-spin" aria-hidden="true" />
            <p role="status" className="min-w-0 flex-1">{progress[busy!] ?? 'Working…'}</p>
            {busy === 'generate' && <Button type="secondary" size="small" onPress={studio.cancel}>Cancel</Button>}
          </div>}
        </div>}
        {!draft ? <div className={column}><NewSheet studio={studio} /></div> : <>
          <div role="group" aria-label="Show" className="flex gap-1 border-b border-blue-200 bg-white p-1.5 @min-[860px]:hidden">
            {tabs.map(([id, label]) => <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}
              className="flex-1 rounded-lg px-3 py-1.5 text-sm font-extrabold text-blue-900 hover:bg-yellow-100 focus-visible:outline-blue-600 aria-pressed:bg-blue-700 aria-pressed:text-white">{label}</button>)}
          </div>
          <div className="flex min-h-0 flex-1 @min-[860px]:grid @min-[860px]:grid-cols-[minmax(0,1fr)_minmax(340px,420px)] @min-[860px]:grid-rows-[minmax(0,1fr)]">
            <section aria-label="Edit" className={`${column} ${tab === 'edit' ? '' : 'hidden'} @min-[860px]:block`}><EditSheet studio={studio} draft={draft} /></section>
            <section aria-label="Preview" className={`${column} ${tab === 'preview' ? '' : 'hidden'} @min-[860px]:block @min-[860px]:border-l @min-[860px]:border-blue-200`}>
              <InfographicPreview studio={studio} draft={draft} />
            </section>
          </div>
        </>}
      </div>
    </div>
  );
}

export function InfographicPanel({ studio }: { studio: InfographicStudio }) {
  if (studio.open) return <Studio studio={studio} />;
  // Sheets can also be started from Grammar, where Read and its list are out of sight.
  return studio.error && <div className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-xl shadow-lg">
    <Notice message={studio.error}><Button type="secondary" size="small" onPress={studio.close}>Dismiss</Button></Notice>
  </div>;
}
