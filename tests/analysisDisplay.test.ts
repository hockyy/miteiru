import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AIAnalysisPanel } from '../renderer/components/Learn/AIAnalysisPanel';
import { normalizeSentenceAnalysis } from '../renderer/utils/parseSentenceAnalysis';

function render(reply: unknown, source = '昨日、パンを食べた。', isAnalyzing = false) {
  return renderToStaticMarkup(React.createElement(AIAnalysisPanel, {
    source, lang: 'ja', isAnalyzing, analysis: normalizeSentenceAnalysis(reply),
  }));
}

test('the default map links the most useful form across word orders and shows only its cue', () => {
  const html = render({
    translation: 'I ate bread yesterday.',
    phrases: [
      { text: '昨日、', role: 'When', gloss: 'yesterday', why: 'Start with the time.' },
      { text: 'パンを', role: 'What', gloss: 'bread', why: 'を marks the object.' },
      { text: '食べた。', role: 'Action', gloss: 'ate', reading: 'たべた', why: 'た marks the past.',
        contrast: { text: '食べる', gloss: 'eat' } },
    ],
  });
  assert.match(html, /aria-pressed="true"[^>]*>ate<\/button>/);
  assert.match(html, /aria-pressed="true"[^>]*><span[^>]*>Action/);
  assert.ok(html.indexOf('>ate</button>') < html.indexOf('>yesterday</button>'));
  assert.ok(html.indexOf('>昨日、<') < html.indexOf('>食べた。<'));
  assert.match(html, /た marks the past/);
  assert.match(html, /食べ<mark[^>]*>た<\/mark>/);
  assert.match(html, /食べ<mark[^>]*>る<\/mark>/);
  assert.doesNotMatch(html, /Start with the time|を marks the object|Learning Tips|Summary/);
});

test('partial replies allow reading the translation and keep source gaps out of unfinished rows', () => {
  const partial = { translation: 'I ate bread yesterday.', phrases: [{ text: 'パンを', role: 'What', gloss: 'bread' }] };
  const html = render(partial, undefined, true);
  assert.match(html, /Mapping phrases/);
  assert.match(html, /昨日、/);
  assert.doesNotMatch(html, /食べた|Copy translation/);
  const done = render(partial);
  assert.match(done, /食べた。/);
  assert.match(done, /Copy translation/);
});

test('the map never presents an invented source phrase as part of the original', () => {
  const html = render({ translation: 'I ate bread.', phrases: [{ text: 'ご飯', role: 'What', gloss: 'rice' }] });
  assert.doesNotMatch(html, /ご飯|rice|Explore phrases/);
  assert.match(html, /I ate bread/);
  assert.match(html, /didn’t match/);
});

test('old responses keep the English line visible and put extra material behind one disclosure', () => {
  const html = render({ translation: 'I ate bread.', summary: 'I ate bread.',
    grammar: [{ pattern: 'た', explanation: 'Past tense' }], learningTips: ['Try the negative form.'] });
  assert.equal(html.match(/I ate bread\./g)?.length, 1);
  assert.match(html, /<details class="[^"]*"><summary[^>]*>More notes<\/summary>.*Past tense.*Try the negative form/);
  assert.doesNotMatch(html, /Explore phrases/);
});
