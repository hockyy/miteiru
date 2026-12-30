/**
 * What moves in the floating captions, and when. FloatingCaptionText only draws the result.
 *
 * Recognition resends the whole line up to ten times a second and revises it as it goes. A word
 * gets its id and its entrance once, when it arrives, and keeps them until it leaves. A repeated
 * line, a fix elsewhere or the left edge rolling off therefore can't play it again.
 */

export interface CaptionWord {
  /** Also the React key. */
  id: number;
  text: string;
  /** Its letters alone. Recognition also revises case and punctuation, which shouldn't animate. */
  key: string;
  /** A space comes before it. */
  space: boolean;
  /** Japanese or Chinese, where each character is a unit of its own. */
  wide: boolean;
  /** Its width in em. */
  size: number;
  /** The first id of the word it arrived in. Characters of one word pop and wrap together. */
  group: number;
  /** How it comes in: new speech pops, a correction is wiped in, restored context just fades. */
  entry?: "pop" | "wipe" | "calm";
  /** When it starts to show, and how long after it is first drawn (negative: already under way). */
  at: number;
  delay: number;
  /** How long a wipe takes to cross it, and the part (0 to 1) that was right all along. */
  span: number;
  from?: number;
  /** Set on the word being said, until another follows: how much larger it is, and its tilt in degrees. */
  active?: {swell: number; lean: number};
  /** The word it corrects, whose place on the line it takes. */
  corrects?: number;
  exit?: CaptionExit;
}

export interface CaptionExit {
  how: "wipe" | "fade";
  at: number;
  delay: number;
  span: number;
  /** The parts (0 to 1) that are out of sight already: shared with the right word, and never revealed. */
  from: number;
  hidden: number;
  /** When to take it off the page. Words wiped together leave together. */
  until: number;
  /** It keeps its place on the line until then. */
  hold?: boolean;
}

export interface CaptionState {
  text: string;
  still: boolean;
  nextId: number;
  /** How many words have been active, which varies their tilt. */
  turn: number;
  words: readonly CaptionWord[];
}

/** The width of a word in em. The page passes a real measurement, which this only approximates. */
export type MeasureWord = (text: string) => number;

export interface CaptionUpdate {
  text: string;
  lang: string;
  /** In ms, on any steady clock. */
  now: number;
  /** No animation: the words are simply there. */
  still?: boolean;
  measure?: MeasureWord;
}

/** The longer of the two entrances in floating-caption-text.css. */
export const popMs = 240;
export const fadeMs = 200;

const stepMs = 60;
const spreadMs = 240;
const maxPops = 8;
// How far behind the wipe the right words follow, in em, so old and new never overlap.
const wipeGap = .4;
// Drafts often drop their last word and bring it straight back. Wait one default refresh before wiping it.
const holdMs = 280;
// Each active word leans a little differently from the one before.
const leans = [-2, 1.4, -.9, 2, -1.6, 1.1];
// The app trims a line only after 50 characters, Windows after 12 words. A shorter one has never rolled.
const rollingLength = 36;

export const emptyCaption: CaptionState = {text: "", still: false, nextId: 1, turn: 0, words: []};

interface Piece {
  text: string;
  key: string;
  space: boolean;
  wide: boolean;
  size: number;
  word: number;
}

const graphemes = new Intl.Segmenter("und", {granularity: "grapheme"});
const wordSegmenters = new Map<string, Intl.Segmenter>();
const wideStart = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Bopomofo}\p{Extended_Pictographic}\p{Regional_Indicator}ー\u3000-\u303f\uff00-\uffef]/u;
const mark = /^[\p{P}〜～]/u;
const opening = /^[\p{Ps}\p{Pi}]/u;
// These never begin a line in Japanese typesetting.
const noLineStart = /^[ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶーゝゞヽヾ々]/u;

const roughly: MeasureWord = text => text.length * .55;
const countOf = (text: string) => Array.from(text).length;
const keyOf = (text: string) => text.normalize("NFKC").toLowerCase()
  .replace(/(?<!\p{N})[\p{P}\p{S}]+|[\p{P}\p{S}]+(?!\p{N})/gu, "") || text;

function wordsOf(text: string, lang: string) {
  let segmenter = wordSegmenters.get(lang);
  if (!segmenter) {
    try {
      segmenter = new Intl.Segmenter(lang || "und", {granularity: "word"});
    } catch {
      segmenter = new Intl.Segmenter("und", {granularity: "word"});
    }
    wordSegmenters.set(lang, segmenter);
  }
  return segmenter.segment(text);
}

/** Words where the language has spaces, single graphemes where it doesn't, each with its punctuation. */
export function splitCaption(text: string, lang: string, measure = roughly): Piece[] {
  const found: {text: string; space: boolean; wide: boolean; start: number; letters: boolean; closed: boolean}[] = [];
  let space = false;
  for (const {segment, index} of graphemes.segment(text)) {
    if (!segment.trim()) {
      space = true;
      continue;
    }
    const wide = wideStart.test(segment);
    const marks = mark.test(segment);
    const last = space ? undefined : found.at(-1);
    // An opening bracket waits for its word, other marks stay with theirs, and Latin letters run on.
    if (last && (!last.letters || (marks && !opening.test(segment)) || (!wide && !last.wide && !last.closed))) {
      last.text += segment;
      if (!last.letters && !marks) Object.assign(last, {letters: true, wide, start: index});
      else if (marks && wide) last.closed = true;
    } else {
      found.push({text: segment, space, wide, start: index, letters: !marks, closed: false});
    }
    space = false;
  }
  const words = wordsOf(text, lang);
  return found.map(({text, space, wide, start}) => ({
    text, key: keyOf(text), space, wide, size: wide ? countOf(text) : measure(text),
    word: wide ? words.containing(start)?.index ?? start : start
  }));
}

/** The stretches both lines share: the longest one, then the longest on either side of it. */
function sharedRuns(old: readonly {key: string}[], next: readonly {key: string}[]) {
  const runs: {from: number; to: number; length: number}[] = [];
  const search = (oldStart: number, oldEnd: number, nextStart: number, nextEnd: number) => {
    let best = {from: 0, to: 0, length: 0};
    let above: number[] = [];
    for (let i = oldStart; i < oldEnd; i++) {
      const row: number[] = [];
      for (let j = nextStart; j < nextEnd; j++) {
        if (old[i].key !== next[j].key) continue;
        const length = row[j] = (above[j - 1] ?? 0) + 1;
        const from = i - length + 1;
        const to = j - length + 1;
        // Of equal matches, take the one that begins the new line, on the latest words of the old.
        if (length > best.length || (length === best.length
          && (to < best.to || (to === best.to && from > best.from)))) best = {from, to, length};
      }
      above = row;
    }
    if (!best.length) return;
    search(oldStart, best.from, nextStart, best.to);
    runs.push(best);
    search(best.from + best.length, oldEnd, best.to + best.length, nextEnd);
  };
  search(0, old.length, 0, next.length);

  // Two unrelated lines still share the odd particle. That is a new line, not context.
  const shared = runs.reduce((sum, run) => sum + run.length, 0);
  if (shared < Math.min(old.length, next.length) / 4 && runs.every(run => run.length < 3)) return [];

  // A single character standing between two corrections of unequal length is most likely chance, and
  // would have to move anyway. One wipe across it reads better than one on either side.
  return runs.filter((run, i) => {
    if (run.length > 1 || countOf(next[run.to].key) > 1) return true;
    const before = runs[i - 1] ?? {from: 0, to: 0, length: 0};
    const after = runs[i + 1] ?? {from: old.length, to: next.length};
    const uneven = (a: number, b: number) => a > 0 && b > 0 && a !== b;
    return !uneven(run.from - before.from - before.length, run.to - before.to - before.length)
      || !uneven(after.from - run.from - 1, after.to - run.to - 1);
  });
}

const length = (words: readonly {size: number}[]) => words.reduce((sum, word) => sum + word.size, 0);
/** Longer corrections take longer, but never long enough to wait for. */
const wipeMs = (size: number) => Math.min(280, Math.max(150, 110 + 28 * size));
const grew = (word: CaptionWord, piece: Piece) => !word.wide && !piece.wide
  && piece.key.length > word.key.length && piece.key.startsWith(word.key);

function sharedStart(a: string, b: string) {
  let end = 0;
  while (end < a.length && a[end] === b[end]) end++;
  return a.slice(0, end);
}

const hiddenPart = (word: CaptionWord, now: number) =>
  now < word.at ? 1 : word.entry === "wipe" ? Math.max(0, 1 - (now - word.at) / word.span) * (1 - (word.from ?? 0)) : 0;
const arriving = (word: CaptionWord, now: number) => !!word.entry && word.entry !== "calm"
  && now < word.at + (word.entry === "wipe" ? word.span : popMs);

/** When a word's motion is over; undefined if it has none. */
function restsAt(word: CaptionWord) {
  if (word.exit) return word.exit.until;
  if (word.entry) return word.at + (word.entry === "pop" ? popMs : word.entry === "wipe" ? word.span : fadeMs);
}

/** Drops the words that have left and strips the finished animations from the rest. */
export function settleCaption(state: CaptionState, now: number): CaptionState {
  const over = (word: CaptionWord) => restsAt(word) <= now;
  if (!state.words.some(over)) return state;
  return {...state, words: state.words.filter(word => !word.exit || !over(word))
    .map(word => over(word) ? {...word, entry: undefined} : word)};
}

/** When to settle next: as a word finishes leaving, or once everything has come to rest. */
export function captionRest(state: CaptionState): number | undefined {
  const exits = state.words.filter(word => word.exit).map(restsAt);
  if (exits.length) return Math.min(...exits);
  const rests = state.words.map(restsAt).filter(time => time !== undefined);
  return rests.length ? Math.max(...rests) : undefined;
}

/** The next line of captions, with each change given its motion. */
export function advanceCaption(previous: CaptionState, {text, lang, now, still = false, measure = roughly}: CaptionUpdate): CaptionState {
  if (text === previous.text && still === previous.still) return previous;
  const state = settleCaption(previous, now);
  const next = splitCaption(text, lang, measure);
  // A dropped word that hasn't started to go may simply be back.
  const live = state.words.filter(word => !word.exit || (word.exit.hold && now < word.exit.at));
  const slots: CaptionWord[] = [];
  const leaving = new Map<number, CaptionWord>();
  let nextId = state.nextId;

  const add = (index: number, motion: Pick<CaptionWord, "entry" | "at"> & Partial<CaptionWord>) => {
    const {word, ...piece} = next[index];
    const id = nextId++;
    const delay = motion.at - now;
    const left = slots[index - 1];
    const joins = left?.at === motion.at && left.wide && piece.wide && !piece.space && next[index - 1].word === word;
    slots[index] = {...piece, id, delay, span: 0, group: joins ? left.group : id, ...motion};
  };
  const keep = (word: CaptionWord, index: number) => {
    const {text, key, size} = next[index];
    // The first word loses its space when the left edge rolls up to it.
    const space = index ? next[index].space : word.space;
    slots[index] = word.text === text && word.space === space && !word.exit
      ? word : {...word, text, key, size, space, exit: undefined};
  };
  const leave = (word: CaptionWord, exit: Pick<CaptionExit, "how"> & Partial<CaptionExit>) => {
    const hidden = hiddenPart(word, now);
    const {delay = 0, span = fadeMs} = exit;
    const at = now + delay;
    if (hidden < 1) leaving.set(word.id, {...word, exit: {at, delay, span, from: 0, hidden, until: at + span, ...exit}});
  };

  const append = (from: number, to: number, ready: number) => {
    const starts: number[] = [];
    for (let i = from; i < to; i++) if (i === from || next[i].word !== next[i - 1].word) starts.push(i);
    const step = Math.min(stepMs, spreadMs / starts.length);
    // After any words still waiting for their turn, but never far behind the speech.
    const queued = Math.max(...slots.filter(word => word.entry).map(word => word.at), -Infinity);
    let at = Math.max(ready, Math.min(queued + step, now + spreadMs));
    starts.forEach((start, i) => {
      // Opened mid-sentence: show what was said, and perform only the newest words.
      const calm = i < starts.length - maxPops;
      for (let j = start; j < (starts[i + 1] ?? to); j++) add(j, calm ? {entry: "calm", at: ready} : {entry: "pop", at});
      if (!calm) at += step;
    });
  };

  const correct = (gone: CaptionWord[], from: number, to: number, tail: boolean) => {
    // "inter" becoming "interesting" is the same word, still being said.
    while (gone.length && from < to && grew(gone[0], next[from]) && (tail || gone.length === to - from)) {
      keep(gone[0], from++);
      gone = gone.slice(1);
    }
    // At the end of the line, whatever runs past the corrected words is new speech.
    let split = tail ? from : to;
    for (let room = length(gone); split < to && (split === from ? room > 0
      : next[split].word === next[split - 1].word || room > next[split].size / 2); split++) {
      room -= next[split].size;
    }
    const fixes = next.slice(from, split);
    const old = (i: number): CaptionWord | undefined => gone[Math.min(i, gone.length - 1)];

    if (fixes.length && gone.length && gone.every(word => arriving(word, now))) {
      // Fixed while still on its way in. The right word carries on from where the wrong one was, so
      // a run of quick revisions neither restarts the motion nor leaves a hole.
      fixes.forEach((_, i) => {
        const {id, entry, at, span, active} = old(i)!;
        add(from + i, {entry, at, span, active, corrects: id});
      });
      append(split, to, now);
      return;
    }

    const seen = gone.filter(word => hiddenPart(word, now) < 1);
    // The letters both words start with were right all along. Only the rest is wiped.
    const start = seen.length && fixes.length && !seen[0].wide && !fixes[0].wide && !hiddenPart(seen[0], now)
      ? sharedStart(seen[0].text, fixes[0].text) : "";
    const same = start ? Math.min(measure(start), seen[0].size, fixes[0].size) : 0;
    const distance = Math.max(.5, length(seen) - same, length(fixes) - same);
    const pace = wipeMs(distance) / distance;
    // A draft that only lost its last words may get them back. Let them stand for a moment.
    const hold = tail && from === to;
    let delay = hold ? holdMs : 0;
    const until = now + delay + (length(seen) - same) * pace;
    seen.forEach((word, i) => {
      const part = i ? 0 : same / word.size;
      const span = word.size * (1 - part) * pace;
      leave(word, {how: "wipe", delay, span, from: part, until, hold});
      delay += span;
    });
    let at = now + (seen.length ? wipeGap * pace : 0);
    fixes.forEach((piece, i) => {
      const part = i ? 0 : same / piece.size;
      const span = piece.size * (1 - part) * pace;
      // It takes over the size and tilt too, so letters they share stand still.
      add(from + i, {entry: "wipe", at, span, from: part, active: old(i)?.active, corrects: old(i)?.id});
      at += span;
    });
    append(split, to, fixes.length ? at : now);
  };

  const rolls = countOf(state.text) >= rollingLength;
  const runs = sharedRuns(live, next);
  let kept = 0;
  let filled = 0;
  for (const run of [...runs, {from: live.length, to: next.length, length: 0}]) {
    let gone = live.slice(kept, run.from);
    const head = !kept && run.length > 0;
    if (head && rolls) {
      // The oldest words roll off. If others stand in their place, only the nearest were corrected.
      const came = run.to - filled;
      const clipped = came === 1 && !next[filled].wide && gone.at(-1)?.key.endsWith(next[filled].key);
      const rolled = clipped ? gone.length - 1 : !came || gone.length - came > 3 ? gone.length - came : 0;
      gone.slice(0, Math.max(0, rolled)).forEach(word => leave(word, {how: "fade"}));
      gone = gone.slice(Math.max(0, rolled));
      if (clipped) keep(gone.pop()!, filled++);
    }
    if (head && !gone.length && countOf(text) >= rollingLength) {
      // A shorter draft can bring back context that had rolled off.
      for (let i = filled; i < run.to; i++) add(i, {entry: "calm", at: now});
    } else if (!runs.length && length(gone) > 14) {
      // Nothing in common with a long line: a fresh start rather than a correction.
      gone.forEach(word => leave(word, {how: "fade", span: fadeMs * .6}));
      append(filled, run.to, now + fadeMs * .5);
    } else {
      correct(gone, filled, run.to, !run.length);
    }
    for (let i = 0; i < run.length; i++) keep(live[run.from + i], run.to + i);
    kept = run.from + run.length;
    filled = run.to + run.length;
  }

  // Only the newest word is active. A word that was passed doesn't become it again.
  const last = slots.at(-1);
  const said = slots.filter(word => word.group === last?.group);
  let {turn} = state;
  let active = last?.active;
  if (!active && last?.id >= state.nextId && last.entry !== "calm") {
    const lean = leans[turn++ % leans.length];
    active = {swell: Math.min(.14, .5 / length(said)), lean: lean * Math.min(1, 4 / length(said))};
  }
  slots.forEach((word, i) => {
    const own = said.includes(word) ? active : undefined;
    if (word.active !== own) slots[i] = {...word, active: own};
  });
  leaving.forEach((word, id) => {
    if (word.active !== active && !word.exit.hold) leaving.set(id, {...word, active: undefined});
  });

  // Survivors keep their order on the page: moving an element would restart its animation.
  const places = new Map(slots.map((word, index) => [word.id, index]));
  const words: CaptionWord[] = [];
  let shown = 0;
  for (const word of state.words) {
    const place = places.get(word.id);
    if (place !== undefined) while (shown <= place) words.push(slots[shown++]);
    else if (leaving.has(word.id)) words.push(leaving.get(word.id)!);
    else if (word.exit) words.push(word.exit.hold ? {...word, exit: {...word.exit, hold: false}} : word);
  }
  words.push(...slots.slice(shown));
  return {
    text, still, nextId, turn,
    words: still ? words.filter(word => !word.exit).map(word => ({...word, entry: undefined, active: undefined})) : words
  };
}

export interface CaptionSpot {
  x: number;
  /** Lines up from the newest one. */
  row: number;
  /** A line keeps its number as it scrolls. Words glide with their line, and never fly to another. */
  line: number;
  /** It began this line. */
  start: boolean;
}

const gapBefore = (word: CaptionWord, left?: CaptionWord) => !left ? 0
  : word.space ? (word.wide && left.wide ? .5 : .34) : word.wide === left.wide ? 0 : .15;

/**
 * Places the words in lines that stay put: once a word is on a line it stays there, and a finished
 * line doesn't move sideways when it loses its first words. Only the newest line re-centres.
 */
export function layoutCaption(
  words: readonly CaptionWord[], widths: readonly number[], em: number, width: number,
  before: ReadonlyMap<number, CaptionSpot>
): Map<number, CaptionSpot> {
  // Keeps the overshoot inside the window, and leaves room for punctuation that arrives late.
  const limit = width - 1.2 * em;
  const lines: {items: {word: CaptionWord; x: number}[]; width: number; settled: boolean}[] = [];
  const old = (word: CaptionWord) => before.get(word.id) ?? before.get(word.corrects ?? 0);
  const wiping = new Set<number>();
  let spare = 0;
  words.forEach((word, i) => {
    if (word.exit && !word.exit.hold) {
      if (word.exit.how === "wipe") {
        spare += widths[i] + (wiping.has(words[i - 1]?.id) ? gapBefore(word, words[i - 1]) * em : 0);
        wiping.add(word.id);
      }
      return;
    }
    const line = lines.at(-1);
    const gap = gapBefore(word, line?.items.at(-1)!.word) * em;
    let need = widths[i];
    if (!before.has(word.id)) {
      for (let j = i + 1; words[j]?.group === word.group && !words[j].exit; j++) need += widths[j];
      if (need > limit) need = widths[i];
    }
    const room = (noLineStart.test(word.text) ? width : limit) - (line?.width ?? 0) - gap;
    // A line that took in another's overflow has to take the rest of that line too.
    const starts = !!old(word)?.start && line?.settled;
    if (!line || starts || need > room) {
      lines.push({items: [{word, x: 0}], width: widths[i], settled: !line || !!starts});
      spare = 0;
      return;
    }
    if (wiping.has(word.corrects ?? 0)) {
      spare -= widths[i];
    } else {
      // A longer word is still being wiped away here. What follows closes up once it has gone.
      if (before.has(word.id) && spare > 0 && need + spare <= room) line.width += spare;
      spare = 0;
    }
    line.items.push({word, x: line.width + gap});
    line.width += gap + widths[i];
  });

  const spots = new Map<number, CaptionSpot>();
  let newest = Math.max(0, ...Array.from(before.values(), spot => spot.line));
  const used = new Set<number>();
  lines.forEach(({items, width: taken}, index) => {
    const line = items.map(({word}) => old(word)?.line).find(id => id !== undefined && !used.has(id)) ?? ++newest;
    used.add(line);
    const stayed = ({word}: {word: CaptionWord}) => before.get(word.id)?.line === line;
    let x = (width - taken) / 2;
    if (index < lines.length - 1 && stayed(items.at(-1)!)) {
      const anchor = items.find(stayed)!;
      const held = before.get(anchor.word.id)!.x - anchor.x;
      if (held >= 0 && held + taken <= width) x = held;
    }
    items.forEach(({word, x: offset}, i) =>
      spots.set(word.id, {x: x + offset, row: lines.length - 1 - index, line, start: !i}));
  });

  // Words on their way out ride along with the word beside them, or line up with the one replacing them.
  words.forEach((word, i) => {
    const from = before.get(word.id);
    if (!from || spots.has(word.id)) return;
    const shift = (other: CaptionWord, then = before.get(other.id)) => {
      const now = spots.get(other.id);
      return now && then && {line: now.line === from.line && then.line === from.line, x: now.x - then.x, rows: now.row - then.row};
    };
    const left = words.slice(0, i).reverse().map(other => shift(other)).filter(Boolean);
    const right = words.slice(i + 1).map(other => shift(other)).filter(Boolean);
    const fixes = words.filter(other => other.corrects === word.id).map(other => shift(other, from)).filter(Boolean);
    const beside = [...left.slice(0, 1), ...fixes, ...right].find(move => move.line);
    const rows = (beside ?? left[0] ?? right[0])?.rows ?? 0;
    spots.set(word.id, {...from, x: from.x + (beside?.x ?? 0), row: from.row + rows});
  });
  return spots;
}
