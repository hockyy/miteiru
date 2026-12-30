import {app, BrowserWindow, ipcMain} from "../../../renderer/platform/backend/shims/desktop";
import {ChildProcessWithoutNullStreams, execFile, spawn} from "child_process";
import path from "path";
import * as fsPromises from "fs/promises";
import {convertOpencc} from "#miteiru/opencc";
import {sys} from "../../../renderer/platform/backend/sys";
import {alternativeCaptionPackId, CAPTIONS_PACK_ID, isCaptionPack, type LanguagePackStatus} from "../../../renderer/utils/languagePacks";
import type {LiveCaptionDevices, LiveCaptionOptions, LiveCaptionsApiState, LiveCaptionsState} from "../../../renderer/types/liveCaptions";
import {isLiveCaptionsSupported, getLiveCaptionsBridgeCandidates, getLiveCaptionsAppleLocale, localCaptionArguments, localCaptionLanguage} from "../../helpers/liveCaptionsSupport";
import {createLiveCaptionHistory} from "../../helpers/liveCaptionHistory";
import {appendLocalCaption} from "../../helpers/liveCaptionWindow";
import {captionLifetimeMs, type CaptionInput} from "../../helpers/captionStream";

interface LiveCaptionsBridgeMessage {
  type?: "caption" | "state" | "error" | "debug" | "level";
  level?: number;
  speech?: boolean;
  text?: string;
  historyText?: string;
  final?: boolean;
  message?: string;
}

const supported = isLiveCaptionsSupported();
let getTokenizer: () => string = () => "";

let bridgeProcess: ChildProcessWithoutNullStreams | null = null;
let source: LiveCaptionOptions = {kind: "windows", ids: []};
let pendingStart: {source: LiveCaptionOptions; tokenizer: string} | undefined;
let activeTokenizer = "";
let state: LiveCaptionsState = supported ? "stopped" : "unsupported";
let latestCaption = "";
let localContext: string | Promise<string> = "";
let captionRevision = 0;
// Follow every native revision, even when the user leaves the player for Study.
// No transcript is written to the store or included in the diagnostic log.
const history = createLiveCaptionHistory();
let latestError = "";
let latestDebugMessages: string[] = [];
let startupWatchdog: NodeJS.Timeout | null = null;

type CaptionSink = (value: CaptionInput | null, atMs: number) => void;
type Listener = {sink: CaptionSink; onLive?: (live: boolean) => void; live?: boolean; initial?: boolean};
let listener: Listener | undefined;
// Keep only the latest native buffer to seed a newly attached reader. Never
// replay prior history rows, converted text or the local overlay's context.
let latestInput: LiveCaptionsBridgeMessage | null = null;
let latestInputAt = 0;

export function isCaptionCaptureActive() {
  return !!bridgeProcess && (state === "running" || (state === "starting" && !!latestInput));
}

function notifyCaptionSink(input?: LiveCaptionsBridgeMessage | null, atMs = Date.now()) {
  const active = listener;
  if (!active) return;
  try {
    const live = isCaptionCaptureActive();
    if (active.live !== live) {
      active.live = live;
      active.onLive?.(live);
    }
    if (listener !== active || input === undefined) return;
    if (input === null) {
      active.initial = false;
      return active.sink(null, atMs);
    }
    // Only pass the raw fields the reducer needs. Never forward helper metadata.
    const {text = "", historyText, final} = input;
    const initial = active.initial;
    active.initial = false;
    active.sink(typeof final === "boolean" ? {text, final}
      : {text, ...(typeof historyText === "string" && {historyText}), ...(initial && {initial})}, atMs);
  } catch {
    // A failed consumer must never interrupt capture or put transcript text into a log.
    if (listener === active) listener = undefined;
  }
}

/** One sharing coordinator, independent of capture start/stop and history. */
export function installCaptionSink(sink: CaptionSink, onLive?: (live: boolean) => void) {
  // An already-running Windows capture may carry lines from before the
  // audience joined, including when the last update is too old to seed.
  const current: Listener = {sink, onLive, initial: isCaptionCaptureActive() && !!latestInput};
  listener = current;
  const fresh = isCaptionCaptureActive() && Date.now() - latestInputAt < captionLifetimeMs;
  notifyCaptionSink(fresh && latestInput ? latestInput : undefined, latestInputAt);
  return () => { if (listener === current) listener = undefined; };
}

function resetCaptionSink() {
  latestInput = null;
  latestInputAt = 0;
  if (listener) notifyCaptionSink(null);
}

const sendToRenderers = (channel: string, payload: unknown) => {
  BrowserWindow.getAllWindows().forEach((window) => {
    window.webContents.send(channel, payload);
  });
};

const addDebugMessage = (message: string) => {
  const timestamp = new Date().toLocaleTimeString();
  const entry = `[${timestamp}] ${message}`;
  latestDebugMessages = [...latestDebugMessages.slice(-19), entry];
  console.log(`[LiveCaptions] ${message}`);
  sendToRenderers("live-captions:debug", entry);
};

const setState = (nextState: LiveCaptionsState) => {
  state = supported ? nextState : "unsupported";
  if ((state === "stopped" || state === "error") && latestInput) resetCaptionSink();
  else if (listener) notifyCaptionSink();
  addDebugMessage(`State changed to ${state}`);
  sendToRenderers("live-captions:state", getState());
};

const setError = (message: string) => {
  latestError = message;
  if (startupWatchdog) {
    clearTimeout(startupWatchdog);
    startupWatchdog = null;
  }
  setState("error");
  sendToRenderers("live-captions:error", message);
};

const clearStartupWatchdog = () => {
  if (!startupWatchdog) return;
  clearTimeout(startupWatchdog);
  startupWatchdog = null;
};

function terminateHelper(child: ChildProcessWithoutNullStreams) {
  // The helper watches EOF, so it also stops if taskkill cannot reach the process.
  child.stdin.end();
  child.kill();
}

function finishCaption() {
  ++captionRevision;
  resetCaptionSink();
  localContext = "";
  latestCaption = "";
  history.finishUtterance();
  history.update("");
  sendToRenderers("live-captions:caption", "");
}

const getState = (): LiveCaptionsApiState => ({
  supported,
  state,
  running: bridgeProcess !== null,
  source: process.platform === "win32" ? source : undefined,
  latestCaption,
  hasHistory: history.hasEntries(),
  latestError,
  debugMessages: latestDebugMessages
});

const getBridgeCandidates = () => getLiveCaptionsBridgeCandidates({
  platform: process.platform,
  resourcesPath: (process as {resourcesPath?: string}).resourcesPath,
  cwd: process.cwd(),
  appPath: app.getAppPath()
});

const getBridgePath = async () => {
  const candidates = getBridgeCandidates();
  let bridgePath: string | undefined;
  for (const candidate of candidates) {
    if (await fsPromises.access(candidate).then(() => true, () => false)) {
      bridgePath = candidate;
      break;
    }
  }

  if (!bridgePath) {
    addDebugMessage(`Helper not found. Checked: ${candidates.join(" | ")}`);
    throw new Error("The Live Captions helper is missing. Reinstall Miteiru to use captions.");
  }

  addDebugMessage(`Using helper at ${bridgePath}`);
  return bridgePath;
};

// Older Windows helpers silently ignore arguments and start Windows captions.
// A source query must never accidentally start a capture.
async function checkLocalHelper(bridgePath: string) {
  const dir = path.dirname(bridgePath);
  try {
    await fsPromises.access(path.join(dir, "NAudio.Wasapi.dll"));
  } catch {
    throw new Error("This build needs an updated local caption helper.");
  }
}

function runtimeError(code: unknown, stderr: string) {
  // The Windows app host status can arrive as a signed or unsigned exit code.
  const status = typeof code === "number" ? code >>> 0 : 0;
  if (process.platform === "win32" && (status === 0x80008096 || status === 0x80008083 ||
      /you must install (?:or update )?\.NET/i.test(stderr))) {
    return "Install the x64 .NET Desktop Runtime (8 or later) to use captions.";
  }
}

async function listSources(): Promise<LiveCaptionDevices> {
  if (process.platform !== "win32") throw new Error("Audio source selection requires Windows.");
  const helper = await getBridgePath();
  await checkLocalHelper(helper);
  const {packs} = await sys("langpack_status") as LanguagePackStatus;
  const installedPackIds = packs.filter(pack => isCaptionPack(pack.id) && pack.state === "installed").map(pack => pack.id);
  const modelReady = installedPackIds.includes(CAPTIONS_PACK_ID);
  const alternativePackId = alternativeCaptionPackId(localCaptionLanguage(getTokenizer()));
  return new Promise((resolve, reject) => {
    execFile(helper, ["--list-sources"], {windowsHide: true, timeout: 8000, cwd: path.dirname(helper)}, (error, output, stderr) => {
      const missingRuntime = runtimeError(error?.code, stderr);
      if (missingRuntime) return reject(new Error(missingRuntime));
      try {
        const result = JSON.parse(output);
        if (error || !Array.isArray(result.apps) || !Array.isArray(result.microphones)) {
          reject(new Error(result.message || "Could not list audio sources. Try refreshing."));
          return;
        }
        resolve({apps: result.apps, microphones: result.microphones, modelReady, alternativePackId, installedPackIds});
      } catch {
        reject(new Error("Could not list audio sources. Try refreshing."));
      }
    });
  });
}

async function hongKongScript(text: string) {
  try {
    return (await convertOpencc("s2hk", [text]))[0] || text;
  } catch {
    // Keep the recognizer's wording if script conversion is unavailable.
    return text;
  }
}

function publishCaption(text: string, canReviseHistory: boolean) {
  const previous = latestCaption;
  latestCaption = text;
  latestError = "";
  if (state !== "running") setState("running");
  else if (text === previous && canReviseHistory) {
    // The helper corrected an earlier line outside the overlay. Refresh an open history panel.
    sendToRenderers("live-captions:state", getState());
  }
  sendToRenderers("live-captions:caption", text);
}

/** `onError` runs when the line is an error the helper reported. */
const handleBridgeLine = (line: string, cantonese: boolean, onError: () => void) => {
  if (!line.trim()) return;

  let message: LiveCaptionsBridgeMessage;
  try {
    message = JSON.parse(line);
  } catch {
    addDebugMessage("Ignored non-JSON helper output.");
    return;
  }

  if (!message) return;
  if (message.type === "level") {
    const {level, speech} = message;
    if (source.kind !== "windows" && state === "running" && typeof level === "number" && Number.isFinite(level)) {
      sendToRenderers("live-captions:level", {level: Math.min(1, Math.max(0, level)), speech: speech === true});
    }
    return;
  }
  if (message.type === "caption") {
    const revision = ++captionRevision;
    const text = message.text ?? "";
    if (typeof text !== "string") return;
    // Raw input first. In particular, do not wait for Cantonese script conversion.
    latestInput = message;
    latestInputAt = Date.now();
    if (listener) notifyCaptionSink(latestInput, latestInputAt);
    if (typeof message.final === "boolean") {
      // A short pause ends a History row, not the reader's view. Revisions
      // replace only the draft, even if the renderer skips an intermediate update.
      const phrase = cantonese && text ? hongKongScript(text) : text;
      const retained = history.updateUtterance(phrase, message.final);
      const display = appendLocalCaption(localContext, phrase);
      if (message.final && retained) localContext = display;
      if (typeof display === "string") publishCaption(display, true);
      else void display.then(converted => {
        if (revision === captionRevision) publishCaption(converted, true);
      });
      return;
    }
    history.update(message.historyText ?? text);
    publishCaption(text, message.historyText !== undefined);
    return;
  }

  if (message.type === "state") {
    addDebugMessage(`Helper state: ${message.message ?? "unknown"}`);
    if (message.message === "started" || message.message === "restarted") {
      if (message.message === "restarted" || latestInput) resetCaptionSink();
      history.update("");
      latestError = "";
      clearStartupWatchdog();
      setState("running");
    } else if (message.message === "stopped") {
      ++captionRevision;
      setState("stopped");
    }
    return;
  }

  if (message.type === "error") {
    ++captionRevision;
    setError(message.message ?? "Live Captions helper failed.");
    onError();
    return;
  }

  if (message.type === "debug") {
    addDebugMessage(`Helper: ${message.message ?? ""}`);
  }
};

const createBridgeProcess = (bridgePath: string, args: string[], packDir?: string) => spawn(bridgePath, args, {
  windowsHide: true,
  // The desktop shim merges overrides into the child's environment in Rust.
  env: packDir ? {MITEIRU_CAPTION_PACK: packDir, NODE_ENV: process.env.NODE_ENV} : undefined,
  cwd: path.dirname(bridgePath)
});

const startupTimeoutMessage = () => {
  if (source.kind !== "windows") return "Local captions could not start. Check your audio source and try again.";
  if (process.platform === "darwin") {
    return "Live Captions helper started but never became ready. Grant Screen & System Audio Recording to Miteiru in System Settings, then try again.";
  }

  return "Live Captions helper started but never became ready. Open Windows Live Captions once with Win+Ctrl+L, finish its setup, then try again.";
};

const armStartupWatchdog = () => {
  startupWatchdog = setTimeout(() => {
    if (state !== "starting" || !bridgeProcess) return;

    addDebugMessage("Startup timed out before helper reported ready.");
    const processToStop = bridgeProcess;
    bridgeProcess = null;
    terminateHelper(processToStop);
    setError(startupTimeoutMessage());
  }, 15000);
};

const wireBridgeStreams = (processToWire: ChildProcessWithoutNullStreams, cantonese: boolean) => {
  let stdoutBuffer = "";
  let stderrBuffer = "";
  // An error the helper reported on stdout before exiting (it exits with code 1 after it).
  let reportedError = false;

  processToWire.stdout.setEncoding("utf8");
  processToWire.stdout.on("data", (chunk: string) => {
    // What a helper that was stopped or replaced already wrote must not touch the caption or state.
    if (bridgeProcess !== processToWire) return;
    stdoutBuffer += chunk;
    const lines = stdoutBuffer.split(/\r?\n/);
    stdoutBuffer = lines.pop() ?? "";
    lines.forEach((line) => handleBridgeLine(line, cantonese, () => {
      reportedError = true;
    }));
  });

  processToWire.stderr.setEncoding("utf8");
  processToWire.stderr.on("data", (chunk: string) => {
    addDebugMessage(`Helper stderr: ${chunk.trim()}`);
    stderrBuffer += chunk;
  });

  processToWire.on("error", (error) => {
    if (bridgeProcess !== processToWire) return;
    bridgeProcess = null;
    clearStartupWatchdog();
    finishCaption();
    addDebugMessage(`Helper spawn error: ${error.message}`);
    setError(error.message);
  });

  processToWire.on("close", (code) => {
    const wasCurrentProcess = bridgeProcess === processToWire;
    if (wasCurrentProcess) {
      bridgeProcess = null;
      clearStartupWatchdog();
      finishCaption();
    }

    addDebugMessage(`Helper closed with code ${code}`);
    if (!wasCurrentProcess) return;

    if (code === 0 || state === "stopped") {
      setState("stopped");
      return;
    }

    if (reportedError) {
      // The first error event still had a running process. Enable retry without repeating the error.
      sendToRenderers("live-captions:state", getState());
      return;
    }
    setError(runtimeError(code, stderrBuffer) ?? (stderrBuffer.trim() || `Live Captions helper exited with code ${code}.`));
  });
};

const startBridge = async (requested: LiveCaptionOptions = {kind: "windows", ids: []}) => {
  if (!supported) {
    addDebugMessage("Start ignored: Live Captions is not supported on this system.");
    return getState();
  }

  if (bridgeProcess || pendingStart) {
    addDebugMessage("Start ignored: helper is already running.");
    return getState();
  }

  const start = {source: requested, tokenizer: getTokenizer()};
  pendingStart = start;
  try {
    const bridgeArgs = process.platform === "win32" ? localCaptionArguments(requested, start.tokenizer) : [];
    if (process.platform === "darwin") {
      const localeResult = getLiveCaptionsAppleLocale(start.tokenizer);
      if (localeResult.error || !localeResult.locale) {
        setError(localeResult.error ?? "Live Captions language is unavailable.");
        return getState();
      }

      bridgeArgs.push("--locale", localeResult.locale);
      addDebugMessage(`Using Live Captions locale ${localeResult.locale} (${localeResult.languageCode}).`);
    }

    const bridgePath = await getBridgePath();
    let packDir: string | undefined;
    if (process.platform === "win32" && requested.kind !== "windows") {
      await checkLocalHelper(bridgePath);
      const id = requested.packId ?? CAPTIONS_PACK_ID;
      if (id !== CAPTIONS_PACK_ID && id !== alternativeCaptionPackId(bridgeArgs[1])) {
        throw new Error("Choose a caption model for the current language.");
      }
      try {
        packDir = await sys("langpack_caption_dir", {id});
      } catch {
        throw new Error("Local caption files failed verification. Reinstall the selected model in Home → Downloads → Live captions.");
      }
      if (!packDir) throw new Error("Download the selected model in Home → Downloads → Live captions or use Windows Live Captions.");
    }
    if (pendingStart !== start) return getState();
    source = requested;
    activeTokenizer = start.tokenizer;
    finishCaption();
    latestError = "";
    addDebugMessage("Starting Live Captions helper process...");

    bridgeProcess = createBridgeProcess(bridgePath, bridgeArgs, packDir);
    setState("starting");
    armStartupWatchdog();
    wireBridgeStreams(bridgeProcess, bridgeArgs[0] === "--local" && bridgeArgs[1] === "yue");
  } catch (error) {
    if (pendingStart !== start) return getState();
    const message = error instanceof Error ? error.message : String(error);
    addDebugMessage(`Start failed: ${message}`);
    setError(message);
  } finally {
    if (pendingStart === start) pendingStart = undefined;
  }

  return getState();
};

const stopBridge = () => {
  pendingStart = undefined;
  if (bridgeProcess) {
    const processToStop = bridgeProcess;
    bridgeProcess = null;
    clearStartupWatchdog();
    addDebugMessage("Stopping Live Captions helper process...");
    terminateHelper(processToStop);
  } else {
    addDebugMessage("Stop requested while helper was not running.");
  }

  latestError = "";
  finishCaption();
  setState(supported ? "stopped" : "unsupported");
  return getState();
};

export const notifyLiveCaptionsLanguageChange = () => {
  if (!bridgeProcess && !pendingStart) return;
  const selected = pendingStart?.source ?? source;
  if (process.platform !== "darwin" && selected.kind === "windows") return;
  if ((pendingStart?.tokenizer ?? activeTokenizer) === getTokenizer()) return;

  addDebugMessage("Language changed; restarting Live Captions with the new locale.");
  stopBridge();
  void startBridge(selected);
};

export function registerLiveCaptionsHandlers(nextGetTokenizer: () => string = () => "") {
  getTokenizer = nextGetTokenizer;
  ipcMain.handle("live-captions:is-supported", async () => supported);
  ipcMain.handle("live-captions:get-state", async () => getState());
  ipcMain.handle("live-captions:get-history", () => history.readEntries());
  ipcMain.handle("live-captions:list-sources", listSources);
  ipcMain.handle("live-captions:clear-history", () => {
    ++captionRevision;
    localContext = "";
    resetCaptionSink();
    history.clear();
    sendToRenderers("live-captions:state", getState());
  });
  ipcMain.handle("live-captions:start", async (_, options?: LiveCaptionOptions) => startBridge(options));
  ipcMain.handle("live-captions:stop", async () => stopBridge());
  ipcMain.handle("live-captions:leave", () => {
    if ((pendingStart || bridgeProcess) && (pendingStart?.source ?? source).kind !== "windows") stopBridge();
  });

  app.on("before-quit", () => {
    ++captionRevision;
    pendingStart = undefined;
    if (bridgeProcess) {
      terminateHelper(bridgeProcess);
      bridgeProcess = null;
    }
    resetCaptionSink();
  });
}
