import React, {useCallback, useEffect, useLayoutEffect, useRef, useState} from "react";
import Head from "next/head";
import {PrimarySubtitle} from "../components/Subtitle/Subtitle";
import {setGlobalSubtitleId, SubtitleContainer} from "../components/Subtitle/DataStructures";
import {defaultLearningStyling} from "../utils/CJKStyling";
import MeaningBox from "../components/Meaning/MeaningBox";
import useMeaning from "../hooks/useMeaning";
import useMiteiruTokenizer from "../hooks/useMiteiruTokenizer";

import {useRouter} from "next/router";
import {formatKeys} from "../utils/platform";
import {LearningSidebar} from "../components/VideoPlayer/LearningSidebar";
import VocabSidebar from "../components/VideoPlayer/VocabSidebar";
import {RIGHT_SIDEBAR_WIDTH, VOCAB_SIDEBAR_WIDTH} from "../components/VideoPlayer/SidebarShell";
import useVocabSidebar from "../hooks/useVocabSidebar";
import {useStoreData} from "../hooks/useStoreData";
import {DEFAULT_OPENROUTER_MODEL} from "../utils/openRouterConstants";
import useLearningKeyBind from "../hooks/useLearningKeyBind";
import {isLearningSubtitleLanguage} from "../components/Subtitle/subtitleLanguageSupport";
import useLearningState from "../hooks/useLearningState";
import {getMiteiruAppName} from "../utils/utils";
import useGoogleTranslator from "../hooks/useGoogleTranslator";

import useRubyCopy from "../hooks/useRubyCopy";
import {SentenceList} from "../components/Meaning/SentenceList";
import {LearnStudyPanel} from "../components/Learn/LearnStudyPanel";
import {TranslationPractice} from "../components/Learn/TranslationPractice";
import {isWaiting} from "../components/Learn/PracticeInbox";
import {LearnLiveCaptionControl} from "../components/Learn/LearnLiveCaptionControl";
import {usePracticeInbox} from "../hooks/usePracticeInbox";
import {useAppControls} from "../hooks/useAppControls";
import {CharacterExplorerPanel, supportsCharacterTree} from "../components/Radicals/CharacterSection";
import {GrammarInLine} from "../components/Learn/GrammarInLine";
import dynamic from "next/dynamic";
import type {GrammarRequest} from "../hooks/useGrammarStudy";
import type {JpGrammarEntry} from "../types/jpGrammar";
import {AIAnalysisPanel} from "../components/Learn/AIAnalysisPanel";
import {AnkiCardBuilderPanel} from "../components/Learn/AnkiCardBuilderPanel";
import {InfographicPanel} from "../components/Learn/InfographicPanel";
import {SharedSheets, StudySheets} from "../components/Learn/InfographicSheets";
// Translation lives in Tools. Analysis stays beside the selected line in Read.
// OpenRouter key/model: LearningSidebar.tsx | OCR (unused here): components/Utils/ImageOCR.tsx
import {useSentenceAnalysis} from "../hooks/useSentenceAnalysis";
import {useSentenceAnki} from "../hooks/useSentenceAnki";
import {useStudyInfographics} from "../hooks/useStudyInfographics";
import {splitIntoLines} from "../utils/textUtils";
import {getLanguageDisplayName, languageCodes} from "../languages/manifest";
import useLiveCaptions from "../hooks/useLiveCaptions";
import {useCaptionControls} from '../hooks/useCaptionControls';
import {LiveCaptionOverlay} from "../components/Subtitle/LiveCaptionOverlay";

import {withCurrentDefaultFont} from "../utils/fonts";
import {StudyWorkspace, studyViewDecision, useStudyPanels, type ReferenceTool, type StudyView} from "../components/Learn/StudyWorkspace";
import {StudyReader} from "../components/Learn/StudyReader";

const GrammarStudyPanel = dynamic(() => import("../components/Learn/GrammarStudyPanel").then(mod => mod.GrammarStudyPanel), {
  loading: () => <p role="status" className="p-3 text-sm text-blue-900">Loading grammar…</p>,
});

function Learn() {
  const {
    meaning,
    setMeaning,
    privateLookup,
    openPrivateMeaning,
    undo
  } = useMeaning();
  const [currentTime, setCurrentTime] = useState(0);
  const [primarySub, setPrimarySub] = useState(new SubtitleContainer(''))
  const [directInput, setDirectInput] = useState('');
  const [showSidebar, setShowSidebar] = useState(false)
  const [primaryStyling, setPrimaryStyling] = useStoreData('user.styling.learning', defaultLearningStyling, withCurrentDefaultFont);
  const [rubyContent, setRubyCopyContent] = useRubyCopy();
  const [sentences, setSentences] = useState<string[]>([]);
  const [sentenceInput, setSentenceInput] = useState('');
  const editText = (text: string) => {
    const lines = splitIntoLines(text);
    setSentenceInput(text);
    setSentences(lines);
    if (!lines.includes(directInput)) setDirectInput(lines[0] ?? '');
  };

  const handleMoveToAnalyzer = useCallback((text: string) => {
    const trimmed = text.trim();
    if (!trimmed) {
      return;
    }
    // Keep middle textarea, sentence list, and tokenized preview in sync
    setSentenceInput(trimmed);
    setSentences(splitIntoLines(trimmed));
    setDirectInput(trimmed);
  }, []);

  const handleAppendToAnalyzer = useCallback((text: string) => {
    const trimmed = text.trim();
    if (!trimmed) {
      return;
    }
    const combined = sentenceInput.trim() ? `${sentenceInput.trim()}\n${trimmed}` : trimmed;
    setSentenceInput(combined);
    setSentences(splitIntoLines(combined));
    setDirectInput(combined);
  }, [sentenceInput]);

  const [openRouterApiKey] = useStoreData('openrouter.apiKey', '');
  const [openRouterModel] = useStoreData('openrouter.model', DEFAULT_OPENROUTER_MODEL);
  const {
    tokenizerMode,
    tokenizeMiteiru,
    lang,
    tokenizerModeLoaded,
  } = useMiteiruTokenizer();
  const hasApiKey = openRouterApiKey.trim() !== '';
  const [view, setView] = useState<StudyView>('closed');
  const liveCaptions = useLiveCaptions(lang);
  const [liveRuby, setLiveRuby] = useRubyCopy();
  const liveOpen = view === 'live';
  useCaptionControls(liveCaptions, liveOpen);
  const readOpen = view === 'closed';
  const practiceView = liveOpen ? 'closed' : view;
  const showPreview = readOpen && (liveCaptions.running || liveCaptions.starting || !!liveCaptions.error);
  const inbox = usePracticeInbox(lang);
  const practiceOpen = practiceView !== 'closed';
  const [tool, setTool] = useState<ReferenceTool>('translate');
  const [grammar, setGrammar] = useState<GrammarRequest | null>(null);
  const [treeLang, setTreeLang] = useState('');
  const canExplore = tokenizerModeLoaded && supportsCharacterTree(lang);
  const isJapanese = tokenizerModeLoaded && lang === languageCodes.japanese;
  const openSettings = useCallback(() => setShowSidebar(true), []);
  const languageName = getLanguageDisplayName(lang);
  // Study sheets need the Japanese dictionary and the picture encoder in the Windows app.
  const canMakeSheets = isJapanese && window.miteiru?.platform === 'win32';
  const studio = useStudyInfographics({lang, selectedLine: directInput, openRouterApiKey, openRouterModel});
  const sheetFor = (text: string) => studio.drafts.find(draft => draft.source === text.trim());
  const openStudySheet = (text: string) => {
    const saved = sheetFor(text);
    void (saved ? studio.select(saved.id) : studio.begin(text.trim()));
  };

  const {
    showVocabSidebar,
    setShowVocabSidebar,
  } = useVocabSidebar();

  const copyContent = liveOpen ? (liveCaptions.caption.trim() ? liveRuby : '') : rubyContent;
  useLearningKeyBind(setMeaning, setShowSidebar, undo, copyContent, setShowVocabSidebar);
  const router = useRouter();
  // The Home shortcut opens History. Only the explicit Start button may open an audio stream.
  useEffect(() => {
    if (router.isReady && router.query.live === '1' && liveCaptions.supported) setView('live');
  }, [router.isReady, router.query.live, liveCaptions.supported]);
  const {
    analysis: sentenceAnalysis,
    errorMessage: analysisErrorMessage,
    isAnalyzing,
    hasAnalysisPanel,
    analyzeSentence,
    clearAnalysis,
  } = useSentenceAnalysis({ openRouterApiKey, openRouterModel, lang });
  // A late answer for another line must never be mapped onto this one.
  useLayoutEffect(clearAnalysis, [clearAnalysis, directInput, lang, hasApiKey]);
  const {
    draft: ankiDraft,
    errorMessage: ankiErrorMessage,
    isBuilding: isBuildingAnkiCard,
    isOpening: isOpeningAnkiCard,
    openStatusMessage: ankiOpenStatusMessage,
    hasAnkiBuilderPanel,
    ankiExportModal,
    buildAnkiCard,
    updateDraft: updateAnkiDraft,
    openAnkiCard,
    clearAnkiCard,
  } = useSentenceAnki({ openRouterApiKey, openRouterModel, lang });

  const panels = useStudyPanels(hasAnkiBuilderPanel || sentences.length > 1);
  const showView = (view: StudyView) => {
    setMeaning('');
    setView(view);
    panels.focusDocument();
  };
  const openGrammar = (entry: JpGrammarEntry | null) => {
    setGrammar({entry});
    setTool('grammar');
    panels.show('tools');
    setMeaning('');
  };
  const chooseTool = (next: ReferenceTool) => {
    if (next === 'grammar' && !grammar) setGrammar({entry: null});
    if (next === 'characters') setTreeLang(lang);
    setTool(next);
  };
  const readText = (text: string) => {
    handleMoveToAnalyzer(text);
    showView('closed');
  };
  const handleAnalyzeSentence = () => {
    if (hasAnalysisPanel) {
      clearAnalysis();
      return;
    }
    clearAnkiCard();
    void analyzeSentence(directInput);
  };
  const handleBuildAnkiCard = () => {
    clearAnalysis();
    buildAnkiCard(directInput);
    panels.show('sentences');
  };
  const addCaptionToRead = (text: string) => {
    const line = text.trim();
    if (!line) return;
    if (!sentences.includes(line)) {
      const combined = sentenceInput.trim() ? `${sentenceInput.trimEnd()}\n${line}` : line;
      setSentenceInput(combined);
      setSentences(splitIntoLines(combined));
    }
    setDirectInput(line);
    showView('closed');
  };

  const {
    getLearningStateClass,
    changeLearningState,
    setLearningLevel,
    getLearningState,
    getSavedLevel,
    saveWordIfNew,
    refreshTrigger,
  } = useLearningState(lang);

  const {
    translate
  } = useGoogleTranslator();

  useEffect(() => {
    if (tokenizerMode !== '' && tokenizeMiteiru) {
      const tmpSub = (new SubtitleContainer(directInput, lang))
      setPrimarySub(tmpSub)
      setGlobalSubtitleId(tmpSub.id);
      if (isLearningSubtitleLanguage(tmpSub.language)) {
        tmpSub.adjustForLearning(tokenizeMiteiru).then(() => {
          setCurrentTime(old => (old ^ 1))
        })
      }
    }
  }, [tokenizerMode, directInput, lang, tokenizeMiteiru]);

  const [translationResult, setTranslationResult] = useState<{input: string; lang: string; text: string; failed?: boolean}>();
  const [isAutoTranslating, setIsAutoTranslating] = useState(false);
  const lastTranslatedInput = useRef('');
  const lastTranslationTime = useRef(0);

  const latestTranslationRequest = useRef(0);
  // The text of the request still waiting for its answer: auto-translate does not send it again.
  const pendingTranslationInput = useRef<string | null>(null);

  const handleTranslate = useCallback(async (forceTranslate = false) => {
    const currentTime = Date.now();
    const key = JSON.stringify([lang, directInput]);
    const due = !!directInput.trim() && key !== lastTranslatedInput.current && key !== pendingTranslationInput.current
      && currentTime - lastTranslationTime.current >= 1000;
    if (!forceTranslate && !due) return;
    lastTranslationTime.current = currentTime;
    pendingTranslationInput.current = key;
    const request = ++latestTranslationRequest.current;
    try {
      const result = await translate(directInput, lang);
      // A newer request has been sent since: its answer is the one to show.
      if (request !== latestTranslationRequest.current) return;
      if (!result?.success) throw new Error(result?.error || 'Translation failed');
      setTranslationResult({input: directInput, lang, text: result.translatedText});
      lastTranslatedInput.current = key;
    } catch (error) {
      if (request !== latestTranslationRequest.current) return;
      console.error('Translation failed:', error);
      lastTranslatedInput.current = '';
      setTranslationResult({input: directInput, lang, text: 'Translation failed. Please try again.', failed: true});
    } finally {
      if (request === latestTranslationRequest.current) pendingTranslationInput.current = null;
    }
  }, [directInput, lang, translate]);

  useEffect(() => {
    let interval;
    if (isAutoTranslating && readOpen) {
      interval = setInterval(() => {
        handleTranslate();
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [isAutoTranslating, handleTranslate, readOpen]);

  const toggleAutoTranslate = () => {
    setIsAutoTranslating(prev => !prev);
  };

  useEffect(() => {
    if (sentences.length == 1) {
      setDirectInput(sentences[0]);
    }
  }, [sentences]);

  const lookupLine = primarySub.lines[0];
  const contextTokens = primarySub.language === lang && lookupLine?.text === directInput && Array.isArray(lookupLine.content)
    ? lookupLine.content : undefined;
  const translation = translationResult?.input === directInput && translationResult.lang === lang
    ? translationResult.text : undefined;
  const contextTranslation = translationResult?.failed ? undefined : translation;
  const activeTool = (tool === 'grammar' && !isJapanese) || (tool === 'characters' && !canExplore) ? 'translate' : tool;
  const selectLine = (line: string) => {
    setDirectInput(line);
    if (liveOpen) showView('closed');
    else panels.focusDocument();
  };
  const reading = panels.document && readOpen;
  const selected = reading && !!directInput.trim();
  const views = ['read', 'practice', 'inbox', 'history'];
  if (liveCaptions.supported) views.push('live');
  const tools = ['translate'];
  if (isJapanese) tools.push('grammar');
  if (canExplore) tools.push('characters');
  // Report the committed selection and tokenization state. A pasted document stays in the window.
  useAppControls({
    scope: 'study',
    idleForQuit: view === 'inbox' && tokenizerModeLoaded && !inbox.loading && !inbox.saving && !inbox.error
      && liveCaptions.state !== 'running' && liveCaptions.state !== 'starting',
    dirty: isAnalyzing ? 'unsaved text and a pending OpenRouter analysis in Read'
      : sentenceInput || directInput ? 'unsaved text in Read' : undefined,
    state: {
      lang, language: languageName, loaded: tokenizerModeLoaded && !!lang, view: readOpen ? 'read' : view,
      document: panels.document, tool: panels.tools ? activeTool : null, sentences: panels.lines,
      lines: sentences.length, selectedIndex: sentences.indexOf(directInput), tokens: contextTokens?.length ?? 0,
      inboxCount: inbox.items.length, autoTranslate: isAutoTranslating, translated: !!contextTranslation,
      analysis: isAnalyzing ? 'running' : analysisErrorMessage ? 'failed' : sentenceAnalysis ? 'ready' : 'closed',
      captions: liveCaptions.state,
    },
    actions: {
      view: !inbox.saving && {
        label: 'Show Read, Practice, Inbox, saved Practice history or Live captions. This does not start capture.',
        args: {view: {type: 'string', enum: views}},
        confirm: args => studyViewDecision(args.view, view, isAutoTranslating, liveCaptions.history.available),
        run: args => showView(args.view === 'read' ? 'closed' : args.view),
      },
      video: !inbox.saving && {
        label: 'Back to video', leavesPage: true, resumesVideo: true, run: () => router.push('/video?continue=1')
      },
      read: reading && !!lang && {
        label: 'Enter a passage in Read, one sentence per line.',
        args: {text: {type: 'string', maxLength: 10000}},
        confirm: sentenceInput || directInput || isAutoTranslating
          ? 'Replace Read and clear any current analysis?' + (isAutoTranslating ? ' Google will auto-translate the new text.' : '')
          : undefined,
        run: ({text}) => editText(text),
      },
      panel: {
        label: 'Show or hide a study panel.',
        args: {panel: {type: 'string', enum: ['tools', 'sentences']}, open: {type: 'boolean'}},
        run: ({panel, open}) => panels.show(panel, open),
      },
      tool: {
        label: 'Open a reference tool.', args: {tool: {type: 'string', enum: tools}},
        run: args => { panels.show('tools'); chooseTool(args.tool); },
      },
      line: panels.lines && sentences.length > 0 && {
        label: 'Select a sentence by its zero-based index.',
        args: {index: {type: 'integer', minimum: 0, maximum: sentences.length - 1}},
        confirm: hasAnalysisPanel || isAutoTranslating
          ? 'Switch lines and clear any current analysis?' + (isAutoTranslating ? ' Google will auto-translate the selected line.' : '')
          : undefined,
        run: ({index}) => selectLine(sentences[index]),
      },
      lookup: !!lang && {
        label: 'Open a word in the study dictionary.', args: {word: {type: 'string', maxLength: 150}},
        run: ({word}) => {
          if (!word.trim()) throw new Error('Choose a word to look up.');
          setMeaning(word.trim());
        },
      },
      translate: selected && {
        label: 'Translate the selected line with Google.', confirm: 'Send this sentence to Google Translate?',
        run: () => handleTranslate(true),
      },
      autoTranslate: selected && {
        label: 'Toggle Google auto-translate.', run: toggleAutoTranslate,
        confirm: isAutoTranslating ? undefined : 'Send this and future selected lines to Google Translate automatically?',
      },
      analysis: selected && hasApiKey && !isBuildingAnkiCard && {
        label: hasAnalysisPanel ? 'Close or cancel the analysis.' : 'Analyze the sentence with OpenRouter.',
        confirm: hasAnalysisPanel ? 'Cancel and clear the current sentence analysis?' : ankiDraft
          ? 'Discard the Anki draft and send this line to OpenRouter for paid analysis?'
          : 'Send this sentence to OpenRouter for paid analysis?',
        run: handleAnalyzeSentence,
      },
      buildCard: selected && hasApiKey && !isBuildingAnkiCard && !isOpeningAnkiCard && {
        label: 'Build a sentence card with OpenRouter.',
        confirm: ankiDraft || hasAnalysisPanel ? 'Discard the current draft or analysis and send this line to OpenRouter for a paid card?'
          : 'Send this line to OpenRouter for a paid Anki card draft?',
        run: handleBuildAnkiCard,
      },
    },
  });
  return (
      <React.Fragment>
        {ankiExportModal}
        <Head>
          <title>{getMiteiruAppName()}</title>
        </Head>
        <div inert={studio.open}
            className={"flex flex-col justify-center items-center bg-white min-h-screen w-[100vw]"}>
          <MeaningBox 
                      hskEnabled={Boolean(primaryStyling.mandarinHsk)}
                      privateLookup={privateLookup}
                      lang={lang} 
                      meaning={meaning} 
                      contextTokens={readOpen ? contextTokens : undefined}
                      contextTranslation={readOpen ? contextTranslation : undefined}
                      onOpenGrammar={openGrammar}
                      setMeaning={setMeaning}
                      tokenizeMiteiru={tokenizeMiteiru}
                      setLearningLevel={setLearningLevel}
                      getLearningState={getLearningState}
                      showCloseButton
                      sentenceCopyKey={formatKeys(['Ctrl', 'G'])}
                      sidebarInsets={{
                        left: !panels.compact && showVocabSidebar ? VOCAB_SIDEBAR_WIDTH : "0",
                        right: !panels.compact && showSidebar ? RIGHT_SIDEBAR_WIDTH : "0",
                      }}
          />
          <StudyWorkspace
            panels={panels} language={languageName} view={view} onView={showView}
            liveStatus={liveCaptions.error && liveCaptions.supported ? 'error' : liveCaptions.state}
            micActive={liveCaptions.running && liveCaptions.source?.options.kind === 'mic'}
            saving={inbox.saving} lineCount={sentences.length}
            inboxCount={inbox.items.filter(isWaiting).length + (canMakeSheets ? studio.drafts.filter(draft => draft.shared && draft.requestId).length : 0)}
            onHome={() => router.push('/home')} onVideo={() => router.push('/video?continue=1')}
            onSettings={openSettings} tool={activeTool} onTool={chooseTool} canExplore={canExplore} japanese={isJapanese}
            reference={<>
              {/* Keep drafts and search results when changing reference tools. */}
              <div className="h-full" hidden={activeTool !== 'translate'}>
                <LearnStudyPanel lang={lang} languageLoaded={tokenizerModeLoaded} visible={panels.tools && activeTool === 'translate'}
                  openRouterApiKey={openRouterApiKey} openRouterModel={openRouterModel}
                  onMoveToAnalyzer={readText} onLookup={setMeaning} onOpenSettings={openSettings}/>
              </div>
              {canExplore && treeLang === lang && <div hidden={activeTool !== 'characters'} className="h-full overflow-y-auto bg-blue-50 p-3">
                <CharacterExplorerPanel key={lang} lang={lang} text={directInput || sentenceInput} visible={panels.tools && activeTool === 'characters'}
                  onLookup={setMeaning} onClose={() => chooseTool('translate')} standalone/>
              </div>}
              {grammar && isJapanese && <div className="h-full" hidden={activeTool !== 'grammar'}>
                <GrammarStudyPanel request={grammar} visible={panels.tools && activeTool === 'grammar'} openRouterApiKey={openRouterApiKey} openRouterModel={openRouterModel}
                  onMoveToAnalyzer={readText} onAppendToAnalyzer={text => { handleAppendToAnalyzer(text); showView('closed'); }}
                  onStudySheet={canMakeSheets ? text => studio.begin(text.trim()) : undefined}
                  tokenizeMiteiru={tokenizeMiteiru} setMeaning={setMeaning}
                  onClose={() => { setGrammar(null); chooseTool('translate'); }}/>
              </div>}
            </>}
            sentences={sentences.length > 0
              ? <SentenceList sentences={sentences} selected={directInput} onSentenceClick={selectLine}/>
              : <p className="px-3 py-6 text-center text-sm text-blue-800">Enter text in Read to see each line here.</p>}
            details={hasAnkiBuilderPanel ? (
              <AnkiCardBuilderPanel visible={panels.lines} draft={ankiDraft} isBuilding={isBuildingAnkiCard} isOpening={isOpeningAnkiCard}
                openStatusMessage={ankiOpenStatusMessage} errorMessage={ankiErrorMessage ?? undefined}
                onUpdateDraft={updateAnkiDraft} onOpen={openAnkiCard} onClose={clearAnkiCard}/>
            ) : null}
          >
            <div className="h-full overflow-y-auto p-3 sm:p-5" hidden={practiceOpen}>
              <div className="mx-auto max-w-4xl space-y-4">
                {(liveOpen || showPreview) && <LearnLiveCaptionControl
                  liveCaptions={liveCaptions}
                  liveOverlay={<LiveCaptionOverlay caption={liveCaptions.caption.trim()} subtitleStyling={primaryStyling}
                    lang={lang} tokenizeMiteiru={tokenizeMiteiru} setMeaning={setMeaning}
                    getLearningStateClass={getLearningStateClass} changeLearningState={changeLearningState}
                    setRubyCopyContent={setLiveRuby}/>}
                  onCopyCaption={addCaptionToRead}
                  onOpenHistory={showPreview ? () => showView('live') : undefined}
                />}
                {readOpen && <StudyReader lang={lang} visible={reading && !meaning && !studio.open}
                  languageName={languageName} sentenceInput={sentenceInput} directInput={directInput}
                  onInput={editText}
                  subtitle={<PrimarySubtitle setMeaning={setMeaning} currentTime={currentTime}
                    subtitle={primarySub} shift={0} subtitleStyling={primaryStyling}
                    getLearningStateClass={getLearningStateClass} changeLearningState={changeLearningState}
                    setRubyCopyContent={setRubyCopyContent}/>}
                  grammar={isJapanese && !!contextTokens?.length &&
                    <GrammarInLine visible={reading} tokens={contextTokens} translation={contextTranslation} onOpen={openGrammar}/>}
                  onLiveCaptions={liveCaptions.supported && !showPreview ? () => showView('live') : undefined}
                  translation={translation} onTranslate={() => handleTranslate(true)}
                  analysis={hasAnalysisPanel && <AIAnalysisPanel key={directInput} source={directInput.trim()} lang={lang}
                    analysis={sentenceAnalysis} isAnalyzing={isAnalyzing} errorMessage={analysisErrorMessage ?? undefined}/>}
                  autoTranslate={isAutoTranslating} onToggleAutoTranslate={toggleAutoTranslate}
                  hasApiKey={hasApiKey} isAnalyzing={isAnalyzing} isBuildingAnkiCard={isBuildingAnkiCard}
                  onAnalyze={handleAnalyzeSentence} onBuildAnkiCard={handleBuildAnkiCard} onOpenSettings={openSettings}
                  onStudySheet={canMakeSheets ? () => openStudySheet(directInput) : undefined} hasStudySheet={!!sheetFor(directInput)}
                  studySheets={canMakeSheets && <StudySheets studio={studio} visible={reading}/>}
                />}
              </div>
            </div>
            <TranslationPractice key={lang} visible={panels.document} open={practiceOpen} view={practiceView} onView={showView}
              captioning={liveCaptions.running || liveCaptions.starting}
              covered={!!meaning || studio.open}
              lang={lang} openRouterApiKey={openRouterApiKey} openRouterModel={openRouterModel}
              inbox={inbox} selectedLine={directInput} onLookup={openPrivateMeaning}
              getSavedLevel={getSavedLevel} onSaveWord={saveWordIfNew}
              sheets={canMakeSheets && <SharedSheets studio={studio}/>} onInfographic={canMakeSheets ? studio.fromPractice : undefined}
              onOpenSettings={openSettings} onMoveToAnalyzer={readText}/>
          </StudyWorkspace>
          <VocabSidebar
              showVocabSidebar={showVocabSidebar}
              setShowVocabSidebar={setShowVocabSidebar}
              lang={lang}
              setMeaning={setMeaning}
              tokenizeMiteiru={tokenizeMiteiru}
              refreshTrigger={refreshTrigger}
              languageLoaded={tokenizerModeLoaded}
          />
          <LearningSidebar
              showSidebar={showSidebar}
              setShowSidebar={setShowSidebar}
              primaryStyling={primaryStyling}
              setPrimaryStyling={setPrimaryStyling}
              lang={lang}
              tokenizeMiteiru={tokenizeMiteiru}
          />
        </div>
        <InfographicPanel studio={studio}/>
      </React.Fragment>
  )
}

export default Learn;
