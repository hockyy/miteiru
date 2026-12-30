import {activeLineIndicesAt, type Line} from '../components/Subtitle/DataStructures';
import {adjustTimeWithShift} from './utils';
import {englishWords} from './englishDefinitions';

/** Read the same clock and shifted cues as SubtitleDisplay, only when the assistant asks. */
export function activeVideoLines(lines: Line[], seconds: number, shiftMs: number, visible: boolean) {
  if (!visible) return [];
  return activeLineIndicesAt(lines, adjustTimeWithShift(seconds, shiftMs)).slice(0, 12).map(index => {
    const line = lines[index];
    return {
      index, text: line.text.slice(0, 2000),
      startSeconds: (line.timeStart + shiftMs) / 1000, endSeconds: (line.timeEnd + shiftMs) / 1000,
    };
  });
}

/** An English lookup, like a click, must name a word still on screen. */
export function translationWord(lines: ReturnType<typeof activeVideoLines>, word: string) {
  for (const {text} of lines) {
    const found = englishWords(text).find(hit => hit.surface === word);
    if (found) return {text, start: found.start, end: found.end};
  }
  throw new Error('That word is no longer visible in the translation. Pause and inspect the current line.');
}

/** Player updates arrive separately from React's button/slider changes. Do not claim an unobserved change. */
export async function waitForPlayer(observed: () => boolean, timeoutMs = 2500) {
  const until = Date.now() + timeoutMs;
  while (!observed()) {
    if (Date.now() >= until) throw new Error('The player did not confirm the change. Inspect playback before retrying.');
    await new Promise(resolve => setTimeout(resolve, 40));
  }
}
