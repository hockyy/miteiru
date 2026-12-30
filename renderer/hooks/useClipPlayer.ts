import {useCallback, useEffect, useRef, useState} from 'react';
import {type ClipRange, LinePlayback} from '../utils/linePlayback';
import {NativePlayer} from '../utils/nativePlayer';
import {usePlaybackClockInstance} from '../utils/playbackClock';

type PlayerStatus = {video: string; stage: HTMLElement; phase: 'ready' | 'failed'};

/**
 * One clip in the native player, played a line at a time on the file's own times. mpv draws behind the page, inside
 * the element given to `setStage`.
 */
export function useClipPlayer(video: string | null) {
  const clock = usePlaybackClockInstance();
  const [stage, setStage] = useState<HTMLElement | null>(null);
  // The page plays the first line as soon as it sees 'ready'. Even the render before the
  // new player mounts must never report the previous clip's status.
  const [status, setStatus] = useState<PlayerStatus | null>(null);
  const phase = status && status.video === video && status.stage === stage ? status.phase : 'opening' as const;
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [loop, setLoop] = useState(false);
  const player = useRef<NativePlayer | null>(null);
  // A replay briefly pauses while seeking. The old line can still be playing when the command returns.
  const starts = useRef(0);
  const lines = useRef<LinePlayback | null>(null);
  const latest = useRef({speed, loop, ended: undefined as (() => void) | undefined});
  Object.assign(latest.current, {speed, loop});
  if (lines.current) lines.current.loop = loop;

  const playRange = useCallback((range: ClipRange, options: {rate?: number; once?: boolean} = {}) =>
    lines.current?.playRange(range, {...options, rate: options.rate ?? latest.current.speed}), []);
  const playFrom = useCallback((ms: number, rate = latest.current.speed) => lines.current?.playFrom(ms, rate), []);
  const pause = useCallback(() => lines.current?.pause(), []);
  const resume = useCallback(() => lines.current?.resume(), []);
  const changeSpeed = useCallback((rate: number) => {
    setSpeed(rate);
    player.current?.playbackRate(rate);
  }, []);

  useEffect(() => {
    if (!stage || !video) return;
    const native = new NativePlayer(stage, clock);
    const playback = new LinePlayback(native, clock);
    let gone = false;
    player.current = native;
    lines.current = playback;
    playback.loop = latest.current.loop;
    playback.onEnded = () => latest.current.ended?.();
    document.documentElement.classList.add('miteiru-native-video');
    native.on('loadedmetadata', () => setStatus({video, stage, phase: 'ready'}));
    native.on('error', () => setStatus({video, stage, phase: 'failed'}));
    native.on('play', () => { starts.current++; setPlaying(true); });
    native.on('pause', () => setPlaying(false));
    native.open().then(() => {
      if (gone) return;
      // The clip waits for the learner. Nothing sounds before they open a line.
      native.pause();
      native.src({src: video, path: video});
      native.updateRect();
    }, error => {
      console.error('[subtitling] the player could not start', error);
      if (!gone) setStatus({video, stage, phase: 'failed'});
    });
    const fit = () => native.updateRect();
    const resize = new ResizeObserver(fit);
    resize.observe(stage);
    // The picture can move without changing size, when the window grows beside it.
    window.addEventListener('resize', fit);
    return () => {
      gone = true;
      resize.disconnect();
      window.removeEventListener('resize', fit);
      playback.dispose();
      lines.current = null;
      player.current = null;
      document.documentElement.classList.remove('miteiru-native-video');
      native.dispose();
      setStatus(null);
      setPlaying(false);
    };
  }, [stage, video, clock]);

  const onEnded = useCallback((ended?: () => void) => { latest.current.ended = ended; }, []);
  /** Where mpv says it is, for the assistant's snapshot. */
  const observed = useCallback(() => player.current?.observedTime() ?? null, []);
  const isPaused = useCallback(() => player.current?.paused() ?? true, []);
  const playCount = useCallback(() => starts.current, []);
  return {clock, setStage, phase, playing, speed, loop, setLoop, changeSpeed, playRange, playFrom, pause, resume, onEnded, observed, isPaused, playCount};
}
export type ClipPlayer = ReturnType<typeof useClipPlayer>;
