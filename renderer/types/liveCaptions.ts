export type LiveCaptionsState = "unsupported" | "stopped" | "starting" | "running" | "error";

export interface LiveCaptionOptions {
  kind: "windows" | "system" | "apps" | "mic";
  ids: string[];
  packId?: string;
}

export interface LiveCaptionDevices {
  apps: {id: string; name: string}[];
  microphones: {id: string; name: string}[];
  modelReady: boolean;
  alternativePackId?: string;
  installedPackIds?: string[];
}

export interface LiveCaptionLevel {
  level: number;
  speech: boolean;
}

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
  source?: LiveCaptionOptions;
  latestError: string;
  debugMessages?: string[];
}

export const liveCaptionRefreshIntervals = [100, 250, 500, 1000] as const;

export const defaultLiveCaptionRefreshIntervalMs = 250;

export const maxLiveCaptionDebugMessages = 20;

export const maxCaptionApps = 16;
