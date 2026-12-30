import React from 'react';
import {LoaderCircle, Pause, Play, Repeat, TriangleAlert} from 'lucide-react';
import type {ClipPlayer} from '../../hooks/useClipPlayer';
import {getTextShadowFromStroke} from '../../utils/subtitleStroke';
import {MEANING_KBD} from '../UI';

export const SPEEDS = [0.5, 0.75, 1];
const outline = getTextShadowFromStroke('0.6px', '#0f172a');

export interface StageSubtitle {lang: string; text: string}

/**
 * The clip behind a rounded window in the page. mpv draws below the webview, so this pane has no background of its
 * own: the window's shadow paints everything around the picture.
 */
export function Stage({player, subtitles}: {player: ClipPlayer; subtitles: StageSubtitle[]}) {
  const {phase, setStage} = player;
  return <div className="@container-size relative min-h-0 flex-1 overflow-hidden">
    <div className="absolute inset-3 @container-size flex items-center justify-center">
      <div ref={setStage} className="@container relative rounded-2xl"
        style={{
          width: 'min(100cqw, 100cqh * var(--video-aspect, 0.5625))', aspectRatio: 'var(--video-aspect, 0.5625)',
          boxShadow: '0 0 0 1px #60a5fa, 0 4px 0 1px #bfdbfe, 0 0 0 200vmax #eff6ff',
        }}>
        {phase !== 'ready' && <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-2xl bg-blue-950 p-4 text-center text-sm font-bold text-blue-50">
          {phase === 'failed' ? <><TriangleAlert size={26} className="text-yellow-300" aria-hidden="true"/><p role="alert">This clip couldn’t be played. Check that the video file still opens.</p></>
            : <><LoaderCircle size={26} className="motion-safe:animate-spin" aria-hidden="true"/><p>Opening the clip…</p></>}
        </div>}
        <div aria-live="off" className="pointer-events-none absolute inset-x-[4%] bottom-[7%] flex flex-col items-center gap-[1cqw] text-center">
          {subtitles.map(({lang, text}) => text.trim() && <p key={lang} lang={lang}
            className={`max-w-full whitespace-pre-wrap font-extrabold leading-snug [overflow-wrap:anywhere] ${lang === 'ja' ? 'text-white' : 'text-yellow-200'}`}
            style={{fontFamily: 'var(--miteiru-subtitle-font)', textShadow: outline, fontSize: 'clamp(13px, 6.4cqw, 34px)'}}>{text}</p>)}
        </div>
      </div>
    </div>
  </div>;
}

/** Play the line, slow it down or keep it going round. */
export function Transport({player, onPlay, shortcut}: {player: ClipPlayer; onPlay: () => void; shortcut: string}) {
  const {playing, phase, speed, loop, setLoop, changeSpeed, pause} = player;
  const ready = phase === 'ready';
  // Fixed widths: a second row coming and going with "Pause" would resize the picture above.
  return <div className="flex shrink-0 flex-wrap items-center justify-center gap-2 bg-blue-50 px-2 pb-3">
    <button type="button" disabled={!ready} onClick={playing ? pause : onPlay} title={playing ? 'Pause' : `Play the line (${shortcut})`}
      className="inline-flex h-11 w-[7.25rem] shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full bg-blue-700 text-sm font-extrabold text-white shadow-[0_3px_0_0_#1e3a8a] transition-transform enabled:hover:bg-blue-800 enabled:active:translate-y-0.5 enabled:active:shadow-none disabled:cursor-default disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800">
      {playing ? <Pause size={18} className="fill-current" aria-hidden="true"/> : <Play size={18} className="fill-current" aria-hidden="true"/>}
      {playing ? 'Pause' : 'Play line'}
    </button>
    <div role="group" aria-label="Speed" className="flex shrink-0 rounded-full border border-blue-200 bg-white p-1">
      {SPEEDS.map(rate => <button key={rate} type="button" aria-pressed={speed === rate} onClick={() => changeSpeed(rate)}
        className="h-8 w-9 cursor-pointer rounded-full text-xs font-extrabold tabular-nums text-blue-900 hover:bg-yellow-100 aria-pressed:bg-yellow-200">{rate}×</button>)}
    </div>
    <button type="button" aria-pressed={loop} onClick={() => setLoop(!loop)} title="Keep repeating the line" aria-label="Repeat the line"
      className="inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-blue-200 bg-white text-blue-900 hover:bg-yellow-100 aria-pressed:border-yellow-300 aria-pressed:bg-yellow-200">
      <Repeat size={17} aria-hidden="true"/>
    </button>
    <kbd className={`${MEANING_KBD} hidden @min-[380px]:inline`}>{shortcut}</kbd>
  </div>;
}
