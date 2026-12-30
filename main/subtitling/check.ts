import {type Analyze, analyzeWords, hasHan, type LineWord, NEEDS_READING} from "./reference";
import {type Beat, beatsOf, mishearing, type Reading, sameSound} from "./sounds";

export type NoteKind =
  /** Something in the clip has no counterpart in the answer, or the other way round. */
  | "missing" | "particleMissing" | "different" | "particle" | "extra"
  /** One beat inside a word that was otherwise heard. */
  | "hold" | "noHold" | "stop" | "noStop" | "n" | "noN" | "glide" | "voicing" | "vowel" | "consonant" | "beat" | "beatMissing"
  /** The sound is right. Only the spelling differs. */
  | "wa" | "o" | "e" | "zu" | "longSpelling" | "kanji" | "filler";

export interface Note {
  kind: NoteKind;
  /** The stretch of the learner's own text this is about. Empty where something is missing. */
  from: number;
  to: number;
  /** How many beats of the clip it covers. */
  beats: number;
  /** Which words of the line, by index. */
  words: number[];
  /** What to listen to again, on the clip's clock. */
  startMs: number;
  endMs: number;
  /** The sound was right, so this never holds a line back. */
  soft: boolean;
}

export interface Tile {
  state: "caught" | "close" | "missed" | "free";
  beats: number;
  kind: LineWord["kind"];
  /** Only the learner's own writing, and only once the word is right. */
  mine?: string;
}

export interface Check {
  notes: Note[];
  tiles: Tile[];
  caught: number;
  total: number;
  /** Every word was heard. Spelling and kanji are up to the learner. */
  done: boolean;
}

/** Written this way in English, so a missing long vowel says nothing about what was heard. */
const ENGLISH_NAMES = {tokyo: "とうきょう", osaka: "おおさか", kyoto: "きょうと", kobe: "こうべ", kyushu: "きゅうしゅう", hokkaido: "ほっかいどう", ok: "おーけー"};

/** How to sound out one stretch of an answer, word by word. */
type Sounding = {length: number; kana: string}[];
/** More than anyone writes in a line. Past this, the readings are taken in the order the line has them. */
const MAX_SOUNDINGS = 32;

/**
 * Read the learner's answer. A word written as in the clip is read as in the clip: 私 may be わたし or あたし. The same
 * line can hold both, so this gives every way of sounding the answer out, the likeliest first.
 */
async function readAnswer(text: string, words: LineWord[], analyze: Analyze): Promise<Beat[][]> {
  const known = new Map<string, Sounding[]>(Object.entries(ENGLISH_NAMES).map(([name, kana]) => [name, [[{length: name.length, kana}]]]));
  const learn = (surface: string, sounding: Sounding) => {
    const before = known.get(surface) ?? [];
    if (!before.some(other => JSON.stringify(other) === JSON.stringify(sounding))) known.set(surface, [...before, sounding]);
  };
  for (let size = 3; size; size--) {
    for (let i = 0; i + size <= words.length; i++) {
      const group = words.slice(i, i + size);
      const surface = group.map(word => word.text).join("").toLowerCase();
      if (!NEEDS_READING.test(surface) || (size > 1 && group.some(word => word.free))) continue;
      learn(surface, group.map(word => ({length: word.text.length, kana: word.free ? "" : word.beats.map(beat => beat.kana).join("")})));
    }
  }
  // An official name spelling counts once for every time the name is said, and only as the whole name.
  const names = new Map<string, number>();
  for (const {aliases, beats} of words) {
    for (const alias of aliases.map(name => name.toLowerCase())) {
      names.set(alias, (names.get(alias) ?? 0) + 1);
      learn(alias, [{length: alias.length, kana: beats.map(beat => beat.kana).join("")}]);
    }
  }
  const surfaces = [...known.keys()].sort((a, b) => b.length - a.length);
  const lower = text.toLowerCase().length === text.length ? text.toLowerCase() : text;
  const matches: {at: number; soundings: Sounding[]; turn: number}[] = [];
  const turns = new Map<string, number>();
  const readings: Reading[] = [];
  const gaps: {from: number; to: number}[] = [];
  let gap = 0;
  for (let i = 0; i < text.length;) {
    const surface = surfaces.find(candidate => lower.startsWith(candidate, i) && names.get(candidate) !== 0
      // "ok" is not in "tokyo".
      && !(/^[a-z]/.test(candidate) && /[a-zāīūēō]/.test(lower[i - 1] ?? ""))
      && !(/[a-z]$/.test(candidate) && /[a-zāīūēō]/.test(lower[i + candidate.length] ?? "")));
    if (!surface) { i++; continue; }
    if (i > gap) gaps.push({from: gap, to: i});
    if (names.has(surface)) names.set(surface, names.get(surface)! - 1);
    const turn = turns.get(surface) ?? 0;
    turns.set(surface, turn + 1);
    matches.push({at: i, soundings: known.get(surface)!, turn});
    gap = i += surface.length;
  }
  if (gap < text.length) gaps.push({from: gap, to: text.length});
  for (const {from, to} of gaps) {
    const part = text.slice(from, to);
    if (!/[\p{Script=Han}\p{N}]/u.test(part)) continue;
    for (const span of await analyzeWords(part, analyze).catch(() => [])) {
      if (span.kana && /[\p{Script=Han}\p{N}]/u.test(part.slice(span.from, span.to))) readings.push({from: from + span.from, to: from + span.to, kana: span.kana});
    }
  }
  // The first 人気 in the answer is tried as the first one in the line, and so on. Then every other way.
  let ways = matches.reduce<number[][]>((before, {soundings, turn}) => {
    const order = soundings.map((_, k) => (turn + k) % soundings.length);
    return before.flatMap(way => order.map(choice => [...way, choice])).slice(0, MAX_SOUNDINGS * 4);
  }, [[]]);
  ways = ways.slice(0, MAX_SOUNDINGS);
  return ways.map(way => {
    const chosen = matches.flatMap(({at, soundings}, i) => {
      let from = at;
      return soundings[way[i]].map(({length, kana}): Reading => ({from, to: from += length, kana}));
    });
    return beatsOf(text, [...readings, ...chosen].sort((a, b) => a.from - b.from)).beats;
  });
}

interface Op {mine: number; theirs: number}
const swapCost = (mine: Beat, theirs: Beat) => sameSound(mine, theirs) ? 0
  : {voicing: .6, vowel: .8, consonant: .9, other: 1.5}[mishearing(mine, theirs)];
const dropCost = (beat: Beat) => beat.loose ? .05 : beat.sound === "ー" || beat.sound === "っ" ? .6 : beat.sound === "ん" ? .9 : 1;
const OPEN = .35;
/** Missing a whole word is more likely than missing the end of one and the start of the next. */
const WHOLE_WORD = .75;

/**
 * Align two readings beat by beat. One long gap costs less than several short ones, and less at the start of a word
 * than inside it, so a missed word stays one gap.
 */
function align(mine: Beat[], theirs: Beat[], wordStart: (index: number) => boolean): {ops: Op[]; cost: number} {
  const [rows, columns] = [mine.length + 1, theirs.length + 1];
  // States: 0 both sides move, 1 only the learner's, 2 only the clip's.
  const cost = [0, 1, 2].map(() => Array.from({length: rows}, () => new Float64Array(columns).fill(Infinity)));
  const from = [0, 1, 2].map(() => Array.from({length: rows}, () => new Uint8Array(columns)));
  /** Where a whole missed word began, for the steps that jump over one. */
  const jump = Array.from({length: rows}, () => new Int32Array(columns).fill(-1));
  cost[0][0][0] = 0;
  const open = (state: number, before: number, beat: Beat, inside = false) => before === state || beat.loose ? 0 : OPEN + (inside ? .1 : 0);
  for (let i = 0; i < rows; i++) {
    let start = 0;
    for (let j = 0; j < columns; j++) {
      const step = (state: number, pi: number, pj: number, price: (before: number) => number) => {
        for (let before = 0; before < 3; before++) {
          const total = cost[before][pi][pj] + price(before);
          if (total < cost[state][i][j]) { cost[state][i][j] = total; from[state][i][j] = before; }
        }
      };
      if (i && j) step(0, i - 1, j - 1, () => swapCost(mine[i - 1], theirs[j - 1]));
      if (i) step(1, i - 1, j, before => dropCost(mine[i - 1]) + open(1, before, mine[i - 1]));
      if (j) step(2, i, j - 1, before => dropCost(theirs[j - 1]) + open(2, before, theirs[j - 1], !wordStart(j - 1)));
      if (j && (j === theirs.length || wordStart(j))) {
        const price = theirs.slice(start, j).reduce((sum, beat) => sum + dropCost(beat), 0) * WHOLE_WORD;
        for (let before = 0; before < 3; before++) {
          const total = cost[before][i][start] + price + open(2, before, theirs[start]);
          if (total < cost[2][i][j]) { cost[2][i][j] = total; from[2][i][j] = before; jump[i][j] = start; }
        }
        start = j;
      }
    }
  }
  const ops: Op[] = [];
  let [i, j] = [mine.length, theirs.length];
  let state = [0, 1, 2].reduce((best, next) => cost[next][i][j] < cost[best][i][j] ? next : best, 0);
  const total = cost[state][i][j];
  while (i || j) {
    const before = from[state][i][j];
    if (state === 2 && jump[i][j] >= 0) {
      const start = jump[i][j];
      while (j > start) ops.push({mine: -1, theirs: --j});
      state = before;
      continue;
    }
    ops.push({mine: state === 2 ? -1 : i - 1, theirs: state === 1 ? -1 : j - 1});
    if (state !== 2) i--;
    if (state !== 1) j--;
    state = before;
  }
  return {ops: ops.reverse(), cost: total};
}

/** 三個 and 3個 are the same choice of kanji. */
const kanjiOf = (text: string) => [...text].filter(char => hasHan(char) && !/[〇一二三四五六七八九十百千万]/.test(char)).join("");

const NEGATED = /(ない|なかった|ません|ませんでした|な)$/;
/** えっと, あの, なんか: said anywhere, rarely subtitled. Held vowels and stops are taken out before this looks. */
const FILLERS = /^(?:(?:えと|あの|その|なんか|ほら|うん|はい|おい)(?:ね|さ)?)+$/;
/** あ, えー, うわー: before the first word, or drawn out. A bare ね or お after a word is a particle, not a noise. */
const EXCLAMATIONS = /^(?:あ|え|お|う|ん|ま|は|へ|ほ|わ|や|ね|さ|ふん|うわ|きゃ|ぎゃ|ひゃ)$/;
const DRAWN_VOWEL = /^(?:あ|え|お|う|ん|ま|うわ|きゃ|ぎゃ|ひゃ)$/;

/**
 * Whether everything in `mine[start..end)` is a filler or an exclamation, piece by piece between pauses. A noise stands
 * apart from the words, or is drawn out: あ、いく and あーいく, but not わん for ん or うえっ for えっ.
 */
function isNoise(mine: Beat[], start: number, end: number, {first, short}: {first: boolean; short: boolean}): boolean {
  for (let from = start; from < end;) {
    let to = from + 1;
    while (to < end && mine[to - 1].to === mine[to].from) to++;
    const piece = mine.slice(from, to);
    const apart = (from === 0 || mine[from - 1].to < piece[0].from) && (to === mine.length || piece.at(-1)!.to < mine[to].from);
    from = to;
    // ううん says no. うーん is only thinking.
    if (piece.map(beat => beat.kana).join("").startsWith("うう")) return false;
    const plain = piece.filter(beat => beat.sound !== "ー" && beat.sound !== "っ").map(beat => beat.sound).join("");
    if (!plain) continue;
    const drawn = piece.length > 1 && DRAWN_VOWEL.test(plain);
    const noise = FILLERS.test(plain) || drawn || (first && EXCLAMATIONS.test(plain));
    // Beside a word of a beat or two, anything attached makes another word.
    if (!noise || (!apart && (short || !(FILLERS.test(plain) || drawn)))) return false;
  }
  return true;
}

const SPECIAL: Record<string, [NoteKind, NoteKind]> = {ー: ["hold", "noHold"], っ: ["stop", "noStop"], ん: ["n", "noN"]};
/** Below this share of matching beats, a word was not heard. Pointing at single beats would only confuse. */
const HEARD = .5;

/**
 * Compare what the learner heard with the line. The result never contains the line itself, only where to listen
 * again and what for.
 */
export async function checkLine(attempt: string, words: LineWord[], analyze: Analyze): Promise<Check> {
  const theirs = words.flatMap((word, index) => word.free ? [] : word.beats.map(beat => ({beat, index})));
  const [first, ...others] = (await readAnswer(attempt, words, analyze)).map(beats =>
    ({mine: beats, ...align(beats, theirs.map(({beat}) => beat), at => theirs[at].index !== theirs[at - 1]?.index)}));
  const {mine, ops} = others.reduce((best, next) => next.cost < best.cost ? next : best, first);
  const notes: Note[] = [];
  const tiles = words.map((word): Tile => ({state: word.free ? "free" : "missed", beats: word.beats.length, kind: word.kind}));

  const place = (op: number) => {
    for (let i = op - 1; i >= 0; i--) if (ops[i].mine >= 0) return mine[ops[i].mine].to;
    return 0;
  };
  const note = (kind: NoteKind, from: number, to: number, beats: number, indexes: number[], soft = false, replay = indexes) => notes.push({
    kind, from, to, beats, words: indexes, soft,
    startMs: words[replay[0]]?.startMs ?? words[0]?.startMs ?? 0, endMs: words[replay.at(-1)!]?.endMs ?? words.at(-1)?.endMs ?? 0,
  });

  // Each op belongs to a word of the clip, or to the gap after one.
  const groups = new Map<number, {ops: number[]}>();
  const between: {op: number; after: number}[] = [];
  let current = -1;
  ops.forEach((op, at) => {
    if (op.theirs >= 0) {
      current = theirs[op.theirs].index;
      if (!groups.has(current)) groups.set(current, {ops: []});
      groups.get(current)!.ops.push(at);
    } else between.push({op: at, after: current});
  });
  // An extra beat in the middle of a word is that word's. At its end, only a held vowel, っ or ん can be.
  const loose: {op: number; after: number}[] = [];
  for (const extra of between) {
    const group = groups.get(extra.after);
    const inside = group && extra.op < group.ops.at(-1)!;
    const tail = group && ops[extra.op - 1] && group.ops.at(-1) === extra.op - 1 && SPECIAL[mine[ops[extra.op].mine].sound];
    if (inside || tail) group.ops.push(extra.op);
    else loose.push(extra);
  }

  interface Miss {index: number; from: number; to: number; heard: boolean; op: number}
  const misses: Miss[] = [];
  for (const [index, group] of groups) {
    const word = words[index];
    group.ops.sort((a, b) => a - b);
    const required = word.beats.filter(beat => !beat.loose).length || word.beats.length;
    const hits = group.ops.filter(at => ops[at].mine >= 0 && ops[at].theirs >= 0
      && sameSound(mine[ops[at].mine], theirs[ops[at].theirs].beat));
    const own = group.ops.filter(at => ops[at].mine >= 0).map(at => mine[ops[at].mine]);
    // うわー can be written うわあああ just as well.
    const drawn = word.noise || word.beats.some(beat => beat.loose && beat.sound === "ー");
    const wrong = group.ops.filter(at => {
      const {mine: a, theirs: b} = ops[at];
      if (a >= 0 && b >= 0) return !sameSound(mine[a], theirs[b].beat);
      return a >= 0 ? !mine[a].loose && !(drawn && mine[a].sound === "ー") : !theirs[b].beat.loose;
    });
    const last = Math.max(...group.ops.filter(at => ops[at].theirs >= 0));
    // でしょ and でしょう: one held beat too many at the very end is worth a mention, not a mistake.
    const blocking = wrong.filter(at => !(ops[at].theirs < 0 && at > last && mine[ops[at].mine].sound === "ー"));
    if (!blocking.length && hits.length) {
      const [from, to] = [Math.min(...own.map(beat => beat.from)), Math.max(...own.map(beat => beat.to))];
      Object.assign(tiles[index], {state: "caught", mine: attempt.slice(from, to)});
      spelling(index, group.ops);
      for (const at of wrong) note("noHold", mine[ops[at].mine].from, mine[ops[at].mine].to, 0, [index], true);
    } else if (hits.length / required < HEARD) {
      const [from, to] = own.length ? [Math.min(...own.map(beat => beat.from)), Math.max(...own.map(beat => beat.to))] : [place(group.ops[0]), place(group.ops[0])];
      misses.push({index, from, to, heard: own.length > 0, op: group.ops[0]});
    } else {
      tiles[index].state = "close";
      beatNotes(index, wrong);
    }
  }

  /** Neighbouring words that were missed the same way are one gap to listen for. */
  for (let i = 0; i < misses.length;) {
    let end = i + 1;
    while (end < misses.length && misses[end].heard === misses[i].heard
      && !words.slice(misses[end - 1].index + 1, misses[end].index).some(word => !word.free)) end++;
    const run = misses.slice(i, end);
    const indexes = run.map(miss => miss.index);
    const beats = indexes.reduce((sum, index) => sum + words[index].beats.length, 0);
    const particle = run.length === 1 && words[run[0].index].kind === "particle";
    const filler = indexes.every(index => words[index].kind === "filler");
    const kind = filler ? "filler" : run[0].heard ? (particle ? "particle" : "different") : particle ? "particleMissing" : "missing";
    note(kind, run[0].from, Math.max(...run.map(miss => miss.to)), beats, indexes, filler);
    i = end;
  }

  // だいじょうぶじゃない is not だいじょうぶ. Anything added holds the line back, except the noises that subtitles leave out.
  const unread = words.filter(word => word.free && !attempt.toLowerCase().includes(word.text.toLowerCase()));
  const guessed = new Set<LineWord>();
  const short = theirs.length <= 2;
  for (let i = 0; i < loose.length;) {
    let end = i + 1;
    while (end < loose.length && loose[end].op === loose[end - 1].op + 1) end++;
    const run = loose.slice(i, end).map(({op}) => mine[ops[op].mine]);
    // A word nobody can sound out (OK) may be spelled by ear, within reason. It can't swallow a sentence.
    const after = loose[i].after;
    const name = [words[after + 1], words[after]].find(word => word && unread.includes(word));
    const spelled = name && run.length <= name.text.length * 2.5 + 1 && !NEGATED.test(run.map(beat => beat.kana).join(""));
    const start = ops[loose[i].op].mine;
    if (spelled) guessed.add(name);
    else if (run.some(beat => !beat.loose) && !isNoise(mine, start, start + run.length, {first: after < 0, short})) {
      // The extra has no word in the clip. Replay the words either side of the gap without marking them.
      note("extra", run[0].from, run.at(-1)!.to, 0, [], false, [after, after + 1]);
    }
    i = end;
  }
  // Nobody can say how a name without a reading sounds, but writing nothing for it is not hearing it.
  words.forEach((word, index) => {
    if (!unread.includes(word) || guessed.has(word) || [words[index - 1], words[index + 1]].some(beside => beside && guessed.has(beside))) return;
    const before = ops.findLastIndex(op => op.theirs >= 0 && theirs[op.theirs].index < index);
    const at = before < 0 ? 0 : place(before + 1);
    note("missing", at, at, 0, [index]);
  });

  function spelling(index: number, group: number[]) {
    const word = words[index];
    const pairs = group.filter(at => ops[at].mine >= 0 && ops[at].theirs >= 0).map(at => [mine[ops[at].mine], theirs[ops[at].theirs].beat] as const);
    const text = tiles[index].mine!;
    if (hasHan(text) && hasHan(word.text) && kanjiOf(text) !== kanjiOf(word.text)) {
      note("kanji", pairs[0][0].from, pairs.at(-1)![0].to, 0, [index], true);
    }
    for (const [a, b] of pairs) {
      if (a.script !== "kana" || b.script !== "kana" || a.kana === b.kana || /[ァ-ヶ]/.test(word.text) || a.loose || b.loose) continue;
      const kind = b.kana === "は" ? "wa" : b.kana === "を" ? "o" : b.kana === "へ" ? "e" : "づぢずじ".includes(b.kana[0]) ? "zu" : a.sound === "ー" ? "longSpelling" : null;
      if (kind) note(kind, a.from, a.to, 0, [index], true);
    }
  }

  function beatNotes(index: number, wrong: number[]) {
    for (let k = 0; k < wrong.length; k++) {
      const at = wrong[k];
      const {mine: a, theirs: b} = ops[at];
      if (a >= 0 && b >= 0) {
        const [heard, said] = [mine[a], theirs[b].beat];
        const next = ops[at + 1];
        // きや for きゃ: the second kana has nowhere to go.
        if (said.kana.length === 2 && heard.kana === said.kana[0] && next?.theirs < 0 && "やゆよ".includes(mine[next.mine]?.kana)) {
          note("glide", heard.from, mine[next.mine].to, 1, [index]);
          if (wrong[k + 1] === at + 1) k++;
          continue;
        }
        const kind = mishearing(heard, said);
        note(kind === "other" ? "beat" : kind, heard.from, heard.to, 1, [index]);
      } else if (a >= 0) {
        note(SPECIAL[mine[a].sound]?.[1] ?? "extra", mine[a].from, mine[a].to, 0, [index]);
      } else {
        const kind = SPECIAL[theirs[b].beat.sound]?.[0] ?? "beatMissing";
        const gap = place(at);
        const previous = notes.at(-1);
        if (kind === "beatMissing" && previous?.kind === kind && previous.from === gap && previous.words[0] === index) previous.beats++;
        else note(kind, gap, gap, 1, [index]);
      }
    }
  }

  const counted = tiles.filter(tile => tile.state !== "free" && (tile.kind !== "filler" || tile.state === "caught"));
  const caught = counted.filter(tile => tile.state === "caught").length;
  // A mark or a space is no answer, even to a line that is only a name.
  const answered = caught > 0 || (!counted.length && /[\p{L}\p{N}]/u.test(attempt));
  return {
    notes: notes.sort((a, b) => Number(a.soft) - Number(b.soft) || a.from - b.from || a.to - b.to),
    tiles, caught, total: counted.length, done: answered && caught === counted.length && !notes.some(item => !item.soft),
  };
}
