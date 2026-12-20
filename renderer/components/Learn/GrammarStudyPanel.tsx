import React, { useEffect, useMemo, useState } from 'react';
import { useGrammarAiNotes } from '../../hooks/useGrammarAiNotes';
import { type GrammarRequest, useGrammarStudy } from '../../hooks/useGrammarStudy';
import { examplePractice, practiceLessons } from '../../utils/jpGrammarPractice';
import { GrammarPractice, type GrammarPracticeItem } from './GrammarLines';
import { GrammarStudyControls } from './GrammarStudyControls';
import { GrammarStudyDisplay } from './GrammarStudyDisplay';
import { GrammarStudyResults } from './GrammarStudyResults';
import { LearnErrorMessage } from './LearnErrorMessage';
import { UI_STUDY_COLUMN_BG } from '../UI';

interface Props {
  request: GrammarRequest;
  openRouterApiKey: string;
  openRouterModel: string;
  onMoveToAnalyzer: (text: string) => void;
  onAppendToAnalyzer: (text: string) => void;
  tokenizeMiteiru: (text: string) => Promise<unknown>;
  setMeaning: (term: string) => void;
  onClose: () => void;
}

export function GrammarStudyPanel({
  request, openRouterApiKey, openRouterModel, onMoveToAnalyzer, onAppendToAnalyzer,
  tokenizeMiteiru, setMeaning, onClose,
}: Props) {
  const study = useGrammarStudy(request);
  const {notes, entry, filtered, select, next, previous} = study;
  const {getGrammarNote, setGrammarNote, deleteGrammarNote} = notes;
  const ai = useGrammarAiNotes({
    openRouterApiKey, openRouterModel, getGrammarNote, setGrammarNote, deleteGrammarNote,
  });
  const [practice, startPractice] = useState<GrammarPracticeItem[] | null>(null);
  const items = useMemo(() => filtered.flatMap(point =>
    (getGrammarNote(point.id)?.lines ?? []).map(line => ({entry: point, line}))), [filtered, getGrammarNote]);

  const {clearError} = ai;
  useEffect(() => { clearError(); }, [clearError, entry?.id]);
  useEffect(() => { startPractice(null); }, [request]);

  const copyExamples = (mode: 'replace' | 'append') => {
    const text = entry?.userData?.examples.map(example => example.sentence.trim()).filter(Boolean).join('\n');
    if (text) (mode === 'append' ? onAppendToAnalyzer : onMoveToAnalyzer)(text);
  };

  return (
    <aside aria-label="Japanese grammar" className={`flex h-full flex-col gap-3 overflow-y-auto p-3 ${UI_STUDY_COLUMN_BG}`}>
      {practice ? <GrammarPractice items={practice} onFinish={() => startPractice(null)}
        onStudy={point => { select(point); startPractice(null); }} /> : <>
        <div className="shrink-0">
          <GrammarStudyControls study={study} onClose={onClose}
            onExamples={filtered.some(point => practiceLessons[point.id]) ? () => startPractice(examplePractice(filtered)) : undefined}
            onPractice={items.length ? () => startPractice(items) : undefined} />
        </div>
        {notes.readFailed && <LearnErrorMessage message="Could not read your grammar notes. Reopen Grammar to retry." />}
        {ai.errorMessage && <LearnErrorMessage message={ai.errorMessage} />}
        <div key={entry?.id ?? JSON.stringify([study.level, study.query, study.savedOnly])}
          className="min-h-44 flex-1 overflow-y-auto">
          {entry ? <GrammarStudyDisplay
            entry={entry}
            notes={notes}
            allowAI={!!openRouterApiKey.trim() && !notes.readFailed && !notes.isLoading}
            tokenizeMiteiru={tokenizeMiteiru}
            setMeaning={setMeaning}
            onRelated={study.searchRelated}
            isGenerating={ai.isGenerating}
            isAddingExamples={ai.isAddingExamples}
            canGoPrevious={!!previous}
            canGoNext={!!next}
            onGenerateNotes={() => void ai.generateNotes(entry)}
            onAddMoreExamples={() => void ai.addMoreExamples(entry)}
            onClearNotes={() => void ai.clearNotes(entry.id)}
            onPrevious={() => select(previous)}
            onNext={() => select(next)}
            onMoveToAnalyzer={onMoveToAnalyzer}
            onCopyExamplesToAnalyzer={copyExamples}
            onClose={() => select(null)}
          /> : <GrammarStudyResults study={study} />}
        </div>
      </>}
    </aside>
  );
}
