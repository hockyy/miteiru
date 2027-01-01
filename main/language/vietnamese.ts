/** Cutting a run of Vietnamese syllables into words, and the other ways a word can be spelled. */

// The tone stands on the first or the second vowel of oa, oe and uy: hóa and hoá are one word.
const FIRST = "òaóaỏaõaọaòeóeỏeõeọeùyúyủyũyụy".match(/../gu)!;
const SECOND = "oàoáoảoãoạoèoéoẻoẽoẹuỳuýuỷuỹuỵ".match(/../gu)!;
// After these consonants a final i and y are one sound: kĩ and kỹ, quí and quý.
const I = "iìíỉĩị";
const Y = "yỳýỷỹỵ";

const otherTone = (syllable: string): string | undefined => {
  const end = syllable.slice(-2);
  const [from, to] = FIRST.includes(end) ? [FIRST, SECOND] : [SECOND, FIRST];
  const at = from.indexOf(end);
  // In quý the u belongs to the consonant.
  return at < 0 || /^q/iu.test(syllable) ? undefined : syllable.slice(0, -2) + to[at];
};

const otherVowel = (syllable: string): string | undefined => {
  if (!/^(?:[hklmstv]|qu)[iìíỉĩịyỳýỷỹỵ]$/iu.test(syllable)) return undefined;
  const last = syllable.slice(-1);
  const [from, to] = I.includes(last) ? [I, Y] : [Y, I];
  return from.includes(last) ? syllable.slice(0, -1) + to[from.indexOf(last)] : undefined;
};

const CHANGES = /(?:[òóỏõọoùúủũụu][aàáảãạeèéẻẽẹyỳýỷỹỵ]|(?:^|[ -])(?:[hklmstv]|qu)[iìíỉĩịyỳýỷỹỵ])(?= |$)|-/iu;

/** The other spellings of a term: tones on the other vowel, i for y, and spaces for hyphens (hoá, kĩ, đô-la). */
export const otherSpellings = (term: string): string[] => {
  if (!CHANGES.test(term)) return [];
  let found = [""];
  for (const syllable of term.split(/[ -]/)) {
    const forms = [syllable, otherTone(syllable), otherVowel(syllable)].filter((form): form is string => form !== undefined);
    if (found.length * forms.length > 16) forms.length = 1;
    found = found.flatMap((start) => forms.map((form) => start ? `${start} ${form}` : form));
  }
  return found.filter((form) => form !== term);
};

/**
 * The cheapest way to cut `length` syllables, as the place where each word ends. `cost` gives the price of a word
 * from one syllable up to another, or undefined where there is none; single syllables always have one. Where two
 * ways cost the same, the longer last word wins.
 */
export const cheapestCut = (length: number, longest: number, cost: (from: number, to: number) => number | undefined): number[] => {
  const best = [0];
  const start = [0];
  for (let to = 1; to <= length; to++) {
    best[to] = Infinity;
    for (let from = to - 1; from >= 0 && to - from <= longest; from--) {
      const price = cost(from, to);
      if (price === undefined || best[from] + price > best[to]) continue;
      best[to] = best[from] + price;
      start[to] = from;
    }
  }
  const ends: number[] = [];
  for (let to = length; to > 0; to = start[to]) ends.unshift(to);
  return ends;
};
