import React from 'react';
import { BookOpen, Captions, ImagePlus, Layers, Languages, Sparkles } from 'lucide-react';
import { useAppControls } from '../../hooks/useAppControls';
import { useCaptioning } from '../../hooks/useCaptioning';
import { useSpokenText } from '../../hooks/useSpokenText';
import { MiteiruSubtitleSlot, UI_HINT_TEXT, UI_SECTION, UI_SECTION_LABEL, UI_TEXTAREA } from '../UI';
import { Button } from '../Utils/Button';
import { fitsSheet, MAX_SHEET_SOURCE } from './InfographicSheets';
import { ReadAloud } from './ReadAloud';

interface StudyReaderProps {
  lang: string;
  /** On screen, with no word popup or study sheet over it. */
  visible: boolean;
  languageName: string;
  sentenceInput: string;
  directInput: string;
  onInput: (text: string) => void;
  subtitle: React.ReactNode;
  grammar?: React.ReactNode;
  onLiveCaptions?: () => void;
  translation?: string;
  analysis?: React.ReactNode;
  onTranslate: () => void;
  autoTranslate: boolean;
  onToggleAutoTranslate: () => void;
  hasApiKey: boolean;
  isAnalyzing: boolean;
  isBuildingAnkiCard: boolean;
  onAnalyze: () => void;
  onBuildAnkiCard: () => void;
  onOpenSettings: () => void;
  /** Make or reopen a study sheet for the selected line. Absent where sheets aren't available. */
  onStudySheet?: () => void;
  hasStudySheet?: boolean;
  studySheets?: React.ReactNode;
}

const action = 'py-1.5';

export function StudyReader({
  lang, visible, languageName, sentenceInput, directInput, onInput, subtitle, grammar,
  onLiveCaptions, translation, onTranslate, autoTranslate, onToggleAutoTranslate,
  hasApiKey, analysis, isAnalyzing, isBuildingAnkiCard, onAnalyze, onBuildAnkiCard, onOpenSettings,
  onStudySheet, hasStudySheet, studySheets,
}: StudyReaderProps) {
  const line = directInput.trim();
  const hasText = !!line;
  const captioning = useCaptioning(visible && hasText);
  const spoken = useSpokenText({ lang, text: line, active: visible && hasText, captioning, what: 'sentence' });
  const canListen = hasText && spoken.speech.supported;
  // Its own scope, so the line itself never comes near a snapshot.
  useAppControls(visible && canListen ? { scope: 'read', state: spoken.state, actions: spoken.actions } : null);

  return (
    <div className="w-full min-w-0 space-y-4 text-blue-950">
      <section className={UI_SECTION}>
        <div className={`${UI_SECTION_LABEL} flex flex-wrap items-center justify-between gap-2`}>
          <label htmlFor="study-reader-input" className="flex items-center gap-2 text-sm font-bold">
            <BookOpen size={17} aria-hidden="true" className="text-blue-700" />
            {languageName ? `${languageName} text` : 'Text to read'}
          </label>
          {onLiveCaptions && (
            <Button type="secondary" size="small" className={action} onPress={onLiveCaptions}>
              <Captions size={16} aria-hidden="true" /> Live captions
            </Button>
          )}
        </div>
        <div className="space-y-3 p-3">
          <textarea id="study-reader-input" rows={4} aria-describedby="study-reader-hint"
            className={`${UI_TEXTAREA} block text-lg leading-relaxed placeholder:text-base`}
            value={sentenceInput} onChange={event => onInput(event.currentTarget.value)}
            placeholder="Paste or type a passage, one sentence per line."
          />
          <p id="study-reader-hint" className={`${UI_HINT_TEXT} leading-relaxed`}>
            {hasText ? 'Select a word below to look it up.' : 'Select a word in the preview to see its dictionary entry.'}
            {autoTranslate && !hasText && ' Google auto-translate is on.'}
          </p>
        </div>
      </section>

      {/* PrimarySubtitle also clears the copy shortcut when the last line is erased. */}
      <section hidden={!hasText} aria-label="Selected sentence" className={UI_SECTION}>
        <MiteiruSubtitleSlot className="overflow-x-auto px-2 py-4">{subtitle}</MiteiruSubtitleSlot>
        {canListen && <div className="px-3 pb-3">
          <ReadAloud speech={spoken.speech} labels={spoken.labels} text={line} lang={lang} check={spoken.check}
            available={spoken.state.speech.available} onListen={spoken.listen} onCheck={() => void spoken.checkVoices()} />
        </div>}
        {hasText && (
          <>
            <div className="flex flex-wrap items-center gap-2 border-t border-blue-100 bg-blue-50/50 p-3">
              <Button type="secondary" size="small" className={action} onPress={onTranslate}>
                <Languages size={15} aria-hidden="true" /> Google Translate
              </Button>
              <Button type="secondary" size="small" aria-pressed={autoTranslate} onPress={onToggleAutoTranslate}
                className={autoTranslate ? 'border-blue-300 bg-blue-100 py-1.5 text-blue-900' : action}>
                {autoTranslate ? 'Stop auto-translate' : 'Auto-translate'}
              </Button>
              {onStudySheet && fitsSheet(directInput) && (
                <Button type="primary" size="small" className={action} onPress={onStudySheet}>
                  <ImagePlus size={15} aria-hidden="true" /> {hasStudySheet ? 'Open study sheet' : 'Make a study sheet'}
                </Button>
              )}
              {hasApiKey ? (
                <>
                  <Button type="secondary" size="small" className={analysis ? 'border-blue-300 bg-blue-100 py-1.5 text-blue-900' : action}
                    aria-expanded={!!analysis} aria-controls={analysis ? 'sentence-analysis' : undefined} onPress={onAnalyze}>
                    <Sparkles size={15} aria-hidden="true" />
                    {isAnalyzing ? 'Cancel analysis' : analysis ? 'Close analysis' : 'Analyze sentence'}
                  </Button>
                  <Button type="secondary" size="small" className={action} disabled={isBuildingAnkiCard} onPress={onBuildAnkiCard}>
                    <Layers size={15} aria-hidden="true" /> {isBuildingAnkiCard ? 'Building…' : 'Build an Anki card'}
                  </Button>
                </>
              ) : (
                <Button type="link" size="small" className="text-blue-700" onPress={onOpenSettings}
                  title="Add an OpenRouter key for sentence analysis and Anki cards">
                  Set up AI tools
                </Button>
              )}
              {onStudySheet && !fitsSheet(directInput) && (
                <span className={UI_HINT_TEXT}>Study sheets fit up to {MAX_SHEET_SOURCE} characters.</span>
              )}
            </div>
            {analysis}
            {translation && (
              <div className="m-3 mt-0 rounded-xl bg-blue-50 px-4 py-3">
                <h3 className="mb-1 text-xs font-bold text-blue-800">Google Translate</h3>
                <p role="status" className="select-text whitespace-pre-wrap leading-relaxed [overflow-wrap:anywhere]">{translation}</p>
              </div>
            )}
          </>
        )}
      </section>
      {hasText && grammar}
      {studySheets}
    </div>
  );
}
