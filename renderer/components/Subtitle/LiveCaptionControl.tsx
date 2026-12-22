import React, {memo, useCallback, useMemo} from "react";
import {History} from "lucide-react";
import type useLiveCaptions from "../../hooks/useLiveCaptions";
import {LiveCaptionHistory} from "./LiveCaptionHistory";
import {liveCaptionRefreshIntervals, LiveCaptionsState} from "../../types/liveCaptions";

interface LiveCaptionControlProps {
  supported: boolean;
  running: boolean;
  starting: boolean;
  state: LiveCaptionsState;
  error?: string;
  history: ReturnType<typeof useLiveCaptions>["history"];
  debugMessages: string[];
  refreshIntervalMs: number;
  onRefreshIntervalChange: (refreshIntervalMs: number) => void;
  onToggle: () => void;
  className?: string;
}

/** What the pill does, in the words the learner sees on hover. */
export const LIVE_CAPTIONS_HELP = "Shows the system's live captions for any audio, as clickable subtitles.";

export const LiveCaptionControl = memo(({
  supported,
  running,
  starting,
  state,
  error,
  debugMessages,
  history,
  refreshIntervalMs,
  onRefreshIntervalChange,
  onToggle,
  className = ""
}: LiveCaptionControlProps) => {
  const statusText = useMemo(() => error
    ? "Live captions error"
    : starting
      ? "Starting live captions"
      : running
        ? "Live captions on"
        : "Live captions off", [error, running, starting]);

  const buttonClassName = useMemo(() => [
    "rounded-full border border-white/20 px-3 py-2 text-xs font-bold text-white shadow-lg transition-all",
    "bg-black/45 hover:bg-black/75 focus:outline-none focus:ring-2 focus:ring-white/70 disabled:opacity-60",
    running ? "ring-1 ring-green-300" : "",
    error ? "ring-1 ring-red-300" : ""
  ].join(" "), [error, running]);

  const statusClassName = useMemo(
    () => running ? "text-green-300" : error ? "text-red-300" : "text-white/60",
    [error, running]
  );

  const debugText = useMemo(() => debugMessages.join("\n"), [debugMessages]);

  const copyDebugLog = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(debugText || "No debug messages yet.");
    } catch (error) {
      console.error("[LiveCaptionControl] Failed to copy debug log:", error);
    }
  }, [debugText]);

  const refreshIntervalButtons = useMemo(() => liveCaptionRefreshIntervals.map((interval) => (
    <button
      key={interval}
      type="button"
      onClick={() => onRefreshIntervalChange(interval)}
      className={[
        "rounded-lg px-2 py-1 text-[11px] font-bold transition-colors",
        refreshIntervalMs === interval
          ? "bg-white text-black"
          : "bg-white/10 text-white/80 hover:bg-white/20"
      ].join(" ")}
    >
      {interval < 1000 ? `${interval}ms` : "1s"}
    </button>
  )), [onRefreshIntervalChange, refreshIntervalMs]);

  if (!supported) return null;

  return (
    // Keeps clear of the settings panel when it is open (the video page sets the inset). Layer 18:
    // over the controls (15) and the top bar (16), under the side panels and the word popup (19-20).
    <div className={`group fixed flex gap-1.5 bottom-20 z-[18] pb-2 text-left transition-[right] duration-300 ease-out ${className}`}
         style={{right: 'calc(var(--subtitle-inset-right, 0px) + 1rem)'}}>
      <button
        type="button"
        onClick={onToggle}
        disabled={starting}
        className={buttonClassName}
        title={LIVE_CAPTIONS_HELP}
      >
        {running ? "Live captions on" : starting ? "Starting…" : "Live captions"}
      </button>

      {history.available && (
        <button type="button" aria-expanded={history.open} aria-controls="player-caption-history"
          className={`${buttonClassName} inline-flex items-center gap-1.5 aria-expanded:bg-black/90`}
          onClick={() => history.setOpen(!history.open)}>
          <History size={15} aria-hidden="true" /> History
        </button>
      )}
      {history.open ? (
        <div id="player-caption-history"
          className="absolute bottom-12 right-0 max-h-[calc(100dvh-9rem)] w-[min(90vw,440px)] overflow-y-auto rounded-2xl bg-black/95 shadow-xl"
          onKeyDown={event => {
            if (event.key === "Escape") {
              event.stopPropagation();
              history.setOpen(false);
            }
          }}>
          {history.error && <p className="p-2 text-xs text-red-200" role="alert">{history.error}</p>}
          <LiveCaptionHistory dark entries={history.entries} onClear={history.clear} onClose={() => history.setOpen(false)} />
        </div>
      ) : (
      <div className="pointer-events-none absolute bottom-10 right-0 w-[min(88vw,420px)] translate-y-1 rounded-2xl border border-white/20 bg-black/90 p-3 text-white opacity-0 shadow-2xl transition-all group-hover:pointer-events-auto group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:translate-y-0 group-focus-within:opacity-100">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-sm font-black">{statusText}</div>
            <div className="mt-1 text-xs text-white/70">{LIVE_CAPTIONS_HELP}</div>
          </div>
          <div className={statusClassName}>
            {running ? "●" : error ? "!" : "○"}
          </div>
        </div>

        {error && (
          <div className="mt-3 rounded-xl border border-red-300/30 bg-red-950/50 p-2 text-xs text-red-100">
            {error}
          </div>
        )}

        <details className="mt-3 rounded-xl bg-white/10 p-2">
          <summary className="cursor-pointer text-[11px] font-bold uppercase tracking-wide text-white/70">
            Troubleshooting
          </summary>
          <div className="mt-2 flex items-center justify-between gap-2 text-xs text-white/70">
            <span>State: {state}</span>
            <button
              type="button"
              onClick={copyDebugLog}
              className="rounded-lg bg-white/10 px-2 py-1 text-[11px] font-bold text-white/80 hover:bg-white/20 focus:outline-none focus:ring-1 focus:ring-white/60"
            >
              Copy log
            </button>
          </div>
          <div className="mt-2 text-[11px] font-bold uppercase tracking-wide text-white/70">
            Subtitle refresh
          </div>
          <div className="mt-1 grid grid-cols-4 gap-1">
            {refreshIntervalButtons}
          </div>
          <div className="mt-2 max-h-52 overflow-y-auto rounded-xl bg-white/10 p-2 font-mono text-[11px] leading-relaxed text-white/80 select-text">
            {debugMessages.length === 0 ? (
              <div>No debug messages yet.</div>
            ) : (
              debugMessages.slice(-12).map((message, index) => (
                <div key={`${message}-${index}`}>{message}</div>
              ))
            )}
          </div>
        </details>
      </div>
      )}
    </div>
  );
});

LiveCaptionControl.displayName = "LiveCaptionControl";
