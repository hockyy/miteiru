export type LiveCaptionsState = "unsupported" | "stopped" | "starting" | "running" | "error";

export interface LiveCaptionEntry {
  id: number;
  time: number;
  text: string;
}

export interface LiveCaptionsApiState {
  supported: boolean;
  state: LiveCaptionsState;
  running: boolean;
  latestCaption: string;
  hasHistory?: boolean;
  latestError: string;
  debugMessages?: string[];
}

export const liveCaptionRefreshIntervals = [100, 250, 500, 1000] as const;

export const defaultLiveCaptionRefreshIntervalMs = 250;

export const maxLiveCaptionDebugMessages = 20;
