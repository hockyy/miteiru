import type {InfographicContent, InfographicReview} from '../../main/infographic/model';
import type {PracticeFeedback, PracticeSpan} from './translationPractice';

function excerpt(text: string, spans: PracticeSpan[]) {
  return spans.filter(({start, end}) => Number.isInteger(start) && Number.isInteger(end) && start >= 0 && start < end && end <= text.length)
    .map(({start, end}) => text.slice(start, end)).join(' … ');
}

/** Copy the displayed check, never editing the practice row or disclosing it to a model. */
export function infographicFromReview(review: PracticeFeedback, facts: Partial<InfographicContent> = {}): InfographicContent {
  const {sentence, attempt, translation, changes, explanation} = review;
  if (!attempt.trim() || !translation.trim() || !sentence.trim()) throw new Error('Select a reviewed translation first.');
  const edits: InfographicReview['edits'] = [];
  for (const change of changes) {
    const before = excerpt(attempt, change.original);
    const after = excerpt(translation, change.replacement);
    if (before || after) edits.push({
      ...(before && {before}), ...(after && {after}), explanation: change.explanation,
    });
  }
  return {
    ...facts, kind: 'sentence', source: translation, meaning: sentence,
    review: {attempt, ...(explanation && {summary: explanation}), edits},
  };
}
