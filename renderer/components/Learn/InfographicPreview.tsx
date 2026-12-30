import React, { useLayoutEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, FolderOpen, ImagePlus, RotateCcw } from 'lucide-react';
import type { Draft } from '../../../main/infographic/store';
import type { InfographicStudio } from '../../types/infographic';
import { UI_FIELD_INPUT, UI_HINT_TEXT, UI_SECTION, UI_SECTION_LABEL } from '../UI';
import { Button } from '../Utils/Button';
import { describePath } from './InfographicFormState';

export interface SheetProps {
  studio: InfographicStudio;
  draft: Draft;
}

const fileSize = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** The canvas is the exported picture itself, shown at the width of a phone. */
export function InfographicPreview({ studio, draft }: SheetProps) {
  const { canvas, rendering, previewError, busy, dirty, file } = studio;
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!canvas) return;
    frame.current?.replaceChildren(canvas);
    return () => canvas.remove();
  }, [canvas]);
  const broken = draft.raw !== undefined || draft.issues.length > 0;
  const blocked = broken ? 'Fix the marked fields first.' : dirty ? 'Save your edits first, so the picture includes them.' : '';
  return (
    <div className="flex min-h-full flex-col">
      <div className="flex-1 space-y-3 p-3 @min-[860px]:p-4">
        <h3 className="text-sm font-extrabold text-blue-900">Preview at phone size</h3>
        {!!canvas && !!studio.omitted?.length && <details className={UI_HINT_TEXT}>
          <summary className="cursor-pointer font-semibold">Unverified items left off the picture ({studio.omitted.length})</summary>
          <p>They’re still in your draft. Check the exact wording, meaning and reading, or leave them out.</p>
          <ul className="list-inside list-disc">{studio.omitted.map(path => <li key={path}>{describePath(path)}</li>)}</ul>
        </details>}
        {/* React leaves this element alone. The studio draws a new canvas for every saved version. */}
        <div ref={frame} hidden={!canvas} role="img" aria-label={`Study sheet for ${draft.source}`}
          className="mx-auto w-full max-w-[360px] overflow-hidden rounded-2xl border border-blue-200 bg-white shadow-[0_3px_0_0_#bfdbfe] [&>canvas]:block [&>canvas]:h-auto [&>canvas]:w-full" />
        {!canvas && <div className="mx-auto flex min-h-64 w-full max-w-[360px] flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-blue-300 bg-white p-6 text-center text-sm leading-relaxed text-blue-900">
          <p role="status">{rendering ? 'Drawing the preview…' : broken ? 'The preview appears once every marked field is fixed.' : previewError}</p>
          {!rendering && !broken && <Button type="secondary" size="small" disabled={!!busy} onPress={() => void studio.preview()}>
            <RotateCcw size={14} aria-hidden="true" /> Try again
          </Button>}
        </div>}
        {canvas && dirty && <p className={`${UI_HINT_TEXT} text-center`}>Your unsaved edits aren’t in this preview yet.</p>}
      </div>
      <div className="sticky bottom-0 space-y-2 border-t border-blue-200 bg-blue-50 p-3 @min-[860px]:px-4">
        <Button className="w-full" disabled={!!busy || !!blocked || !canvas} onPress={() => void studio.exportAvif()}>
          <Download size={16} aria-hidden="true" /> {busy === 'export' ? 'Saving picture…' : 'Save AVIF'}
        </Button>
        {file ? <div role="status" className="flex flex-wrap items-center justify-between gap-2 text-sm text-emerald-900">
          <span className="flex min-w-0 items-center gap-1.5 font-semibold" title={file.path}>
            <CheckCircle2 size={16} className="shrink-0 text-emerald-700" aria-hidden="true" /> Saved · {file.width} × {file.height} · {fileSize(file.bytes)}
          </span>
          <Button type="secondary" size="small" onPress={() => void window.miteiru.showItemInFolder(file.path)}>
            <FolderOpen size={14} aria-hidden="true" /> Show in folder
          </Button>
        </div> : <p className={UI_HINT_TEXT}>{blocked || 'One small picture file for your phone.'}</p>}
      </div>
    </div>
  );
}

export function InfographicPicture({ studio, draft }: SheetProps) {
  const { busy, dirty } = studio;
  const [source, setSource] = useState('');
  const disabled = !!busy || dirty;
  // Copy as path in Explorer adds quotes.
  const path = source.trim().replace(/^"(.*)"$/, '$1');
  const attach = async (from: string) => { if (await studio.attach(from)) setSource(''); };
  return (
    <section aria-labelledby="sheet-picture" className={UI_SECTION}>
      <h3 id="sheet-picture" className={`${UI_SECTION_LABEL} flex items-center gap-2`}>
        <ImagePlus size={16} aria-hidden="true" className="text-blue-700" /> Picture
        <span className="text-xs font-medium text-blue-800">{draft.image ? `${draft.image.width} × ${draft.image.height}` : 'Optional'}</span>
      </h3>
      <div className="space-y-3 p-3">
        <div className="flex flex-wrap gap-2">
          <Button type="secondary" size="small" className="py-1.5" disabled={disabled} onPress={() => void attach('')}>
            {draft.image ? 'Choose another picture' : 'Choose a picture'}
          </Button>
          {draft.image && <Button type="secondary" size="small" className="py-1.5" disabled={disabled} onPress={() => void studio.detach()}>Remove picture</Button>}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-0 flex-1 basis-56 text-xs font-bold text-blue-900">
            Or paste an https link or file path
            <input type="text" className={`${UI_FIELD_INPUT} mt-1`} value={source} disabled={disabled} spellCheck={false} autoComplete="off"
              onChange={event => setSource(event.target.value)}
              onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing && path) { event.preventDefault(); void attach(path); } }} />
          </label>
          <Button type="secondary" size="small" className="py-2" disabled={disabled || !path} onPress={() => void attach(path)}>Use picture</Button>
        </div>
        <p className={`${UI_HINT_TEXT} leading-relaxed`}>
          {dirty ? 'Save your edits first to change the picture.'
            : 'PNG, JPEG or WebP. Location data is removed. The picture stays on this computer and is never sent to an assistant or OpenRouter.'}
        </p>
      </div>
    </section>
  );
}
