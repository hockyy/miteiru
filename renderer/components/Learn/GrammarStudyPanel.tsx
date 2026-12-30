import React, { useEffect, useMemo, useState } from 'react';
import { useGrammarAiNotes } from '../../hooks/useGrammarAiNotes';
import { useAppControls } from '../../hooks/useAppControls';
import { hasGeneratedGrammarNotes } from '../../hooks/useGrammarNotes';
import { JLPT_LEVELS } from '../../types/jpGrammar';
import { type GrammarRequest, useGrammarStudy } from '../../hooks/useGrammarStudy';
import { examplePractice, practiceLessons } from '../../utils/jpGrammarPractice';
import { GrammarPractice, type GrammarPracticeItem } from './GrammarLines';
import { GrammarStudyControls } from './GrammarStudyControls';
import { GrammarStudyDisplay } from './GrammarStudyDisplay';
import { GrammarStudyResults } from './GrammarStudyResults';
import { LearnErrorMessage } from './LearnErrorMessage';
import { UI_STUDY_COLUMN_BG } from '../UI';

interface Props {
  visible?: boolean;
  request: GrammarRequest;
  openRouterApiKey: string;
  openRouterModel: string;
  onMoveToAnalyzer: (text: string) => void;
  onAppendToAnalyzer: (text: string) => void;
  onStudySheet?: (sentence: string) => void;
  tokenizeMiteiru: (text: string) => Promise<unknown>;
  setMeaning: (term: string) => void;
  onClose: () => void;
}

export function GrammarStudyPanel({
  request, visible = true, openRouterApiKey, openRouterModel, onMoveToAnalyzer, onAppendToAnalyzer, onStudySheet,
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
  const startExamples = filtered.some(point => practiceLessons[point.id]) ? () => startPractice(examplePractice(filtered)) : undefined;
  const startLines = items.length ? () => startPractice(items) : undefined;
  const allowAI = !!openRouterApiKey.trim() && !notes.readFailed && !notes.isLoading;
  const busy = ai.isGenerating || ai.isAddingExamples;
  const hasNotes = hasGeneratedGrammarNotes(entry?.userData);
  // Keep the licensed catalog (including its identifiers) inside the app.
  const browsing = visible && !practice;
  useAppControls(!browsing && !busy ? null : {
    scope: 'grammar',
    dirty: busy ? 'a pending OpenRouter grammar request' : undefined,
    state: !browsing ? {busy, visible: false} : {
      loading: study.catalog.loading, failed: !!study.catalog.error || !!ai.errorMessage || notes.readFailed,
      level: study.level, savedOnly: study.savedOnly, count: filtered.length, busy, hasNotes,
      selectedIndex: entry ? filtered.findIndex(point => entry.id === point.id) : null,
    },
    actions: !browsing ? {} : {
      search: {
        label: 'Search Japanese grammar by form, romaji or English.',
        args: {query: {type: 'string', maxLength: 200}},
        run: ({query}) => study.setQuery(query),
      },
      level: {
        label: 'Filter by JLPT level.', args: {level: {type: 'string', enum: ['all', ...JLPT_LEVELS]}},
        run: ({level}) => study.setLevel(level),
      },
      saved: { label: 'Toggle saved points only.', run: () => study.setSavedOnly(!study.savedOnly) },
      retry: !!study.catalog.error && { label: 'Retry loading grammar.', run: study.catalog.retry },
      select: !entry && filtered.length > 0 && {
        label: 'Open a matching grammar point by zero-based index.',
        args: {index: {type: 'integer', minimum: 0, maximum: filtered.length - 1}},
        run: ({index}) => select(filtered[index]),
      },
      previous: !!previous && { label: 'Previous point.', run: () => select(previous) },
      next: !!next && { label: 'Next point.', run: () => select(next) },
      back: !!entry && { label: 'Back to results.', run: () => select(null) },
      random: filtered.length > 0 && { label: 'Random grammar point.', run: study.pickRandom },
      examples: !!startExamples && { label: 'Practice examples.', run: startExamples },
      lines: !!startLines && { label: 'Practice saved lines.', run: startLines },
      generate: !!entry && allowAI && !busy && {
        label: 'Generate grammar notes with OpenRouter.',
        confirm: 'Request paid grammar notes from OpenRouter and replace any existing generated notes?',
        run: () => { void ai.generateNotes(entry); },
      },
      more: !!entry && allowAI && !busy && hasNotes && {
        label: 'Generate more examples.',
        confirm: 'Send the current examples to OpenRouter to request more paid examples?',
        run: () => { void ai.addMoreExamples(entry); },
      },
      clear: !!entry && hasNotes && !busy && !notes.readFailed && !notes.isLoading && {
        label: 'Clear generated notes.', confirm: 'Remove this grammar point’s generated notes and examples?',
        run: () => ai.clearNotes(entry.id),
      },
      read: !!entry?.userData?.examples.length && {
        label: 'Move examples to Read.', args: {mode: {type: 'string', enum: ['replace', 'append']}},
        confirm: 'Change the text in Read? This can replace unsaved text. Google may translate it if auto-translate is on.',
        run: ({mode}) => copyExamples(mode),
      },
      close: !busy && {label: 'Close grammar.', run: onClose},
    },
  });

  return (
    <aside aria-label="Japanese grammar" className={`flex h-full flex-col gap-3 overflow-y-auto p-3 ${UI_STUDY_COLUMN_BG}`}>
      {practice ? <GrammarPractice visible={visible} items={practice} onFinish={() => startPractice(null)}
        onStudy={point => { select(point); startPractice(null); }} /> : <>
        <div className="shrink-0">
          <GrammarStudyControls study={study} onClose={onClose}
            onExamples={startExamples} onPractice={startLines} />
        </div>
        {notes.readFailed && <LearnErrorMessage message="Could not read your grammar notes. Reopen Grammar to retry." />}
        {ai.errorMessage && <LearnErrorMessage message={ai.errorMessage} />}
        <div key={entry?.id ?? JSON.stringify([study.level, study.query, study.savedOnly])}
          className="min-h-44 flex-1 overflow-y-auto">
          {entry ? <GrammarStudyDisplay
            visible={visible}
            entry={entry}
            notes={notes}
            allowAI={allowAI}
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
            onStudySheet={onStudySheet}
            onCopyExamplesToAnalyzer={copyExamples}
            onClose={() => select(null)}
          /> : <GrammarStudyResults study={study} />}
        </div>
      </>}
    </aside>
  );
}
