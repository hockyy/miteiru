import {
  infographicSchema, validateInfographic, type InfographicContent, type InfographicReview, type InfographicWord,
} from '../../main/infographic/model';
import {placeWords} from './paintInfographicText';
import type {PracticeFeedback, PracticeSpan} from './translationPractice';

/** A map has word links and no attempt. A pending card has neither. */
export function practiceSheetText(feedback: PracticeFeedback, toEnglish: boolean): string {
  if (!feedback?.sentence?.trim() || !feedback.translation?.trim() || (!feedback.attempt?.trim() && !feedback.words?.length)) return '';
  return toEnglish ? feedback.sentence : feedback.translation;
}

function excerpt(text: string, spans: PracticeSpan[]) {
  return spans.filter(({start, end}) => Number.isInteger(start) && Number.isInteger(end) && start >= 0 && start < end && end <= text.length)
    .map(({start, end}) => text.slice(start, end)).join(' … ');
}

function japaneseReview({attempt, translation, changes, explanation}: PracticeFeedback): InfographicReview {
  const edits: InfographicReview['edits'] = [];
  for (const change of changes) {
    const before = excerpt(attempt, change.original);
    const after = excerpt(translation, change.replacement);
    if (before || after) edits.push({
      ...(before && {before}), ...(after && {after}), explanation: change.explanation,
    });
  }
  return {attempt, ...(explanation && {summary: explanation}), edits};
}

type LocatedWord = PracticeSpan & {word: InfographicWord};

function practiceWords(feedback: PracticeFeedback, toEnglish: boolean, source: string, dictionary: InfographicWord[]) {
  // Several English words can point at the same passage. Leave conflicting glosses to the dictionary.
  const mapped = new Map<string, LocatedWord | null>();
  for (const link of feedback.words) {
    const spans = toEnglish ? link.source : link.replacement;
    if (spans.length !== 1) continue;
    const [{start, end}] = spans;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > source.length) continue;
    const key = start + ':' + end;
    const prior = mapped.get(key);
    if (prior === null || prior?.word.meaning === link.gloss) continue;
    const word = {text: source.slice(start, end), meaning: link.gloss, ...(link.reading && {reading: link.reading})};
    mapped.set(key, prior ? null : {start, end, word});
  }

  const words: InfographicWord[] = [];
  let cursor = 0;
  const append = ({start, end, word}: LocatedWord) => {
    // The saved format carries text, not offsets. The renderer must find this exact occurrence.
    if (words.length >= infographicSchema.properties.words.maxItems || source.indexOf(word.text, cursor) !== start) return;
    if (validateInfographic({kind: 'sentence', source, meaning: word.meaning, words: [word]}).length) return;
    words.push(word);
    cursor = end;
  };
  const local = placeWords(source, dictionary);
  let next = 0;
  const fillTo = (limit: number) => {
    while (next < local.length && local[next].end <= limit) append(local[next++]);
  };
  const entries = [...mapped.values()].filter((entry): entry is LocatedWord => !!entry);
  for (const entry of entries.sort((a, b) => a.start - b.start || b.end - a.end)) {
    fillTo(entry.start);
    // A contextual gloss can omit furigana. Only borrow facts from this occurrence
    // of the exact same word, since another occurrence may be pronounced differently.
    const match = local[next];
    append(match?.start === entry.start && match.end === entry.end
      ? {...entry, word: {...match.word, ...entry.word}} : entry);
  }
  fillTo(source.length);
  return words;
}

/** Copy only the displayed Practice result and local dictionary facts. */
export function infographicFromPractice(feedback: PracticeFeedback, toEnglish: boolean,
  facts: Partial<InfographicContent> = {}): InfographicContent {
  const source = practiceSheetText(feedback, toEnglish);
  if (!source) throw new Error('Select a word map or reviewed translation first.');
  const meaning = toEnglish ? feedback.translation : feedback.sentence;
  const words = practiceWords(feedback, toEnglish, source, facts.words ?? []);
  return {
    kind: 'sentence', source, meaning,
    ...(facts.reading && {reading: facts.reading}),
    ...(facts.characters && {characters: facts.characters}),
    ...(words.length && {words}),
    ...(!toEnglish && feedback.attempt.trim() && {review: japaneseReview(feedback)}),
  };
}
