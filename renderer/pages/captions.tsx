import React, {useEffect, useState} from 'react';
import Head from 'next/head';
import {GripHorizontal, Mic, Sparkles, Square, X} from 'lucide-react';
import {emitTo} from '@tauri-apps/api/event';
import {getCurrentWindow} from '@tauri-apps/api/window';
import {getCurrentWebviewWindow} from '@tauri-apps/api/webviewWindow';
import {FloatingCaptionText} from '../components/Subtitle/FloatingCaptionText';
import type {FloatingCaption} from '../hooks/useFloatingCaptions';
import {FLOATING_FONT_OPTIONS, FLOATING_FONT_PRESETS, fontLabel, setLearningLanguage} from '../utils/fonts';

const close = () => getCurrentWindow().close();

/** This window is a display. The original Study or player window owns the audio session. */
export default function Captions() {
  const [line, setLine] = useState<FloatingCaption>();
  const [motion, setMotion] = useState(true);
  const [reduced, setReduced] = useState(false);
  const [failure, setFailure] = useState('');
  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(preference.matches);
    update();
    preference.addEventListener('change', update);
    return () => preference.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    if (!('__TAURI_INTERNALS__' in window)) return;
    let disposed = false;
    const subscription = getCurrentWebviewWindow().listen<FloatingCaption>('caption-line', ({payload}) => {
      if (disposed) return;
      setLearningLanguage(payload.lang);
      setLine(payload);
    });
    void subscription.then(() => {
      if (!disposed) return emitTo('main', 'caption-window-ready');
    }).catch(() => setFailure('Couldn’t connect. Reopen floating captions in Miteiru.'));
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') void close();
    };
    window.addEventListener('keydown', escape);
    return () => {
      disposed = true;
      window.removeEventListener('keydown', escape);
      void subscription.then(unlisten => unlisten(), () => {});
    };
  }, []);

  const through = line?.clickThrough;
  const font = line?.fontFamily;
  const fontName = font ? fontLabel(font, FLOATING_FONT_OPTIONS) : '';
  useEffect(() => {
    if (through === undefined) return;
    void getCurrentWindow().setIgnoreCursorEvents(through)
      .then(() => emitTo('main', 'caption-window-through', through))
      .catch(() => {
        setFailure('Couldn’t change click-through. Reopen floating captions.');
        void emitTo('main', 'caption-window-through', null);
      });
  }, [through]);

  return (
    <main className="caption-float" data-listening={!!line?.text || undefined} data-through={through || undefined}
      onMouseDown={event => {
        if (event.button !== 0 || (event.target as Element).closest('button, select')) return;
        event.preventDefault();
        void getCurrentWindow().startDragging();
      }}>
      <Head>
        <title>Miteiru · Live captions</title>
        <link rel="preload" href="/fonts/Fredoka.ttf" as="font" type="font/ttf" crossOrigin="anonymous"/>
      </Head>
      <div role="group" aria-label="Floating captions" className="caption-float-tools">
        <span className="inline-flex items-center gap-1.5 px-2 text-emerald-200" title="Drag to move">
          <GripHorizontal size={17} aria-hidden="true" className="text-slate-300"/>
          {line?.mic ? <Mic size={14} aria-hidden="true"/> : <span className="size-1.5 rounded-full bg-emerald-300"/>}
          <span className="caption-live-label">{line?.mic ? 'Mic live' : 'Live'}</span>
        </span>
        {font && <select aria-label="Floating caption font" title={`Floating caption font · ${fontName}`}
          value={fontName} onChange={event => void emitTo('main', 'caption-window-font', event.currentTarget.value)
            .catch(() => setFailure('Couldn’t connect. Reopen floating captions in Miteiru.'))}>
          {!FLOATING_FONT_PRESETS.some(preset => preset.value === font) &&
            <option value={fontName}>{fontName}</option>}
          {FLOATING_FONT_PRESETS.map(preset =>
            <option key={preset.value} value={preset.label}>{preset.label}</option>)}
        </select>}
        <button type="button" aria-label="Caption animations" aria-pressed={motion && !reduced} disabled={reduced}
          title={reduced ? 'Animations are off in Windows' : motion ? 'Turn animations off' : 'Turn animations on'}
          onClick={() => setMotion(value => !value)}>
          <Sparkles size={15} aria-hidden="true"/><span className="caption-motion-label">Motion</span>
        </button>
        <button type="button" aria-label="Stop captions" title="Stop listening and close"
          onClick={() => void emitTo('main', 'caption-window-stop')}>
          <Square size={10} fill="currentColor" aria-hidden="true"/>Stop
        </button>
        <button type="button" aria-label="Close floating captions" title="Close window only (Esc)"
          onClick={() => void close()}><X size={16} aria-hidden="true"/></button>
      </div>
      <div className="caption-float-viewport">
        {failure || !line?.text ? (
          <p role="status" className="m-auto rounded-full bg-slate-950/90 px-4 py-2 text-center text-sm font-bold">
            {failure || (line ? 'Waiting for captions…' : 'Connecting…')}
          </p>
        ) : <FloatingCaptionText text={line.text} lang={line.lang} fontFamily={font} motion={motion && !reduced}/>}
      </div>
      <button type="button" aria-label="Resize floating captions" tabIndex={-1} className="caption-float-resize"
        onMouseDown={event => {
          if (event.button === 0) void getCurrentWindow().startResizeDragging('SouthEast');
        }}/>
    </main>
  );
}
