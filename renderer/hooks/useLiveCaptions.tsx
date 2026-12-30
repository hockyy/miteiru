import {useCallback, useEffect, useMemo, useRef, useState} from "react";
import {
  defaultLiveCaptionRefreshIntervalMs,
  LiveCaptionDevices,
  LiveCaptionEntry,
  LiveCaptionOptions,
  LiveCaptionsApiState,
  maxLiveCaptionDebugMessages,
  maxCaptionApps
} from "../types/liveCaptions";
import {CAPTIONS_PACK_ID, captionModel} from "../utils/languagePacks";
import {useCaptionSharing} from "./useCaptionSharing";
import {useFloatingCaptions} from "./useFloatingCaptions";
import {useFloatingCaptionFont} from "./useFloatingCaptionFont";

const trimDebugMessages = (messages: string[]) => messages.slice(-maxLiveCaptionDebugMessages);

const initialState: LiveCaptionsApiState = {
  supported: false,
  state: "unsupported",
  running: false,
  latestCaption: "",
  latestError: ""
};

const getErrorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);

/** A model selected for a previous language must never silently start Standard. */
export function captionModelSelection(devices: LiveCaptionDevices | null, packId?: string) {
  const candidate = captionModel(devices?.alternativePackId);
  const alternative = candidate.id !== CAPTIONS_PACK_ID && candidate.id === devices?.alternativePackId ? candidate : undefined;
  const id = packId ?? CAPTIONS_PACK_ID;
  const standard = id === CAPTIONS_PACK_ID;
  const supported = standard || id === alternative?.id;
  const installed = supported && (standard ? !!devices?.modelReady : !!devices?.installedPackIds?.includes(id));
  return {model: captionModel(id), alternative, supported, installed};
}

// Selection lives only for this session. Enumerating sources never opens an audio stream.
function useCaptionSource(state: LiveCaptionsApiState) {
  const [selection, setOptions] = useState<LiveCaptionOptions | null>(null);
  const [devices, setDevices] = useState<LiveCaptionDevices | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState(0);
  const enabled = state.supported && window.miteiru.platform === "win32";
  const options = (state.running ? state.source : selection ?? state.source) ?? defaultSource;
  const refresh = useCallback(() => setRevision(previous => previous + 1), []);
  useEffect(() => {
    if (!enabled || options.kind === "windows") {
      setDevices(null);
      setLoading(false);
      setError("");
      return;
    }
    let current = true;
    setLoading(true);
    setError("");
    window.miteiru.liveCaptions.listSources().then(list => {
      if (current) setDevices(list);
    }, err => {
      if (current) {
        setDevices(null);
        setError(getErrorMessage(err));
      }
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [enabled, options.kind, revision]);

  return useMemo(() => {
    if (!enabled) return undefined;
    const {kind, ids} = options;
    const list = kind === "mic" ? devices?.microphones : devices?.apps;
    const validSelection = kind === "system" || (
      (kind === "mic" ? ids.length === 1 : ids.length > 0 && ids.length <= maxCaptionApps)
      && ids.every(id => list?.some(device => device.id === id))
    );
    const canStart = kind === "windows" || (!loading && !!validSelection && captionModelSelection(devices, options.packId).installed);
    return {options, setOptions, devices, loading, error, refresh, canStart};
  }, [enabled, options, devices, loading, error, refresh]);
}

const defaultSource: LiveCaptionOptions = {kind: "windows", ids: []};

function useCaptionHistory(state: LiveCaptionsApiState, caption: string) {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<LiveCaptionEntry[]>([]);
  const [error, setError] = useState("");
  const generation = useRef(0);

  // Request snapshots only while visible, at the same cadence as the overlay.
  // A stop or clear changes the state even when the visible caption hasn't changed.
  useEffect(() => {
    if (!open) return;
    const request = generation.current;
    let current = true;
    window.miteiru.liveCaptions.getHistory().then(rows => {
      if (!current || request !== generation.current) return;
      setEntries(rows);
      setError("");
    }, () => {
      if (current && request === generation.current) setError("Couldn’t load caption history.");
    });
    return () => { current = false; };
  }, [open, caption, state]);

  const clear = useCallback(async () => {
    ++generation.current;
    try {
      await window.miteiru.liveCaptions.clearHistory();
      setEntries([]);
      setError("");
    } catch {
      setError("Couldn’t clear caption history.");
    }
  }, []);

  return useMemo(() => ({
    open, setOpen, entries, clear, error, available: open || state.running || !!state.hasHistory,
  }), [open, entries, clear, error, state.running, state.hasHistory]);
}

const useLiveCaptions = (lang = "") => {
  const [liveCaptionsState, setLiveCaptionsState] = useState<LiveCaptionsApiState>(initialState);
  const [caption, setCaption] = useState("");
  const history = useCaptionHistory(liveCaptionsState, caption);
  const source = useCaptionSource(liveCaptionsState);
  const floatingFont = useFloatingCaptionFont(!!source);
  const sharing = useCaptionSharing();
  const isSharing = !!sharing?.status.active;
  const [error, setError] = useState("");
  const floating = useFloatingCaptions(
    !!floatingFont && liveCaptionsState.state === "running" && liveCaptionsState.running && !error,
    {text: caption.trim(), lang, mic: source?.options.kind === "mic"}, floatingFont
  );
  const [debugMessages, setDebugMessages] = useState<string[]>([]);
  const [refreshIntervalMs, setRefreshIntervalMs] = useState(defaultLiveCaptionRefreshIntervalMs);
  const latestCaptionRef = useRef("");
  const visibleCaptionRef = useRef("");
  const refreshIntervalRef = useRef(defaultLiveCaptionRefreshIntervalMs);
  const lastCaptionFlushRef = useRef(0);
  const captionFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const replaceDebugMessages = useCallback((messages: string[] = []) => {
    setDebugMessages(trimDebugMessages(messages));
  }, []);

  const addDebugMessage = useCallback((message: string) => {
    const timestamp = new Date().toLocaleTimeString();
    setDebugMessages((current) => trimDebugMessages([...current, `[${timestamp}] ${message}`]));
  }, []);

  const clearCaptionTimer = useCallback(() => {
    if (!captionFlushTimerRef.current) return;
    clearTimeout(captionFlushTimerRef.current);
    captionFlushTimerRef.current = null;
  }, []);

  const flushCaption = useCallback(() => {
    lastCaptionFlushRef.current = Date.now();
    visibleCaptionRef.current = latestCaptionRef.current;
    setCaption(visibleCaptionRef.current);
    captionFlushTimerRef.current = null;
  }, []);

  const queueCaptionUpdate = useCallback((nextCaption: string) => {
    latestCaptionRef.current = nextCaption;
    // The bridge also sends the current text with state changes. A duplicate
    // must not consume the next refresh or leave a reverted edit queued.
    if (nextCaption === visibleCaptionRef.current) {
      clearCaptionTimer();
      return;
    }
    const elapsed = Date.now() - lastCaptionFlushRef.current;
    const refreshMs = refreshIntervalRef.current;

    // Show the first words immediately. Only throttle revisions to visible text.
    if (!visibleCaptionRef.current || !nextCaption || elapsed >= refreshMs) {
      clearCaptionTimer();
      flushCaption();
      return;
    }

    if (!captionFlushTimerRef.current) {
      captionFlushTimerRef.current = setTimeout(flushCaption, refreshMs - elapsed);
    }
  }, [clearCaptionTimer, flushCaption]);

  const applyApiState = useCallback((state: LiveCaptionsApiState, options?: { flushCaption?: boolean }) => {
    setLiveCaptionsState(state);
    setError(state.latestError ?? "");
    if (state.debugMessages) replaceDebugMessages(state.debugMessages);

    const nextCaption = state.latestCaption ?? "";
    if (options?.flushCaption) {
      clearCaptionTimer();
      latestCaptionRef.current = nextCaption;
      visibleCaptionRef.current = nextCaption;
      setCaption(nextCaption);
      return;
    }

    queueCaptionUpdate(nextCaption);
  }, [clearCaptionTimer, queueCaptionUpdate, replaceDebugMessages]);

  useEffect(() => {
    refreshIntervalRef.current = refreshIntervalMs;

    if (captionFlushTimerRef.current && latestCaptionRef.current !== visibleCaptionRef.current) {
      clearCaptionTimer();
      queueCaptionUpdate(latestCaptionRef.current);
    }
  }, [clearCaptionTimer, queueCaptionUpdate, refreshIntervalMs]);

  useEffect(() => {
    let mounted = true;

    addDebugMessage("Loading Live Captions state from main process...");
    window.miteiru.liveCaptions.getState()
    .then((state) => {
      if (!mounted) return;
      applyApiState(state, {flushCaption: true});
      addDebugMessage(`Initial state: ${state.state}`);
    })
    .catch((err) => {
      if (!mounted) return;
      const message = getErrorMessage(err);
      setError(message);
      addDebugMessage(`Failed to read state: ${message}`);
    });

    const removeCaptionListener = window.miteiru.liveCaptions.onCaption((nextCaption) => {
      queueCaptionUpdate(nextCaption);
    });
    const removeStateListener = window.miteiru.liveCaptions.onState((state) => {
      applyApiState(state);
    });
    const removeErrorListener = window.miteiru.liveCaptions.onError((nextError) => {
      setError(nextError);
      addDebugMessage(`Error event: ${nextError}`);
    });
    const removeDebugListener = window.miteiru.liveCaptions.onDebug((message) => {
      setDebugMessages((current) => trimDebugMessages([...current, message]));
    });

    return () => {
      mounted = false;
      removeCaptionListener();
      removeStateListener();
      removeErrorListener();
      removeDebugListener();
      clearCaptionTimer();
    };
  }, [addDebugMessage, applyApiState, clearCaptionTimer, queueCaptionUpdate]);

  const start = useCallback(async () => {
    if (source && !source.canStart) return;
    // Sharing was agreed to before the microphone was. Ask again before a voice reaches other devices.
    if (isSharing && source?.options.kind === "mic" && !window.confirm(
      "Caption sharing is on. Paired viewers will see what your microphone picks up. Start mic captions?")) return;
    addDebugMessage("Start requested.");
    try {
      const state = await window.miteiru.liveCaptions.start(source?.options);
      applyApiState(state);
      addDebugMessage(`Start returned state: ${state.state}`);
    } catch (err) {
      const message = getErrorMessage(err);
      setError(message);
      addDebugMessage(`Start failed: ${message}`);
    }
  }, [addDebugMessage, applyApiState, source, isSharing]);

  const stop = useCallback(async () => {
    addDebugMessage("Stop requested.");
    try {
      const state = await window.miteiru.liveCaptions.stop();
      applyApiState({...state, latestCaption: ""}, {flushCaption: true});
      addDebugMessage(`Stop returned state: ${state.state}`);
    } catch (err) {
      const message = getErrorMessage(err);
      setError(message);
      addDebugMessage(`Stop failed: ${message}`);
    }
  }, [addDebugMessage, applyApiState]);

  const toggle = useCallback(async () => {
    if (liveCaptionsState.running || liveCaptionsState.state === "starting") {
      await stop();
    } else {
      await start();
    }
  }, [liveCaptionsState.running, liveCaptionsState.state, start, stop]);

  return useMemo(() => ({
    supported: liveCaptionsState.supported,
    state: liveCaptionsState.state,
    running: liveCaptionsState.running,
    starting: liveCaptionsState.state === "starting",
    caption,
    floating,
    floatingFont,
    history,
    source,
    sharing,
    error,
    debugMessages,
    refreshIntervalMs,
    setRefreshIntervalMs,
    toggle
  }), [
    caption,
    floating,
    floatingFont,
    history,
    source,
    sharing,
    debugMessages,
    error,
    liveCaptionsState.running,
    liveCaptionsState.state,
    liveCaptionsState.supported,
    refreshIntervalMs,
    toggle
  ]);
};

export default useLiveCaptions;
