/** Translation and practice stay available while AI tools are folded away. */
import React, { useCallback, useMemo, useState } from 'react';
import { Download, Inbox, PanelLeftClose, PencilLine } from 'lucide-react';
import { Button } from '../Utils/Button';
import { CopyButton } from '../Utils/CopyButton';
import { useAiTranslation } from '../../hooks/useAiTranslation';
import { useOfflineTranslation } from '../../hooks/useOfflineTranslation';
import { useLanguagePacks } from '../../hooks/useLanguagePacks';
import { packSize, TRANSLATION_PACK_ID } from '../../utils/languagePacks';
import { useStoreData } from '../../hooks/useStoreData';
import { languageCodes } from '../../languages/manifest';
import { MITEIRU_REPO_URL } from '../../utils/constants';
import { openRouterMessages } from '../../utils/openRouterClient';
import { formatKeys, hasCtrlModifier } from '../../utils/platform';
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
import { EnglishDictionary } from './EnglishDictionary';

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
  onLookup: (word: string) => void;
  onPractice: () => void;
  onInbox: () => void;
  inboxCount: number;
  onOpenSettings: () => void;
  onHide: () => void;
}

export const LearnStudyPanel: React.FC<LearnStudyPanelProps> = ({
  lang,
  languageLoaded,
  openRouterApiKey,
  openRouterModel,
  onMoveToAnalyzer,
  onPractice, onInbox, inboxCount, onOpenSettings, onHide, onLookup,
}) => {
  const [sourceInput, setSourceInput] = useState('');
  const japanese = languageLoaded && lang === languageCodes.japanese;
  const packs = useLanguagePacks(japanese);
  const pack = packs.status?.packs.find(item => item.id === TRANSLATION_PACK_ID);
  const download = packs.active?.packId === TRANSLATION_PACK_ID ? packs.active : null;
  const offline = useOfflineTranslation(japanese, sourceInput, pack && pack.state === 'installed');
  const local = offline.result;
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
        className={`space-y-3 overflow-y-auto p-3 ${showResultsSection ? 'max-h-[65%] shrink-0' : 'min-h-0 flex-1'}`}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <Button type="primary" size="small" onPress={onPractice} disabled={!languageLoaded}>
            <PencilLine size={14} aria-hidden="true" /> Translation practice
          </Button>
          <Button type="secondary" size="small" onPress={onInbox} disabled={!languageLoaded}>
            <Inbox size={14} aria-hidden="true" /> Inbox{inboxCount > 0 ? ` (${inboxCount})` : ''}
          </Button>
          <Button size="small" type="secondary" aria-label="Hide translation panel" title="Hide translation panel"
            className="ml-auto" onPress={onHide}><PanelLeftClose size={14} aria-hidden="true" /></Button>
        </div>
        {(!missingApiKey || japanese) && (
          <MiteiruPanel label={japanese ? 'Translate into Japanese' : 'Translate with AI'} bodyClassName="space-y-2">
            <textarea
              className={japanese ? UI_TEXTAREA : `${UI_TEXTAREA} min-h-[160px]`}
              aria-label="Text to translate"
              onFocus={offline.warm}
              value={sourceInput}
              onChange={(e) => setSourceInput(e.target.value)}
              placeholder={offline.ready ? 'Type an English sentence for casual Japanese.' : missingApiKey ? 'Type English to look up Japanese words.' : 'Type or paste text. Each line is translated separately.'}
              onKeyDown={e => {
                if (offline.ready && e.key === 'Enter' && hasCtrlModifier(e) && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) {
                  e.preventDefault();
                  if (!e.repeat) void offline.translate();
                }
              }}
            />
            {offline.ready && <>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="primary" size="small" disabled={!offline.canTranslate} onPress={offline.translate}>
                  {offline.busy ? 'Translating offline…' : 'Translate offline'}
                </Button>
                <span className={UI_HINT_TEXT}>Casual · {formatKeys(['Ctrl', 'Enter'])}</span>
              </div>
              {offline.tooLong && <p className="text-xs text-amber-800">Offline translation supports up to 500 characters.</p>}
              {local?.status === 'error' && <p role="alert" className="text-sm text-red-800 [overflow-wrap:anywhere]">{local.message}</p>}
              {local?.status === 'done' && (
                <div className="space-y-2 rounded-lg bg-blue-50 p-3">
                  <p role="status" lang="ja" className="select-text whitespace-pre-wrap text-lg leading-relaxed text-blue-950 [overflow-wrap:anywhere]">{local.text}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <CopyButton text={local.text} />
                    <button type="button" className={UI_ACTION_BTN} onClick={() => onMoveToAnalyzer(local.text)}>→ Analyzer</button>
                    {local.elapsed !== undefined && <span className={`ml-auto tabular-nums ${UI_HINT_TEXT}`}
                      title="Time from submission to the next frame after rendering">{local.elapsed} ms</span>}
                  </div>
                </div>
              )}
            </>}
            {japanese && offline.ready === false && (pack ? (
              <div className="space-y-2 rounded-lg border border-blue-100 bg-blue-50 p-2.5">
                <p className="text-sm font-semibold text-blue-950">Casual Japanese · Offline</p>
                {download ? <div className="flex items-center gap-2">
                  <progress className="h-2 min-w-0 flex-1 accent-blue-700" aria-label="Offline translator" max={1} value={download.fraction} />
                  <span role="status" className="text-xs tabular-nums">{download.installing ? 'Installing…' : `${Math.round(100 * download.fraction)}%`}</span>
                  {download.cancelable && <Button size="small" type="link" onPress={packs.cancel}>Cancel</Button>}
                </div> : <>
                  <p className={UI_HINT_TEXT}>Translate on this computer without an API key.</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="primary" size="small" disabled={packs.busy} aria-label="Download offline translator"
                      onPress={() => packs.installPack(pack.id)}>
                      <Download size={14} aria-hidden="true" />
                      {pack.state === 'outdated' ? 'Update' : 'Download'} · {packSize(pack.bytes)}
                    </Button>
                    <Button size="small" type="link" disabled={packs.busy} onPress={packs.installFromFile}>Install from file</Button>
                  </div>
                </>}
                {packs.error && <p role="alert" className="text-xs text-red-800">{packs.error.message}</p>}
              </div>
            ) : <p className={UI_HINT_TEXT}>
              <a className="underline underline-offset-2" href={`${MITEIRU_REPO_URL}/blob/main/docs/OFFLINE_TRANSLATION.md`}
                target="_blank" rel="noreferrer">Set up offline English → Japanese translation</a>
            </p>)}
            {japanese && <EnglishDictionary text={sourceInput} onLookup={onLookup} />}
          </MiteiruPanel>
        )}
        {missingApiKey && <MiteiruPanel label="Practice with an assistant" bodyClassName="space-y-2">
          <p className="text-sm text-blue-950">
            Get a sentence or write your own. Try translating it, even if you need to mix languages.
            Send your draft to the inbox for a connected assistant to check.
          </p>
          <p className={UI_HINT_TEXT}>For a word map in context, enter a sentence in Translation practice and choose Request word map.</p>
        </MiteiruPanel>}
        {missingApiKey ? <MiteiruPanel label="Translate with AI" bodyClassName="space-y-2">
          <p className={UI_HINT_TEXT}>Add an OpenRouter key for instant translations and feedback.</p>
          <Button type="secondary" size="small" onPress={onOpenSettings}>Open settings</Button>
        </MiteiruPanel> : <>
        <MiteiruActionBar
          top={
            <div className="space-y-1.5">
              <p className={UI_HINT_TEXT}>{offline.ready ? 'OpenRouter translates each line separately. Include these details with AI translations.' : 'Include with translation. Leave these off for a faster result.'}</p>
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

        <div className={`${UI_HINT_TEXT} space-y-1`}>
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
        </div></>}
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
