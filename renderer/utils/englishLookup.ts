import { wordSpans } from './practiceAnnotations';

export type EnglishLookupRow = {
  english: string;
  matches: { word: string; reading: string }[];
  note?: string;
};

// Kana-only words omit the repeated reading in the static file.
type Form = [word: string, reading?: string];
type Index = Record<string, Form[]>;
let loading: Promise<Index | null> | undefined;

async function loadIndex(): Promise<Index | null> {
  try {
    const response = await fetch('/english-ja.json');
    if (!response.ok) return null;
    const data = await response.json();
    if (data?.entries && typeof data.entries === 'object' && !Array.isArray(data.entries)) return data.entries;
  } catch {
    // Builds without downloaded language assets still have the grammar notes.
  }
  return null;
}

type Hint = { forms: Form[]; note?: string };
const hints = new Map<string, Hint>();
function hint(keys: string, forms: Form[], note?: string) {
  for (const word of keys.split(' ')) hints.set(word, { forms, note });
}

// Grammatical words often have no standalone gloss. Give the learner a usage
// note instead of, for example, showing the noun 缶 for the modal verb “can”.
hint('a an the', [], 'Japanese has no articles. Usually leave this out.');
hint('i me', [['私', 'わたし']], 'Often omitted when the speaker is clear.');
hint('my mine', [['私の', 'わたしの']]);
hint('you', [['あなた']], 'Use a name or leave it out when the listener is clear.');
hint('your yours', [['あなたの']]);
hint('we us', [['私たち', 'わたしたち']]);
hint('our ours', [['私たちの', 'わたしたちの']]);
hint('he him', [['彼', 'かれ']]);
hint('his', [['彼の', 'かれの']]);
hint('she', [['彼女', 'かのじょ']]);
hint('her hers', [['彼女', 'かのじょ'], ['彼女の', 'かのじょの']]);
hint('they them', [['彼ら', 'かれら']], 'Often omitted when the group is clear.');
hint('their theirs', [['彼らの', 'かれらの']]);
hint('it', [['それ']], 'Leave out the dummy subject in expressions like “it is raining”.');
hint('its', [['その']]);
hint('this these', [['これ'], ['この']], 'Use この before a noun.');
hint('that those', [['それ'], ['その']], 'Use その before a noun.');
hint('is am are be been being', [['です'], ['だ']], 'A linking verb often comes last. An action verb can stand on its own.');
hint('was were', [['でした'], ['だった']], 'An action verb forms its own past tense.');
hint('can could', [['できる'], ['かもしれない']], 'Use the potential form for ability, or かもしれない for possibility.');
hint("can't cannot", [['できない']], 'The negative of “can”. Often expressed with a negative potential verb.');
hint("let's", [['ましょう'], ['よう']], 'An invitation to do something together.');
hint('may might', [['かもしれない']], 'For possibility. Permission can use てもいい.');
hint('will would', [], 'A nonpast verb can express the future. Context shows the time.');
hint('should', [['べき'], ['ほうがいい']]);
hint('must', [['なければならない']]);
hint('not', [['ない'], ['ません']], 'Negation usually goes on the verb or adjective.');
hint('do does did', [['する']], 'Leave out the helping verb in English questions.');
hint('to', [['に'], ['へ']], 'Marks a destination. The “to” before an English verb has no single equivalent.');
hint('of', [['の']], 'The owner or modifier comes first in Japanese.');
hint('in at', [['に'], ['で']], 'Use に for location or time and で for where an action happens.');
hint('on', [['上に', 'うえに'], ['に']], 'For a surface, use noun + の上に.');
hint('from', [['から']]);
hint('with', [['と'], ['で']], 'Use と for a companion and で for a tool.');
hint('by', [['で'], ['によって']]);
hint('for', [['のために'], ['に']]);
hint('and', [['と'], ['そして']], 'Use と between nouns. Actions often connect with the て form.');
hint('or', [['か'], ['または']]);
hint('but', [['けど'], ['でも']]);
hint('because', [['から'], ['ので']], 'Put the reason before から or ので.');
hint('if', [['なら'], ['たら']]);
hint('really', [['本当に', 'ほんとうに'], ['とても']]);
hint('very', [['とても'], ['すごく']]);
hint('warming', [['温暖化', 'おんだんか'], ['温める', 'あたためる']], '温暖化 describes a warming climate. 温める means to heat something up.');
hint('like', [['好き', 'すき'], ['好む', 'このむ']], 'For a preference, try ～が好きです.');
hint('want', [['欲しい', 'ほしい'], ['たい']], 'Use 欲しい for a thing and the たい form for an action.');

const irregularNouns: Record<string, string> = {
  children: 'child', men: 'man', women: 'woman', teeth: 'tooth', feet: 'foot', mice: 'mouse',
  leaves: 'leaf', knives: 'knife', wolves: 'wolf', shelves: 'shelf',
};
const irregularVerbs: Record<string, string> = {
  dying: 'die', lying: 'lie',
  went: 'go', gone: 'go', ran: 'run', ate: 'eat', eaten: 'eat', drank: 'drink', drunk: 'drink',
  saw: 'see', seen: 'see', came: 'come', took: 'take', taken: 'take', wrote: 'write', written: 'write',
  said: 'say', made: 'make', got: 'get', gotten: 'get', gave: 'give', given: 'give', had: 'have',
  has: 'have', done: 'do', bought: 'buy', brought: 'bring', taught: 'teach', thought: 'think',
  spoke: 'speak', spoken: 'speak', met: 'meet', swam: 'swim', swum: 'swim', slept: 'sleep',
  sat: 'sit', left: 'leave', knew: 'know', known: 'know', felt: 'feel', found: 'find', told: 'tell',
};

export function englishBaseForms(word: string) {
  if (Object.hasOwn(irregularNouns, word)) return [irregularNouns[word]];
  return bases(word);
}

function bases(word: string) {
  if (Object.hasOwn(irregularVerbs, word)) return [irregularVerbs[word]];
  if (word === 'better' || word === 'best') return ['good'];
  if (word === 'worse' || word === 'worst') return ['bad'];
  if (word.length < 4 || /^(news|series|species|always|sometimes|perhaps|physics)$/.test(word)) return [];
  if (/i(?:ed|es)$/.test(word)) return [word.slice(0, -3) + 'y', word.slice(0, -3) + 'ie'];
  if (/(ing|ed|est|er)$/.test(word)) {
    const stem = word.replace(/(ing|ed|est|er)$/, '');
    if (stem.length < 2) return [];
    return [stem, stem + 'e', stem.replace(/([b-df-hj-np-tv-z])\1$/, '$1'), stem.replace(/i$/, 'y')];
  }
  if (/[^s]s$/.test(word)) return [word.slice(0, -1), ...(word.endsWith('es') ? [word.slice(0, -2)] : [])];
  return [];
}

function find(index: Index | null, key: string, verb?: boolean): Hint | undefined {
  if (hints.has(key)) return hints.get(key);
  if (!index) return;
  const plain = Object.hasOwn(index, key) && index[key];
  const action = index['to ' + key];
  // Without a clear verb cue, include both senses of words like “watch”.
  const forms = verb ? action || plain :
    verb === undefined && plain && action && plain[0]?.[0] !== action[0]?.[0] ? [plain[0], action[0]] : plain || action;
  if (Array.isArray(forms) && forms.length) return { forms };
}

function meaning(index: Index | null, key: string, previous: string): Hint {
  if (hints.has(key)) return hints.get(key)!;
  const negative = key.match(/^([a-z]+)n't$/);
  if (negative) {
    const base = negative[1] === 'wo' ? 'will' : negative[1];
    return { forms: [['ない'], ['ません']], note: 'Short for “' + base + ' not”.' };
  }
  const suffix = key.match(/^(.+)'(m|ll|ve|re|d|s)$/);
  if (suffix) {
    const expansion = { m: 'am', ll: 'will', ve: 'have', re: 'are', d: 'would or had', s: 'is or has' }[suffix[2]];
    const note = suffix[2] === 's' && !/^(he|she|it|that|there|what|who|where|how)$/.test(suffix[1])
      ? 'Possession often uses の after the noun.' : 'Short for “' + (suffix[1] === 'i' ? 'I' : suffix[1]) + ' ' + expansion + '”.';
    return { forms: find(index, suffix[1], false)?.forms ?? [], note };
  }

  const verb = /^(i|we|you|he|she|it|they|to|can|could|will|would|may|might|must|should|not|do|does|did)$/.test(previous)
    || /'(m|ll|ve|re|d|t)$/.test(previous);
  const noun = /^(a|an|the|my|your|our|their|his|her|this|that|these|those)$/.test(previous);
  const irregular = Object.hasOwn(irregularVerbs, key);
  const exact = find(index, key, verb ? true : noun ? false : undefined);
  if (!verb && Object.hasOwn(irregularNouns, key)) {
    const base = irregularNouns[key];
    const result = find(index, base, false);
    if (result) return { ...result, note: 'Plural of “' + base + '”.' };
  }
  if (exact && !/(ing|ed|s)$/.test(key) && !irregular) return exact;
  for (const base of bases(key)) {
    if (exact && /(?:ing|ed)$/.test(key) && !index?.['to ' + base]) continue;
    const result = find(index, base, verb || /(?:ing|ed)$/.test(key) || irregular);
    if (result) return { ...result, note: 'From “' + base + '”.' };
  }
  if (exact) return exact;
  return { forms: [], note: index ? 'No entry in the offline dictionary.' : 'This build has no English–Japanese word index.' };
}

/** Preserve spelling, order and repeated words, even when a word has no Japanese equivalent. */
export async function lookupEnglish(text: string): Promise<EnglishLookupRow[]> {
  const spans = wordSpans(text);
  const words = spans.map(({ start, end }) => text.slice(start, end));
  if (!words.length) return [];
  const index = await (loading ??= loadIndex());
  if (!index) loading = undefined;
  const keys = words.map(word => word.normalize('NFKC').toLowerCase().replace(/’/g, "'"));
  return words.map((english, i) => {
    const key = keys[i];
    const { forms, note } = meaning(index, key, keys[i - 1] ?? '');
    const phrase = key + ' ' + keys[i + 1];
    const compound = key !== 'to' && spans[i + 1] &&
      !text.slice(spans[i].end, spans[i + 1].start).trim() && index?.[phrase]?.[0];
    const matches = forms.map(([word, reading = word]) => ({ word, reading }));
    if (compound) {
      const [word, reading] = compound;
      return { english, matches, note: '“' + phrase + '” is ' + word + (reading ? '（' + reading + '）' : '') + '.' };
    }
    return { english, matches, ...(note ? { note } : {}) };
  });
}
