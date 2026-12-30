import assert from 'node:assert/strict';
import {test} from 'node:test';
import {ToolError} from '../main/mcp/protocol';
import {parseSubtitleFeedback} from '../main/subtitling/review';

const sentence = '全然怖くないわ';

test('an accepted paraphrase keeps the learner’s wording and praise without contradictory edits', () => {
  for (const attempt of ["Doesn't scare me one bit.", 'Gue nggak takut sama sekali.']) {
    const explanation = 'Your wording brings out the emphasis of 全然.';
    const reply = JSON.stringify({
      correct: true, translation: 'A different version', explanation,
      changes: [{source: '全然', original: attempt, mark: 'strike', kind: 'style', explanation: 'Use more formal language.'}],
    });
    const feedback = parseSubtitleFeedback(reply, sentence, attempt)!;
    assert.equal(feedback.correct, true);
    assert.equal(feedback.translation, attempt);
    assert.equal(feedback.explanation, explanation);
    assert.deepEqual(feedback.changes, []);
  }
});

test('unchanged and style-only corrections go back to the reviewer without deciding the grade', () => {
  const attempt = 'Gue nggak takut sama sekali.';
  for (const translation of [attempt, ' Gue nggak\ntakut sama sekali. ', 'Aku tidak takut sama sekali.']) {
    const changes = translation.startsWith('Aku')
      ? [{kind: 'style', original: 'Gue nggak', replacement: 'Aku tidak', explanation: 'Use formal wording.'}]
      : [];
    const reply = JSON.stringify({correct: false, translation, changes, explanation: 'Try this version.'});
    assert.throws(() => parseSubtitleFeedback(reply, sentence, attempt),
      (error: unknown) => error instanceof ToolError && /Retry.*correct.*true/.test(error.message));
  }
  assert.equal(parseSubtitleFeedback('invalid', sentence, attempt), null);
});

test('small changes in polarity retain the exact one-sided correction spans', () => {
  for (const [japanese, attempt, translation, original, replacement] of [
    ['怖くない', "I'm scared.", "I'm not scared.", '', 'not'],
    ['怖くない', 'Aku takut.', 'Aku nggak takut.', '', 'nggak'],
    ['怖かった', "I wasn't scared.", 'I was scared.', "n't", ''],
    ['怖かった', 'Aku nggak takut.', 'Aku takut.', 'nggak', ''],
  ]) {
    const explanation = replacement ? 'ない negates the fear.' : '怖かった is affirmative.';
    const changes = [{source: japanese, kind: 'meaning', original, replacement, mark: 'strike', explanation}];
    const reply = JSON.stringify({correct: false, translation, explanation, changes});
    const feedback = parseSubtitleFeedback(reply, japanese, attempt)!;
    assert.equal(feedback.correct, false);
    assert.equal(feedback.translation, translation);
    const [change] = feedback.changes;
    assert.deepEqual(change.original.map(span => attempt.slice(span.start, span.end)), original ? [original] : []);
    assert.deepEqual(change.replacement.map(span => translation.slice(span.start, span.end)), replacement ? [replacement] : []);
  }
});
