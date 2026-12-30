import {seekSeconds, type PlaybackClock} from "./playbackClock";
import {videoConstants} from "./constants";
import {invoke} from "@tauri-apps/api/core";
import {getCurrentWebviewWindow} from "@tauri-apps/api/webviewWindow";

/** Running inside the Tauri desktop shell (native video via libmpv is available). */
export const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** mpv wants a filesystem path; the page keeps Windows paths as "/C:/...". */
export const nativeMediaPath = (path: string) => (/^\/[A-Za-z]:[\\/]/.test(path) ? path.slice(1) : path);

type Listener = () => void;
/** `src` names the video for the page (a file, a YouTube link); `path` is what mpv opens. */
type Source = { src: string; path: string; type?: string; httpHeaders?: Record<string, string> };
type PlayerEvent = {
  type: string;
  name?: string;
  value?: string | null;
  reason?: string;
  error?: string;
  level?: string;
  text?: string;
};

const OBSERVED = ["time-pos", "duration", "pause", "eof-reached", "paused-for-cache", "speed", "volume",
  "video-out-params/aspect", "video-out-params/rotate"];
/** How long a queued player command may take before the ones after it go ahead anyway. */
const COMMAND_TIMEOUT_MS = 5000;

let activePlayer: NativePlayer | null = null;
/** The player on screen, for hooks that act on playback outside the video component. */
export const getActiveNativePlayer = () => activePlayer;
const setActiveNativePlayer = (player: NativePlayer | null) => {
  activePlayer = player;
};

const setVideoAspect = (ratio = 0) => {
  const style = globalThis.document?.documentElement?.style;
  if (Number.isFinite(ratio) && ratio > 0) style?.setProperty("--video-aspect", String(ratio));
  else style?.removeProperty("--video-aspect");
};

/**
 * libmpv playing in the window under the page, behind the same playback API the
 * video page and its hooks use (on/off, currentTime, duration, paused, play/pause, playbackRate,
 * volume, src). mpv draws into the window itself, so nothing here touches frames.
 */
export class NativePlayer {
  private listeners = new Map<string, Set<Listener>>();
  private props = new Map<string, string | null>();
  private disposed = false;
  private source = "";
  private lastTime = 0;
  private lastTimeAt = 0;
  private ticking: ReturnType<typeof setInterval> | undefined;
  private unlisten: (() => void) | null = null;
  /** Commands reach mpv in the order given: a seek after the loadfile it is for, a loadfile after its headers. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly element: HTMLElement, private readonly clock: Pick<PlaybackClock, "set">) {}

  async open() {
    // A retry after a failed start must not leave the earlier listener behind.
    this.unlisten?.();
    this.unlisten = null;
    // Miteiru draws subtitles itself; mpv only shows the picture.
    await invoke("player_open", {options: {"sub-visibility": "no"}});
    if (this.disposed) return;
    const unlisten = await getCurrentWebviewWindow().listen<PlayerEvent>("player://event", (e) => this.onEvent(e.payload));
    if (this.disposed) return unlisten();
    this.unlisten = unlisten;
    await invoke("player_observe", {names: OBSERVED});
    if (!this.disposed) setActiveNativePlayer(this);
  }

  /** Interpolate only during playback. A paused seek arrives directly through time-pos. */
  private syncClock() {
    const running = this.lastTimeAt && !this.paused() && this.props.get("eof-reached") !== "yes"
      && this.props.get("paused-for-cache") !== "yes";
    if (running && this.ticking === undefined) {
      this.lastTimeAt = performance.now();
      this.ticking = setInterval(() => this.clock.set(this.currentTime()), videoConstants.subtitleFramerate);
    } else if (!running && this.ticking !== undefined) {
      clearInterval(this.ticking);
      this.ticking = undefined;
    }
    if (this.lastTimeAt) this.clock.set(this.lastTime);
  }

  /** ASS coordinates are relative to the picture inside mpv's letterbox. Account for non-square
   * pixels and any final rotation left to the video output. */
  private syncVideoAspect() {
    const aspect = Number(this.props.get("video-out-params/aspect"));
    const rotation = Number(this.props.get("video-out-params/rotate"));
    setVideoAspect(Math.abs(rotation % 180) === 90 ? 1 / aspect : aspect);
  }

  private onEvent(ev: PlayerEvent) {
    if (this.disposed) return;
    if (ev.type === "property" && ev.name) {
      const previous = this.props.get(ev.name);
      const value = ev.value ?? null;
      this.props.set(ev.name, value);
      switch (ev.name) {
        case "video-out-params/aspect":
        case "video-out-params/rotate":
          this.syncVideoAspect();
          break;
        case "time-pos":
          if (value !== null) {
            this.lastTime = Number(value);
            this.lastTimeAt = performance.now();
            if (this.ticking === undefined) this.syncClock();
          } else {
            this.lastTimeAt = 0;
            this.syncClock();
          }
          break;
        case "duration":
          if (value !== null) {
            if (previous == null) this.emit("loadedmetadata");
            this.emit("durationchange");
          }
          break;
        case "pause":
          this.syncClock();
          if (value === "yes") this.emit("pause");
          else if (value === "no" && previous !== undefined) {
            this.emit("play");
            this.emit("playing");
          }
          break;
        case "eof-reached":
          this.syncClock();
          if (value === "yes") this.emit("ended");
          break;
        case "paused-for-cache":
          this.syncClock();
          break;
      }
    } else if (ev.type === "playback-restart") {
      // Two consecutive files with the same aspect need not trigger a property change.
      this.syncVideoAspect();
      // Also while paused: from here on, every reported position is from after the seek.
      this.emit("seeked");
      if (!this.paused()) this.emit("playing");
    } else if (ev.type === "end-file") {
      this.lastTimeAt = 0;
      this.syncClock();
      if (ev.reason === "error") {
        console.error("[native-video] playback failed", ev.error);
        this.emit("error");
      }
    } else if (ev.type === "log" && ev.level === "error") {
      console.error("[native-video]", ev.text?.trim());
    }
  }

  private emit(name: string) {
    this.listeners.get(name)?.forEach((fn) => {
      try {
        fn();
      } catch (e) {
        console.error(`[native-video] ${name} listener failed`, e);
      }
    });
  }

  private run(cmd: string, args: Record<string, unknown>) {
    if (this.disposed) return;
    this.queue = this.queue
      .then(() => {
        if (this.disposed) return undefined;
        // A call that never answers must not hold back every later one (pause, seek, resize).
        let timer: ReturnType<typeof setTimeout> | undefined;
        const stuck = new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`no answer in ${COMMAND_TIMEOUT_MS} ms`)), COMMAND_TIMEOUT_MS);
        });
        return Promise.race([invoke(cmd, args), stuck]).finally(() => clearTimeout(timer));
      })
      .catch((e) => console.error(`[native-video] ${cmd} failed`, e));
  }

  on(name: string, fn: Listener) {
    if (!this.listeners.has(name)) this.listeners.set(name, new Set());
    this.listeners.get(name)!.add(fn);
  }

  off(name: string, fn: Listener) {
    this.listeners.get(name)?.delete(fn);
  }

  currentSrc() {
    return this.source;
  }

  src(sources: Source | Source[]) {
    const source = Array.isArray(sources) ? sources[0] : sources;
    if (!source) return;
    this.source = source.src;
    this.props.delete("duration");
    this.props.delete("time-pos");
    setVideoAspect();
    this.lastTime = 0;
    this.lastTimeAt = 0;
    this.syncClock();
    this.clock.set(0);
    // A stream (YouTube through yt-dlp) brings the headers its URLs need. Local files need none,
    // so whatever an earlier stream set can stay.
    if (source.httpHeaders) {
      const {"User-Agent": userAgent, ...others} = source.httpHeaders;
      if (userAgent) this.run("player_set", {name: "user-agent", value: userAgent});
      this.run("player_command", {args: ["change-list", "http-header-fields", "clr", ""]});
      for (const [name, value] of Object.entries(others)) {
        this.run("player_command", {args: ["change-list", "http-header-fields", "append", `${name}: ${value}`]});
      }
    }
    this.run("player_command", {args: ["loadfile", nativeMediaPath(source.path), "replace"]});
  }

  /** The last time reported by mpv, excluding interpolation and an unconfirmed seek target. */
  observedTime(): number | null {
    const position = this.props.get("time-pos");
    return position == null ? null : Number(position);
  }

  /** Smooth between mpv's per-frame time-pos updates, so subtitles change on time. */
  currentTime(seconds?: number): number {
    if (seconds !== undefined) {
      seconds = seekSeconds(seconds);
      this.lastTime = seconds;
      this.lastTimeAt = performance.now();
      this.run("player_command", {args: ["seek", String(seconds), "absolute+exact"]});
      return seconds;
    }
    if (this.ticking === undefined || !this.lastTimeAt) return this.lastTime;
    const ahead = ((performance.now() - this.lastTimeAt) / 1000) * this.playbackRate();
    const duration = this.duration();
    const t = this.lastTime + Math.min(ahead, 0.25);
    return Number.isFinite(duration) ? Math.min(t, duration) : t;
  }

  duration() {
    const d = this.props.get("duration");
    return d == null ? NaN : Number(d);
  }

  paused() {
    return this.props.get("pause") !== "no";
  }

  play() {
    this.run("player_set", {name: "pause", value: "no"});
    return Promise.resolve();
  }

  pause() {
    this.run("player_set", {name: "pause", value: "yes"});
  }

  playbackRate(rate?: number): number {
    if (rate !== undefined) {
      this.run("player_set", {name: "speed", value: String(rate)});
      return rate;
    }
    return Number(this.props.get("speed") ?? 1) || 1;
  }

  volume(level?: number): number {
    if (level !== undefined) {
      this.run("player_set", {name: "volume", value: String(Math.round(level * 100))});
      return level;
    }
    return (Number(this.props.get("volume") ?? 100) || 0) / 100;
  }

  /** Switch audio track (mpv track id); replaces re-encoding for multi-track files. */
  setAudioTrack(id: number | "auto") {
    this.run("player_set", {name: "aid", value: String(id)});
  }

  /** The audio track mpv plays now (its track id, counting from 1), or null when it has none or doesn't say. */
  async audioTrack(): Promise<number | null> {
    if (this.disposed) return null;
    // After any switch still queued, and never waiting long on a player that doesn't answer.
    const answer = this.queue.then(() => invoke<string | null>("player_get", {name: "aid"}));
    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500));
    const value = await Promise.race([answer, timeout]).catch(() => null);
    const id = Number(value);
    return Number.isInteger(id) && id > 0 ? id : null;
  }

  /** Fit the video into the element's box. */
  updateRect() {
    const r = this.element.getBoundingClientRect();
    this.run("player_set_rect", {
      rect: {x: r.left, y: r.top, width: r.width, height: r.height},
      viewport: {x: 0, y: 0, width: window.innerWidth, height: window.innerHeight},
    });
  }

  el() {
    return this.element;
  }

  error() {
    return null;
  }

  isDisposed() {
    return this.disposed;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    clearInterval(this.ticking);
    this.ticking = undefined;
    if (activePlayer === this) {
      setVideoAspect();
      setActiveNativePlayer(null);
    }
    this.unlisten?.();
    this.listeners.clear();
    invoke("player_close").catch(() => undefined);
  }
}
