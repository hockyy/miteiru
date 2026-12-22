/** One translated sentence with formal/neutral/casual rows and detail sections. */
import React from 'react';
import {UI_SECTION, UI_SECTION_LABEL} from '../UI';
import {SentenceTranslation} from '../../types/aiTranslation';
import {
  defaultTranslationDetailOptions,
  TranslationDetailOptions,
} from '../../utils/aiTranslationPrompts';
import {
  TranslationChunkNotesSection,
  TranslationGlossarySection,
  TranslationGrammarSection,
} from './TranslationDetailSections';
import {TranslationVariantRow} from './TranslationVariantRow';

interface TranslationSentenceCardProps {
  sentence: SentenceTranslation;
  index: number;
  pronunciationLabel: string;
  detailOptions?: TranslationDetailOptions;
  onMoveToAnalyzer: (text: string) => void;
}

export const TranslationSentenceCard: React.FC<TranslationSentenceCardProps> = ({
  sentence,
  index,
  pronunciationLabel,
  detailOptions = defaultTranslationDetailOptions,
  onMoveToAnalyzer,
}) => {
  const showGrammar = detailOptions.grammar && sentence.grammar.length > 0;
  const showGlossary = detailOptions.glossary && sentence.glossary.length > 0;
  const wordingNotes = detailOptions.wordingNotes
    ? sentence.chunks.filter((chunk) => detailOptions[chunk.register])
    : [];
  const showWordingNotes = wordingNotes.length > 0;
  const hasDetails = showGrammar || showGlossary || showWordingNotes;

  return (
    <article className={UI_SECTION}>
      <div className={UI_SECTION_LABEL}>
        <h4 className="text-sm font-bold text-blue-900">Sentence {index + 1}</h4>
        {sentence.source && (
          <p className="text-xs text-blue-700 mt-1 italic">&ldquo;{sentence.source}&rdquo;</p>
        )}
      </div>

      <div className="p-3 space-y-2">
        {detailOptions.formal && (
          <TranslationVariantRow
            label="Formal"
            variant={sentence.formal}
            pronunciationLabel={pronunciationLabel}
            onMoveToAnalyzer={onMoveToAnalyzer}
          />
        )}
        {detailOptions.neutral && (
          <TranslationVariantRow
            label="Neutral"
            variant={sentence.neutral}
            pronunciationLabel={pronunciationLabel}
            onMoveToAnalyzer={onMoveToAnalyzer}
          />
        )}
        {detailOptions.casual && (
          <TranslationVariantRow
            label="Casual"
            variant={sentence.casual}
            pronunciationLabel={pronunciationLabel}
            onMoveToAnalyzer={onMoveToAnalyzer}
          />
        )}
      </div>

      {hasDetails && (
        <div className="px-3 pb-3 pt-1 space-y-4 border-t border-blue-200 bg-blue-50/30">
          {showGrammar && <TranslationGrammarSection items={sentence.grammar} />}
          {showGlossary && <TranslationGlossarySection items={sentence.glossary} />}
          {showWordingNotes && <TranslationChunkNotesSection items={wordingNotes} />}
        </div>
      )}
    </article>
  );
};
