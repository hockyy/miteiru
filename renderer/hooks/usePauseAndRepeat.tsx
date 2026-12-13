import {useCallback, useEffect, useRef, useState} from "react";
import type {PlaybackClock} from "../utils/playbackClock";
import {findLineIndexAt, type Line, type SubtitleContainer} from "../components/Subtitle/DataStructures";
import {videoConstants} from "../utils/constants";
import {adjustTimeWithShift} from "../utils/utils";

/**
 * One auto-pause step at `adjustedTime` (shifted ms) for the current line.
 * `pauseId` is the start of the line it may still pause at; it pauses once in the last frames of
 * that line, then not again until the time leaves the pause period.
 */
export const autoPauseStep = (
  line: Pick<Line, 'timeStart' | 'timeEnd'> | undefined,
  adjustedTime: number,
  autoPause: boolean,
  pauseId: number
): { pause: boolean; pauseId: number } => {
  if (!line) return {pause: false, pauseId: -1};
  if (!autoPause) return {pause: false, pauseId: line.timeStart};
  const pausePeriod = Math.max(line.timeEnd - videoConstants.subtitleFramerate * videoConstants.autoPauseMultiplier, line.timeStart);
  if (pausePeriod <= adjustedTime && adjustedTime <= line.timeEnd) {
    return pauseId === line.timeStart ? {pause: true, pauseId: -1} : {pause: false, pauseId};
  }
  return {pause: false, pauseId: line.timeStart};
};

const usePauseAndRepeat = (subtitle: SubtitleContainer | undefined,
                           clock: PlaybackClock,
                           shift: number,
                           setIsPlaying: (playing: number) => void,
                           changeTimeTo: (seconds: number) => void) => {
  const [autoPause, setAutoPause] = useState(false);
  // Read the line at the point of use. Cue boundaries no longer feed state back to the video page.
  const backToHead = useCallback(() => {
    if (!subtitle) return;
    const index = findLineIndexAt(subtitle.lines, adjustTimeWithShift(clock.get(), shift));
    if (index >= 0) changeTimeTo((subtitle.lines[index].timeStart + shift) / 1000);
  }, [subtitle, clock, changeTimeTo, shift]);

  // Null means auto-pause was off. Arm the current line even if enabled during its last frames.
  const pauseIdRef = useRef<number | null>(null);
  useEffect(() => {
    if (!subtitle || !autoPause) {
      pauseIdRef.current = null;
      return;
    }
    const check = () => {
      if (clock.isPreviewing()) return;
      const time = adjustTimeWithShift(clock.get(), shift);
      const index = findLineIndexAt(subtitle.lines, time);
      const line = index < 0 ? undefined : subtitle.lines[index];
      const step = autoPauseStep(line, time, autoPause, pauseIdRef.current ?? line?.timeStart ?? -1);
      pauseIdRef.current = step.pauseId;
      if (step.pause) setIsPlaying(0);
    };
    check();
    const unsubscribeClock = clock.subscribe(check);
    const unsubscribeSubtitle = subtitle.onChange((change) => {
      if (change === 'cues') check();
    });
    return () => {
      unsubscribeClock();
      unsubscribeSubtitle();
    };
  }, [clock, subtitle, shift, autoPause, setIsPlaying]);
  return {autoPause, setAutoPause, backToHead};
}

export default usePauseAndRepeat;
