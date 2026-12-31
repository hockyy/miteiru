import {useRef} from 'react';
import type {Track, Translation} from '../../main/subtitling/types';
import type {AppScope} from '../utils/appControls';
import type {ClipRange} from '../utils/linePlayback';
import {editableTracks, type OptionalTranslation, TRACKS, trackNames, unfinishedTrack, writtenTracks} from '../utils/subtitling';
import {waitForPlayer} from '../utils/videoAppControls';
import {useAppControls} from './useAppControls';
import type {ClipPlayer} from './useClipPlayer';
import type {SubtitlingDesk} from './useSubtitling';

export interface SubtitlingPage {
  desk: SubtitlingDesk;
  player: ClipPlayer;
  ready: boolean;
  watching: boolean;
  shown: Track[];
  playLine: () => void;
  playPart: (range: ClipRange) => void;
  openLine: (index: number, track?: Track) => Promise<unknown>;
  watch: (fromMs?: number) => Promise<boolean>;
  stopWatching: () => void;
  setShown: (tracks: Track[]) => void;
  save: (track: Track) => Promise<unknown>;
  /** Lines whose Japanese was opened rather than caught. */
  missed: number;
  /** While going through them again: how many are left after this one. */
  drilling: number | null;
  redo: () => Promise<unknown>;
  nextLine?: () => Promise<unknown>;
  optional?: OptionalTranslation;
}

const did = async (work: Promise<unknown>) => {
  if (!await work) throw new Error('Miteiru could not do that. Inspect the app before retrying.');
};

/**
 * What a connected assistant may see and do here. Scores and states only: never the learner's words, the clip's line
 * or its translation. No action takes a file path.
 */
export function subtitlingScope(page: SubtitlingPage, written: {current: string}): AppScope {
  const {desk, player, ready, watching, shown, playLine, openLine, watch, stopWatching, setShown, save, missed, drilling, redo, nextLine, optional} = page;
  const {shelf, clip, text, busy, error, saveState, act, edit} = desk;
  const idle = ready && !busy;
  if (!clip) return {
    scope: 'subtitling',
    state: {
      view: 'clips', ready, busy: !!busy, failed: !!error, folder: shelf?.folder ?? null, folderMissing: !!shelf?.missing, unpaired: shelf?.unpaired.length ?? 0,
      clips: (shelf?.clips ?? []).map(({id, title, lines, seconds, done, complete, remaining, missed, next, track, translationOnly, problem}) =>
        ({id, title, lines, seconds, done, complete, remaining, missed, next, track, translationOnly, playable: !problem})),
    },
    actions: {
      refresh: idle && {label: 'Look for new clips in the folder.', run: () => did(desk.refresh())},
      folder: idle && {label: 'Ask the learner to choose a folder of clips.', nativeDecision: 'always', run: () => did(desk.chooseFolder())},
      open: idle && !!shelf?.clips.some(item => !item.problem) && {
        label: 'Open a clip from the list where the learner left it.',
        args: {clip: {type: 'string', enum: shelf.clips.filter(item => !item.problem).map(item => item.id)}},
        run: args => did(desk.openClip(args.clip)),
      },
    },
  };

  const {line, lines, track, translationOnly} = clip;
  const targets = editableTracks(translationOnly);
  const available = writtenTracks(lines, track, text);
  const index = lines.findIndex(item => item.id === line.id);
  const own = track === 'ja' ? null : line.translations[track];
  const {ja} = line;
  const check = ja.check;
  const misses = check?.notes.filter(note => !note.soft) ?? [];
  const editing = idle && !watching;
  const playable = ready && player.phase === 'ready';
  // A short cue can finish between observations. Count a new start even if it has already stopped.
  const replay = (start: () => void) => {
    const before = player.playCount();
    start();
    return waitForPlayer(() => player.playCount() > before);
  };
  const blanks = check?.tiles.flatMap((tile, i) => tile.state === 'missed' || tile.state === 'close' ? [i + 1] : []) ?? [];
  // An assistant that wrote the subtitle already knows it. Sharing the learner's own typing is their decision.
  const theirs = text.trim() !== '' && text !== written.current;
  return {
    scope: 'subtitling',
    dirty: saveState === 'saved' ? undefined : 'a subtitle that is still being saved',
    state: {
      view: watching ? 'watch' : 'line', translationOnly, ready, busy: !!busy, failed: !!error || saveState === 'failed',
      clip: {id: clip.id, title: clip.title, lines: lines.length, remaining: lines.filter(item => unfinishedTrack(item, 'en')).length,
        done: Object.fromEntries(TRACKS.map(key => [key, targets.includes(key) ? lines.filter(item => item.drafts[key].done).length : 0]))},
      line: {number: line.number, startSeconds: line.startMs / 1000, endSeconds: line.endMs / 1000, changed: line.changed},
      track, hasText: !!text.trim(), saved: saveState === 'saved', missed, missedLeft: drilling,
      ...(optional ? {optional} : {}),
      japanese: {
        ...(translationOnly ? {provided: !!line.answer?.text} : {}),
        open: ja.open, ending: ja.ending, tries: ja.tries.length, checked: ja.checked !== undefined,
        ...(check ? {caught: check.caught, total: check.total, blanks, listenFor: misses.map(note => note.kind)} : {}),
      },
      ...(own ? {translation: {offered: own.offered, compared: own.compared, verdict: own.verdict, waiting: own.waiting?.id ?? null, reviews: own.reviews.length}} : {}),
      player: {
        ready: player.phase === 'ready', failed: player.phase === 'failed', speed: player.speed, loop: player.loop,
        get playing() { return !player.isPaused(); },
        get seconds() { return player.observed(); },
      },
      ...(watching ? {subtitles: shown} : {}),
    },
    actions: {
      clips: idle && {label: 'Save and go back to the list of clips.', run: () => did(desk.closeClip())},
      line: editing && {
        label: 'Go to a line, counting from 1, and play it.',
        args: {number: {type: 'integer', minimum: 1, maximum: lines.length}, track: {type: 'string', enum: targets, optional: true}},
        run: args => did(openLine(args.number - 1, args.track === track ? undefined : args.track as Track | undefined)),
      },
      next: editing && !!nextLine && {
        label: drilling ? 'Go to the next missed line.' : optional?.track === track ? `Continue the optional ${trackNames[track]} translation.`
          : 'Go to the next unfinished line, continuing a translation in its own language.',
        run: () => did(nextLine()),
      },
      redo: idle && missed > 0 && {label: 'Cover the lines the learner had to open and go through them again.', run: () => did(redo())},
      track: editing && {
        label: translationOnly ? 'Choose English (en) or Indonesian (id) to translate the displayed Japanese line.'
          : 'Switch between the Japanese (ja), English (en) and Indonesian (id) subtitles of this line.',
        args: {track: {type: 'string', enum: targets}}, run: args => did(openLine(index, args.track as Track)),
      },
      play: playable && {
        label: watching ? 'Play the clip with the learner’s subtitles from here.' : 'Play this line.',
        run: () => {
          if (!watching) return replay(playLine);
          player.resume();
          return waitForPlayer(() => !player.isPaused());
        },
      },
      pause: playable && {label: 'Pause.', run: () => { player.pause(); return waitForPlayer(player.isPaused); }},
      hear: playable && editing && track === 'ja' && ja.open && !!ja.checked?.trim() && misses.length > 0 && {
        label: 'Play one missed part slowly, once. Count from 1 in japanese.listenFor. The answer stays hidden.',
        args: {issue: {type: 'integer', minimum: 1, maximum: misses.length, optional: true}},
        run: args => replay(() => page.playPart(misses[(args.issue ?? 1) - 1])),
      },
      speed: playable && {
        label: 'Set the playback speed.', args: {rate: {type: 'number', minimum: 0.5, maximum: 1}}, run: args => player.changeSpeed(args.rate),
      },
      loop: playable && {label: 'Keep repeating the line, or stop.', args: {on: {type: 'boolean'}}, run: args => player.setLoop(args.on)},
      write: editing && {
        label: translationOnly ? 'Write the learner’s exact translation. Compare separately.'
          : 'Write in the current track. Pass the learner’s exact words, mistakes included. Checking is separate.',
        args: {text: {type: 'string', maxLength: 1000}},
        confirm: theirs ? 'Replace the subtitle you wrote?' : undefined,
        run: async args => { written.current = args.text; edit(args.text); await did(desk.flush()); },
      },
      check: editing && track === 'ja' && ja.open && {
        label: text.trim() ? 'Check the Japanese against what is said. Returns a score, never the line.' : 'Show how many words the line has, as blanks.',
        run: () => did(act('check', text)),
      },
      hint: editing && track === 'ja' && ja.open && blanks.length > 0 && {
        label: 'Only when the learner asks: show the first sound of a blank on their screen, or the word the second time.',
        args: {word: {type: 'integer', minimum: 1, maximum: check!.tiles.length}},
        run: args => {
          if (!blanks.includes(args.word)) throw new Error('That word is already caught. Choose one of state.subtitling.japanese.blanks.');
          return did(act('hint', args.word - 1));
        },
      },
      reveal: editing && track === 'ja' && ja.open && {
        label: 'Only when the learner asks: show them the whole line. It counts as opened, not caught. The text is not returned.', run: () => did(act('reveal')),
      },
      again: editing && (track === 'ja' ? !ja.open : !!own?.compared || !!own?.reviews.length) && {
        label: 'Start this subtitle over. Keep earlier reviews covered until the new attempt is finished.', run: () => did(act('again', track)),
      },
      compare: editing && !!own && !own.compared && !!text.trim() && {
        label: own.offered ? 'Finish the translation and show the clip’s own version beside it.' : 'Finish the translation.', run: () => did(act('compare', track, text)),
      },
      judge: editing && !!own?.reference && {
        label: 'Record the learner’s own verdict: works, or again for one to improve.',
        args: {verdict: {type: 'string', enum: ['works', 'again']}}, run: args => did(act('judge', track, args.verdict)),
      },
      ask: editing && !!own && !ja.open && !!text.trim() && {
        label: 'Send this subtitle and the Japanese line to the assistant inbox for a review.',
        confirm: [theirs && 'Share this subtitle and the Japanese line with connected assistants?', own.waiting && 'Replace the subtitle that is waiting for a review?'].filter(Boolean).join('\n') || undefined,
        run: () => did(act('ask', track, text)),
      },
      withdraw: editing && !!own?.waiting && {label: 'Take back the subtitle waiting for a review.', confirm: 'Take back the subtitle waiting for a review?', run: () => did(act('withdraw', track))},
      watch: playable && idle && available.length > 0 && {
        label: 'Watch the clip with the learner’s own subtitles, from the start or a line.',
        args: {line: {type: 'integer', minimum: 1, maximum: lines.length, optional: true}}, run: args => did(watch(args.line ? lines[args.line - 1].startMs : 0)),
      },
      subtitles: watching && {
        label: 'Show or hide a subtitle track on the video.', args: {track: {type: 'string', enum: TRACKS}, on: {type: 'boolean'}},
        run: args => setShown(TRACKS.filter(key => key === args.track ? args.on : shown.includes(key))),
      },
      lines: watching && {label: 'Stop watching and go back to the line.', run: stopWatching},
      save: idle && available.length > 0 && {
        label: 'Ask the learner where to save a subtitle track as an .srt file.', nativeDecision: 'always',
        args: {track: {type: 'string', enum: available}}, run: args => did(save(args.track as Track)),
      },
    },
  };
}

export function useSubtitlingControls(page: SubtitlingPage) {
  const written = useRef('');
  useAppControls(subtitlingScope(page, written));
}
export type {Translation};
