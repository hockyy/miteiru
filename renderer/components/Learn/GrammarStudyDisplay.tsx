/** Catalog entry, offline lesson, personal examples and optional AI notes. */
import React, { useCallback, useMemo, useState } from 'react';
import { Button } from '../Utils/Button';
import { GrammarStudyEntry } from '../../types/jpGrammar';
import { jlptLevelBadgeClass } from '../../utils/jpGrammarCatalog';
import { hasGeneratedGrammarNotes, sameGrammarLine, type useGrammarNotes } from '../../hooks/useGrammarNotes';
import { useAppControls } from '../../hooks/useAppControls';
import { practiceLessons } from '../../utils/jpGrammarPractice';
import { NoteExampleSentence } from '../Meaning/NoteExampleSentence';
import { GrammarLessonCard } from './GrammarInLine';
import { GrammarLines } from './GrammarLines';
import { UI_ACTION_BTN } from '../UI';

interface GrammarStudyDisplayProps {
  visible?: boolean;
  entry: GrammarStudyEntry;
  notes: ReturnType<typeof useGrammarNotes>;
  allowAI: boolean;
  onRelated: (form: string) => void;
  tokenizeMiteiru: (text: string) => Promise<unknown>;
  setMeaning: (term: string) => void;
  isGenerating: boolean;
  isAddingExamples: boolean;
  canGoPrevious: boolean;
  canGoNext: boolean;
  onGenerateNotes: () => void;
  onAddMoreExamples: () => void;
  onClearNotes: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onMoveToAnalyzer: (text: string) => void;
  onStudySheet?: (sentence: string) => void;
  onCopyExamplesToAnalyzer: (mode: 'replace' | 'append') => void;
  onClose: () => void;
}

export const GrammarStudyDisplay: React.FC<GrammarStudyDisplayProps> = ({
  entry, visible = true, notes, allowAI, onRelated, tokenizeMiteiru, setMeaning,
  isGenerating,
  isAddingExamples,
  canGoPrevious,
  canGoNext,
  onGenerateNotes,
  onAddMoreExamples,
  onClearNotes,
  onPrevious,
  onNext,
  onMoveToAnalyzer,
  onStudySheet,
  onCopyExamplesToAnalyzer,
  onClose,
}) => {
  const exampleText = useMemo(
    () =>
      (entry.userData?.examples ?? [])
        .map((example) => example.sentence.trim())
        .filter(Boolean)
        .join('\n'),
    [entry.userData?.examples],
  );

  const hasSavedNotes = hasGeneratedGrammarNotes(entry.userData);
  const hasExamples = exampleText.length > 0;
  const lesson = practiceLessons[entry.id];
  const saved = lesson && entry.userData?.lines?.some(line => sameGrammarLine(line, lesson));
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  async function saveExample() {
    if (saving || !lesson) return;
    setSaving(true);
    setFailed(false);
    try {
      await notes.saveLine(entry.id, lesson, true);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  const handleCopyReplace = useCallback(() => {
    onCopyExamplesToAnalyzer('replace');
  }, [onCopyExamplesToAnalyzer]);

  const handleCopyAppend = useCallback(() => {
    onCopyExamplesToAnalyzer('append');
  }, [onCopyExamplesToAnalyzer]);

  const examples = entry.userData?.examples ?? [];
  const related = entry.userData?.relatedGrammar ?? [];
  const confirmRead = 'Replace Read with this example? Google may translate it if auto-translate is on.';
  useAppControls(!visible ? null : {
    scope: 'grammarExamples',
    state: {count: examples.length, relatedCount: related.length, saved: !!saved, saving, failed},
    actions: {
      save: !!lesson && !saved && !saving && !notes.isLoading && !notes.readFailed && {
        label: 'Save the lesson example to personal lines.', confirm: 'Save this example to your grammar notes?',
        run: saveExample,
      },
      lesson: !!lesson && {
        label: 'Open the lesson example in Read.', confirm: confirmRead, run: () => onMoveToAnalyzer(lesson.sentence),
      },
      example: examples.length > 0 && {
        label: 'Open a generated example in Read by zero-based index.', confirm: confirmRead,
        args: {index: {type: 'integer', minimum: 0, maximum: examples.length - 1}},
        run: ({index}) => onMoveToAnalyzer(examples[index].sentence),
      },
      related: related.length > 0 && {
        label: 'Search a related grammar point by zero-based index.',
        args: {index: {type: 'integer', minimum: 0, maximum: related.length - 1}},
        run: ({index}) => onRelated(related[index]),
      },
    },
  });

  return (
    <article className="rounded-lg border-2 border-indigo-300 bg-indigo-50/50 overflow-hidden">
      <div className="flex items-start justify-between gap-2 px-3 py-2 bg-indigo-100 border-b border-indigo-200">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span
              className={`inline-flex items-center rounded border px-2 py-0.5 text-xs font-bold ${jlptLevelBadgeClass[entry.level]}`}
            >
              {entry.level}
            </span>
            <span className="text-xs text-indigo-600">#{entry.index}</span>
          </div>
          <h4 lang="ja" className="text-base font-bold text-indigo-950 break-words">{entry.form}</h4>
          {entry.reading && (
            <p className="text-sm text-indigo-700 mt-0.5">{entry.reading}</p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-indigo-600 hover:text-indigo-800 hover:bg-indigo-200 rounded-full w-6 h-6 flex items-center justify-center font-bold text-sm transition-colors shrink-0"
          title="Back to results" aria-label="Back to results"
        >
          ←
        </button>
      </div>

      <div className="p-3 space-y-3">
        <p className="text-sm text-indigo-900">{entry.meaning}</p>

        {entry.source && (
          <p className="text-[11px] text-indigo-500">Source: {entry.source}</p>
        )}

        <GrammarLessonCard lesson={lesson} onAnalyze={onMoveToAnalyzer}>
          {saved ? <span role="status" className="text-xs font-semibold text-green-800">Saved in My lines</span>
            : <button type="button" className={UI_ACTION_BTN} disabled={saving || notes.isLoading || notes.readFailed}
                onClick={saveExample}>{saving ? 'Saving…' : 'Save example'}</button>}
          {failed && !saved && <span role="alert" className="text-xs text-red-800">Could not save. Try again.</span>}
        </GrammarLessonCard>
        <GrammarLines visible={visible} entry={entry} notes={notes} onAnalyze={onMoveToAnalyzer} onStudySheet={onStudySheet} />
        {hasSavedNotes && (
          <div className="space-y-3 border-t border-indigo-200 pt-3">
            {entry.userData?.usageNote && (
              <section>
                <h5 className="text-xs font-bold text-indigo-800 mb-1">Usage</h5>
                <p className="text-sm text-indigo-900">{entry.userData.usageNote}</p>
              </section>
            )}

            {entry.userData?.examples && entry.userData.examples.length > 0 && (
              <section>
                <h5 className="text-xs font-bold text-indigo-800 mb-2">Examples</h5>
                <div className="space-y-2">
                  {entry.userData.examples.map((example, index) => (
                    <div key={`${example.sentence}-${index}`} className="rounded-lg border border-indigo-200 bg-white p-2">
                      <NoteExampleSentence sentence={example.sentence} lang="ja" tokenizeMiteiru={tokenizeMiteiru}
                        setMeaning={setMeaning} />
                      <p className="mb-1 text-sm text-slate-700">{example.meaning}</p>
                      <button type="button" className={UI_ACTION_BTN} onClick={() => onMoveToAnalyzer(example.sentence)}>
                        Send to analyzer
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {entry.userData?.funFact && (
              <section className="rounded border-l-4 border-amber-400 bg-amber-50 px-2 py-1.5">
                <h5 className="text-xs font-bold text-amber-900 mb-1">Fun fact</h5>
                <p className="text-sm text-amber-950">{entry.userData.funFact}</p>
              </section>
            )}

            {entry.userData?.relatedGrammar && entry.userData.relatedGrammar.length > 0 && (
              <section>
                <h5 className="text-xs font-bold text-indigo-800 mb-1">Related</h5>
                <div className="flex flex-wrap gap-1">
                  {entry.userData.relatedGrammar.map((related) => (
                    <button key={related} type="button" className={UI_ACTION_BTN} lang="ja"
                      onClick={() => onRelated(related)}>{related}</button>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {(allowAI || hasSavedNotes) && <div className="flex flex-wrap gap-2 border-t border-indigo-200 pt-3">
          {allowAI && <>
          <Button
            type="primary"
            onPress={onGenerateNotes}
            disabled={isGenerating || isAddingExamples}
          >
            {isGenerating ? 'Generating…' : hasSavedNotes ? 'Regenerate AI notes' : 'Generate AI notes'}
          </Button>

          <Button
            type="secondary"
            onPress={onAddMoreExamples}
            disabled={isGenerating || isAddingExamples || !hasSavedNotes}
          >
            {isAddingExamples ? 'Adding…' : 'Add more examples'}
          </Button>

          </>}
          {hasSavedNotes && (
            <Button type="secondary" onPress={onClearNotes} disabled={isGenerating || isAddingExamples || notes.readFailed || notes.isLoading}>
              Clear AI notes
            </Button>
          )}
        </div>}

        {hasExamples && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyReplace}
              className="rounded border border-indigo-300 bg-white px-2.5 py-1 text-xs text-indigo-800 hover:bg-indigo-100 transition-colors"
            >
              Send all to analyzer
            </button>
            <button
              type="button"
              onClick={handleCopyAppend}
              className="rounded border border-indigo-300 bg-white px-2.5 py-1 text-xs text-indigo-800 hover:bg-indigo-100 transition-colors"
            >
              Append all to analyzer
            </button>
          </div>
        )}

        <div className="flex justify-between pt-1">
          <button
            type="button"
            onClick={onPrevious}
            disabled={!canGoPrevious}
            className="text-xs text-indigo-700 hover:text-indigo-900 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            ← Previous
          </button>
          <button
            type="button"
            onClick={onNext}
            disabled={!canGoNext}
            className="text-xs text-indigo-700 hover:text-indigo-900 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Next →
          </button>
        </div>
      </div>
    </article>
  );
};
