import React, { useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import type { SentenceAnalysis } from '../../types/sentenceAnalysis';
import { mapAnalysisPhrases } from '../../utils/analysisMap';
import { AnalysisNotes, PhraseDetail } from './AIAnalysisSections';

interface AIAnalysisDisplayProps {
  source: string;
  lang: string;
  analysis: SentenceAnalysis;
  isLoading: boolean;
}

export function AIAnalysisDisplay({ source, lang, analysis, isLoading }: AIAnalysisDisplayProps) {
  const { translation, phrases } = analysis;
  const mapped = mapAnalysisPhrases(source, translation, phrases);
  // Use source offsets for identity. English order can differ, and new chunks arrive while reading.
  const [pinned, pin] = useState<number | null>(null);
  const [hover, preview] = useState<number | null>(null);
  const selected = mapped.find(item => item.start === pinned)
    ?? mapped.find(item => item.phrase.contrast)
    ?? mapped.find(item => item.phrase.why)
    ?? mapped[0];
  const active = mapped.find(item => item.start === hover) ?? selected;
  const links = mapped.flatMap(({ start, english }) => english ? [{ start, english }] : [])
    .sort((a, b) => a.english.start - b.english.start);

  function interaction(start: number) {
    return {
      'aria-pressed': selected?.start === start,
      onPointerEnter: (event: React.PointerEvent) => {
        if (event.pointerType === 'mouse') preview(start);
      },
      onPointerLeave: () => preview(null),
      onFocus: () => { preview(null); pin(start); },
      onClick: () => pin(start),
    };
  }

  return (
    <>
      {translation && (
        <p lang="en" aria-label="English translation" className="select-text whitespace-pre-wrap text-lg font-semibold leading-relaxed">
          {links.map(({ start, english }, i) => (
            <React.Fragment key={start}>
              {translation.slice(links[i - 1]?.english.end ?? 0, english.start)}
              <button type="button" {...interaction(start)}
                className={`inline max-w-full cursor-pointer rounded-sm text-left whitespace-pre-wrap underline decoration-2 underline-offset-4 focus-visible:outline-blue-700 ${
                  active.start === start ? 'bg-yellow-100 text-blue-950 decoration-blue-600' : 'decoration-blue-200'
                }`}>
                {translation.slice(english.start, english.end)}
              </button>
            </React.Fragment>
          ))}
          {translation.slice(links.at(-1)?.english.end ?? 0)}
        </p>
      )}
      {active ? (
        <>
          <div role="group" aria-label="Explore phrases" className="flex flex-wrap items-stretch gap-1.5">
            {mapped.map(({ start, end, phrase }, i) => {
              const gap = source.slice(mapped[i - 1]?.end ?? 0, start);
              return (
                <React.Fragment key={start}>
                  {gap.trim() && <span lang={lang} className="self-center whitespace-pre-wrap text-lg">{gap}</span>}
                  <button type="button" {...interaction(start)}
                    className={`flex min-w-[min(6.5rem,100%)] max-w-full grow cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg border border-b-[3px] px-2.5 py-1.5 leading-snug transition-colors focus-visible:outline-2 focus-visible:outline-blue-700 ${
                      active.start === start ? 'border-blue-600 bg-yellow-100' : 'border-blue-200 bg-blue-50'
                    }`}>
                    <span className="flex max-w-full items-center gap-1 text-xs font-bold text-blue-700">
                      {phrase.role}
                      {phrase.contrast && <ArrowLeftRight aria-label="Compare forms" size={13} className="shrink-0" />}
                    </span>
                    <span lang={lang} className="max-w-full whitespace-pre-wrap text-xl font-bold">{source.slice(start, end)}</span>
                    <span lang="en" className="max-w-full text-sm text-blue-900">{phrase.gloss}</span>
                  </button>
                </React.Fragment>
              );
            })}
            {!isLoading && mapped.at(-1)!.end < source.length &&
              <span lang={lang} className="self-center whitespace-pre-wrap text-lg">{source.slice(mapped.at(-1)!.end)}</span>}
          </div>
          <PhraseDetail phrase={active.phrase} lang={lang} reserveComparison={!!selected.phrase.contrast && active !== selected} />
        </>
      ) : !isLoading && phrases.length > 0 && (
        <p className="text-sm text-blue-800">The returned phrases didn’t match this line.</p>
      )}
      <AnalysisNotes analysis={analysis} hasMap={!!active} />
    </>
  );
}
