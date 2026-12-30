type CaptionLine = {id: number; text: string; time: number};

const maxLines = 100;
const maxLength = 512;
const end = /(?:[!?。！？]+|\.+(?=\s|$))["'”’」』)]*/gu;

function bounded(text: string) {
  // The native bridge can cut a surrogate pair at the start of a window.
  return text.slice(-maxLength).replace(/^[\uDC00-\uDFFF]/u, '');
}

// A native window rolls at 12 words, or jumps to its final 10 characters
// after 70. It can start in the middle of a word, including in unspaced text.
function windowOffset(previous: string, next: string, cleared: number) {
  const a = previous.toLowerCase();
  const b = next.toLowerCase();
  // In the short overflow window a repeated phrase may occur earlier too.
  // Prefer the actual tail over what would look like a very large rewrite.
  if (b.length <= 10 && a.length > 20) {
    for (let n = b.length; n >= 3; n--) {
      if (a.endsWith(b.slice(0, n))) return a.length - n;
    }
  }
  if (b.startsWith(a) || a.startsWith(b)) return 0;
  const words = (s: string) => s.replace(/[\s\p{P}]/gu, '');
  if (words(a) === words(b)) return 0;

  let best = -1;
  let longest = 0;
  for (let start = 0; start < a.length; start++) {
    let length = 0;
    while (start + length < a.length && a[start + length] === b[length]) length++;
    if (length <= longest) continue;
    const match = b.slice(0, length).trim();
    const rest = a.slice(start + length);
    // Don't join unrelated lines on a shared initial like "I" or "The".
    const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(match);
    const overlap = !rest && match.length >= (cjk ? 2 : 3);
    const punctuation = !!rest && !/[\p{L}\p{N}]/u.test(rest) && /[\p{L}\p{N}]/u.test(match)
      && (start === 0 || match.length >= (cjk ? 2 : 3));
    const sharedPhrase = cjk ? match.length >= 2 : match.length >= 4 && /\S\s+\S/u.test(match);
    // A completed sentence shared by both windows anchors revisions to later
    // words even when Windows has already punctuated the end of the buffer.
    const revision = sharedPhrase && (!/[.!?。！？]$/u.test(a) || /[.!?。！？]/u.test(match));
    // A correction to an already-cleared line can also change its punctuation.
    const hiddenRevision = start < cleared && (sharedPhrase || match.length >= 5);
    if (overlap || punctuation || revision || hiddenRevision) {
      best = start;
      longest = length;
    }
  }
  return best;
}

function splitLines(text: string) {
  return text.replace(end, '$&\n').split('\n');
}

export function createLiveCaptionHistory() {
  let lines: CaptionLine[] = [];
  let nextId = 1;
  let active = 0;
  let previous = '';
  let prefix = '';
  let cleared = 0;
  let utterance: CaptionLine | undefined;
  let suppressUtterance = false;
  const pending = new WeakMap<CaptionLine, Promise<void>>();

  // Local recognition provides actual utterance boundaries. A revised partial may
  // have no characters in common with the first draft, but still owns the same row.
  function updateUtterance(text: string | Promise<string>, final: boolean, now = Date.now()) {
    const value = typeof text === 'string' ? bounded(text.trim()) : text;
    if (value && !suppressUtterance) {
      // Reserve the row immediately, even if converting Cantonese script takes
      // another trip to the native worker. Each revision owns a fresh object.
      // A late result can never mutate its replacement or restore a cleared row.
      const row = {...(utterance ?? {id: nextId++, time: now, text: ''})};
      if (typeof value === 'string') row.text = value;
      else pending.set(row, value.then(converted => { row.text = bounded(converted.trim()); }));
      utterance = row;
    }
    // A phrase cleared mid-draft must not become context for the next one.
    const retained = !!utterance;
    if (final) finishUtterance();
    return retained;
  }

  function finishUtterance() {
    if (utterance) {
      lines.push(utterance);
      if (lines.length > maxLines) lines.shift();
    }
    utterance = undefined;
    suppressUtterance = false;
  }

  function update(text: string, now = Date.now()) {
    const next = bounded(text.trim().replace(/\s+/gu, ' '));
    if (next === previous) return;
    const offset = next && previous ? windowOffset(previous, next, cleared) : -1;
    if (offset < 0) {
      // A new utterance or explicit blank commits all the current rows.
      active = lines.length;
      prefix = '';
      cleared = 0;
    } else {
      // Freeze sentences that have scrolled out. Keep the unfinished part
      // so the next revision still edits the same line, with its original ID.
      const past = splitLines(prefix + previous.slice(cleared, offset));
      prefix = past.pop()!;
      active += past.filter(part => part.trim()).length;

      if (cleared > offset) {
        const hidden = previous.slice(offset, cleared);
        cleared = hidden.length;
        if (!next.toLowerCase().startsWith(hidden.toLowerCase())) {
          // Recognition revised the cleared words. Skip the revised sentence
          // too, rather than allowing its old ending to reappear.
          const count = splitLines(hidden).filter(part => part.trim()).length;
          const boundary = [...next.matchAll(end)][count - 1];
          cleared = boundary ? boundary.index + boundary[0].length : next.length;
        }
        cleared += next.slice(cleared).match(/^[\s,.!?，。！？]+/u)?.[0].length ?? 0;
      } else {
        cleared = 0;
      }
    }
    previous = next;
    const parts = splitLines(prefix + next.slice(cleared)).map(s => s.trim()).filter(Boolean);
    const current = parts.map((part, i) => {
      const old = lines[active + i];
      return {id: old?.id ?? nextId++, time: old?.time ?? now, text: bounded(part)};
    });
    lines.splice(active, lines.length - active, ...current);
    if (lines.length > maxLines) {
      active = Math.max(0, active - (lines.length - maxLines));
      lines = lines.slice(-maxLines);
    }
    prefix = bounded(prefix);
  }

  function clear() {
    if (utterance) suppressUtterance = true;
    utterance = undefined;
    lines = [];
    active = 0;
    prefix = '';
    // The bridge keeps streaming the same window even after a manual clear.
    cleared = previous.length;
  }

  const visible = () => utterance ? [...lines, utterance].slice(-maxLines) : lines;
  const entries = () => visible().filter(line => line.text).map(line => ({...line}));
  async function readEntries() {
    const conversions = visible().map(row => pending.get(row)).filter(Boolean);
    if (conversions.length) await Promise.all(conversions);
    return entries();
  }
  const hasEntries = () => !!utterance || lines.length > 0;
  return {update, updateUtterance, finishUtterance, clear, entries, readEntries, hasEntries};
}
