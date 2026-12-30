import React, {memo, useEffect, useRef} from "react";
import {Captions, History, LoaderCircle, Mic, SlidersHorizontal, Square, TriangleAlert, X} from "lucide-react";
import type useLiveCaptions from "../../hooks/useLiveCaptions";
import {CopyButton} from "../Utils/CopyButton";
import {LiveCaptionHistory} from "./LiveCaptionHistory";
import {LiveCaptionActivity} from "./LiveCaptionActivity";
import {LiveCaptionSource} from "./LiveCaptionSource";
import {CaptionClickThrough, FloatCaptionButton} from "./FloatCaptionButton";
import {FloatingFontPicker} from "./FloatingFontPicker";
import {ShareCaptionsButton} from "./CaptionSharing";
import {liveCaptionRefreshIntervals, LiveCaptionsState} from "../../types/liveCaptions";
import {captionModel} from "../../utils/languagePacks";

interface LiveCaptionControlProps {
  supported: boolean;
  running: boolean;
  starting: boolean;
  state: LiveCaptionsState;
  error?: string;
  history: ReturnType<typeof useLiveCaptions>["history"];
  source?: ReturnType<typeof useLiveCaptions>["source"];
  floating?: ReturnType<typeof useLiveCaptions>["floating"];
  floatingFont?: ReturnType<typeof useLiveCaptions>["floatingFont"];
  sharing?: ReturnType<typeof useLiveCaptions>["sharing"];
  settingsOpen: boolean;
  onSettingsOpenChange: (open: boolean) => void;
  debugMessages: string[];
  refreshIntervalMs: number;
  onRefreshIntervalChange: (refreshIntervalMs: number) => void;
  onToggle: () => void;
  className?: string;
}

export const LIVE_CAPTIONS_HELP = "Click a word in the live captions to look it up.";

const button = "inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-full px-2.5 text-xs font-bold hover:bg-white/15 aria-expanded:bg-white/20 focus-visible:outline-2 focus-visible:outline-white disabled:cursor-wait";
const popup = "absolute bottom-full right-0 mb-2 max-h-[calc(100dvh-9rem)] max-w-[calc(100vw-var(--subtitle-inset-right,0px)-2rem)] overflow-y-auto overscroll-contain rounded-xl shadow-2xl focus:outline-none";

export const LiveCaptionControl = memo(({
  supported, running, starting, state, error, debugMessages, history, source, floating, floatingFont, sharing, settingsOpen, onSettingsOpenChange,
  refreshIntervalMs, onRefreshIntervalChange, onToggle, className = ""
}: LiveCaptionControlProps) => {
  const controls = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const historyButton = useRef<HTMLButtonElement>(null);
  const settingsButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    panel.current?.focus({preventScroll: true});
  }, [history.open, settingsOpen]);

  useEffect(() => {
    if (!settingsOpen) return;
    const dismiss = (event: PointerEvent) => {
      if (!controls.current?.contains(event.target as Node)) onSettingsOpenChange(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [settingsOpen, onSettingsOpenChange]);

  if (!supported) return null;
  const active = running && !starting && !error;
  const needsSetup = !running && !starting && source?.canStart === false;
  const mic = source?.options.kind === "mic";
  const model = source && source.options.kind !== "windows" ? captionModel(source.options.packId) : null;
  const action = starting ? "Starting…" : needsSetup ? "Set up captions" :
    `${running ? "Stop" : error ? "Retry" : "Start"} ${mic ? "mic " : ""}captions`;
  const showSettings = (open: boolean) => {
    history.setOpen(false);
    onSettingsOpenChange(open);
  };
  const closePanel = () => {
    if (history.open) {
      history.setOpen(false);
      historyButton.current?.focus();
    } else {
      onSettingsOpenChange(false);
      settingsButton.current?.focus();
    }
  };

  return (
    // Over the playback controls (15–16), under side panels and word lookup (19–20).
    <div className="pointer-events-none @container fixed bottom-20 left-4 z-[18] flex justify-end pb-2 text-left text-white transition-[right] duration-300 ease-out"
      style={{right: "calc(var(--subtitle-inset-right, 0px) + 1rem)"}}>
      <div ref={controls} className={`pointer-events-auto relative hidden @min-[124px]:block ${className}`}
        onBlur={event => {
          if (settingsOpen && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
            onSettingsOpenChange(false);
          }
        }}
        onKeyDown={event => {
          if (!settingsOpen && !history.open) return;
          if (event.key === "Escape") {
            event.stopPropagation();
            closePanel();
          }
          // Scrolling the transcript must not seek or pause the video.
          if (event.key.startsWith("Arrow") || event.key === " ") event.stopPropagation();
        }}>
        <div role="group" aria-label="Live captions"
          className="flex items-center gap-0.5 rounded-full border border-white/20 bg-slate-950/85 p-1 shadow-lg backdrop-blur-md @max-[240px]:[&_button]:px-1">
          {active && <LiveCaptionActivity local={!!model} dark/>}
          {active && model && <span className="hidden px-1.5 text-xs font-bold text-white/80 @min-[620px]:inline">{model.label}</span>}
          <button type="button" aria-label={action} disabled={starting} onClick={needsSetup ? () => showSettings(true) : onToggle}
            title={`${action} · ${active && model ? model.label + " · " : ""}${error || LIVE_CAPTIONS_HELP}`}
            className={`${button} ${error ? "text-amber-200" : active ? "bg-emerald-400/15 text-emerald-200" : ""}`}>
            {needsSetup ? <SlidersHorizontal size={16} aria-hidden="true"/> :
              error ? <TriangleAlert size={16} aria-hidden="true"/> :
              starting ? <LoaderCircle size={16} className="motion-safe:animate-spin" aria-hidden="true"/> :
                mic ? <Mic size={16} aria-hidden="true"/> :
                running ? <Square size={11} fill="currentColor" aria-hidden="true"/> : <Captions size={17} aria-hidden="true"/>}
            <span className={active ? "hidden @min-[360px]:inline" : "hidden @min-[240px]:inline"}>{action}</span>
          </button>
          {active && floating && <div className="hidden @min-[160px]:contents"><FloatCaptionButton control={floating} dark/></div>}
          <button ref={historyButton} type="button" aria-label="Caption history" title="Caption history"
            aria-expanded={history.open} aria-controls={history.open ? "player-caption-history" : undefined}
            className={button} onClick={() => {
              onSettingsOpenChange(false);
              history.setOpen(!history.open);
            }}>
            <History size={16} aria-hidden="true"/><span className={active ? "hidden @min-[410px]:inline" : "hidden @min-[270px]:inline"}>History</span>
          </button>
          <button ref={settingsButton} type="button" aria-label="Live caption settings"
            title={error ? "View caption error and settings" : "Live caption settings"}
            aria-expanded={settingsOpen} aria-controls={settingsOpen ? "player-caption-settings" : undefined}
            className={button} onClick={() => showSettings(!settingsOpen)}>
            <SlidersHorizontal size={16} aria-hidden="true"/><span className={active ? "hidden @min-[475px]:inline" : "hidden @min-[344px]:inline"}>Settings</span>
          </button>
        </div>
        {floating?.error && <p role="alert" className="absolute bottom-full right-0 mb-2 rounded-lg bg-slate-950 p-2 text-xs text-amber-200">{floating.error}</p>}
        {error && !settingsOpen && <span role="alert" className="sr-only">{error}</span>}
        {history.open ? (
          <div id="player-caption-history" ref={panel} tabIndex={-1} className={`${popup} w-[440px]`}>
            {history.error && <p className="bg-slate-950 p-2 text-xs text-red-200" role="alert">{history.error}</p>}
            <LiveCaptionHistory dark entries={history.entries} onClear={history.clear} onClose={closePanel}/>
          </div>
        ) : settingsOpen && (
          <div id="player-caption-settings" role="region" aria-label="Live caption settings" ref={panel} tabIndex={-1}
            className={`${popup} w-80 space-y-3 border border-white/20 bg-slate-950/95 p-3 text-xs backdrop-blur-md [&_button]:cursor-pointer [&_button:focus-visible]:outline-white`}>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold @max-[190px]:flex-1">Live captions</h3>
                <span className={error ? "text-amber-200" : active ? "text-emerald-200" : "text-white/70"}>
                  {error ? "Error" : starting ? "Starting…" : running ? "On" : "Off"}
                </span>
                <button type="button" aria-label="Close live caption settings" className={`${button} ml-auto w-8 px-0`} onClick={closePanel}>
                  <X size={16} aria-hidden="true"/>
                </button>
              </div>
              {!source && <p className="leading-relaxed text-white/75">{LIVE_CAPTIONS_HELP}</p>}
            </div>
            {error && <p role="alert" className="select-text rounded-lg bg-amber-400/10 p-2 text-amber-100 [overflow-wrap:anywhere]">{error}</p>}
            {active && floating && <div className="@min-[160px]:hidden"><FloatCaptionButton control={floating}/></div>}
            {active && floating && <CaptionClickThrough control={floating}/>}
            {floatingFont && <FloatingFontPicker font={floatingFont} dark/>}
            {sharing && <ShareCaptionsButton dark sharing={{...sharing, setOpen: open => {
              // This panel closes. Leave focus on a button that will still be there afterwards.
              closePanel();
              sharing.setOpen(open);
            }}}/>}
            <LiveCaptionSource source={source} disabled={running || starting} dark/>
            <fieldset>
              <legend className="mb-1.5 font-bold">Caption refresh</legend>
              <div className="grid grid-cols-2 gap-1 @min-[245px]:grid-cols-4">
                {liveCaptionRefreshIntervals.map(interval => (
                  <button key={interval} type="button" aria-pressed={refreshIntervalMs === interval}
                    onClick={() => onRefreshIntervalChange(interval)}
                    className={`h-8 rounded-lg font-bold ${refreshIntervalMs === interval ? "bg-white text-slate-950" : "bg-white/10 hover:bg-white/20"}`}>
                    {interval < 1000 ? `${interval} ms` : "1 s"}
                  </button>
                ))}
              </div>
            </fieldset>
            <details className="border-t border-white/15 pt-3">
              <summary className="cursor-pointer font-bold text-white/80">Troubleshooting</summary>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <span>State: {state}</span>
                <CopyButton label="Copy log" text={debugMessages.join("\n")} className="border-white/20 bg-white/10 hover:bg-white/20"/>
              </div>
              <pre className="mt-2 max-h-44 select-text overflow-y-auto whitespace-pre-wrap rounded-lg bg-white/10 p-2 font-mono text-[11px] leading-relaxed text-white/80 [overflow-wrap:anywhere]">
                {debugMessages.slice(-12).join("\n") || "No debug messages yet."}
              </pre>
            </details>
          </div>
        )}
      </div>
    </div>
  );
});

LiveCaptionControl.displayName = "LiveCaptionControl";
