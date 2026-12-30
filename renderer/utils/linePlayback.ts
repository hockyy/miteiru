import type {NativePlayer} from './nativePlayer';
import type {PlaybackClock} from './playbackClock';

export interface ClipRange {startMs: number; endMs: number}
type Player = Pick<NativePlayer, 'on' | 'off' | 'play' | 'pause' | 'paused' | 'currentTime' | 'playbackRate'>;

/** Play anyway if the player never says that a seek is done. */
const SEEK_TIMEOUT_MS = 1500;

/**
 * Plays one stretch of a clip and stops at its end, however short it is.
 *
 * Positions from before a seek keep arriving for a moment. Taken at face value they would end a line before it
 * starts, or run past a short one into the lines the learner hasn't heard yet. So every start pauses, seeks, and
 * plays only when the player reports the seek as done. From then on the end is simply the first position past it.
 */
export class LinePlayback {
  loop = false;
  /** The clip reached its last frame and nothing asked for more. */
  onEnded?: () => void;
  private range: (ClipRange & {once: boolean}) | null = null;
  private seeking = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly stopClock: () => void;

  constructor(private readonly player: Player, private readonly clock: PlaybackClock) {
    player.on('seeked', this.seeked);
    player.on('ended', this.ended);
    this.stopClock = clock.subscribe(this.tick);
  }

  /** A line is playing, or paused in the middle. */
  get inRange() { return this.range !== null; }

  /** `once` plays a line a single time even while lines repeat. */
  playRange({startMs, endMs}: ClipRange, {rate, once = false}: {rate: number; once?: boolean}) {
    this.range = {startMs, endMs, once};
    this.player.playbackRate(rate);
    this.start(startMs);
  }

  /** From here to the end of the clip. */
  playFrom(startMs: number, rate: number) {
    this.range = null;
    this.player.playbackRate(rate);
    this.start(startMs);
  }

  pause() {
    this.settle();
    this.player.pause();
  }

  /** Carry on from where it paused. The end of a line still counts. */
  resume() {
    if (!this.seeking) void this.player.play();
  }

  dispose() {
    this.settle();
    this.range = null;
    this.stopClock();
    this.player.off('seeked', this.seeked);
    this.player.off('ended', this.ended);
  }

  private settle() {
    clearTimeout(this.timer);
    this.seeking = false;
  }

  private start(ms: number) {
    this.settle();
    this.player.pause();
    this.seeking = true;
    this.player.currentTime(ms / 1000);
    this.clock.set(ms / 1000);
    this.timer = setTimeout(this.seeked, SEEK_TIMEOUT_MS);
  }

  private readonly seeked = () => {
    if (!this.seeking) return;
    this.settle();
    void this.player.play();
  };

  private readonly tick = () => {
    if (!this.range || this.seeking || this.player.paused() || this.clock.get() * 1000 < this.range.endMs) return;
    this.finishRange();
  };

  /** The last line can end with the file itself, before the clock reaches its written end. */
  private readonly ended = () => {
    if (this.seeking) return;
    if (this.range) return this.finishRange();
    this.player.pause();
    this.onEnded?.();
  };

  private finishRange() {
    const range = this.range!;
    if (this.loop && !range.once) return this.start(range.startMs);
    this.range = null;
    this.player.pause();
  }
}
