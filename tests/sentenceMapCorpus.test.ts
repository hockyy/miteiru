import assert from 'node:assert/strict';
import {test} from 'node:test';
import {checkSentenceMapCorpus, evaluatePredictions, stressSentenceMap} from '../scripts/eval/sentenceMap';

test('each manually supplied diagnostic phrase and English quote survives parsing and mapping', () => {
  const report = checkSentenceMapCorpus();
  for (const [lang, expected] of Object.entries({ja: 160, yue: 40, vi: 30, 'zh-CN': 30})) {
    assert.deepEqual(report[lang], {rows: expected, passed: expected, problemIds: []});
  }
});

test('saved responses distinguish exact reproduction, coverage, quote matching, and gloss fallback', () => {
  const source = '猫が 来た。';
  const noun = {text: '猫が ', role: 'Who', gloss: 'cat', match: 'A cat'};
  const verb = {text: '来た。', role: 'Action', gloss: 'came', contrast: {text: '来る', gloss: 'comes'}};
  const response = (...phrases: unknown[]) => JSON.stringify({translation: 'A cat came.', phrases});
  const raw = [response(noun, verb), response(noun, {...verb, text: '来た', match: 'arrived'}), 'invalid']
    .map((value, i) => JSON.stringify({id: 'ja-' + i, lang: 'ja', source, response: value})).join('\n');
  const {ja} = evaluatePredictions(raw);
  assert.deepEqual(ja, {
    rows: 3, parsed: 2, exact: 1, exactIgnoringSpacesAndPunctuation: 2, allPhrasesMatched: 2,
    fullCoverage: 1, lexicallyComplete: 2, sourceChars: 15, coveredChars: 9, coveragePct: 60, phrases: 4, matched: 4,
    links: 4, linkedRows: 2, quotes: 3, resolvedQuotes: 2, contrastRows: 2,
    problemIds: {reproduction: ['ja-1'], coverage: ['ja-1'], unresolvedQuote: ['ja-1'], parse: ['ja-2']},
  });
});

test('invalid records and unmatched phrases are identified without returning transcripts or parser errors', () => {
  const response = JSON.stringify({translation: 'A private translation.', phrases: [
    {text: 'missing', role: 'Action', gloss: 'translation'},
  ]});
  const raw = JSON.stringify({id: 'yue-1', lang: 'yue', source: '🐧飛', response})
    + '\n' + JSON.stringify({id: 'invalid id', lang: 'bad language', source: 'private', response: 'private'})
    + '\n{"source":"private';
  const report = evaluatePredictions(raw);
  assert.equal(report.yue.sourceChars, 2);
  assert.equal(report.yue.matched, 0);
  assert.deepEqual(report.yue.problemIds.lexicalGap, ['yue-1']);
  assert.deepEqual(report.yue.problemIds.source, ['yue-1']);
  assert.deepEqual(report.unknown.problemIds, {parse: ['row-2'], invalidRecord: ['row-3']});
  assert.doesNotMatch(JSON.stringify(report), /private|🐧|missing|invalid id|bad language/);
});

test('synthetic stress checks both supplied languages even if one field is missing', () => {
  const report = stressSentenceMap([
    JSON.stringify({id: 'one', text: 'Morning, "A & B"!', ja: 'おはよう、<A>！', yue: '早晨！'}),
    JSON.stringify({id: 'two', text: 'Good evening.', ja: 'こんばんは。'}),
  ].join('\n'));
  assert.deepEqual(report.ja, {rows: 2, passed: 2, problemIds: []});
  assert.deepEqual(report.yue, {rows: 2, passed: 1, problemIds: ['two']});
});
