import type {PracticeFeedback} from "../../renderer/utils/translationPractice";
import type {Check, Tile} from "./check";
import type {Translation} from "./huf";

export type {Check, Note, NoteKind, Tile} from "./check";
export type {Translation} from "./huf";
export type Track = "ja" | Translation;

/**
 * How the Japanese of a line ended. `helped` means at least one word was opened on the way, `shown` that the learner
 * looked at the whole line.
 */
export type Ending = "caught" | "helped" | "shown";

/** One clip on the shelf. */
export interface ClipCard {
  id: string;
  translationOnly: boolean;
  title: string;
  people: string[];
  lines: number;
  seconds: number;
  /** Lines the learner finished in each track. Supplied Japanese earns no credit. */
  done: Record<Track, number>;
  /** Lines with Japanese ready and at least one finished translation. Both languages still count once. */
  complete: number;
  /** Lines whose Japanese was opened or shown rather than caught. */
  missed: number;
  /** Where to carry on, counting from 1. */
  next: number;
  track: Track;
  /** Lines still being worked on, including a fresh pass on a previously completed line. */
  remaining: number;
  updatedAt: number | null;
  /** Why the clip can't be opened. */
  problem?: string;
}

export interface Shelf {
  /** The folder's own name. The path stays in the backend. */
  folder: string | null;
  /** The folder the learner chose is gone, on an unplugged drive for example. */
  missing: boolean;
  /** Whether this is the standard Documents/Miteiru/Subtitling folder. */
  standard: boolean;
  clips: ClipCard[];
  /** Videos without a .huf, and .huf files without a video. */
  unpaired: string[];
}

export interface Draft {
  text: string;
  /** What to show in the learner's own subtitles: the last finished version while they try again. */
  subtitle: string;
  done: boolean;
  retry?: boolean;
}

/** The timeline shows the supplied Japanese or a dictation attempt, and only the learner's translations. */
export interface LineSummary {
  id: string;
  number: number;
  startMs: number;
  endMs: number;
  drafts: Record<Track, Draft>;
  ending: Ending | null;
}

/** A word of the line. `sound` and `word` appear only after the learner asks for them. */
export interface TileView extends Tile {
  startMs: number;
  endMs: number;
  sound?: string;
  word?: {text: string; reading: string};
}

export interface TryView {at: number; caught: number; total: number}

export interface JapaneseView {
  text: string;
  open: boolean;
  /** Best ending so far. It survives trying again. */
  ending: Ending | null;
  tries: TryView[];
  /** The last check, for the answer in `checked`. */
  checked?: string;
  check?: Omit<Check, "tiles"> & {tiles: TileView[]};
}

export interface AnswerWord {text: string; reading: string; romaji?: string; startMs: number; endMs: number; caught: boolean}
/** The Japanese source. In dictation this stays hidden until the learner catches it or asks to see it. */
export interface Answer {text: string; words: AnswerWord[]}

export interface SubtitleReview {id: string; at: number; attempt: string; feedback: PracticeFeedback}
export interface TranslationView {
  text: string;
  /** Whether the clip comes with a translation in this language. */
  offered: boolean;
  compared: boolean;
  /** The clip's translation. Sent only after the learner has compared their own. */
  reference?: string;
  verdict: "works" | "again" | null;
  /** A request from before Start over can still be withdrawn, without quoting the earlier subtitle. */
  waiting: {id: string; attempt?: string} | null;
  reviews: SubtitleReview[];
  /** Reviews that would give away the Japanese line or a previous translation. */
  covered: number;
}

export interface LineView {
  id: string;
  number: number;
  startMs: number;
  endMs: number;
  /** The clip's text changed after the learner worked on this line. Their drafts are kept. */
  changed: boolean;
  ja: JapaneseView;
  answer?: Answer;
  translations: Record<Translation, TranslationView>;
}

/** What every change to a line sends back: the line on the desk and its place in the timeline. */
export interface LineUpdate {line: LineView; summary: LineSummary}

export interface ClipView {
  id: string;
  translationOnly: boolean;
  title: string;
  people: string[];
  /** For the player only. */
  video: string;
  lines: LineSummary[];
  line: LineView;
  track: Track;
}
