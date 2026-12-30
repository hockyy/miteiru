import React, { useMemo, useState } from 'react';
import { CheckCircle2, Clock, ImagePlus, Lock, Users, Wrench } from 'lucide-react';
import type { Draft } from '../../../main/infographic/store';
import { useAppControls } from '../../hooks/useAppControls';
import type { InfographicStudio } from '../../types/infographic';
import { UI_ACTION_BTN, UI_HINT_TEXT, UI_SECTION, UI_SECTION_LABEL } from '../UI';
import { Button } from '../Utils/Button';
import { CopyButton } from '../Utils/CopyButton';

/** The saved source text has the same limit in the store. */
export const MAX_SHEET_SOURCE = 80;
export const sheetLength = (text: string) => Array.from(text.trim()).length;
export const fitsSheet = (text: string) => sheetLength(text) > 0 && sheetLength(text) <= MAX_SHEET_SOURCE;

const kinds: Record<Draft['kind'], string> = { sentence: 'Sentence', word: 'Word', kanji: 'Kanji' };
const chip = 'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-bold';

export function SheetStatus({ draft }: { draft: Draft }) {
  const { raw, issues, requestId } = draft;
  if (requestId) return <span className={`${chip} bg-yellow-100 text-blue-900`}><Clock size={13} aria-hidden="true" /> Waiting for assistant</span>;
  if (raw !== undefined) return <span className={`${chip} bg-rose-100 text-rose-900`}><Wrench size={13} aria-hidden="true" /> Reply needs repair</span>;
  if (issues.length) return <span className={`${chip} bg-amber-100 text-amber-950`}><Wrench size={13} aria-hidden="true" /> {issues.length} to fix</span>;
  return <span className={`${chip} bg-emerald-50 text-emerald-800`}><CheckCircle2 size={13} aria-hidden="true" /> Ready</span>;
}

export function SheetPrivacy({ shared }: { shared: boolean }) {
  return shared
    ? <span className={`${chip} bg-blue-100 text-blue-900`}><Users size={13} aria-hidden="true" /> Shared with assistants</span>
    : <span className={`${chip} text-blue-800`}><Lock size={13} aria-hidden="true" /> Private</span>;
}

export function SheetList({ drafts, numbered, disabled, onOpen }: {
  drafts: Draft[]; numbered?: boolean; disabled: boolean; onOpen: (id: string) => void;
}) {
  return (
    <ul className="divide-y divide-blue-200">
      {drafts.map((draft, index) => (
        <li key={draft.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
          {numbered && <span className="min-w-8 self-start rounded-md bg-yellow-100 px-1.5 py-0.5 text-center text-sm font-extrabold tabular-nums text-blue-900">{index + 1}</span>}
          <div className="min-w-0 flex-1 basis-56 space-y-1">
            <p lang="ja" className="line-clamp-2 font-semibold text-blue-950 [overflow-wrap:anywhere]">{draft.source}</p>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <SheetStatus draft={draft} />
              <SheetPrivacy shared={draft.shared} />
              <span className={UI_HINT_TEXT}>{kinds[draft.kind]} · <time dateTime={new Date(draft.updatedAt).toISOString()}>{new Date(draft.updatedAt).toLocaleString()}</time></span>
            </div>
          </div>
          <Button type="secondary" size="small" className="py-1.5" disabled={disabled}
            aria-label={numbered ? `Open sheet number ${index + 1}, ${draft.source}` : `Open the study sheet for ${draft.source}`}
            onPress={() => onOpen(draft.id)}>Open</Button>
        </li>
      ))}
    </ul>
  );
}

const SHORT_LIST = 4;

/**
 * Saved sheets stay reachable from Read, with or without a selected line. The numbers let a learner ask an
 * assistant for a private sheet without the assistant seeing its text or its id.
 */
export function StudySheets({ studio, visible = true }: { studio: InfographicStudio; visible?: boolean }) {
  const { drafts, loading, busy } = studio;
  const [all, setAll] = useState(false);
  const rows = all ? drafts : drafts.slice(0, SHORT_LIST);
  const foldable = drafts.length > SHORT_LIST;
  const shown = visible && !studio.open;
  const ids = rows.map(({ id }) => id).join(' ');
  // A number means one sheet only while exactly these rows are on screen.
  const { token } = useMemo(() => ({ ids, shown, token: crypto.randomUUID() }), [ids, shown]);
  useAppControls(!shown ? null : {
    scope: 'sheets',
    state: { token, first: rows.length ? 1 : null, last: rows.length || null, more: drafts.length > rows.length, expanded: all && foldable },
    actions: {
      open: !busy && rows.length > 0 && {
        label: 'Open one saved study sheet by the number the learner sees beside it. A private sheet keeps its text in the window. '
          + 'If token is rejected, the list has changed: inspect and check the number with the learner again.',
        args: { token: { type: 'string', enum: [token] }, number: { type: 'integer', minimum: 1, maximum: rows.length } },
        run: async ({ number }) => {
          if (!await studio.select(rows[number - 1].id)) throw new Error('That study sheet did not open. Check Miteiru.');
        },
      },
      expand: foldable && !all && { label: 'Show every saved study sheet in this list.', run: () => setAll(true) },
      collapse: foldable && all && { label: 'Show only the first study sheets in this list.', run: () => setAll(false) },
    },
  });
  return (
    <section aria-labelledby="study-sheets" className={UI_SECTION}>
      <div className={`${UI_SECTION_LABEL} flex flex-wrap items-center justify-between gap-2`}>
        <h2 id="study-sheets" className="flex items-center gap-2 text-sm font-bold">
          <ImagePlus size={17} aria-hidden="true" className="text-blue-700" /> Study sheets
          {drafts.length > 0 && <span className="text-xs font-bold tabular-nums text-blue-800">{drafts.length}</span>}
        </h2>
        <Button type="secondary" size="small" className="py-1.5" disabled={!!busy} onPress={() => void studio.begin()}>New sheet</Button>
      </div>
      {drafts.length > 0
        ? <SheetList drafts={rows} numbered disabled={!!busy} onOpen={id => void studio.select(id)} />
        : <p className="p-3 text-sm leading-relaxed text-blue-900">
          {loading ? 'Loading your sheets…' : 'Turn a sentence, word or kanji into a picture you can keep on your phone. Sheets are saved on this computer.'}
        </p>}
      {foldable && <div className="border-t border-blue-200 p-2 text-center">
        <button type="button" className={UI_ACTION_BTN} aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${drafts.length}`}
        </button>
      </div>}
    </section>
  );
}

export const requestText = (requestId: string) => `Please work on my waiting Miteiru study sheet. Call infographic_schema for the format, `
  + `then list_infographic_requests with the id ${requestId}, and reply with answer_infographic_request using the same id.`;

/** The Inbox lists every sheet an assistant can read, so the learner can see and withdraw it. */
export function SharedSheets({ studio }: { studio: InfographicStudio }) {
  const shared = studio.drafts.filter(draft => draft.shared);
  if (!shared.length) return null;
  const waiting = shared.filter(draft => draft.requestId);
  return (
    <section aria-labelledby="shared-sheets" className={UI_SECTION}>
      <h2 id="shared-sheets" className={`${UI_SECTION_LABEL} flex items-center gap-2 @min-[540px]:px-5`}>
        <ImagePlus size={17} aria-hidden="true" className="text-blue-700" /> Study sheets
      </h2>
      <div className="flex flex-wrap items-center gap-2 border-b border-blue-200 bg-blue-50 px-3 py-2.5 @min-[540px]:px-5">
        <p className="min-w-0 flex-1 basis-64 text-sm leading-relaxed text-blue-900">
          Connected assistants can read and edit these. Open one to make it private again.
        </p>
        {waiting.length > 0 && <CopyButton label="Copy request for assistant"
          text={waiting.length === 1 ? requestText(waiting[0].requestId!)
            : 'Please work on my waiting Miteiru study sheets. Call infographic_schema for the format, then list_infographic_requests with a limit of 50, and reply to each one with answer_infographic_request.'}
          className="border-blue-200 bg-white font-semibold text-blue-800 hover:bg-yellow-100" />}
      </div>
      <SheetList drafts={[...waiting, ...shared.filter(draft => !draft.requestId)]} disabled={!!studio.busy} onOpen={id => void studio.select(id)} />
    </section>
  );
}
