import {ASIDE, type HufLine} from "./huf";
import {beatsOf, HAN, type Beat, type Reading, sameSound} from "./sounds";

/** What Miteiru's Japanese analysis says about a word. */
export interface Token {
  origin: string;
  hiragana?: string;
  pos?: string;
  counterReading?: {number: string; counter: string};
}
export type Analyze = (text: string) => Promise<Token[]>;

/** A word to catch by ear. */
export interface LineWord {
  text: string;
  from: number;
  to: number;
  kind: "word" | "particle" | "filler";
  /** A noise more than a word (えっと, はあ), so how long any part of it lasts is up to the ear. */
  noise: boolean;
  beats: Beat[];
  /** Its reading is unknown (a name in Latin letters, say), so it is never marked right or wrong. */
  free: boolean;
  romaji?: string;
  /** Reviewed spellings from the file. As private as the word itself. */
  aliases: string[];
  /** On the clip's clock. Without word times in the file, an estimate from the beats. */
  startMs: number;
  endMs: number;
}

export interface Span {from: number; to: number; kana: string; kind: LineWord["kind"]; aliases?: string[]}

const SPOKEN = /[\p{L}\p{N}]/u;
const NEEDS_READING = /[\p{Script=Han}々〆ヶ\p{N}\p{Script=Latin}]/u;
const LAUGH = /^[wｗ]+$/i;
const DIGITS: Record<string, string> = {0: "ぜろ", 1: "いち", 2: "に", 3: "さん", 4: "よん", 5: "ご", 6: "ろく", 7: "なな", 8: "はち", 9: "きゅう", 10: "じゅう", 100: "ひゃく", 1000: "せん"};
const digitReading = (text: string) => DIGITS[text.normalize("NFKC")] ?? "";

/**
 * A drawn-out sound breaks the dictionary lookup: やばーい is not a word, やばい is. Take the drawn part out before
 * the analysis and remember where every remaining character was.
 */
function withoutDrawl(text: string) {
  let clean = "";
  const at: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const before = clean.at(-1) ?? "";
    const mark = /[ー〜～~―]/.test(text[i]) && /[ぁ-ゖ\p{Script=Han}]/u.test(before);
    const small = {ぁ: /[あかがさざただなはばぱまやらわゃ]/, ぃ: /[いきぎしじちにひびぴみり]/, ぅ: /[うくぐすずつぬふぶぷむゆるゅ]/,
      ぇ: /[えけげせぜてでねへべぺめれ]/, ぉ: /[おこごそぞとどのほぼぽもよろょ]/}[text[i]]?.test(before);
    if (mark || small) continue;
    clean += text[i];
    at.push(i);
  }
  return {clean, start: (i: number) => at[i], end: (i: number) => at[i] ?? text.length};
}

const LETTER = /^[ぁ-ゖァ-ヶ]$/;
const LETTERS = /^(?:名詞(?!-非自立)|接頭詞|記号-アルファベット)/;
const kindOf = (pos = ""): LineWord["kind"] => pos.startsWith("フィラー") ? "filler" : pos.startsWith("助詞") ? "particle" : "word";

/** Words of `text` with their readings, by Miteiru's own analysis. */
export async function analyzeWords(text: string, analyze: Analyze): Promise<Span[]> {
  const {clean, start, end} = withoutDrawl(text);
  const tokens = SPOKEN.test(clean) ? await analyze(clean) : [];
  const spans: Span[] = [];
  let cursor = 0;
  for (let i = 0; i < tokens.length; i++) {
    const {origin, hiragana = "", pos = "", counterReading} = tokens[i];
    const found = clean.indexOf(origin, cursor);
    if (!origin || found < 0) continue;
    cursor = found + origin.length;
    if (!SPOKEN.test(origin) || pos.startsWith("記号") || LAUGH.test(origin)) continue;
    const span: Span = {from: start(found), to: end(cursor), kana: hiragana || digitReading(origin), kind: kindOf(pos)};
    const previous = spans.at(-1);
    const joined = previous && previous.to === span.from ? tokens[i - 1] : undefined;
    // A word the dictionary doesn't expect in kana comes apart into letters: ひ + げ. Nobody hears it as two.
    if (joined && LETTER.test(joined.origin) && LETTER.test(origin) && LETTERS.test(joined.pos ?? "") && LETTERS.test(pos)) {
      previous!.to = span.to;
      previous!.kana = previous!.kana && span.kana ? previous!.kana + span.kana : "";
      continue;
    }
    // 3 + 個 is one word whose reading depends on both. んだ is heard as one, too.
    if (joined?.pos?.startsWith("名詞-数") && /助数詞|^名詞-接尾/.test(pos) || joined?.origin === "ん" && pos.startsWith("助動詞")) {
      const counted = counterReading && `${counterReading.number}${counterReading.counter}`;
      previous!.to = span.to;
      previous!.kana = counted || (previous!.kana && span.kana ? previous!.kana + span.kana : "");
    } else spans.push(span);
  }
  return spans;
}

const sounds = (kana: string) => beatsOf(kana).beats;
const sameReading = (a: string, b: string) => {
  const [x, y] = [sounds(a), sounds(b)];
  return x.length === y.length && x.every((beat, i) => sameSound(beat, y[i]));
};

/** Readings in the file win over the analysis: whoever made it heard the clip. The two may cut words differently. */
function withFileReadings(line: HufLine, spans: Span[]): Span[] {
  let cursor = 0;
  const given: {from: number; to: number; text: string; kana: string; aliases: string[]}[] = [];
  for (const {text, readings, aliases} of line.words) {
    const [from, to] = [cursor, cursor += text.length];
    const previous = given.at(-1);
    // A file can list ー or a small kana as a word of its own. It belongs to the one before.
    if (previous?.to === from && /^[ー〜～~―っッぁぃぅぇぉァィゥェォ]+$/.test(text)) {
      Object.assign(previous, {to, text: previous.text + text, kana: NEEDS_READING.test(previous.text) && previous.kana ? previous.kana + text : ""});
    } else if (SPOKEN.test(text) && !LAUGH.test(text)) {
      given.push({from, to, text, aliases, kana: readings[0] ?? (aliases[0] ? beatsOf(aliases[0]).beats.map(beat => beat.kana).join("") : "")});
    }
  }
  if (!spans.length) {
    return given.map(({from, to, text, kana, aliases}) => ({from, to, aliases, kind: PARTICLES.test(text) ? "particle" : "word", kana: NEEDS_READING.test(text) ? kana : text}));
  }
  const result: Span[] = [];
  for (let i = 0; i < spans.length;) {
    // Grow the group until a word of the file and a word of the analysis end together.
    let last = i;
    let words = given.filter(word => word.from < spans[last].to && word.to > spans[i].from);
    while (last + 1 < spans.length && words.some(word => word.to > spans[last].to && word.to > spans[last + 1].from)) {
      last++;
      words = given.filter(word => word.from < spans[last].to && word.to > spans[i].from);
    }
    const group = spans.slice(i, last + 1);
    const [from, to] = [group[0].from, group.at(-1)!.to];
    const text = line.text.slice(from, to);
    const readings = words.map(word => NEEDS_READING.test(word.text) ? word.kana : word.text);
    const kana = readings.every(Boolean) ? readings.join("") : "";
    const own = group.map(span => span.kana || (NEEDS_READING.test(line.text.slice(span.from, span.to)) ? "" : line.text.slice(span.from, span.to)));
    // A reviewed name is one word, however the analysis would cut it.
    if (words.some(word => word.aliases.length) && words[0].from === from && words.at(-1)!.to === to) {
      result.push(...words.map(word => ({from: word.from, to: word.to, aliases: word.aliases, kana: NEEDS_READING.test(word.text) ? word.kana : word.text,
        kind: PARTICLES.test(word.text) ? "particle" as const : "word" as const})));
    } else if (!words.length || !kana || !NEEDS_READING.test(text) || words[0].from < from || words.at(-1)!.to > to) result.push(...group);
    else if (group.length === 1) result.push({...group[0], kana});
    else if (own.every(Boolean) && sameReading(own.join(""), kana)) result.push(...group);
    else result.push({from, to, kana, kind: "word"});
    i = last + 1;
  }
  return result;
}

/** Enough to call a missing one "a small word" when the analysis isn't there to say so. */
const PARTICLES = /^(は|が|を|に|へ|で|と|も|の|や|か|ね|よ|って|から|まで|より|けど|しか)$/;

/** Drawn-out exclamations: はあ, えーっ, うわあ. How long is a matter of feeling. */
const EXCLAIMED = /^(?:[あえおうはわまねなさへほふ]|う[わん]|[きぎ]ゃ|ひ)[ぁぃぅぇぉあいうえおー〜～っッ]+$/;

/** Words that people clip as often as not. Hearing ほんと or ほんとう is equally right. */
const CLIPPED = /(しょう|だろう|ほんとう|ありがとう|おはよう)$/;

/** The line as words to catch, each with its beats, its place in the text and its place in the clip. */
export async function readLine(line: HufLine, analyze: Analyze): Promise<LineWord[]> {
  const asides = [...line.text.matchAll(ASIDE)].map(match => ({from: match.index, to: match.index + match[0].length}));
  const spans = withFileReadings(line, await analyzeWords(line.text, analyze).catch(() => []))
    .filter(span => !asides.some(aside => span.from >= aside.from && span.to <= aside.to));
  const readings: Reading[] = spans.filter(span => span.kana && NEEDS_READING.test(line.text.slice(span.from, span.to)));
  const {beats, unread} = beatsOf(line.text, readings);
  const words = spans.map(({from, to, kind, aliases = []}): LineWord => {
    const text = line.text.slice(from, to);
    const own = beats.filter(beat => beat.from >= from && beat.from < to);
    const latin = /\p{Script=Latin}/u.test(text) && !readings.some(reading => reading.from === from);
    return {text, from, to, kind, aliases, beats: own, noise: kind === "filler", startMs: 0, endMs: 0,
      free: latin || !own.length || unread.some(gap => gap.from < to && gap.to > from)};
  });
  // A spoken ファ is one beat. Some dictionary spellings (fua) would sound like two if typed back.
  // Use a file spelling only for the same word at this position and only if it reads back correctly.
  const fileWords = new Map<number, HufLine["words"][number]>();
  let offset = 0;
  for (const item of line.words) {
    if (item.romaji) fileWords.set(offset, item);
    offset += item.text.length;
  }
  for (const word of words) {
    const [first] = word.beats;
    // を + おく: the お starts a word, it does not hold the one before.
    if (first?.sound === "ー" && first.kana !== "ー") Object.assign(first, {sound: first.also[0], also: ["ー"]});
    const kana = word.beats.map(beat => beat.kana).join("");
    const original = fileWords.get(word.from);
    if (!word.free && original?.text === word.text && original.romaji && sameReading(kana, original.romaji)) word.romaji = original.romaji;
    if (CLIPPED.test(kana)) word.beats.at(-1)!.loose = true;
    // えっと, えーと and えと are one noise. So are はあ and はあああ.
    word.noise ||= EXCLAIMED.test(kana);
    if (word.noise) word.beats.forEach(beat => { if (beat.sound === "ー" || (word.kind === "filler" && beat.sound === "っ")) beat.loose = true; });
    const phraseStart = !word.from || !SPOKEN.test(line.text[word.from - 1]);
    word.beats.forEach((beat, i) => {
      const written = line.text.slice(beat.from, beat.to);
      const particle = i === word.beats.length - 1 || !phraseStart;
      // The analysis can glue a particle to the next word (は + ね), so は and へ inside a phrase may be either.
      if (written === "は" && particle) beat.also.push("わ");
      if (written === "へ" && particle) beat.also.push("え");
      if (beat.kana === "い" && word.beats[i + 1]?.kana === "う" && /[言云謂い]う/.test(word.text)) beat.also.push("ゆ");
    });
  }
  // Leaving out えっと is fine inside a sentence. When it is all that's said, it is the line.
  if (words.every(word => word.kind === "filler" || word.free)) words.forEach(word => { if (word.kind === "filler") word.kind = "word"; });
  placeInTime(line, words);
  return words;
}

/** Spread the beats between the times the file gives. Several words can share one time. */
function placeInTime(line: HufLine, words: LineWord[]) {
  const duration = line.endMs - line.startMs;
  let cursor = 0;
  const anchors: {from: number; at: number}[] = [];
  for (const {text, at} of line.words) {
    if (at !== undefined && (!anchors.length || at > anchors.at(-1)!.at)) anchors.push({from: anchors.length ? cursor : 0, at: anchors.length ? at : Math.min(at, duration)});
    cursor += text.length;
  }
  if (!anchors.length) anchors.push({from: 0, at: 0});
  const all = words.flatMap(word => word.beats.length ? word.beats.map(beat => ({word, from: beat.from})) : [{word, from: word.from}]);
  const starts = new Map<LineWord, number>();
  anchors.forEach(({from, at}, i) => {
    const next = anchors[i + 1];
    const inside = all.filter(beat => beat.from >= from && beat.from < (next?.from ?? Infinity));
    inside.forEach(({word}, k) => {
      if (!starts.has(word)) starts.set(word, at + (k / inside.length) * ((next?.at ?? duration) - at));
    });
  });
  words.forEach((word, i) => {
    word.startMs = Math.round(line.startMs + (starts.get(word) ?? 0));
    if (i) words[i - 1].endMs = word.startMs;
    word.endMs = line.endMs;
  });
}

export const hasHan = (text: string) => HAN.test(text);
export {NEEDS_READING};
