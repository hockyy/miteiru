import React from 'react';
import { ArrowRight, Lightbulb } from 'lucide-react';
import type { AnalysisPhrase, SentenceAnalysis } from '../../types/sentenceAnalysis';

const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('und', { granularity: 'grapheme' }) : null;
const letters = (text: string) => segmenter
  ? Array.from(segmenter.segment(text), part => part.segment)
  : Array.from(text);

/** Keep the common stem and ending quiet. A change can be inside a word, as in 食べた → 食べる. */
function ChangedForm({ text, other }: { text: string; other: string }) {
  const a = letters(text);
  const b = letters(other);
  const length = Math.min(a.length, b.length);
  let start = 0;
  let suffix = 0;
  while (start < length && a[start] === b[start]) start++;
  while (suffix < length - start && a.at(-1 - suffix) === b.at(-1 - suffix)) suffix++;
  const end = a.length - suffix;
  return (
    <>
      {a.slice(0, start).join('')}
      {start < end && <mark className="rounded-sm bg-yellow-200 text-blue-950 underline decoration-blue-600 underline-offset-4">
        {a.slice(start, end).join('')}
      </mark>}
      {a.slice(end).join('')}
    </>
  );
}

// Sentence punctuation belongs in the map, but it isn't a change of form.
const form = (text: string) => text.trim().replace(/[。！？、，,.!?]+$/u, '');

export function PhraseDetail({ phrase, lang, reserveComparison }: {
  phrase: AnalysisPhrase; lang: string; reserveComparison: boolean;
}) {
  const { contrast, reading, why } = phrase;
  const text = form(phrase.text);
  const other = contrast && form(contrast.text);
  const pronunciation = reading && form(reading) !== text ? reading : '';
  // Leave room during hover so the document doesn't scroll up under the pointer.
  return (
    <div aria-live="polite" aria-atomic="true" className={`space-y-2 text-sm leading-relaxed ${reserveComparison ? 'min-h-24' : ''}`}>
      {(pronunciation || why) && (
        <div className="flex items-start gap-2">
          <Lightbulb aria-hidden="true" size={16} className="mt-1 shrink-0 text-blue-700" />
          <p>
            {pronunciation && <span className="mr-2 font-bold text-blue-700">{pronunciation}</span>}
            {why}
          </p>
        </div>
      )}
      {other && other !== text && (
        <div role="group" aria-label="Compare forms" className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-lg bg-blue-50 p-2 text-center">
          <div className="min-w-0">
            <div lang={lang} className="text-lg font-bold"><ChangedForm text={text} other={other} /></div>
            <div>{phrase.gloss}</div>
          </div>
          <ArrowRight size={18} className="text-blue-700" aria-hidden="true" />
          <div className="min-w-0">
            <div lang={lang} className="text-lg font-bold"><ChangedForm text={other} other={text} /></div>
            <div>{contrast.gloss}</div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Models may still return the earlier outline. Keep those notes available on demand. */
export function AnalysisNotes({ analysis, hasMap }: { analysis: SentenceAnalysis; hasMap: boolean }) {
  const { translation, summary, grammar, vocabulary, culturalNotes, learningTips } = analysis;
  const notes = [...culturalNotes, ...learningTips];
  const showSummary = summary && summary !== translation;
  const hasNotes = grammar.length + vocabulary.length + notes.length > 0;
  if (!hasNotes && !showSummary) return null;
  if (!hasNotes && !translation && !hasMap) return <p>{summary}</p>;
  return (
    <details className="space-y-2 text-sm" open={!translation && !hasMap}>
      <summary className="cursor-pointer font-bold text-blue-800">More notes</summary>
      {showSummary && <p>{summary}</p>}
      {grammar.map(({ pattern, explanation }, i) => <p key={i}><strong>{pattern}</strong> {explanation}</p>)}
      {vocabulary.map(({ word, meaning, reading, note }, i) => (
        <p key={i}><strong>{word}</strong> {reading} {meaning} {note}</p>
      ))}
      {notes.map((note, i) => <p key={i}>{note}</p>)}
    </details>
  );
}
