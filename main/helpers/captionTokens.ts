import type {ToolLanguage} from "../language/languages";
import type {LanguageToolDeps} from "../mcp/languageTools";

/** Offsets index the exact transcript string in UTF-16 units, end exclusive. */
export type CaptionToken = {
  id: string;
  text: string;
  start: number;
  end: number;
  reading?: string;
  base?: string;
  pos?: string;
};
export type CaptionTokenDelta = {insert: CaptionToken[]; update: CaptionToken[]; remove: string[]};
/** Private to a single session and utterance. Only the tokens and deltas go on the wire. */
export type CaptionTokenState = {language: ToolLanguage; text: string; tokens: CaptionToken[]; nextId: number};
export type CaptionTokenResult = {state: CaptionTokenState; delta: CaptionTokenDelta};

type NativeToken = {
  origin?: string;
  separation?: {main?: string}[];
  hiragana?: string;
  basicForm?: string;
  pos?: string;
  pinyin?: string;
  jyutping?: string;
  part?: string;
  userDictionaryId?: string;
  userDictionaryMeaning?: string;
  userDictionarySource?: string;
};
type Span = Omit<CaptionToken, "id">;
type Engines = Pick<LanguageToolDeps, "ensureLanguage" | "analyze">;

const word = /[\p{L}\p{N}]/u;
const field = (value: unknown) => typeof value === "string" && value !== "*" ? value.trim() : "";

function annotate(language: ToolLanguage, token: NativeToken, span: Span) {
  // Custom dictionary entries carry the learner's own readings and notes.
  if (token.userDictionaryId || token.userDictionarySource || token.userDictionaryMeaning) return;
  const reading = field(language === "ja" ? token.hiragana : language === "yue" ? token.jyutping
    : language === "vi" ? undefined : token.pinyin);
  const base = field(language === "ja" || language === "yue" ? token.basicForm : language === "vi" ? token.origin : undefined);
  const pos = field(language === "ja" ? token.pos : token.part);
  if (reading && reading !== span.text) span.reading = reading;
  if (base && base !== span.text) span.base = base;
  if (pos) span.pos = pos;
}

/**
 * Find raw surfaces in both directions. If a tokenizer skipped or normalized
 * a word, a one-way search can attach its reading to a later identical word.
 * Emit only unambiguous spans. Vietnamese origin is a dictionary key, so use
 * the original syllables in separation, including their actual spacing.
 */
function wordSpans(language: ToolLanguage, text: string, tokens: readonly NativeToken[]): Span[] {
  const rows = tokens.map(token => {
    const parts = language === "vi" && token?.separation?.length
      ? token.separation.map(part => part?.main) : [token?.origin];
    return {token, parts, start: -1, end: -1};
  });
  let cursor = 0;
  for (const row of rows) {
    let end = cursor;
    for (const part of row.parts) {
      const at = typeof part === "string" && part ? text.indexOf(part, end) : -1;
      if (at < 0) { row.start = -1; break; }
      if (row.start < 0) row.start = at;
      end = at + part.length;
    }
    if (row.start >= 0) cursor = row.end = end;
  }

  const spans: Span[] = [];
  cursor = text.length;
  for (let i = rows.length - 1; i >= 0; i--) {
    const {token, parts, start, end} = rows[i];
    let left = cursor;
    let right = -1;
    let contiguous = true;
    for (let j = parts.length - 1; j >= 0; j--) {
      const part = parts[j];
      const at = typeof part === "string" && part && left >= part.length
        ? text.lastIndexOf(part, left - part.length) : -1;
      if (at < 0) { left = -1; break; }
      if (right < 0) right = at + part.length;
      else if (/\S/u.test(text.slice(at + part.length, left))) contiguous = false;
      left = at;
    }
    if (left < 0) continue;
    cursor = left;
    if (left !== start || right !== end || !contiguous) continue;
    const surface = text.slice(start, end);
    const core = language === "vi" ? surface.replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, "") : surface;
    if (!word.test(core)) continue;
    const offset = start + surface.indexOf(core);
    const span: Span = {text: core, start: offset, end: offset + core.length};
    annotate(language, token, span);
    spans.push(span);
  }
  return spans.reverse();
}


/**
 * Match the interior of a revision after accounting for its unchanged ends.
 * A pair can occupy rank k in a longest common subsequence iff its best
 * prefix + itself + best suffix has the optimum length. Keep only ranks with
 * one possible pair. Guessing between repeated words would move their IDs.
 */
function matchInterior(old: string, next: string, offset: number, origins: Int32Array) {
  const width = next.length + 1;
  const cells = (old.length + 1) * width;
  // Native windows are short. For an exceptionally large rewrite retain
  // the proven outer matches and give the interior fresh IDs.
  if (!old || !next || cells > 1_048_576) return;
  const prefix = new Uint16Array(cells);
  for (let i = 0; i < old.length; i++) {
    const unit = old.charCodeAt(i);
    for (let j = 0; j < next.length; j++) {
      const k = i * width + j;
      prefix[k + width + 1] = unit === next.charCodeAt(j) ? 1 + prefix[k] : Math.max(prefix[k + width], prefix[k + 1]);
    }
  }

  const best = prefix[cells - 1];
  if (!best) return;
  const pairs = new Int32Array(best).fill(-1);
  const suffix = new Uint16Array(width);
  for (let i = old.length - 1; i >= 0; i--) {
    const unit = old.charCodeAt(i);
    let diagonal = 0;
    for (let j = next.length - 1; j >= 0; j--) {
      const below = suffix[j];
      if (unit === next.charCodeAt(j)) {
        suffix[j] = diagonal + 1;
        const k = i * width + j;
        const rank = prefix[k];
        if (rank + suffix[j] === best) pairs[rank] = pairs[rank] === -1 ? k : -2;
      } else suffix[j] = Math.max(below, suffix[j + 1]);
      diagonal = below;
    }
  }
  for (const pair of pairs) {
    if (pair >= 0) origins[offset + pair % width] = offset + Math.floor(pair / width);
  }
}

function occurrenceMap(previous: CaptionTokenState, text: string, spans: Span[]) {
  const old = previous.text;
  const limit = Math.min(old.length, text.length);
  let head = 0;
  let tail = 0;
  while (head < limit && old[head] === text[head]) head++;
  while (tail < limit && old[old.length - tail - 1] === text[text.length - tail - 1]) tail++;

  // "eat rice" → "eat red rice": the shared initial r belongs to a
  // different word. It must not steal the r from the unchanged suffix.
  for (const [tokens, length] of [[previous.tokens, old.length], [spans, text.length]] as const) {
    for (const token of tokens) {
      if (token.start < head && head < token.end) head = token.start;
      if (token.start < length - tail && length - tail < token.end) tail = length - token.end;
    }
  }
  if (head >= tail) tail = Math.min(tail, limit - head);
  else head = Math.min(head, limit - tail);
  const origins = new Int32Array(text.length).fill(-1);
  for (let i = 0; i < head; i++) origins[i] = i;
  for (let i = 1; i <= tail; i++) origins[text.length - i] = old.length - i;
  if (head + tail < limit) {
    // A full rewrite with no shared word cannot retain an ID, even when
    // punctuation or syllables coincide. Skip the diff entirely in that case.
    const candidates = new Set(previous.tokens
      .filter(t => t.end > head && t.start < old.length - tail).map(t => t.text));
    if (spans.some(t => t.end > head && t.start < text.length - tail && candidates.has(t.text))) {
      matchInterior(old.slice(head, old.length - tail), text.slice(head, text.length - tail), head, origins);
    }
  }

  const byStart = new Map(previous.tokens.map(token => [token.start, token]));
  return (span: Span) => {
    const start = origins[span.start];
    const prior = byStart.get(start);
    if (!prior || prior.text !== span.text) return;
    for (let i = 1; i < span.text.length; i++) {
      if (origins[span.start + i] !== start + i) return;
    }
    return prior;
  };
}

/** Pure revision step. Updates replace the complete token, including absent metadata. */
export function updateCaptionTokens(
  language: ToolLanguage, text: string, native: readonly NativeToken[], previous?: CaptionTokenState
): CaptionTokenResult {
  const spans = wordSpans(language, text, native);
  const match = previous?.language === language && previous.tokens.length && spans.length
    ? occurrenceMap(previous, text, spans) : undefined;
  const remaining = new Set(previous?.tokens.map(token => token.id));
  const delta: CaptionTokenDelta = {insert: [], update: [], remove: []};
  let nextId = previous?.nextId ?? 1;
  const tokens = spans.map(span => {
    const prior = match?.(span);
    const token = {id: prior?.id ?? `t${nextId++}`, ...span};
    if (prior) {
      remaining.delete(prior.id);
      if (prior.start !== token.start || prior.reading !== token.reading || prior.base !== token.base
        || prior.pos !== token.pos) delta.update.push(token);
    } else delta.insert.push(token);
    return token;
  });
  delta.remove = [...remaining];
  return {state: {language, text, tokens, nextId}, delta};
}

const cancelled = () => new DOMException("Caption analysis cancelled.", "AbortError");

async function runStage<T>(signal: AbortSignal | undefined, start: () => Promise<T>): Promise<T> {
  if (!signal) return start();
  if (signal.aborted) throw cancelled();
  let onAbort: () => void;
  try {
    return await new Promise<T>((resolve, reject) => {
      onAbort = () => reject(cancelled());
      signal.addEventListener("abort", onAbort, {once: true});
      start().then(resolve, reject);
    });
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

/**
 * Invoke only for an authorized subscriber. The caller owns the session,
 * utterance and revision gate. Native engines do not accept an AbortSignal,
 * so check before each stage and discard late results before building a delta.
 */
export async function analyzeCaptionTokens(
  deps: Engines, language: ToolLanguage, text: string, previous?: CaptionTokenState, signal?: AbortSignal
): Promise<CaptionTokenResult> {
  if (signal?.aborted) throw cancelled();
  if (previous?.language === language && previous.text === text) {
    return {state: previous, delta: {insert: [], update: [], remove: []}};
  }
  if (!word.test(text)) return updateCaptionTokens(language, text, [], previous);
  try {
    await runStage(signal, () => deps.ensureLanguage(language));
    const native = await runStage(signal, () => deps.analyze(language, text, "num"));
    if (signal?.aborted) throw cancelled();
    return updateCaptionTokens(language, text, native, previous);
  } catch {
    // Native errors and caller-supplied abort reasons can contain private data.
    throw signal?.aborted ? cancelled() : new Error("Caption analysis unavailable.");
  }
}
