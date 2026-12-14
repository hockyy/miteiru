import {seekSeconds, type PlaybackClock} from "./playbackClock";
import {videoConstants} from "./constants";
import {parseYoutubeVideoId} from "./utils";

/** The part of the official IFrame Player API used by Miteiru. */
interface Frame {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  getDuration(): number;
  getVideoLoadedFraction(): number;
  getPlaybackRate(): number;
  setPlaybackRate(rate: number): void;
  getVolume(): number;
  setVolume(volume: number): void;
  mute(): void;
  unMute(): void;
  unloadModule?(name: string): void;
  destroy(): void;
}

type FrameEvents = {
  onReady(event: {target: Frame}): void;
  onStateChange(event: {data: number}): void;
  onAutoplayBlocked(): void;
  onError(event: {data: number}): void;
};
type IframeApi = {
  Player: new (iframe: HTMLIFrameElement, options: {events: FrameEvents}) => Frame;
};
type ApiWindow = Window & {YT?: IframeApi; onYouTubeIframeAPIReady?: () => void};

let pendingApi: Promise<IframeApi> | undefined;

/** Shared by the optional embed and the packaged smoke test. No network request on the native path. */
function loadApi(): Promise<IframeApi> {
  const page = window as ApiWindow;
  if (page.YT?.Player) return Promise.resolve(page.YT);
  if (pendingApi) return pendingApi;
  pendingApi = new Promise<IframeApi>((resolve, reject) => {
    const script = document.createElement("script");
    const previous = page.onYouTubeIframeAPIReady;
    const finish = () => {
      clearTimeout(timeout);
      script.onerror = null;
      if (page.onYouTubeIframeAPIReady === ready) page.onYouTubeIframeAPIReady = previous;
      if (page.YT?.Player) resolve(page.YT);
      else {
        script.remove();
        reject(new Error("Could not load the YouTube IFrame API."));
      }
    };
    const ready = () => {
      finish();
      previous?.();
    };
    const timeout = setTimeout(finish, 20_000);
    script.onerror = finish;
    script.src = "https://www.youtube.com/iframe_api";
    script.referrerPolicy = "strict-origin-when-cross-origin";
    page.onYouTubeIframeAPIReady = ready;
    document.head.appendChild(script);
  }).finally(() => { pendingApi = undefined; });
  return pendingApi;
}

type Listener = () => void;
const ENDED = 0;
const PLAYING = 1;
const PAUSED = 2;
const BUFFERING = 3;

/** Expose only the playback controls the page uses. The API maintains its own local time cache. */
export class YoutubePlayer {
  private readonly listeners = new Map<string, Set<Listener>>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private state = -1;
  private length = 0;
  private disposed = false;

  constructor(
    private readonly frame: Frame,
    private readonly clock: Pick<PlaybackClock, "set">,
    private readonly source: string,
    readonly initialTime: number
  ) {}

  on(name: string, listener: Listener) {
    if (this.disposed) return;
    if (!this.listeners.has(name)) this.listeners.set(name, new Set());
    this.listeners.get(name)!.add(listener);
    // React effects can subscribe after a cached player has already reported its duration.
    if (name === "loadedmetadata" && this.length > 0) {
      queueMicrotask(() => {
        if (this.listeners.get(name)?.has(listener)) listener();
      });
    }
  }

  off(name: string, listener: Listener) {
    this.listeners.get(name)?.delete(listener);
  }

  private emit(name: string) {
    this.listeners.get(name)?.forEach((listener) => listener());
  }

  private sample = () => {
    if (this.disposed) return;
    const duration = this.frame.getDuration();
    if (Number.isFinite(duration) && duration > 0 && this.length !== duration) {
      const first = !this.length;
      this.length = duration;
      if (first) this.emit("loadedmetadata");
      this.emit("durationchange");
    }
    this.clock.set(this.frame.getCurrentTime());
  };

  setState(next: number) {
    if (this.disposed || this.state === next) return;
    this.state = next;
    clearInterval(this.timer);
    this.timer = undefined;
    this.sample();
    if (next === PLAYING) {
      // YouTube may have enabled its own captions over Miteiru's.
      this.frame.unloadModule?.("captions");
      this.frame.unloadModule?.("cc");
      this.timer = setInterval(this.sample, videoConstants.subtitleFramerate);
      this.emit("play");
      this.emit("playing");
    } else if (next === PAUSED || next === ENDED) {
      this.emit("pause");
      if (next === ENDED) this.emit("ended");
    }
  }

  currentSrc() { return this.source; }
  duration() { return this.length || this.frame.getDuration(); }
  bufferedEnd() { return this.duration() * this.frame.getVideoLoadedFraction(); }
  paused() { return this.state !== PLAYING && this.state !== BUFFERING; }
  play() { if (!this.disposed) this.frame.playVideo(); }
  pause() { if (!this.disposed) this.frame.pauseVideo(); }

  currentTime(seconds?: number) {
    if (seconds === undefined) return this.frame.getCurrentTime();
    const target = seekSeconds(seconds);
    if (!this.disposed) this.frame.seekTo(target, true);
    return target;
  }

  playbackRate(rate?: number) {
    if (rate === undefined) return this.frame.getPlaybackRate();
    if (!this.disposed) this.frame.setPlaybackRate(rate);
    return rate;
  }

  volume(level?: number) {
    if (level === undefined) return this.frame.getVolume() / 100;
    if (!this.disposed) {
      this.frame.setVolume(Math.round(Math.max(0, Math.min(1, level)) * 100));
      if (level > 0) this.frame.unMute();
    }
    return level;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    clearInterval(this.timer);
    this.listeners.clear();
    this.frame.destroy();
  }
}

type EmbedOptions = {
  source: string;
  start: number;
  muted: boolean;
  clock: Pick<PlaybackClock, "set">;
  onReady(player: YoutubePlayer): void;
  onError(error: Error): void;
};

/** Returns cleanup immediately, including while the shared API script is loading. */
export function mountYoutubeEmbed(container: HTMLElement, options: EmbedOptions) {
  const videoId = parseYoutubeVideoId(options.source);
  let cancelled = false;
  let frame: Frame | undefined;
  let player: YoutubePlayer | undefined;
  const fail = (error: Error) => {
    if (cancelled) return;
    player?.setState(PAUSED);
    options.onError(error);
  };
  const start = Math.floor(seekSeconds(options.start));
  const create = async () => {
    if (!videoId) throw new Error("Invalid YouTube video id.");
    const api = await loadApi();
    if (cancelled) return;
    // Set the policy before navigation. The postMessage origin must match the actual app origin.
    const iframe = document.createElement("iframe");
    iframe.title = "YouTube video";
    iframe.width = iframe.height = "100%";
    iframe.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
    iframe.referrerPolicy = "strict-origin-when-cross-origin";
    const params = new URLSearchParams({
      enablejsapi: "1", origin: window.location.origin, widget_referrer: "https://miteiru.hocky.id",
      controls: "0", disablekb: "1", playsinline: "1", rel: "0", cc_load_policy: "0", start: String(start)
    });
    iframe.src = `https://www.youtube.com/embed/${videoId}?${params}`;
    container.replaceChildren(iframe);
    frame = new api.Player(iframe, {
      events: {
        onReady({target}) {
          if (cancelled || player) return;
          if (options.muted) target.mute();
          player = new YoutubePlayer(target, options.clock, options.source, start);
          options.onReady(player);
        },
        onStateChange({data}) { player?.setState(data); },
        onAutoplayBlocked() { player?.setState(PAUSED); },
        onError({data}) { fail(new Error(`YouTube player error ${data}`)); }
      }
    });
  };
  create().catch(fail);
  return () => {
    if (cancelled) return;
    cancelled = true;
    if (player) player.dispose();
    else frame?.destroy();
    container.replaceChildren();
  };
}
