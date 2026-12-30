/** Raw native input. Only the local recognizer has explicit utterance boundaries. */
export interface CaptionInput {
  text: string;
  historyText?: string;
  final?: boolean;
  /** Capture was already running when this audience attached. */
  initial?: boolean;
}

export interface CaptionLine {
  utteranceId: string;
  revision: number;
  text: string;
  startedAtMs: number;
  updatedAtMs: number;
  final: boolean;
}

export type CaptionEvent = {sessionId: string; atMs: number} & (
  | {type: "appear"; line: CaptionLine}
  | {type: "revise"; line: CaptionLine}
  | {type: "final"; line: CaptionLine}
  | {type: "remove"; utteranceId: string}
  | {type: "reset"}
);

export const captionLifetimeMs = 12_000;
const maxVisible = 3;
// The Windows bridge provides at most 512 UTF-16 units plus a possible leading
// surrogate. Keep the beginning of a *live* rolling sentence, not a transcript.
const windowLimit = 513;
const maxSegment = 4096;
const punctuation = /(?:[!?。！？]+|\.+(?=\s|$))["'”’」』)]*/gu;
const normalize = (value: string) => value.trim().replace(/[ \t\r\n]+/gu, " ");
type Part = {text: string; end: number; final: boolean};

function parts(text: string): Part[] {
  const result: Part[] = [];
  let start = 0;
  function take(end: number, final: boolean) {
    // Continuous unpunctuated speech must not grow forever. Close a segment
    // before starting the next one, without dropping a word or half a pair.
    while (end - start > maxSegment) {
      let cut = start + maxSegment;
      if (/[\uDC00-\uDFFF]/u.test(text[cut])) cut--;
      const space = text.lastIndexOf(" ", cut);
      if (space > cut - 256) cut = space;
      result.push({text: text.slice(start, cut).trim(), end: cut, final: true});
      start = cut;
    }
    const value = text.slice(start, end).trim();
    if (value) result.push({text: value, end, final});
    start = end;
  }
  for (const match of text.matchAll(punctuation)) take(match.index + match[0].length, true);
  take(text.length, false);
  return result;
}

// Offsets refer to the native rolling buffer, never the short overlay. A
// suffix-prefix overlap can begin in the middle of a word or a CJK sentence.
function scrollOffset(before: string, after: string) {
  if (!before) return -1;
  // Lowercasing can expand a Unicode character. Never use expanded indexes
  // to splice the original buffer.
  const lower = before.toLowerCase();
  const a = lower.length === before.length ? lower : before;
  const b = lower.length === before.length ? after.toLowerCase() : after;
  if (b.startsWith(a)) return 0;
  const threshold = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(b) ? 2 : 3;
  for (let n = Math.min(a.length, b.length); n >= threshold; n--) {
    if (a.endsWith(b.slice(0, n))) return a.length - n;
  }
  if (a.startsWith(b)) return 0;
  // A punctuation or recognition correction can replace the tail, or change
  // an earlier word while the displayed tail stays exactly the same.
  if (a.slice(0, threshold) === b.slice(0, threshold) || a.slice(-5) === b.slice(-5)
      || a.replace(/[\s\p{P}]/gu, "") === b.replace(/[\s\p{P}]/gu, "")) return 0;
  return -1;
}

// After expiry the next UIA buffer may still contain the expired speech.
// Keep alignment hints for the visible positions and up to one display of
// preceding context, without keeping the buffer itself. These are comparison hints
// only, never public IDs or inputs to the wire protocol.
const words = (text: string) => text.toLowerCase().replace(/[\s\p{P}]/gu, "");
function fingerprint(text: string) {
  let value = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 0x01000193);
  return value;
}

const anchorLength = 8;
function mark(part: Part) {
  const value = words(part.text);
  return {length: value.length, digest: fingerprint(value), tail: fingerprint(value.slice(-anchorLength)), final: part.final};
}

// A poll may lose the beginning and extend the end in the same update.
// Look for the former tail only where it could be part of that overlap.
function overlaps(old: ReturnType<typeof mark>, key: string) {
  const limit = Math.min(key.length, old.length);
  for (let end = limit; end >= anchorLength; end--) {
    if (fingerprint(key.slice(end - anchorLength, end)) === old.tail) return true;
    if (old.final) break;
  }
  return false;
}

function resumeOffset(marks: ReturnType<typeof mark>[], first: number, rows: Part[]) {
  const keys = rows.map(row => words(row.text));
  let best = -1;
  let most = 0;
  // Count matching positions instead of globally blocking a phrase. A second
  // identical sentence after the original is evidence of a new utterance.
  for (let shift = 0; shift < first + marks.length; shift++) {
    let score = 0;
    for (const [i, old] of marks.entries()) {
      const key = keys[first + i - shift];
      if (key === undefined) continue;
      if (key.length === old.length && fingerprint(key) === old.digest) score += 3;
      else if (!old.final && old.length && fingerprint(key.slice(0, old.length)) === old.digest) score += 2;
      else if (overlaps(old, key)) score++;
    }
    if (score > most || (score && score === most && first + marks.length - shift === rows.length)) {
      most = score;
      best = shift;
    }
  }
  return best;
}

/** One reducer per sharing session. The coordinator owns subscription and expiry timers. */
export function createCaptionStream(sessionId: string) {
  let serial = 0;
  // Empty slots remember an expired position until it scrolls away. They
  // carry no transcript and keep later visible revisions on their own IDs.
  let visible: Array<CaptionLine | undefined> = [];
  const active = () => visible.filter((line): line is CaptionLine => !!line);
  let previous = "";
  let prefix = "";
  let first = 0;
  let marks: ReturnType<typeof mark>[] | undefined;

  function clearWindow() {
    previous = prefix = "";
    first = 0;
    marks = undefined;
  }

  function forgetText(rows: Part[]) {
    // A later correction can replace the entire active draft while Windows
    // expands the overlay to show a previously retired sentence again.
    marks = rows.slice(Math.max(0, first - maxVisible)).map(mark);
    previous = prefix = "";
  }

  function reset(atMs = Date.now()): CaptionEvent[] {
    clearWindow();
    visible = [];
    // Do not recycle IDs within a session. A late optional result may still exist.
    return [{type: "reset", sessionId, atMs}];
  }

  function remove(line: CaptionLine, atMs: number): CaptionEvent {
    return {type: "remove", sessionId, atMs, utteranceId: line.utteranceId};
  }

  function expire(atMs = Date.now()): CaptionEvent[] {
    const events: CaptionEvent[] = [];
    for (const [index, line] of visible.entries()) {
      if (line && atMs >= line.updatedAtMs + captionLifetimeMs) {
        events.push(remove(line, atMs));
        visible[index] = undefined;
      }
    }
    if (events.length) {
      if (previous) forgetText(parts(prefix + previous));
      else if (!marks) visible = []; // Local recognition has explicit boundaries.
    }
    return events;
  }

  function nextExpiry(): number | undefined {
    const lines = active();
    return lines.length ? Math.min(...lines.map(line => line.updatedAtMs)) + captionLifetimeMs : undefined;
  }

  function push(input: CaptionInput, atMs = Date.now()): CaptionEvent[] {
    const events = expire(atMs);
    const display = typeof input.final === "boolean" ? input.text.trim() : normalize(input.text);
    function update(old: CaptionLine | undefined, text: string, final: boolean) {
      if (old && old.text === text && old.final === final) return old;
      const line: CaptionLine = {
        utteranceId: old?.utteranceId ?? String(++serial),
        revision: old ? old.revision + Number(old.text !== text) : 1,
        text, startedAtMs: old?.startedAtMs ?? atMs, updatedAtMs: atMs, final,
      };
      events.push({type: final ? "final" : old ? "revise" : "appear", line: {...line}, sessionId, atMs});
      return line;
    }
    if (!display) {
      for (const line of active()) events.push(remove(line, atMs));
      visible = [];
      clearWindow();
      return events;
    }
    if (typeof input.final === "boolean") {
      // Emit the recognizer's complete phrase before the display joins or
      // shortens it. An unchanged final closes a draft; the next copy is new.
      const old = !previous && !marks && !visible[0]?.final ? visible[0] : undefined;
      for (const line of active()) if (line !== old) events.push(remove(line, atMs));
      clearWindow();
      visible = [update(old, display, input.final)];
      return events;
    }

    const raw = input.historyText === undefined ? display : normalize(input.historyText);
    const current = (raw.endsWith(display) ? raw : display).slice(-windowLimit).replace(/^[\uDC00-\uDFFF]/u, "");
    const offset = marks ? 0 : scrollOffset(previous, current);
    let scrolled = marks ? resumeOffset(marks, Math.max(0, first - maxVisible), parts(current)) : 0;
    const connected = offset >= 0 && scrolled >= 0;
    if (!connected) {
      for (const line of active()) events.push(remove(line, atMs));
      visible = [];
      clearWindow();
      scrolled = 0;
    } else if (offset) {
      const past = prefix + previous.slice(0, offset);
      const complete = parts(past).filter(part => part.final);
      scrolled = complete.length;
      prefix = past.slice(complete.at(-1)?.end ?? 0);
    }
    previous = current;
    const full = prefix + current;
    const rows = parts(full);
    const base = first - scrolled;
    // Only the newest sentence has a known observation time on attach. The
    // preceding words may predate the audience, even on the short overlay.
    const displayStart = rows.findIndex(row => row.end > full.length - display.length);
    const start = Math.max(0, base, rows.length - (input.initial ? 1 : maxVisible), displayStart);
    // Retire before appending. The receiver also has a strict three-line cap.
    for (const [i, line] of visible.entries()) {
      if (!line) continue;
      const position = base + i;
      const part = rows[position];
      if (position >= start && part && (!line.final || part.final)) continue;
      // A single native poll can complete the previous phrase and already
      // scroll it off the overlay. Send its full observed text before removal.
      if (position < start && part?.final && !line.final) update(line, part.text, true);
      events.push(remove(line, atMs));
    }
    // Several sentences can arrive in a single poll. A complete new phrase
    // between two known positions still matters even if the overlay skipped it.
    // Never backfill from the history buffer on attach, reset or discontinuity.
    if (connected && !input.initial) {
      for (let i = Math.max(0, base + visible.length); i < start; i++) {
        const part = rows[i];
        if (part?.final) events.push(remove(update(undefined, part.text, true), atMs));
      }
    }
    visible = rows.slice(start).map(({text, final}, i) => {
      const index = start + i - base;
      const old = visible[index];
      if (!old && index < visible.length) return undefined;
      return update(old?.final && !final ? undefined : old, text, final);
    });
    first = start;
    if (marks && (start || visible.some(line => !line))) forgetText(rows);
    else marks = undefined;
    return events;
  }

  return {push, reset, expire, nextExpiry, snapshot: (): CaptionLine[] => active().map(line => ({...line}))};
}
