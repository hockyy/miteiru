import {useCallback, useEffect, useRef, useState} from 'react';
import {invoke} from '@tauri-apps/api/core';
import {validateInfographic, type InfographicContent} from '../../main/infographic/model';
import type {Draft, DraftChange} from '../../main/infographic/store';
import type {InfographicOptions, InfographicStudio} from '../types/infographic';
import {exportInfographic, importInfographicImage, type InfographicExport} from '../platform/infographicMedia';
import {generateInfographic} from '../utils/infographicGeneration';
import {infographicFromPractice, practiceSheetText} from '../utils/infographicReview';
import type {PracticeFeedback} from '../utils/translationPractice';
import {useInfographicCanvas} from './useInfographicCanvas';
import {useInfographicControls} from './useInfographicControls';

const ask = (message: string) => window.confirm(message);
const sharing = 'Share this study draft and its edits with connected assistants until you turn sharing off? Pictures stay local.';
const paid = 'Send the current study text and instruction to OpenRouter for a paid generation? The reply will update this draft.';
const pending = 'Replace the pending assistant request? A late answer will no longer apply.';
const changed = 'This draft changed while you were editing. Reopen the latest revision before saving.';
const discard = 'Discard the changes you have not saved in the infographic editor?';
const consent = (question: string) => { if (!ask(question)) throw new Error('Cancelled. The draft was not changed.'); };

export function useStudyInfographics(options: InfographicOptions): InfographicStudio {
  const {lang, selectedLine, openRouterApiKey, openRouterModel} = options;
  const enabled = lang === 'ja' && typeof window !== 'undefined' && window.miteiru?.platform === 'win32';
  const [open, setOpen] = useState(false);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dirty, setChanged] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [output, setOutput] = useState<{draft: Draft; file: InfographicExport} | null>(null);
  const unsaved = useRef(false);
  const request = useRef<AbortController | null>(null);
  const refreshId = useRef(0);
  const setDirty = useCallback((value: boolean) => { unsaved.current = value; setChanged(value); }, []);
  const refresh = useCallback(async () => {
    const ticket = ++refreshId.current;
    try {
      const rows: Draft[] = await window.backend.invoke('infographic:list');
      if (ticket !== refreshId.current) return;
      setDrafts(rows);
      // Another assistant can answer while the learner is typing. Keep the form and
      // its original revision pinned until the learner decides to leave it.
      if (!unsaved.current) setDraft(previous => {
        if (!previous) return null;
        const next = rows.find(row => row.id === previous.id);
        return next && next.revision === previous.revision ? previous : next ?? null;
      });
    } catch {
      if (ticket === refreshId.current) setError('Could not load saved infographics.');
    } finally {
      if (ticket === refreshId.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (!enabled) return;
    const unsubscribe = window.backend.on('infographic:changed', refresh);
    void refresh();
    return () => { refreshId.current++; request.current?.abort(); unsubscribe(); };
  }, [enabled, refresh]);

  const run = async (name: string, work: (signal: AbortSignal) => Promise<void>) => {
    if (!enabled || request.current) return false;
    const controller = new AbortController();
    request.current = controller;
    setError('');
    setBusy(name);
    try {
      await work(controller.signal);
      return !controller.signal.aborted;
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : 'The operation failed. Check the draft and try again.');
      }
      return false;
    } finally {
      if (controller === request.current) {
        request.current = null;
        setBusy(null);
      }
    }
  };
  const show = (row: Draft | null, saved = false) => {
    setDraft(row);
    setDirty(false);
    setOpen(true);
    setOutput(null);
    // Only writes move a sheet to the front. Reopening keeps the visible numbers stable.
    if (row) setDrafts(list => saved
      ? [row, ...list.filter(item => item.id !== row.id)]
      : list.map(item => item.id === row.id && item.revision < row.revision ? row : item));
  };
  const ensureSaved = () => {
    if (unsaved.current) throw new Error('Save the fields you are editing first.');
  };
  async function save(row: Draft, change: DraftChange) {
    const next: Draft = await window.backend.invoke('infographic:commit', row.id, row.revision, change);
    show(next, true);
    void refresh();
  }
  const create = (source: string, kind?: InfographicContent['kind'], shared = false,
    practice?: {feedback: PracticeFeedback; toEnglish: boolean}) => run('create', async () => {
    if (practice && !source) throw new Error('Select a word map or reviewed translation first.');
    if (unsaved.current) consent(discard);
    const row: Draft = await window.backend.invoke('infographic:create', {source, kind, shared});
    show(row, true);
    // An absent optional pack should never prevent creating a draft.
    const facts = await window.backend.invoke('infographic:enrich', row.source).catch(() => null);
    if (practice || (facts && Object.keys(facts).length)) {
      const content = practice ? infographicFromPractice(practice.feedback, practice.toEnglish, facts ?? {})
        : {...facts, kind: row.kind, source: row.source};
      await save(row, {op: 'candidate', raw: JSON.stringify(content)});
    }
  });
  const select = (id: string) => run('open', async () => {
    if (unsaved.current) consent(discard);
    show(await window.backend.invoke('infographic:get', id));
  });
  const commit = (change: DraftChange) => run('save', async () => {
    if (!draft) throw new Error('Choose a draft.');
    if (change.op !== 'candidate' && change.op !== 'patch') ensureSaved();
    if (change.op === 'image') throw new Error('Use the picture picker to attach an image.');
    if (draft.requestId) consent(pending);
    if ((change.op === 'request' || (change.op === 'share' && change.shared)) && !draft.shared) consent(sharing);
    if (change.op === 'restore') consent('Restore the last valid draft and replace the current candidate?');
    await save(draft, change);
  });
  const generate = (instruction = '', includeFixes = false) => run('generate', async signal => {
    ensureSaved();
    if (!draft) throw new Error('Choose a draft.');
    consent([paid, includeFixes && draft.issues.length && 'Include the current validation issues.', draft.requestId && pending].filter(Boolean).join('\n'));
    const raw = await generateInfographic({...draft, includeFixes}, instruction, openRouterApiKey, openRouterModel, signal);
    if (signal.aborted) return;
    setBusy('save');
    await save(draft, {op: 'candidate', raw, generated: true});
  });
  const picture = (source?: string) => run('picture', async () => {
    ensureSaved();
    if (!draft) throw new Error('Choose a draft.');
    if (source === '') {
      const paths = await invoke<string[] | null>('dialog_open', {options: {
        title: 'Choose a picture for this infographic',
        filters: [{name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'webp']}],
      }});
      if (!paths?.length) throw new Error('No picture selected.');
      source = paths[0];
    }
    if (draft.requestId) consent(pending);
    if (draft.image) consent(source ? 'Replace this picture?' : 'Remove this picture from the draft?');
    const image = source === undefined ? undefined : await importInfographicImage(source);
    await save(draft, {op: 'image', image});
  });
  const remove = () => run('remove', async () => {
    if (!draft) throw new Error('Choose a draft.');
    ensureSaved();
    consent('Delete this saved infographic and its pending request?');
    await window.backend.invoke('infographic:remove', draft.id, draft.revision);
    show(null);
    await refresh();
  });
  const preview = useInfographicCanvas(open ? draft : null);
  const exportAvif = () => run('export', async () => {
    ensureSaved();
    if (!draft || draft.raw !== undefined || validateInfographic(draft.candidate).length || !preview.canvas) {
      throw new Error('Fix the highlighted fields and wait for a complete preview first.');
    }
    const latest: Draft = await window.backend.invoke('infographic:get', draft.id);
    if (latest.revision !== draft.revision) throw new Error(changed);
    const file = await exportInfographic(preview.canvas, draft.id, draft.revision);
    setOutput({draft, file});
  });
  const studio: InfographicStudio = {
    open, drafts, draft, loading, busy, error, dirty, setDirty,
    canGenerate: !!(openRouterApiKey.trim() && openRouterModel.trim()),
    ...preview, file: output && output.draft === draft ? output.file : null,
    begin: async source => {
      if (source?.trim()) return create(source);
      if (!enabled || request.current || (unsaved.current && !ask(discard))) return false;
      setError('');
      show(null);
      return true;
    },
    create: (source, kind) => create(source, kind), select, commit,
    fromPractice: (feedback, toEnglish) => create(practiceSheetText(feedback, toEnglish), 'sentence', false, {feedback, toEnglish}),
    request: (instruction, includeFixes) => commit({op: 'request', instruction, includeFixes}), generate,
    cancel: () => { if (busy === 'generate') request.current?.abort(); },
    attach: source => picture(source), detach: () => picture(), exportAvif, remove,
    close: () => {
      if (request.current || (unsaved.current && !ask(discard))) return;
      setOpen(false);
      setDraft(null);
      setDirty(false);
      setOutput(null);
      setError('');
    },
  };
  useInfographicControls(studio, enabled, selectedLine, (source, kind) => create(source, kind, true));
  return studio;
}
