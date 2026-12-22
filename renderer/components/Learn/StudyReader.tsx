import React, { useState } from 'react';
import { BookOpen, Captions, ChevronDown, History, Layers, Languages, Sparkles } from 'lucide-react';
import type useLiveCaptions from '../../hooks/useLiveCaptions';
import { MiteiruSubtitleSlot, UI_HINT_TEXT, UI_SECTION, UI_SECTION_LABEL, UI_TEXTAREA } from '../UI';
import { Button } from '../Utils/Button';
import { LiveCaptionHistory } from '../Subtitle/LiveCaptionHistory';
import { LearnLiveCaptionControl } from './LearnLiveCaptionControl';

interface StudyReaderProps {
  languageName: string;
  sentenceInput: string;
  directInput: string;
  onInput: (text: string) => void;
  subtitle: React.ReactNode;
  grammar?: React.ReactNode;
  liveCaptions: ReturnType<typeof useLiveCaptions>;
  liveOverlay: React.ReactNode;
  onCopyCaption: (text: string) => void;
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
}

const action = 'py-1.5';

export function StudyReader({
  languageName, sentenceInput, directInput, onInput, subtitle, grammar,
  liveCaptions, liveOverlay, onCopyCaption, translation, onTranslate, autoTranslate, onToggleAutoTranslate,
  hasApiKey, analysis, isAnalyzing, isBuildingAnkiCard, onAnalyze, onBuildAnkiCard, onOpenSettings,
}: StudyReaderProps) {
  const [showControls, setShowControls] = useState<boolean | null>(null);
  const { supported, running, starting, error, caption, history } = liveCaptions;
  const controlsOpen = showControls ?? (running || starting || !!error);
  const hasText = !!directInput.trim();
  const hasCaption = !!caption.trim();

  return (
    <div className="w-full min-w-0 space-y-4 text-blue-950">
      <section className={UI_SECTION}>
        <div className={`${UI_SECTION_LABEL} flex flex-wrap items-center justify-between gap-2`}>
          <label htmlFor="study-reader-input" className="flex items-center gap-2 text-sm font-bold">
            <BookOpen size={17} aria-hidden="true" className="text-blue-700" />
            {languageName ? `${languageName} text` : 'Text to read'}
          </label>
          {supported && (
            <div className="flex flex-wrap items-center gap-2">
              {(history.available || controlsOpen) && (
                <Button type="secondary" size="small" className={action} aria-expanded={history.open}
                  aria-controls="study-caption-history" onPress={() => history.setOpen(!history.open)}>
                  <History size={15} aria-hidden="true" /> History
                </Button>
              )}
              <Button type="secondary" size="small" className={action}
                aria-expanded={controlsOpen} aria-controls="study-caption-controls"
                onPress={() => setShowControls(!controlsOpen)}>
                <Captions size={16} aria-hidden="true" /> Live captions
                {error ? <span className="text-red-700">Error</span> : starting ? 'Starting…' :
                  running && <span className="text-green-700">On</span>}
                <ChevronDown size={14} aria-hidden="true" className={controlsOpen ? 'rotate-180' : ''} />
              </Button>
            </div>
          )}
        </div>
        {supported && (
          <div id="study-caption-controls" className="px-3 pt-3" hidden={!controlsOpen}>
            <LearnLiveCaptionControl
              supported={supported} running={running} starting={starting} state={liveCaptions.state}
              error={error} refreshIntervalMs={liveCaptions.refreshIntervalMs}
              onRefreshIntervalChange={liveCaptions.setRefreshIntervalMs} onToggle={liveCaptions.toggle}
            />
          </div>
        )}
        <div id="study-caption-history" className="px-3 pt-3" hidden={!history.open}>
          {history.open && <>
            {history.error && <p role="alert" className="text-xs text-red-800">{history.error}</p>}
            <LiveCaptionHistory entries={history.entries} onClear={history.clear}
              onClose={() => history.setOpen(false)} onRead={text => {
                onCopyCaption(text);
                history.setOpen(false);
              }} />
          </>}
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

      {running && (
        <section className={`${UI_SECTION} p-4`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-bold">
              <span aria-hidden="true" className="size-2 rounded-full bg-green-600" /> Live captions
            </h3>
            <Button type="secondary" size="small" className={action} disabled={!hasCaption} onPress={() => onCopyCaption(caption)}>
              Read this caption
            </Button>
          </div>
          {hasCaption ? <MiteiruSubtitleSlot className="mt-3 overflow-x-auto">{liveOverlay}</MiteiruSubtitleSlot> :
            <p role="status" className="mt-3 text-sm text-blue-800">Waiting for live captions…</p>}
        </section>
      )}
    </div>
  );
}
