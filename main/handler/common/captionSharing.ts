import {sys} from "../../../renderer/platform/backend/sys";
import {ipcMain} from "../../../renderer/platform/backend/shims/desktop";
import {createCaptionStream, type CaptionEvent, type CaptionLine} from "../../helpers/captionStream";
import {
  analyzeCaptionTokens, type CaptionTokenDelta, type CaptionTokenState
} from "../../helpers/captionTokens";
import {
  CAPTION_TRANSLATION_TARGETS, captionTranslationConfigured, translateCaption, type CaptionTranslationTarget
} from "../../helpers/captionTranslation";
import {toolLanguageForCode, type ToolLanguage} from "../../language/languages";
import type {LanguageToolDeps} from "../../mcp/languageTools";
import type {installCaptionSink} from "./liveCaptionsHandlers";

type Stamp = {sessionId: string; atMs: number};
type Revision = Stamp & Pick<CaptionLine, "utteranceId" | "revision">;
// Rust checks the audience generations at the IPC boundary, then strips
// them before emitting events. Reconnects can race an in-flight publication.
export type CaptionShareEvent = {audience: number} & (
  | CaptionEvent
  | Stamp & {type: "status"; lang: string; live: boolean}
  | Revision & {type: "translation"; translationAudience: number; target: string; text: string}
  | Revision & CaptionTokenDelta & {
    type: "analysis"; analysisAudience: number; baseRevision: number | null; tokens: CaptionTokenState["tokens"]
  }
);

type Dependencies = {
  installCaptionSink: typeof installCaptionSink;
  language: Pick<LanguageToolDeps, "ensureLanguage" | "analyze">;
  source: () => string | undefined;
  readStatus: () => Promise<unknown>;
  publish: (event: CaptionShareEvent) => Promise<void>;
  configured?: typeof captionTranslationConfigured;
  translate?: typeof translateCaption;
  analyze?: typeof analyzeCaptionTokens;
  now?: () => number;
  schedule?: (callback: () => void, delay: number) => () => void;
};

type Demand = {
  sessionId: string;
  audience: number;
  analysisAudience: number;
  translationAudience: number;
  target?: CaptionTranslationTarget;
};

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const positive = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0;

// Neither a viewer query nor a preference saved for another feature authorizes
// cloud work. The local session must grant the same target that has listeners.
function demand(status: unknown): Demand | undefined {
  if (!record(status) || status.active !== true || typeof status.sessionId !== "string" || !status.sessionId
      || !positive(status.audience) || !record(status.subscribers)) return;
  const {transcript, analysis, translations} = status.subscribers;
  if (!positive(transcript)) return;
  const {sessionId, audience, translationAudience, analysisAudience} = status;
  const target = CAPTION_TRANSLATION_TARGETS.find(code => code === status.translationTarget
    && record(translations) && positive(translations[code]) && translations[code] <= transcript);
  return {
    sessionId, audience, target: positive(translationAudience) ? target : undefined,
    translationAudience: target && positive(translationAudience) ? translationAudience : 0,
    analysisAudience: status.analysis === true && positive(analysisAudience) && positive(analysis)
      && analysis <= transcript ? analysisAudience : 0
  };
}

type Work = {
  revision: number;
  analysis?: AbortController;
  translation?: AbortController;
  previous?: {revision: number; state: CaptionTokenState};
};

const scheduleOnce = (callback: () => void, delay: number) => {
  const timer = setTimeout(callback, delay);
  return () => clearTimeout(timer);
};
const sameAudience = (a: Demand, b: Demand) => a.sessionId === b.sessionId && a.audience === b.audience;
const sameTranslation = (a: Demand, b: Demand) =>
  a.target === b.target && a.translationAudience === b.translationAudience;

/** One observer of the existing local capture. Never starts or stops recognition. */
export function createCaptionSharing({
  installCaptionSink, language, source, readStatus, publish, configured = captionTranslationConfigured,
  translate = translateCaption, analyze = analyzeCaptionTokens, now = Date.now, schedule = scheduleOnce
}: Dependencies) {
  let active: Demand | undefined;
  let stream: ReturnType<typeof createCaptionStream>;
  let streamSession: string | undefined;
  let live = false;
  let lang: ToolLanguage | null = null;
  let detach: (() => void) | undefined;
  let cancelWake: (() => void) | undefined;
  let wakeAt: number | undefined;
  let read = 0;
  let closed = false;
  const work = new Map<string, Work>();

  // The local capture handler never waits for a viewer, IPC or enrichment.
  function send(event: CaptionShareEvent) {
    void publish(event).catch(() => undefined);
  }
  function status() {
    if (active) send({
      type: "status", sessionId: active.sessionId, audience: active.audience, atMs: now(), lang: lang ?? "", live
    });
  }

  async function tokens(line: CaptionLine, job: Work, source: ToolLanguage, grant: Demand, signal: AbortSignal) {
    const previous = job.previous;
    const {state, delta} = await analyze(language, source, line.text, previous?.state, signal);
    if (stale(signal)) return;
    job.previous = {state, revision: line.revision};
    send({
      type: "analysis", sessionId: grant.sessionId, audience: grant.audience, analysisAudience: grant.analysisAudience,
      atMs: now(), utteranceId: line.utteranceId, revision: line.revision,
      baseRevision: previous?.revision ?? null, tokens: state.tokens, ...delta
    });
  }

  async function translation(line: CaptionLine, source: ToolLanguage, grant: Demand, signal: AbortSignal) {
    const target = grant.target;
    if (!target || signal.aborted || !await configured() || stale(signal)) return;
    // Confirm the current authenticated count and paid opt-in again at the
    // point of dispatch, even if a disconnect event is still in transit.
    const current = demand(await readStatus());
    if (stale(signal) || !current || !sameAudience(grant, current) || !sameTranslation(grant, current)) return;
    const text = await translate({text: line.text, source, target, enabled: true, provider: "openrouter", signal});
    if (!stale(signal)) send({
      type: "translation", sessionId: grant.sessionId, audience: grant.audience, translationAudience: grant.translationAudience,
      atMs: now(), utteranceId: line.utteranceId, revision: line.revision, target, text
    });
  }

  // The system can sleep through the scheduled wake. Never let an async
  // completion win the race with an overdue expiry when the machine resumes.
  function stale(signal: AbortSignal) {
    if (signal.aborted || !active) return true;
    if (wakeAt !== undefined && wakeAt <= now()) deliver(stream.expire(now()));
    return signal.aborted;
  }

  function cancel(job: Work) {
    job.analysis?.abort();
    job.translation?.abort();
  }

  // One timer for the earliest visible-line expiry. No interval or idle wakeups.
  function wake(deadline?: number) {
    if (deadline === wakeAt) return;
    cancelWake?.();
    cancelWake = undefined;
    wakeAt = deadline;
    if (deadline === undefined) return;
    cancelWake = schedule(() => {
      cancelWake = undefined;
      wakeAt = undefined;
      if (active) deliver(stream.expire(now()));
    }, Math.max(0, deadline - now()));
  }

  function reconcile() {
    const grant = active;
    if (!grant) return;
    wake(stream.nextExpiry());
    if (!live || !lang || (!grant.analysisAudience && !grant.target)) {
      for (const job of work.values()) cancel(job);
      work.clear();
      return;
    }
    const lines = stream.snapshot();
    for (const [id, job] of work) {
      const line = lines.find(item => item.utteranceId === id);
      if (!line || line.revision !== job.revision) {
        cancel(job);
        work.delete(id);
        // Only the last delivered token state can be a delta base. Keep it
        // across revisions of this one visible utterance, never after removal.
        if (line && grant.analysisAudience && job.previous) work.set(id, {revision: line.revision, previous: job.previous});
      }
    }
    for (const line of lines) {
      const job: Work = work.get(line.utteranceId) ?? {revision: line.revision};
      work.set(line.utteranceId, job);
      if (grant.analysisAudience && !job.analysis) {
        job.analysis = new AbortController();
        void tokens(line, job, lang, grant, job.analysis.signal).catch(() => undefined);
      }
      // The learner's opt-in covers finished lines only. A final may reuse
      // the interim revision without requiring another local analysis.
      if (line.final && grant.target && grant.target !== lang && !job.translation) {
        job.translation = new AbortController();
        void translation(line, lang, grant, job.translation.signal).catch(() => undefined);
      }
    }
  }

  function deliver(events: CaptionEvent[]) {
    if (!active) return;
    // A newly attached audience can inherit a still-visible phrase. Keep
    // its original line timestamps and report the actual publication time.
    const atMs = now();
    for (const event of events) send({...event, atMs, audience: active.audience});
    reconcile();
  }

  function release() {
    active = undefined;
    detach?.();
    detach = undefined;
    wake();
    for (const job of work.values()) cancel(job);
    work.clear();
    stream?.reset(now());
    live = false;
    lang = null;
  }

  function apply(next: Demand | undefined) {
    if (active && (!next || !sameAudience(active, next))) release();
    if (!next) return;
    if (active) {
      if (sameTranslation(active, next) && active.analysisAudience === next.analysisAudience) return;
      for (const job of work.values()) {
        if (active.analysisAudience !== next.analysisAudience) {
          job.analysis?.abort();
          delete job.analysis;
          delete job.previous;
        }
        if (!sameTranslation(active, next)) {
          job.translation?.abort();
          delete job.translation;
        }
      }
      active = next;
      reconcile();
      return;
    }

    active = next;
    if (streamSession !== next.sessionId) {
      streamSession = next.sessionId;
      stream = createCaptionStream(streamSession);
    }
    lang = toolLanguageForCode(source() ?? "");
    // A new audience starts from the current raw input at its original time.
    // The reducer retains only its id counter between audiences in a session.
    detach = installCaptionSink((input, atMs) => {
      if (!active || !sameAudience(active, next)) return;
      if (!input) deliver(stream.reset(atMs));
      else if (live) deliver(stream.push(input, atMs));
    }, running => {
      if (!active || !sameAudience(active, next)) return;
      live = running;
      status();
      if (!running && work.size) reconcile();
    });
  }

  async function refresh(hint?: unknown) {
    if (closed) return;
    const ticket = ++read;
    // Renderer messages may only reduce demand pending the trusted read.
    if (active && hint !== undefined) {
      const signalled = demand(hint);
      if (!signalled || !sameAudience(active, signalled)) release();
      else apply({
        ...active,
        analysisAudience: active.analysisAudience === signalled.analysisAudience ? active.analysisAudience : 0,
        translationAudience: sameTranslation(active, signalled) ? active.translationAudience : 0,
        target: sameTranslation(active, signalled) ? active.target : undefined
      });
    }
    try {
      const confirmed = demand(await readStatus());
      if (ticket === read) apply(confirmed);
    } catch {
      if (ticket === read) release();
    }
  }

  function languageChanged() {
    if (!active) return;
    const current = toolLanguageForCode(source() ?? "");
    if (lang === current) return;
    lang = current;
    deliver(stream.reset(now()));
    status();
  }

  function dispose() {
    closed = true;
    ++read;
    release();
  }

  return {refresh, languageChanged, dispose};
}

/** The main webview forwards status changes, and the worker independently
 * reads the native service through its normal sys bridge before granting work. */
export function registerCaptionSharing(options: Pick<Dependencies, "language" | "source" | "installCaptionSink">) {
  // Tauri async commands can run on different threads. Preserve order at the
  // IPC boundary so a late 'appear' cannot resurrect a line after its 'remove'.
  // The native publish only enqueues a frame. It never waits for any client.
  let sent = Promise.resolve();
  const sharing = createCaptionSharing({
    ...options,
    readStatus: () => sys("caption_share_status"),
    publish: event => {
      const pending = sent.then(() => sys("caption_share_publish", {event}));
      sent = pending.catch(() => undefined);
      return pending;
    }
  });
  const changed = (_event: unknown, hint: unknown) => sharing.refresh(hint);
  // A fixed sample for the loopback diagnostic only. Never attach a sink or
  // read capture data, user settings, real grants or a translation provider.
  function sample(_event: unknown, probe: unknown) {
    if (!record(probe)) return;
    const {sessionId, index, audience, atMs} = probe;
    if (typeof sessionId !== "string" || !/^[\w-]{22}$/.test(sessionId) || !positive(audience)
        || !positive(atMs) || typeof index !== "number" || !Number.isInteger(index) || index < 0 || index >= 100) return;
    const [event] = createCaptionStream(sessionId).push({text: "字幕テスト " + index, final: true}, atMs);
    void sys("caption_share_publish", {event: {...event, audience}, diagnostic: true}).catch(() => undefined);
  }
  ipcMain.on("caption-share-status", changed);
  ipcMain.on("caption-share-sample", sample);
  void sharing.refresh();
  return {
    languageChanged: sharing.languageChanged,
    dispose() {
      ipcMain.removeListener("caption-share-status", changed);
      ipcMain.removeListener("caption-share-sample", sample);
      sharing.dispose();
    }
  };
}
