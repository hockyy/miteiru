import React, { useEffect, useRef } from 'react';
import { LoaderCircle, Waypoints } from 'lucide-react';
import type { SentenceAnalysis } from '../../types/sentenceAnalysis';
import { CopyButton } from '../Utils/CopyButton';
import { AIAnalysisDisplay } from './AIAnalysisDisplay';
import { LearnErrorMessage } from './LearnErrorMessage';

interface AIAnalysisPanelProps {
  source: string;
  lang: string;
  analysis: SentenceAnalysis | null;
  isAnalyzing: boolean;
  errorMessage?: string;
}

/** Inline with the learner's text so the word lookup and sentence list stay available. */
export function AIAnalysisPanel({ source, lang, analysis, isAnalyzing, errorMessage }: AIAnalysisPanelProps) {
  const panel = useRef<HTMLElement>(null);
  const ready = !isAnalyzing;
  useEffect(() => {
    // Reveal once on open and again when the map has its final height, never per token.
    panel.current?.scrollIntoView({ block: 'nearest' });
  }, [ready]);

  return (
    <section id="sentence-analysis" ref={panel} aria-label="Sentence analysis" aria-busy={isAnalyzing}
      className="scroll-my-4 space-y-3 border-t border-blue-100 p-3 text-blue-950 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-extrabold text-blue-900">
          {isAnalyzing ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
            : <Waypoints size={16} className="text-blue-700" aria-hidden="true" />}
          {isAnalyzing ? 'Mapping phrases…' : 'Sentence map'}
        </h3>
        {analysis?.translation && ready && (
          <CopyButton text={analysis.translation} label="Copy translation" className="border-blue-200 bg-white text-blue-800 hover:bg-blue-50" />
        )}
      </div>
      {errorMessage ? <div role="alert"><LearnErrorMessage message={errorMessage} /></div>
        : analysis && <AIAnalysisDisplay source={source} lang={lang} analysis={analysis} isLoading={isAnalyzing} />}
    </section>
  );
}
