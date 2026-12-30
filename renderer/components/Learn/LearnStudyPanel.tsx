/** The Translate tab shares one draft between the local translator, dictionary and OpenRouter. */
import React, { useCallback, useMemo, useState } from 'react';
import { ChevronDown, Download, LoaderCircle, SlidersHorizontal } from 'lucide-react';
import { MEANING_KBD, UI_ACTION_BTN, UI_FIELD_INPUT, UI_HINT_TEXT } from '../UI';
import { Button } from '../Utils/Button';
import { CopyButton } from '../Utils/CopyButton';
import { useAiTranslation } from '../../hooks/useAiTranslation';
import { useAppControls } from '../../hooks/useAppControls';
import { useOfflineTranslation } from '../../hooks/useOfflineTranslation';
import { useLanguagePacks } from '../../hooks/useLanguagePacks';
import { packActionLabel, packSize, translationPackId } from '../../utils/languagePacks';
import { useStoreData } from '../../hooks/useStoreData';
import { getLanguageDisplayName, languageCodes } from '../../languages/manifest';
import { defaultPrimarySubtitleStyling } from '../../utils/CJKStyling';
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
import { AITranslationResults } from './AITranslationResults';
import { EnglishDictionary } from './EnglishDictionary';

const hint = `${UI_HINT_TEXT} leading-relaxed`;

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
  visible?: boolean;
  /** Whether the page has read which language is loaded (`lang` is '' until then). */
  languageLoaded: boolean;
  openRouterApiKey: string;
  openRouterModel: string;
  onMoveToAnalyzer: (text: string) => void;
  onLookup: (word: string) => void;
  onOpenSettings: () => void;
}

export const LearnStudyPanel: React.FC<LearnStudyPanelProps> = ({
  lang,
  visible = true,
  languageLoaded,
  openRouterApiKey,
  openRouterModel,
  onMoveToAnalyzer,
  onOpenSettings,
  onLookup,
}) => {
  const [sourceInput, setSourceInput] = useState('');
  const [live, setLive, liveLoaded] = useStoreData('learn.translation.live', true);
  const [composing, setComposing] = useState(false);
  const japanese = languageLoaded && lang === languageCodes.japanese;
  const cantonese = languageLoaded && lang === languageCodes.cantonese;
  const mandarin = languageLoaded && lang === languageCodes.mandarin;
  // Start from the subtitle preference. Switching a translation never changes video settings.
  const [subtitleStyle, , styleLoaded] = useStoreData('user.styling.primary', defaultPrimarySubtitleStyling);
  const [script, setScript] = useState<'zh-CN' | 'zh-TW' | null>(null);
  const mandarinScript = script ?? (subtitleStyle?.forceSimplified === false ? 'zh-TW' : 'zh-CN');
  const offlineLang = japanese ? 'ja' : cantonese ? 'yue' : mandarin ? mandarinScript : null;
  const packs = useLanguagePacks(!!offlineLang);
  const packId = offlineLang && translationPackId(offlineLang);
  const pack = packs.status?.packs.find(item => item.id === packId);
  const packAction = pack && packActionLabel(pack);
  const download = packs.active?.packId === packId ? packs.active : null;
  const offline = useOfflineTranslation(offlineLang, sourceInput,
    pack && pack.state === 'installed', liveLoaded && live && !composing && (!mandarin || styleLoaded));
  const englishInput = japanese || !!pack || offline.ready === true;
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

  const offlineName = mandarin ? 'Mandarin' : getLanguageDisplayName(lang);
  const heading = englishInput ? `English → ${offlineName}`
    : targetLang ? `Translate into ${getLanguageDisplayName(lang)}` : 'Translation';
  const keyStatus = missingApiKey ? 'No API key' : missingModel ? 'Select model' : 'Key added';

  useAppControls(!visible && !sourceInput && !hasResults ? null : {
    scope: 'translate',
    dirty: isTranslating ? 'a pending OpenRouter translation' : sourceInput || hasResults ? 'unsaved translation work' : undefined,
    state: visible ? {
      visible, lines: sourceSentences.length, offlineLang, offlineReady: offline.ready, live,
      offlineResult: local?.status ?? null, tooLong: offline.tooLong,
      aiResult: isTranslating ? 'pending' : translationErrorMessage ? 'error' : translationResult ? 'done' : null,
      details: detailOptions,
    } : {visible},
    actions: !visible ? {} : {
      input: (!missingApiKey || englishInput) && !composing && {
        label: 'Enter text in the Translate tool.',
        args: {text: {type: 'string', maxLength: 5000}},
        confirm: sourceInput ? 'Replace the unsaved text in Translate?' : undefined,
        run: ({text}) => setSourceInput(text),
      },
      offline: offline.canTranslate && { label: 'Translate locally.', run: offline.translate },
      live: !!offline.ready && liveLoaded && {
        label: 'Toggle offline translation while typing.', run: () => setLive(!live),
      },
      script: !!offline.ready && mandarin && {
        label: 'Select the offline Mandarin script.',
        args: {script: {type: 'string', enum: ['zh-CN', 'zh-TW']}}, run: args => setScript(args.script),
      },
      read: local?.status === 'done' && {
        label: 'Open the offline translation in Read.',
        confirm: 'Replace Read with this translation? Google may translate it if auto-translate is on.',
        run: () => onMoveToAnalyzer(local.text),
      },
      ai: !missingApiKey && !missingModel && !!targetLang && !missingSentences && !isTranslating && {
        label: 'Translate with OpenRouter.', confirm: 'Send these lines to OpenRouter for paid translation and replace any previous result?',
        run: translateWithAI,
      },
      clear: hasResults && {
        label: 'Cancel or clear the OpenRouter translation.', run: clearResults,
        confirm: 'Cancel and clear the current OpenRouter translation?',
      },
      toggle: !missingApiKey && detailOptionsLoaded && !isTranslating && {
        label: 'Toggle a translation style or extra.',
        args: {option: {type: 'string', enum: [
          ...TRANSLATION_REGISTER_TOGGLES.filter(({key}) => !detailOptions[key] || enabledRegisterCount > 1),
          ...TRANSLATION_NOTE_TOGGLES,
        ].map(({key}) => key)}},
        run: ({option}) => toggleDetailOption(option),
      },
    },
  });

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col bg-white text-blue-950 [overflow-wrap:anywhere]">
      <div className={`min-w-0 space-y-3 overflow-y-auto overscroll-contain p-3 ${hasResults ? 'max-h-[55%] shrink-0' : 'min-h-0 flex-1'}`}>
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <h2 className="text-sm font-bold">{heading}</h2>
            {offline.ready && <span className="text-xs font-semibold text-blue-700">{japanese ? 'Casual · Offline' : 'Offline · Preview'}</span>}
          </div>
          {unsupportedLang && <p className={hint}>{getUnsupportedLangMessage(lang)}</p>}
          {(!missingApiKey || englishInput) && (
            <textarea
              className={`${UI_FIELD_INPUT} block min-h-24 resize-y leading-relaxed`}
              rows={4}
              aria-label="Text to translate"
              onFocus={offline.warm}
              onCompositionStart={() => setComposing(true)}
              onCompositionEnd={() => setComposing(false)}
              value={sourceInput}
              onChange={e => setSourceInput(e.target.value)}
              placeholder={englishInput ? 'Type or paste an English sentence…' : 'Enter one sentence per line…'}
              onKeyDown={e => {
                if (offline.ready && e.key === 'Enter' && hasCtrlModifier(e) && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) {
                  e.preventDefault();
                  if (!e.repeat) void offline.translate();
                }
              }}
            />
          )}
          {offline.ready && <>
            {mandarin && (
              <div role="group" aria-label="Offline Mandarin script" className="flex flex-wrap gap-1.5">
                {(['zh-CN', 'zh-TW'] as const).map(code => (
                  <button key={code} type="button" aria-pressed={mandarinScript === code}
                    onClick={() => setScript(code)}
                    className="flex-1 whitespace-nowrap rounded-lg border border-blue-200 bg-white px-2 py-1 text-xs font-semibold text-blue-800 hover:border-blue-300 aria-pressed:border-yellow-300 aria-pressed:bg-yellow-100">
                    {code === 'zh-CN' ? 'Simplified' : 'Traditional'} <span lang={code}>{code === 'zh-CN' ? '简体' : '繁體'}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-1">
              <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-blue-900">
                <input type="checkbox" checked={live} disabled={!liveLoaded} className="size-4 accent-blue-700"
                  onChange={e => void setLive(e.currentTarget.checked)} />
                Translate as I type
              </label>
              {offline.info && <span className="select-text text-xs tabular-nums text-blue-700"
                title={`Weights SHA-256 · ${offline.info.modelSha256}`}>Model {offline.info.version}</span>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button className="flex-1" disabled={!offline.canTranslate} onPress={offline.translate}>
                {offline.busy ? 'Translating offline…' : 'Translate offline'}
              </Button>
              <kbd className={`${MEANING_KBD} font-sans`}>
                {formatKeys(['Ctrl', 'Enter'])}
              </kbd>
            </div>
            {offline.tooLong && <p className="text-xs text-red-700">Offline translation supports up to 500 characters.</p>}
            {local?.status === 'error' && <p role="alert" className="text-sm text-red-800">{local.message}</p>}
            {local?.status === 'done' && (
              <div className="space-y-3 rounded-xl border border-blue-200 bg-blue-50 p-3">
                <p role="status" lang={offlineLang} className="select-text whitespace-pre-wrap text-lg leading-relaxed text-blue-950">{local.text}</p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <CopyButton text={local.text} className="border-blue-200 bg-white text-blue-800 hover:bg-blue-50"/>
                  <button type="button" className={UI_ACTION_BTN}
                    onClick={() => onMoveToAnalyzer(local.text)}>Open in Read</button>
                  {local.cached ? <span className="ml-auto text-xs text-blue-800">Cached</span>
                    : local.elapsed !== undefined && <span className="ml-auto text-xs tabular-nums text-blue-800"
                    title="Time from submission to the next frame after rendering">{local.elapsed} ms</span>}
                </div>
              </div>
            )}
          </>}
          {offline.ready === false && pack && (
            <div className="space-y-2 rounded-xl border border-blue-200 bg-blue-50 p-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-1">
                <h3 className="text-sm font-bold">Offline translator</h3>
                {pack.weightVersion && <span className="text-xs tabular-nums text-blue-700">Model {pack.weightVersion}</span>}
              </div>
              {download ? <div className="flex items-center gap-2">
                <progress className="h-2 min-w-0 flex-1 accent-blue-700" aria-label="Offline translator" max={1} value={download.fraction}/>
                <span role="status" className="text-xs tabular-nums">{download.installing ? 'Installing…' : `${Math.round(100 * download.fraction)}%`}</span>
                {download.cancelable && <Button size="small" type="link" onPress={packs.cancel}>Cancel</Button>}
              </div> : <>
                <p className={hint}>Translate into {japanese ? 'casual Japanese' : offlineName} on this computer without an API key.</p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="small" disabled={packs.busy} aria-label={`${packAction} offline translator`}
                    onPress={() => packs.installPack(pack.id)}>
                    <Download size={14} aria-hidden="true"/>
                    {packAction} · {packSize(pack.bytes)}
                  </Button>
                  {!pack.local && <Button size="small" type="link" className="text-blue-700" disabled={packs.busy} onPress={packs.installFromFile}>Install from file</Button>}
                </div>
              </>}
              {packs.error && <p role="alert" className="text-xs text-red-800">{packs.error.message}</p>}
            </div>
          )}
          {!japanese && englishInput && <p className={hint}>These preview translations can get names and quantities wrong.</p>}
          {japanese && offline.ready === false && !pack && (
            <a className="block text-xs font-semibold text-blue-700 underline underline-offset-2"
              href={`${MITEIRU_REPO_URL}/blob/main/docs/OFFLINE_TRANSLATION.md`} target="_blank" rel="noreferrer">
              Set up offline English → Japanese translation
            </a>
          )}
        </div>

        {japanese && <EnglishDictionary text={sourceInput} onLookup={onLookup}/>}

        <div className="space-y-2 border-t border-blue-200 pt-3">
          {!missingApiKey && <>
            <Button type={offline.ready ? 'secondary' : 'primary'} className="w-full"
              onPress={translateWithAI} disabled={isTranslating || !targetLang || missingSentences || missingModel}>
              {isTranslating ? 'Translating…' : 'Translate with AI'}
            </Button>
            {missingModel ? <p className={hint}>{openRouterMessages.missingModel}</p>
              : sourceSentences.length > 1 && <p className={hint}>{sourceSentences.length} lines · Translated separately</p>}
          </>}
          <details className="group" open={(!englishInput && missingApiKey) || (!missingApiKey && missingModel)}>
            <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-1.5 gap-y-1 rounded-md py-1 text-xs font-bold text-blue-900 hover:text-blue-700 [&::-webkit-details-marker]:hidden">
              <SlidersHorizontal size={14} aria-hidden="true"/>
              OpenRouter
              <span className="ml-auto font-medium text-blue-800">{keyStatus}</span>
              <ChevronDown size={14} className="transition-transform group-open:rotate-180" aria-hidden="true"/>
            </summary>
            <div className="space-y-3 pb-1 pt-2">
              <p className={hint}>{missingApiKey
                ? 'Add an OpenRouter key to get AI translations, grammar notes and a glossary.'
                : 'OpenRouter translates each line separately. Select the styles and notes to include.'}</p>
              {!missingApiKey && [TRANSLATION_REGISTER_TOGGLES, TRANSLATION_NOTE_TOGGLES].map((row, rowIndex) => (
                <fieldset key={rowIndex} className="min-w-0">
                  <legend className="mb-1.5 text-xs font-bold text-blue-900">{rowIndex === 0 ? 'Style' : 'Extras'}</legend>
                  <div className="flex flex-wrap gap-1.5">
                    {row.map(({key, label}) => {
                      const enabled = detailOptions[key];
                      const locked = rowIndex === 0 && enabled && enabledRegisterCount <= 1;
                      return (
                        <button key={key} type="button" aria-pressed={enabled}
                          disabled={!detailOptionsLoaded || isTranslating || locked}
                          title={locked ? 'Keep at least one style' : undefined}
                          onClick={() => toggleDetailOption(key)}
                          className="rounded-lg border border-blue-200 bg-white px-2 py-1 text-xs font-semibold text-blue-800 hover:border-blue-300 aria-pressed:border-yellow-300 aria-pressed:bg-yellow-100 aria-pressed:text-blue-800 disabled:cursor-not-allowed disabled:opacity-70">
                          {enabled ? '✓ ' : ''}{label}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              ))}
              <Button type="secondary" size="small" onPress={onOpenSettings}>Open settings</Button>
            </div>
          </details>
        </div>
      </div>
      {hasResults && (
        <section className="min-h-0 min-w-0 flex-1 space-y-2 overflow-y-auto overscroll-contain border-t border-blue-200 p-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold">AI translation</h3>
            <Button type="link" size="small" className="text-blue-700" onPress={clearResults}>{isTranslating ? 'Cancel' : 'Clear'}</Button>
          </div>
          {isTranslating && !translationResult ? (
            <p role="status" className={`flex items-start gap-2 ${hint}`}>
              <LoaderCircle size={16} className="mt-0.5 shrink-0 animate-spin text-blue-700" aria-hidden="true"/>
              {getTranslationLoadingSubMessage(translationResultDetails)}
            </p>
          ) : (
            <AITranslationResults result={translationResult} errorMessage={translationErrorMessage ?? undefined}
              pronunciationLabel={pronunciationLabel} detailOptions={translationResultDetails} onMoveToAnalyzer={onMoveToAnalyzer}/>
          )}
        </section>
      )}
    </div>
  );
};
