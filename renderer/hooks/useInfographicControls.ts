import {useEffect, useState} from 'react';
import {applyPatches, MAX_CANDIDATE_LENGTH, validateInfographic, type InfographicContent} from '../../main/infographic/model';
import {isRecord} from '../../main/infographic/validationJson';
import {getInfographicImportDirectory} from '../platform/infographicMedia';
import type {InfographicStudio} from '../types/infographic';
import type {AppControl, AppScope} from '../utils/appControls';
import {sheetTree} from '../utils/infographicTree';
import type {RadicalData} from '../utils/radicals/data';
import {useAppControls} from './useAppControls';
import {useInfographicTrees, useSheetDictionary} from './useInfographicTrees';

const instruction = {type: 'string', optional: true, maxLength: 2000} as const;
const includeFixes = {type: 'boolean', optional: true} as const;
const json = {type: 'string', minLength: 1, maxLength: MAX_CANDIDATE_LENGTH} as const;
const done = async (operation: Promise<boolean>) => {
  if (!await operation) throw new Error('The infographic action was cancelled or could not finish. Check the editor and inspect again.');
};

export function infographicScope(studio: InfographicStudio, selectedLine: string, importDirectory: string,
  createShared: (source: string, kind?: InfographicContent['kind']) => Promise<boolean>, data?: RadicalData, filled?: unknown): AppScope {
  const {draft, drafts, open, dirty, busy, canvas, file} = studio;
  const shared = drafts.filter(item => item.shared).map(item => item.id);
  const editable = !busy && !dirty && !studio.loading;
  const current = open && draft && drafts.some(item => item.id === draft.id && item.revision === draft.revision);
  const ready = current && editable;
  const modify = ready && draft.shared;
  const rows = modify && draft.raw === undefined && isRecord(draft.candidate) && Array.isArray(draft.candidate.characters)
    ? draft.candidate.characters : [];
  const trees = rows.map(row => sheetTree(data, row));
  const available = trees.flatMap((tree, i) => tree?.changes.length ? [i + 1] : []);
  const guard: AppControl['args'] = draft ? {
    id: {type: 'string', enum: [draft.id]},
    revision: {type: 'integer', minimum: draft.revision, maximum: draft.revision},
  } : {};
  const replacement = draft?.requestId ? 'always' as const : undefined;
  const valid = current && draft.raw === undefined && !draft.issues.length;
  // The visible record is identified without publishing its fields. A private export never
  // advertises its location, or its exact size, which would single out the file.
  return {
    scope: 'infographic', modal: open,
    dirty: dirty ? 'unsaved infographic edits' : busy ? 'an infographic operation in progress' : undefined,
    state: {
      open, busy, loading: studio.loading, dirty, failed: !!studio.error,
      ...(open && draft && {
        id: draft.id, revision: draft.revision, shared: draft.shared, valid: !!valid,
        issues: draft.issues.length, hasImage: !!draft.image, rendering: studio.rendering,
        requestId: draft.requestId ?? null, previewFailed: !!studio.previewError,
        preview: canvas && {width: canvas.width, height: canvas.height},
        ...(draft.shared && canvas && {omitted: studio.omitted ?? []}),
        ...(available.length > 0 && {treeRows: available}),
        file: !file ? null : draft.shared ? file : {width: file.width, height: file.height},
        ...(draft.shared && importDirectory && {importDirectory}),
      }),
    },
    actions: {
      create: editable && {
        label: 'Create a new shared study infographic from supplied Japanese text. No network request.',
        args: {source: {type: 'string', minLength: 1, maxLength: 80},
          kind: {type: 'string', optional: true, enum: ['kanji', 'word', 'sentence']}},
        run: ({source, kind}) => done(createShared(source, kind)),
      },
      fromRead: editable && !open && !!selectedLine.trim() && {
        label: 'Make a new private local infographic from the selected line in Read. Use sheets.open for one that is already saved.',
        run: () => done(studio.begin(selectedLine)),
      },
      open: editable && shared.length > 0 && {
        label: 'Reopen a shared infographic by its stable draft id.',
        args: {id: {type: 'string', enum: shared}},
        run: ({id}) => done(studio.select(id)),
      },
      candidate: modify && {
        label: 'Save a complete JSON candidate, retaining invalid fields or syntax for repair. Prefer patch for small changes.',
        args: {...guard, raw: json}, nativeDecision: replacement,
        run: ({raw}) => done(studio.commit({op: 'candidate', raw})),
      },
      patch: modify && {
        label: 'Apply a JSON string containing an array of add, replace or remove operations at JSON Pointer paths.',
        args: {...guard, patches: json}, nativeDecision: replacement,
        run: ({patches: raw}) => {
          let patches;
          try { patches = JSON.parse(raw); } catch { throw new Error('Provide patches as a valid JSON array.'); }
          if (!Array.isArray(patches) || !patches.length) throw new Error('Provide at least one patch.');
          const next = applyPatches(draft.candidate, patches);
          if (next.value === draft.candidate && next.issues.length) {
            const issue = next.issues[0];
            throw new Error(`${issue.path || 'Document'}: ${issue.message} Expected ${issue.expected}.`);
          }
          return done(studio.commit({op: 'patch', patches}));
        },
      },
      fillDictionary: modify && draft.raw === undefined && filled !== undefined && {
        label: 'Fill missing readings, meanings, word roles and kanji facts from local dictionaries. Keep existing values.',
        args: guard, nativeDecision: replacement,
        run: () => done(studio.commit({op: 'candidate', raw: JSON.stringify(filled)})),
      },
      useTree: modify && available.length > 0 && {
        label: 'Use the built-in Japanese radical and parts for one kanji card numbered in state.infographic.treeRows.',
        args: {...guard, number: {type: 'integer', minimum: 1, maximum: rows.length}}, nativeDecision: replacement,
        run: ({number}) => {
          const tree = trees[number - 1];
          if (!tree?.changes.length) throw new Error('Choose a kanji card with a local correction.');
          return done(studio.commit({op: 'patch', patches: tree.changes.map(([field, value]) => ({
            op: 'add', path: `/characters/${number - 1}/${field}`, value,
          }))}));
        },
      },
      restore: modify && (!!draft.good || draft.raw !== undefined) && {
        label: 'Ask the learner to restore the previous valid content.', nativeDecision: 'always',
        args: guard, run: () => done(studio.commit({op: 'restore'})),
      },
      request: ready && {
        label: 'Request an assistant edit. Set includeFixes to send current validation issues too. Sharing a private draft requires approval.',
        args: {...guard, instruction, includeFixes}, nativeDecision: draft.shared ? replacement : 'always',
        run: args => done(studio.request(args.instruction, args.includeFixes)),
      },
      generate: ready && studio.canGenerate && {
        label: 'Ask the learner to approve paid OpenRouter editing. Set includeFixes to include current validation issues.', nativeDecision: 'always',
        args: {...guard, instruction, includeFixes}, run: args => { void studio.generate(args.instruction, args.includeFixes); },
      },
      cancel: open && busy === 'generate' && {
        label: 'Cancel an OpenRouter request.', confirm: 'Cancel infographic generation? Charges may already apply.',
        run: studio.cancel,
      },
      attach: modify && {
        label: 'Attach an authorized local PNG, JPEG or WebP path or direct public HTTPS image. Outside the import folder, ask the learner.',
        nativeDecision: draft.image || draft.requestId ? 'always' : 'conditional',
        args: {...guard, source: {type: 'string', minLength: 1, maxLength: 4096}},
        run: ({source}) => done(studio.attach(source)),
      },
      detach: modify && !!draft.image && {
        label: 'Ask to remove the current picture.', nativeDecision: 'always', args: guard, run: () => done(studio.detach()),
      },
      validate: ready && {
        label: 'Recheck the current candidate. Inspect issues with get_infographic on shared drafts.',
        args: guard,
        run: () => {
          if (draft.raw === undefined && validateInfographic(draft.candidate).length !== draft.issues.length) {
            throw new Error('The validation result changed. Reopen the draft.');
          }
        },
      },
      preview: ready && valid && {
        label: 'Preview matched phrases, language-specific readings and local kanji component trees with verified radical labels. Check dimensions and omitted field paths on shared sheets.', args: guard,
        run: () => done(studio.preview()),
      },
      export: ready && valid && !!canvas && {
        label: 'Write a unique local AVIF in the app profile. Only shared drafts return a file path. A private one asks the learner first. '
          + 'No external delivery.',
        // The picture holds the text that a private draft keeps from clients, and any program here can open it.
        confirm: draft.shared ? undefined
          : 'Save this private study sheet as a picture in Miteiru’s Exports folder? Other programs on this PC can open it there.',
        args: guard, run: () => done(studio.exportAvif()),
      },
      close: open && !busy && !dirty && {label: 'Close the saved infographic editor.', run: studio.close},
    },
  };
}

export function useInfographicControls(studio: InfographicStudio, enabled: boolean, selectedLine: string,
  createShared: (source: string, kind?: InfographicContent['kind']) => Promise<boolean>) {
  const [folder, setFolder] = useState('');
  const needFolder = enabled && studio.open && studio.draft?.shared && !folder;
  useEffect(() => {
    if (needFolder) void getInfographicImportDirectory().then(setFolder, () => undefined);
  }, [needFolder]);
  const candidate = enabled && studio.open && studio.draft?.shared && studio.draft.raw === undefined ? studio.draft.candidate : undefined;
  const data = useInfographicTrees(candidate);
  const {filled} = useSheetDictionary(candidate);
  useAppControls(enabled ? infographicScope(studio, selectedLine, folder, createShared, data, filled) : null);
}
