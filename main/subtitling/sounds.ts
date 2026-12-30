import {toHiragana} from "../language/wanakana";

/**
 * Japanese as it sounds, in beats (morae). きゃ is one beat. っ, ん and a held vowel are one each. A learner
 * may write what they hear in kana, romaji or kanji, so all three are read into beats before comparing.
 */
export interface Beat {
  /** In hiragana, as it was written. */
  kana: string;
  /** Spellings of one sound share a key: お and を, じ and ぢ. A held vowel is ー. */
  sound: string;
  /** Other sounds this beat may stand for. は as a particle is also わ. */
  also: string[];
  /** The UTF-16 range of the text it came from. */
  from: number;
  to: number;
  script: "kana" | "romaji" | "kanji";
  /** Drawn out for effect, as in やばーい. Hearing it or not is no mistake. */
  loose?: boolean;
}

/** A stretch of text with a known reading, normally one with kanji. */
export interface Reading {
  from: number;
  to: number;
  /** Empty for a stretch to pass over, because nothing says how it sounds. */
  kana: string;
}

const VOWELS: Record<string, string> = {
  a: "あぁかがさざただなはばぱまやゃらわゎ", i: "いぃきぎしじちぢにひびぴみり", u: "うぅくぐすずつづぬふぶぷむゆゅるゔ",
  e: "えぇけげせぜてでねへべぺめれ", o: "おぉこごそぞとどのほぼぽもよょろを",
};
const vowelOf = new Map(Object.entries(VOWELS).flatMap(([vowel, kana]) => [...kana].map(char => [char, vowel] as const)));
export const beatVowel = (kana: string) => vowelOf.get(kana.at(-1) ?? "") ?? "";
/** What holds each vowel. The o of とう and the e of せい are held too, however they are spelled. */
const HOLDS: Record<string, string> = {a: "あ", i: "い", u: "う", e: "えい", o: "おう"};
const FULL: Record<string, string> = {ぁ: "あ", ぃ: "い", ぅ: "う", ぇ: "え", ぉ: "お"};
const SAME: Record<string, string> = {
  を: "お", ぢ: "じ", づ: "ず", ゐ: "い", ゑ: "え", ゔぁ: "ば", ゔぃ: "び", ゔ: "ぶ", ゔぇ: "べ", ゔぉ: "ぼ",
  ぢゃ: "じゃ", ぢゅ: "じゅ", ぢょ: "じょ", じぇ: "じぇ", ゔゅ: "びゅ",
};
const HOLD_MARKS = /[ー〜～~―]/;
const LATIN = /[a-zāīūēō]/;
const MACRONS: Record<string, string> = {ā: "a", ī: "i", ū: "u", ē: "e", ō: "o"};
export const HAN = /[\p{Script=Han}々〆ヶ]/u;

interface Char { char: string; from: number; to: number }

/** Fold width, case and katakana, one source character at a time, so every result still knows its place. */
function fold(text: string): Char[] {
  const chars: Char[] = [];
  const points = [...text];
  let at = 0;
  for (let i = 0; i < points.length; i++) {
    const from = at;
    let source = points[i];
    // Half-width voicing marks are separate characters: ｶ + ﾞ is ガ.
    if (/[ﾞﾟ\u3099\u309a]/.test(points[i + 1] ?? "")) source += points[++i];
    at += source.length;
    for (const char of source.normalize("NFKC").normalize("NFC").toLowerCase()) {
      const code = char.charCodeAt(0);
      const kana = code >= 0x30a1 && code <= 0x30f4 ? String.fromCharCode(code - 0x60) : char;
      chars.push({char: kana, from, to: at});
    }
  }
  return chars;
}

type Piece = Pick<Beat, "kana" | "from" | "to" | "script" | "loose"> | null;

const oneBeat = (kana: string) => /^[ぁ-ゖ][ゃゅょぁぃぅぇぉゎ]?$/.test(kana);
const romajiBeats = new Map<string, string>();
function romajiBeat(chunk: string): string {
  if (!chunk) return "";
  let kana = romajiBeats.get(chunk);
  if (kana === undefined) {
    kana = toHiragana(chunk);
    if (!oneBeat(kana)) kana = "";
    romajiBeats.set(chunk, kana);
  }
  return kana;
}

/** One run of Latin letters, in whatever romanization the learner uses: matcha, shinbun, shimbun, kōhī, ko-hi-. */
function readRomaji(run: Char[], out: Piece[]) {
  const text = run.map(({char}) => MACRONS[char] ?? char).join("").replace(/w+$/, "");
  const push = (kana: string, start: number, length: number, loose = false) => out.push({
    kana, from: run[start].from, to: run[start + length - 1].to, script: "romaji", ...(loose ? {loose} : {}),
  });
  for (let i = 0; i < text.length;) {
    const [char, next = "", after = ""] = [text[i], text[i + 1], text[i + 2]];
    if (char === "-") { push("ー", i, 1, true); i++; continue; }
    if (char === "'") { i++; continue; }
    if (char === "n" && !/[aiueoy]/.test(next)) {
      // "konna" is こんな, while "honn" and "konnna" are how an input method spells ん.
      const length = next === "'" || (next === "n" && !/[aiueoy]/.test(after)) ? 2 : 1;
      push("ん", i, length); i += length; continue;
    }
    if (char === "d" && next === "j") { i++; continue; }
    if (char === "m" && /[bp]/.test(next)) { push("ん", i, 1); i++; continue; }
    if ((char === next && /[bcdfghjkmpqrstvwyz]/.test(char)) || (char === "t" && next === "c")) { push("っ", i, 1); i++; continue; }
    // Ohtani, ohno: an h with no vowel of its own holds the one before it.
    if (char === "h" && i && !/[aiueoy]/.test(next)) { push("ー", i, 1); i++; continue; }
    // One syllable at a time: consonants, then a vowel. Japanese has one sound between l and r, so Mela is めら.
    const syllable = /^[^aiueo]{0,3}[aiueo]/.exec(text.slice(i))?.[0] ?? "";
    const kana = /^[lx]ts?u$/.test(syllable) ? "っ" : romajiBeat(syllable.replace(/^l/, "r"));
    const length = kana ? syllable.length : 1;
    if (kana) push(kana, i, length);
    // "des" and "arimas" write what is heard: す with a whispered vowel.
    else if (char === "s") push("す", i, length);
    else push(char, i, length);
    if (MACRONS[run[i + length - 1].char]) push("ー", i + length - 1, 1);
    i += length;
  }
}

/** Kana inside a kanji word keeps its own place, so 食べました can be marked at べ alone. */
function readKanji({from, to, kana}: Reading, chars: Char[], out: Piece[]) {
  const surface = chars.filter(char => char.from >= from && char.to <= to);
  const reading = fold(kana).filter(({char}) => /[ぁ-ゖー]/.test(char)).map(({char}) => char);
  let head = 0;
  while (head < surface.length && head < reading.length && surface[head].char === reading[head]) head++;
  let tail = 0;
  while (tail < surface.length - head && tail < reading.length - head && surface.at(-1 - tail)!.char === reading.at(-1 - tail)) tail++;
  const middle = {from: surface[head]?.from ?? from, to: surface.at(-1 - tail)?.to ?? to};
  joinKana(reading.map((char, i) => {
    const own = i < head ? surface[i] : i >= reading.length - tail ? surface[surface.length - (reading.length - i)] : null;
    return {char, ...(own ? {from: own.from, to: own.to} : middle)};
  }), HAN.test(surface.map(({char}) => char).join("")) ? "kanji" : "kana", out);
}

/** Small ゃゅょ join the kana before them. A small vowel either changes it (ふぁ) or draws it out (ねぇ). */
function joinKana(chars: Char[], script: Beat["script"], out: Piece[]) {
  for (const {char, from, to} of chars) {
    const last = out.at(-1);
    const small = "ゃゅょぁぃぅぇぉゎ".includes(char);
    if (small && last && last.to <= to && last.script === script && last.kana.length === 1 && !"っんー".includes(last.kana)) {
      if (!FULL[char] || beatVowel(last.kana) !== beatVowel(char)) { last.kana += char; last.to = to; continue; }
    }
    if (HOLD_MARKS.test(char)) { if (last) out.push({kana: "ー", from, to, script, loose: true}); }
    else out.push(FULL[char] ? {kana: FULL[char], from, to, script, loose: true} : {kana: char, from, to, script});
  }
}

/**
 * Read text into beats. `readings` supplies the stretches the text can't be sounded out from. Kanji without a
 * reading are skipped and returned in `unread`.
 */
export function beatsOf(text: string, readings: Reading[] = []): {beats: Beat[]; unread: {from: number; to: number}[]} {
  const chars = fold(text);
  const pieces: Piece[] = [];
  const unread: {from: number; to: number}[] = [];
  for (let i = 0; i < chars.length;) {
    const {char, from, to} = chars[i];
    const known = readings.find(reading => reading.from === from);
    if (known) {
      if (known.kana) readKanji(known, chars, pieces);
      else pieces.push(null);
      while (i < chars.length && chars[i].from < known.to) i++;
    } else if (LATIN.test(char)) {
      let end = i;
      while (end < chars.length && (LATIN.test(chars[end].char) || (/['’-]/.test(chars[end].char) && end > i))) end++;
      readRomaji(chars.slice(i, end).map(c => c.char === "’" ? {...c, char: "'"} : c), pieces);
      i = end;
    } else if (/[ぁ-ゖ]/.test(char) || HOLD_MARKS.test(char)) {
      let end = i;
      while (end < chars.length && (/[ぁ-ゖ]/.test(chars[end].char) || HOLD_MARKS.test(chars[end].char))
        && !(end > i && readings.some(reading => reading.from === chars[end].from))) end++;
      joinKana(chars.slice(i, end), "kana", pieces);
      i = end;
    } else {
      if (HAN.test(char) || /\p{N}/u.test(char)) {
        const last = unread.at(-1);
        if (last?.to === from) last.to = to;
        else unread.push({from, to});
      }
      // Spaces and punctuation end a sound: "o oku" is not a held vowel.
      pieces.push(null);
      i++;
    }
  }
  return {beats: soundOut(pieces), unread};
}

/** What a っ can really stop before. Anywhere else (えっ、 あっ) it only clips the voice, and nobody has to hear it. */
const DOUBLED = /^[かきくけこがぎぐげごさしすせそざじずぜぞたちつてとだぢづでどぱぴぷぺぽばびぶべぼ]/;

function soundOut(pieces: Piece[]): Beat[] {
  const beats: Beat[] = [];
  let held = "";
  for (let i = 0; i < pieces.length; i++) {
    let piece = pieces[i];
    if (!piece) { held = ""; continue; }
    if (piece.kana === "っ" && !DOUBLED.test(pieces[i + 1]?.kana ?? "")) piece = {...piece, loose: true};
    const {kana} = piece;
    const own = SAME[kana] ?? kana;
    if (kana === "ー") {
      const vowel = HOLDS[held]?.[0];
      beats.push({...piece, sound: "ー", also: vowel ? [vowel] : []});
    } else if (held && HOLDS[held].includes(own)) {
      beats.push({...piece, sound: "ー", also: [own]});
    } else {
      beats.push({...piece, sound: own, also: []});
      held = beatVowel(kana);
    }
  }
  return beats;
}

export const sameSound = (a: Pick<Beat, "sound" | "also">, b: Pick<Beat, "sound" | "also">) =>
  a.sound === b.sound || a.also.includes(b.sound) || b.also.includes(a.sound) || a.also.some(sound => b.also.includes(sound));

const VOICING = ["かが", "きぎ", "くぐ", "けげ", "こご", "さざ", "しじ", "すず", "せぜ", "そぞ", "ただ", "ちじ", "つず", "てで", "とど",
  "はばぱ", "ひびぴ", "ふぶぷ", "へべぺ", "ほぼぽ"];
const ROWS = ["あいうえお", "かきくけこ", "がぎぐげご", "さしすせそ", "ざじずぜぞ", "たちつてと", "だぢづでど", "なにぬねの", "はひふへほ",
  "ばびぶべぼ", "ぱぴぷぺぽ", "まみむめも", "やゆよ", "らりるれろ", "わを"];

/** How one beat was misheard as another. Drives both the alignment and the advice. */
export function mishearing(mine: Beat, theirs: Beat): "voicing" | "vowel" | "consonant" | "other" {
  const [a, b] = [mine.sound, theirs.sound];
  if ("っんー".includes(a) || "っんー".includes(b)) return "other";
  if (a.slice(1) === b.slice(1) && VOICING.some(set => set.includes(a[0]) && set.includes(b[0]))) return "voicing";
  if (ROWS.some(row => row.includes(a[0]) && row.includes(b[0]))) return "vowel";
  return beatVowel(a) && beatVowel(a) === beatVowel(b) ? "consonant" : "other";
}
