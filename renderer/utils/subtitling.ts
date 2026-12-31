import type {LineSummary, Note, NoteKind, Track, Translation} from '../../main/subtitling/types';
import {lineDone, unfinishedTrack} from '../../main/subtitling/progress';
import {toHiragana} from '../../main/language/wanakana';

const TARGETS: Translation[] = ['en', 'id'];
export const TRACKS: Track[] = ['ja', ...TARGETS];
/** The Japanese source can be watched or saved even when only the translations are editable. */
export const editableTracks = (translationOnly: boolean): Track[] => translationOnly ? TARGETS : TRACKS;
export const trackNames: Record<Track, string> = {ja: 'Japanese', en: 'English', id: 'Indonesian'};

/** A first subtitle can still be waiting for the autosave timer. */
export function writtenTracks(lines: LineSummary[], editing?: Track, text = ''): Track[] {
  return TRACKS.filter(key => (key === editing && text.trim()) || lines.some(line => line.drafts[key].subtitle));
}

/** Start with at most two tracks, keeping the translation the learner was working on. */
export function watchTracks(lines: LineSummary[], language: Translation): Track[] {
  const written = writtenTracks(lines);
  return written.length > 2 ? ['ja', language] : written;
}

const voicePairs = ['かが', 'きぎ', 'くぐ', 'けげ', 'こご', 'さざ', 'しじ', 'すず', 'せぜ', 'そぞ', 'ただ', 'ちぢ', 'つづ', 'てで', 'とど',
  'はばぱ', 'ひびぴ', 'ふぶぷ', 'へべぺ', 'ほぼぽ'];
/** か or が, from the learner's own kana. */
const voices = (kana: string) => voicePairs.find(pair => pair.includes(kana[0]))?.split('').map(first => first + kana.slice(1)).join(' or ');

const count = (beats: number) => `${beats} ${beats === 1 ? 'beat' : 'beats'}`;

/** What to listen for. Built only from the learner's own answer, so the advice can't give the line away. */
export function noteAdvice(kind: NoteKind, heard: string, beats: number): [title: string, detail: string] {
  const kana = toHiragana(heard, {convertLongVowelMark: false});
  const own = `“${heard}”`;
  switch (kind) {
    case 'missing': return [beats ? `${count(beats)} missing` : 'A word is missing', 'There’s something here you haven’t written yet.'];
    case 'particleMissing': return ['A small word is missing', `${count(beats)}, like は, が, を, に or って.`];
    case 'different': return ['This part sounds different', `The clip has ${count(beats)} here.`];
    case 'particle': return ['A different particle', `You wrote ${own}. Listen for what links the words here.`];
    case 'extra': return ['Not in this line', `Nothing in the clip matches ${own}.`];
    case 'hold': return ['Hold it longer', 'The vowel before this mark lasts two beats.'];
    case 'noHold': return ['Shorter here', `${own} isn’t held.`];
    case 'stop': return ['A tiny stop', 'Listen for a small っ here.'];
    case 'noStop': return ['No stop here', 'Leave out the small っ.'];
    case 'n': return ['Listen for ん', 'One nasal beat is missing here.'];
    case 'noN': return ['No ん here', 'Leave it out.'];
    case 'glide': return ['One quick beat', `${own} runs together, like きゃ and not きや.`];
    case 'voicing': return ['Voiced or not?', voices(kana) ? `Is it ${voices(kana)}?` : `Listen to ${own} again.`];
    case 'vowel': return ['Check the vowel', `${own} starts right. Listen to how it ends.`];
    case 'consonant': return ['Check how it starts', `The vowel in ${own} is right.`];
    case 'beat': return ['One sound is off', `Listen to ${own} again.`];
    case 'beatMissing': return [`${count(beats)} missing`, 'Count the beats in this word as you listen again.'];
    case 'wa': return ['Written は', 'As a particle it sounds like わ.'];
    case 'o': return ['Written を', 'As a particle it sounds like お.'];
    case 'e': return ['Written へ', 'As a particle it sounds like え.'];
    case 'zu': return ['Same sound, other kana', 'ず and づ sound alike, and so do じ and ぢ.'];
    case 'longSpelling': return ['Same sound, other spelling', `The long vowel in ${own} is written differently.`];
    case 'kanji': return ['Same sound, other kanji', `The clip writes ${own} another way.`];
    case 'filler': return ['A filler word is left out', 'That’s normal in subtitles.'];
  }
}

/** The answer cut at every note, in order, so each piece knows which notes are about it. */
export function markAnswer(text: string, notes: Note[]): {text: string; notes: number[]; gap?: boolean}[] {
  const edges = new Set([0, text.length]);
  notes.forEach(note => { edges.add(note.from); edges.add(note.to); });
  const sorted = [...edges].filter(edge => edge >= 0 && edge <= text.length).sort((a, b) => a - b);
  const pieces: {text: string; notes: number[]; gap?: boolean}[] = [];
  sorted.forEach((edge, i) => {
    const gaps = notes.flatMap((note, index) => note.from === note.to && note.from === edge ? [index] : []);
    if (gaps.length) pieces.push({text: '', notes: gaps, gap: true});
    const next = sorted[i + 1];
    if (next !== undefined && next > edge) {
      pieces.push({text: text.slice(edge, next), notes: notes.flatMap((note, index) => note.from < next && note.to > edge ? [index] : [])});
    }
  });
  return pieces;
}

/** What romaji turns into, or '' when there is nothing to convert. */
export function kanaPreview(text: string): string {
  if (!/[a-zāīūēō]/i.test(text)) return '';
  const plain = text.toLowerCase().replace(/[āīūēō]/g, vowel => ({ā: 'aa', ī: 'ii', ū: 'uu', ē: 'ee', ō: 'ou'})[vowel]!)
    .replace(/tch/g, 'cch').replace(/m(?=[bp])/g, 'n').replace(/dj/g, 'j');
  // Word by word: a space after "n" must not swallow the next vowel, and unknown letters stay visible.
  return plain.split(/(\s+)/).map(word => /[a-z]/.test(word) ? toHiragana(word, {convertLongVowelMark: false}) : word).join('');
}

/**
 * How comfortably a subtitle can be read in the time it's on screen. Subtitlers work to about 17 characters a second
 * in Latin script and far fewer in Japanese. Only a craft hint, never a mark against the translation.
 */
export function readingSpeed(text: string, durationMs: number, track: Track): {perSecond: number; pace: 'easy' | 'quick' | 'rushed'} | null {
  const length = Array.from(text.replace(/\s+/g, track === 'ja' ? '' : ' ').trim()).length;
  if (!length || durationMs <= 0) return null;
  const perSecond = length / Math.max(durationMs / 1000, .5);
  const [comfortable, limit] = track === 'ja' ? [7, 11] : [17, 24];
  return {perSecond: Math.round(perSecond), pace: perSecond <= comfortable ? 'easy' : perSecond <= limit ? 'quick' : 'rushed'};
}

const srtTime = (ms: number) => {
  const [hours, minutes, seconds] = [ms / 3600000, ms / 60000 % 60, ms / 1000 % 60].map(part => String(Math.floor(part)).padStart(2, '0'));
  return `${hours}:${minutes}:${seconds},${String(ms % 1000).padStart(3, '0')}`;
};

/** The Japanese track or the learner's translation as an .srt file. Unwritten lines are left out. */
export function toSrt(lines: LineSummary[], track: Track): string {
  return lines.map(line => ({...line, text: line.drafts[track].subtitle})).filter(line => line.text).map((line, index) =>
    `${index + 1}\n${srtTime(line.startMs)} --> ${srtTime(line.endMs)}\n${line.text.replace(/\n{2,}/g, '\n')}\n`).join('\n');
}

export {lineDone, unfinishedTrack};
/** Continue the learner's language on this line, then this clip, before using the general preference. */
export function translationLanguage(lines: LineSummary[], current: LineSummary | undefined, preferred: Translation): Translation {
  const started = (line: LineSummary, lang: Translation) => line.drafts[lang].done || !!line.drafts[lang].text.trim();
  if (current) {
    const {en, id} = current.drafts;
    const pending = (draft: typeof en) => !!draft.retry || (!draft.done && !!draft.text.trim());
    if (pending(en) !== pending(id)) return pending(id) ? 'id' : 'en';
    if (started(current, 'en') !== started(current, 'id')) return started(current, 'id') ? 'id' : 'en';
  }
  const en = lines.some(line => started(line, 'en'));
  const id = lines.some(line => started(line, 'id'));
  return en === id ? preferred : id ? 'id' : 'en';
}
export const isMissed = (line: LineSummary) => line.ending !== null && line.ending !== 'caught';

/** The next line that still wants work in this track, after `from` and then from the top. */
export function nextOpenLine(lines: LineSummary[], from: number, wanted: (line: LineSummary) => boolean): LineSummary | undefined {
  return [...lines.slice(from + 1), ...lines.slice(0, from)].find(wanted);
}

export interface PracticeProgress {
  remaining: number; following?: LineSummary; nextTrack?: Track; extra?: Translation;
}

/** One translation finishes a line. Once that pass is done, the active translation tab can fill its own gaps. */
export function practiceProgress(lines: LineSummary[], index: number, track: Track, preferred: Translation): PracticeProgress {
  const language = track === 'ja' ? translationLanguage(lines, lines[index], preferred) : track;
  const unfinished = (line: LineSummary) => !!unfinishedTrack(line, language);
  const pending = lines.filter(unfinished);
  const following = nextOpenLine(lines, index, unfinished);
  if (track !== 'ja') {
    const other = track === 'en' ? 'id' : 'en';
    // Autosaving an optional attempt makes it pending. Check the other language first
    // so a retry on both tracks still gets the normal navigation.
    const onlyHere = pending.every(line => lineDone(line) && unfinishedTrack(line, other) === track);
    const wanted = (line: LineSummary) => !line.drafts[track].done || !!line.drafts[track].retry;
    if (onlyHere && lines.some(line => line.drafts[other].done && wanted(line))) {
      const next = following ?? nextOpenLine(lines, index, wanted);
      return {remaining: lines.filter(wanted).length, extra: track, ...(next ? {following: next, nextTrack: track} : {})};
    }
  }
  return following ? {remaining: pending.length, following, nextTrack: unfinishedTrack(following, language)} : {remaining: pending.length};
}

/** An offer to start the other language, or the next step in a pass the learner already chose. */
export interface OptionalTranslation {track: Translation; remaining: number; next?: number}
export function optionalTranslation(lines: LineSummary[], track: Track, progress: PracticeProgress): OptionalTranslation | undefined {
  if (track === 'ja') return;
  if (progress.extra) return {track, remaining: progress.remaining, next: progress.following?.number};
  if (progress.remaining) return;
  const other = track === 'en' ? 'id' : 'en';
  const gaps = lines.filter(line => !line.drafts[other].done);
  if (gaps.length) return {track: other, remaining: gaps.length, next: gaps[0].number};
}

type KeyPress = Pick<KeyboardEvent, 'key' | 'code' | 'altKey' | 'ctrlKey' | 'metaKey' | 'isComposing' | 'keyCode' | 'defaultPrevented'>;
export type DeskKey = 'closeWord' | 'hear' | 'hearMiss' | 'toggle' | 'previous' | 'next' | 'unfinished' | 'stopWatching';

/**
 * What a key does on the whole page. R, E and the arrows are the video page's keys. While typing they need Alt.
 * Until an input method has settled on the kanji, every key is its own, Escape and the arrows included. WebKit reports
 * those as key 229.
 */
export function deskKey(event: KeyPress, {typing, word, watching}: {typing: boolean; word: boolean; watching: boolean}): DeskKey | null {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return null;
  if (word) return event.key === 'Escape' ? 'closeWord' : null;
  if (event.ctrlKey || event.metaKey) return null;
  if (event.key === 'Escape') return watching && !typing ? 'stopWatching' : null;
  if (typing !== event.altKey) return null;
  if (event.code === 'KeyR') return 'hear';
  if (event.code === 'KeyE') return 'toggle';
  if (watching) return null;
  if (event.code === 'KeyH') return 'hearMiss';
  if (event.code === 'KeyN') return 'unfinished';
  return event.code === 'ArrowUp' ? 'previous' : event.code === 'ArrowDown' ? 'next' : null;
}

export const clockTime = (ms: number) => {
  const seconds = Math.max(0, ms) / 1000;
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
};
