/** AI translation column. Grammar study is available independently, even without a key. */
import React, { useCallback, useMemo, useState } from 'react';
import { Button } from '../Utils/Button';
import { useAiTranslation } from '../../hooks/useAiTranslation';
import { useStoreData } from '../../hooks/useStoreData';
import { openRouterMessages } from '../../utils/openRouterClient';
import {
  defaultTranslationDetailOptions,
  getPronunciationLabel,
  getTranslationLoadingSubMessage,
  getTranslationTargetLang,
  getUnsupportedLangMessage,
  normalizeTranslationDetailOptions,
  TranslationDetailOptions,
} from '../../utils/aiTranslationPrompts';
import { splitIntoLines } from '../../utils/textUtils';
import {
  MiteiruActionBar,
  MiteiruPanel,
  UI_ACTION_BTN,
  UI_ACTION_BTN_PRIMARY,
  UI_HINT_TEXT,
  UI_STUDY_COLUMN_BG,
  UI_TEXTAREA,
} from '../UI';
import { AITranslationResults } from './AITranslationResults';

const TRANSLATION_REGISTER_TOGGLES: { key: keyof TranslationDetailOptions; label: string }[] = [
  { key: 'formal', label: 'Formal' },
  { key: 'neutral', label: 'Neutral' },
  { key: 'casual', label: 'Casual' },
];

const TRANSLATION_NOTE_TOGGLES: { key: keyof TranslationDetailOptions; label: string }[] = [
  { key: 'grammar', label: 'Grammar notes' },
  { key: 'glossary', label: 'Glossary' },
  { key: 'wordingNotes', label: 'Wording notes' },
];

interface LearnStudyPanelProps {
  lang: string;
  /** Whether the page has read which language is loaded (`lang` is '' until then). */
  languageLoaded: boolean;
  openRouterApiKey: string;
  openRouterModel: string;
  onMoveToAnalyzer: (text: string) => void;
}

export const LearnStudyPanel: React.FC<LearnStudyPanelProps> = ({
  lang,
  languageLoaded,
  openRouterApiKey,
  openRouterModel,
  onMoveToAnalyzer,
}) => {
  const [sourceInput, setSourceInput] = useState('');
  const [storedDetailOptions, setStoredDetailOptions, detailOptionsLoaded] = useStoreData(
    'learn.translation.details',
    defaultTranslationDetailOptions,
  );
  const detailOptions = useMemo(() => normalizeTranslationDetailOptions(storedDetailOptions), [storedDetailOptions]);

  const {
    result: translationResult,
    resultDetails: translationResultDetails,
    errorMessage: translationErrorMessage,
    isTranslating,
    hasResults,
    translate,
    clearResults,
  } = useAiTranslation({ lang, openRouterApiKey, openRouterModel });

  const sourceSentences = useMemo(() => splitIntoLines(sourceInput), [sourceInput]);
  const targetLang = getTranslationTargetLang(lang);
  const missingApiKey = !openRouterApiKey.trim();
  const missingModel = !openRouterModel.trim();
  const missingSentences = sourceSentences.length === 0;
  // No language chosen yet counts too: the panel says where to choose one before anyone presses Translate.
  // Only once the page knows which language is loaded; before that every visit would flash the message.
  const unsupportedLang = languageLoaded && !targetLang;
  const pronunciationLabel = targetLang ? getPronunciationLabel(targetLang) : 'Reading';

  const translateWithAI = useCallback(() => {
    translate(sourceSentences, detailOptions);
  }, [detailOptions, sourceSentences, translate]);

  const enabledRegisterCount = Number(detailOptions.formal)
    + Number(detailOptions.neutral)
    + Number(detailOptions.casual);

  const toggleDetailOption = useCallback((key: keyof TranslationDetailOptions) => {
    const isRegister = key === 'formal' || key === 'neutral' || key === 'casual';
    if (isRegister && detailOptions[key] && enabledRegisterCount <= 1) {
      return;
    }

    void setStoredDetailOptions({
      ...detailOptions,
      [key]: !detailOptions[key],
    });
  }, [detailOptions, enabledRegisterCount, setStoredDetailOptions]);

  const showResultsSection = hasResults || isTranslating || Boolean(translationErrorMessage);

  return (
    <div className={`flex h-full flex-col overflow-hidden ${UI_STUDY_COLUMN_BG}`}>
      <div
        className={`space-y-3 p-3 ${showResultsSection ? 'shrink-0' : 'min-h-0 flex-1 overflow-y-auto'}`}
      >
        {!missingApiKey && (<>
        <MiteiruPanel label="Translate with AI">
          <textarea
            className={`${UI_TEXTAREA} min-h-[160px]`}
            value={sourceInput}
            onChange={(e) => setSourceInput(e.target.value)}
            placeholder="Type or paste text. Each line is translated separately."
          />
        </MiteiruPanel>

        <MiteiruActionBar
          top={
            <div className="space-y-1.5">
              <p className={UI_HINT_TEXT}>Include with translation. Leave these off for a faster result.</p>
              {[TRANSLATION_REGISTER_TOGGLES, TRANSLATION_NOTE_TOGGLES].map((row, rowIndex) => (
                <div key={rowIndex} className="flex flex-wrap gap-1.5">
                  {row.map((option) => {
                    const enabled = Boolean(detailOptions[option.key]);
                    const isRegister = rowIndex === 0;
                    // A translation needs at least one register.
                    const locked = isRegister && enabled && enabledRegisterCount <= 1;
                    return (
                      <button
                        key={option.key}
                        type="button"
                        aria-pressed={enabled}
                        disabled={!detailOptionsLoaded || isTranslating || locked}
                        title={locked ? 'Keep at least one style' : undefined}
                        onClick={() => toggleDetailOption(option.key)}
                        className={enabled ? UI_ACTION_BTN_PRIMARY : UI_ACTION_BTN}
                      >
                        {enabled ? '✓ ' : ''}{option.label}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          }
        >
          <Button type="primary" size="small" onPress={translateWithAI} disabled={isTranslating}>
            {isTranslating ? 'Translating…' : 'Translate with AI'}
          </Button>
        </MiteiruActionBar>
        </>)}

        {!missingApiKey && <div className={`${UI_HINT_TEXT} space-y-1`}>
          {sourceSentences.length > 0 && (
            <p>{sourceSentences.length} line{sourceSentences.length !== 1 ? 's' : ''} to translate</p>
          )}
          {missingSentences && (
            <p className="text-amber-800">Enter text above (one sentence per line).</p>
          )}
          {missingModel && (
            <p className="text-amber-800">{openRouterMessages.missingModel}</p>
          )}
          {unsupportedLang && (
            <p className="text-amber-800">{getUnsupportedLangMessage(lang)}</p>
          )}
        </div>}
      </div>

      {showResultsSection && (
        <div className="flex min-h-0 flex-1 flex-col p-3 pt-0">
          <MiteiruPanel
            fill
            variant="purple"
            label="Translation"
            className="h-full"
            headerAction={
              hasResults ? (
                <button type="button" onClick={clearResults} className={UI_ACTION_BTN} title="Clear">
                  ✕
                </button>
              ) : undefined
            }
          >
            <AITranslationResults
                result={translationResult}
                isLoading={isTranslating}
                errorMessage={translationErrorMessage ?? undefined}
                pronunciationLabel={pronunciationLabel}
                detailOptions={translationResultDetails}
                loadingSubMessage={getTranslationLoadingSubMessage(translationResultDetails)}
                onMoveToAnalyzer={onMoveToAnalyzer}
            />
          </MiteiruPanel>
        </div>
      )}
    </div>
  );
};
