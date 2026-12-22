import React, {useCallback, useEffect, useRef, useState} from "react";
import Head from "next/head";
import {PrimarySubtitle} from "../components/Subtitle/Subtitle";
import {setGlobalSubtitleId, SubtitleContainer} from "../components/Subtitle/DataStructures";
import {defaultLearningStyling} from "../utils/CJKStyling";
import MeaningBox from "../components/Meaning/MeaningBox";
import useMeaning from "../hooks/useMeaning";
import useMiteiruTokenizer from "../hooks/useMiteiruTokenizer";
import {Button} from "../components/Utils/Button";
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
import TranslationDisplay from "../components/Subtitle/TranslationDisplay";
import useRubyCopy from "../hooks/useRubyCopy";
import {SentenceList} from "../components/Meaning/SentenceList";
import {LearnStudyPanel} from "../components/Learn/LearnStudyPanel";
import {TranslationPractice, type PracticeView} from "../components/Learn/TranslationPractice";
import {usePracticeInbox} from "../hooks/usePracticeInbox";
import {CharacterExplorerPanel, supportsCharacterTree} from "../components/Radicals/CharacterSection";
import {GrammarInLine} from "../components/Learn/GrammarInLine";
import dynamic from "next/dynamic";
import type {GrammarRequest} from "../hooks/useGrammarStudy";
import type {JpGrammarEntry} from "../types/jpGrammar";
import {AIAnalysisPanel} from "../components/Learn/AIAnalysisPanel";
import {AnkiCardBuilderPanel} from "../components/Learn/AnkiCardBuilderPanel";
// Learn AI wiring: translation (left) → useAiTranslation | analysis (right) → useSentenceAnalysis
// OpenRouter key/model: LearningSidebar.tsx | OCR (unused here): components/Utils/ImageOCR.tsx
import {useSentenceAnalysis} from "../hooks/useSentenceAnalysis";
import {useSentenceAnki} from "../hooks/useSentenceAnki";
import {splitIntoLines} from "../utils/textUtils";
import {getLanguageDisplayName, languageCodes} from "../languages/manifest";
import useLiveCaptions from "../hooks/useLiveCaptions";
import {LiveCaptionOverlay} from "../components/Subtitle/LiveCaptionOverlay";
import {LearnLiveCaptionControl} from "../components/Learn/LearnLiveCaptionControl";
import {withCurrentDefaultFont} from "../utils/fonts";
import {
  MiteiruActionBar,
  MiteiruPanel,
  MiteiruSubtitleSlot,
  UI_COLUMN_BG,
  UI_HINT_TEXT,
  UI_SECTION,
  UI_SECTION_LABEL,
  UI_TEXTAREA,
} from "../components/UI";

const GrammarStudyPanel = dynamic(() => import("../components/Learn/GrammarStudyPanel").then(mod => mod.GrammarStudyPanel), {
  loading: () => <p role="status" className="p-3 text-sm text-blue-900">Loading grammar…</p>,
});

function Learn() {
  const {
    meaning,
    setMeaning,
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
  const handleSentenceClick = useCallback((sentence: string) => {
    setDirectInput(sentence);
  }, [setDirectInput]);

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

  const [leftColumnWidth, setLeftColumnWidth] = useStoreData('learn.layout.leftColumnWidth', 35);
  const [middleColumnWidth, setMiddleColumnWidth] = useStoreData('learn.layout.middleColumnWidth', 45);

  const [openRouterApiKey] = useStoreData('openrouter.apiKey', '');
  const [openRouterModel] = useStoreData('openrouter.model', DEFAULT_OPENROUTER_MODEL);
  const {
    tokenizerMode,
    tokenizeMiteiru,
    lang,
    tokenizerModeLoaded,
  } = useMiteiruTokenizer();
  const hasApiKey = openRouterApiKey.trim() !== '';
  const [practiceView, setPracticeView] = useState<PracticeView>('closed');
  const inbox = usePracticeInbox(lang);
  const practiceOpen = practiceView !== 'closed';
  const [aiToolsChoice, setAiToolsChoice] = useState<boolean | null>(null);
  const aiToolsOpen = aiToolsChoice ?? hasApiKey;
  // The practice inbox and drafting work independently of the AI tools disclosure and key.
  const [showTranslation, setShowTranslation] = useState(true);
  const [grammar, setGrammar] = useState<GrammarRequest | null>(null);
  const [treeLang, setTreeLang] = useState('');
  const canExplore = tokenizerModeLoaded && supportsCharacterTree(lang);
  const treeOpen = canExplore && treeLang === lang;
  const isJapanese = tokenizerModeLoaded && lang === languageCodes.japanese;
  const openGrammar = useCallback((entry: JpGrammarEntry | null) => {
    setPracticeView('closed');
    setTreeLang('');
    setGrammar({entry});
    setMeaning('');
  }, [setMeaning]);
  const grammarOpen = !!grammar && isJapanese;
  const showStudyColumn = showTranslation || grammarOpen || treeOpen;
  const effectiveLeftWidth = showStudyColumn ? leftColumnWidth : 0;
  const effectiveMiddleWidth = showStudyColumn ? middleColumnWidth : middleColumnWidth + leftColumnWidth;
  const rightColumnWidth = 100 - effectiveLeftWidth - effectiveMiddleWidth;
  const openSettings = useCallback(() => setShowSidebar(true), []);
  const languageName = getLanguageDisplayName(lang);

  // Right column vertical split state (percentage for sentences vs AI)
  const [sentencesSectionHeight, setSentencesSectionHeight] = useStoreData('learn.layout.sentencesSectionHeight', 50);

  const [isDraggingLeft, setIsDraggingLeft] = useState(false);
  const [isDraggingRight, setIsDraggingRight] = useState(false);
  const [isDraggingVertical, setIsDraggingVertical] = useState(false);

  // Handle left divider drag
  const handleLeftDividerMouseDown = useCallback(() => {
    setIsDraggingLeft(true);
  }, []);

  // Handle right divider drag
  const handleRightDividerMouseDown = useCallback(() => {
    setIsDraggingRight(true);
  }, []);

  // Handle vertical divider drag
  const handleVerticalDividerMouseDown = useCallback(() => {
    setIsDraggingVertical(true);
  }, []);

  // Handle mouse move for resizing
  const handleMouseMove = useCallback((e: MouseEvent) => {
    if (isDraggingLeft) {
      const containerWidth = window.innerWidth;
      const newLeftWidth = (e.clientX / containerWidth) * 100;
      
      // Constrain between 20% and 60%
      if (newLeftWidth >= 20 && newLeftWidth <= 60 && (100 - newLeftWidth - middleColumnWidth) >= 15) {
        setLeftColumnWidth(newLeftWidth);
      }
    } else if (isDraggingRight) {
      const containerWidth = window.innerWidth;
      const newMiddleWidth = ((e.clientX - (effectiveLeftWidth / 100 * containerWidth)) / containerWidth) * 100;
      
      // Constrain middle column between 30% and 70%, right column minimum 15%
      if (newMiddleWidth >= 30 && newMiddleWidth <= 70 && (100 - effectiveLeftWidth - newMiddleWidth) >= 15) {
        // Without the AI column the text column shows the left column's share too.
        setMiddleColumnWidth(showStudyColumn ? newMiddleWidth : Math.max(20, newMiddleWidth - leftColumnWidth));
      }
    } else if (isDraggingVertical) {
      const containerHeight = window.innerHeight;
      const newSentencesHeight = (e.clientY / containerHeight) * 100;
      
      // Constrain between 20% and 80%
      if (newSentencesHeight >= 20 && newSentencesHeight <= 80) {
        setSentencesSectionHeight(newSentencesHeight);
      }
    }
  }, [isDraggingLeft, isDraggingRight, isDraggingVertical, leftColumnWidth, middleColumnWidth, effectiveLeftWidth, showStudyColumn, setLeftColumnWidth, setMiddleColumnWidth, setSentencesSectionHeight]);

  // Handle mouse up to stop dragging
  const handleMouseUp = useCallback(() => {
    setIsDraggingLeft(false);
    setIsDraggingRight(false);
    setIsDraggingVertical(false);
  }, []);

  // Add/remove mouse event listeners
  useEffect(() => {
    if (isDraggingLeft || isDraggingRight || isDraggingVertical) {
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = isDraggingVertical ? 'row-resize' : 'col-resize';
      document.body.style.userSelect = 'none';
      
      return () => {
        document.removeEventListener('mousemove', handleMouseMove);
        document.removeEventListener('mouseup', handleMouseUp);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      };
    }
  }, [isDraggingLeft, isDraggingRight, isDraggingVertical, handleMouseMove, handleMouseUp]);

  const {
    showVocabSidebar,
    setShowVocabSidebar,
  } = useVocabSidebar();

  useLearningKeyBind(setMeaning, setShowSidebar, undo, rubyContent, setShowVocabSidebar);
  const router = useRouter();
  const {
    analysis: sentenceAnalysis,
    errorMessage: analysisErrorMessage,
    isAnalyzing,
    hasAnalysisPanel,
    analyzeSentence,
    clearAnalysis,
  } = useSentenceAnalysis({ openRouterApiKey, openRouterModel, lang });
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

  const hasBottomPanel = hasAnalysisPanel || hasAnkiBuilderPanel;

  const handleAnalyzeSentence = useCallback(() => {
    clearAnkiCard();
    analyzeSentence(directInput);
  }, [analyzeSentence, clearAnkiCard, directInput]);

  const handleBuildAnkiCard = useCallback(() => {
    clearAnalysis();
    buildAnkiCard(directInput);
  }, [buildAnkiCard, clearAnalysis, directInput]);

  const liveCaptions = useLiveCaptions();
  const visibleLiveCaption = liveCaptions.caption.trim();

  const handleCopyLiveCaptionToAnalyzer = useCallback(() => {
    handleMoveToAnalyzer(liveCaptions.caption);
  }, [handleMoveToAnalyzer, liveCaptions.caption]);

  const {
    getLearningStateClass,
    changeLearningState,
    setLearningLevel,
    getLearningState,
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
    if (isAutoTranslating) {
      interval = setInterval(() => {
        handleTranslate();
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [isAutoTranslating, handleTranslate]);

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
  return (
      <React.Fragment>
        {ankiExportModal}
        <Head>
          <title>{getMiteiruAppName()}</title>
        </Head>
        <div
            className={"flex flex-col justify-center items-center bg-white min-h-screen w-[100vw]"}>
          <MeaningBox 
                      hskEnabled={Boolean(primaryStyling.mandarinHsk)}
                      lang={lang} 
                      meaning={meaning} 
                      contextTokens={practiceOpen ? undefined : contextTokens}
                      contextTranslation={practiceOpen ? undefined : contextTranslation}
                      onOpenGrammar={openGrammar}
                      setMeaning={setMeaning}
                      tokenizeMiteiru={tokenizeMiteiru}
                      setLearningLevel={setLearningLevel}
                      getLearningState={getLearningState}
                      showCloseButton
                      sentenceCopyKey={formatKeys(['Ctrl', 'G'])}
                      sidebarInsets={{
                        left: showVocabSidebar ? VOCAB_SIDEBAR_WIDTH : "0",
                        right: showSidebar ? RIGHT_SIDEBAR_WIDTH : "0",
                      }}
          />
          <TranslationPractice key={lang} open={practiceOpen} view={practiceView} onView={setPracticeView}
            lang={lang} openRouterApiKey={openRouterApiKey} openRouterModel={openRouterModel}
            inbox={inbox} selectedLine={directInput} onLookup={setMeaning} onOpenSettings={openSettings}
            onClose={() => setPracticeView('closed')}
            onMoveToAnalyzer={text => { handleMoveToAnalyzer(text); setPracticeView('closed'); }} />
          {/* Keep Study's inputs and results mounted while practicing. */}
          <div className={practiceOpen ? "hidden" : "flex h-screen w-full relative"}>
            {/* Keep an AI translation and its input intact while studying a grammar point. */}
            <div
              className="overflow-hidden"
              hidden={!showStudyColumn}
              style={{ width: `${leftColumnWidth}%` }}
            >
              <div className="h-full" hidden={grammarOpen || treeOpen}>
                <LearnStudyPanel
                  lang={lang}
                  languageLoaded={tokenizerModeLoaded}
                  openRouterApiKey={openRouterApiKey}
                  openRouterModel={openRouterModel}
                  onMoveToAnalyzer={handleMoveToAnalyzer}
                  onLookup={setMeaning}
                  onPractice={() => setPracticeView('practice')}
                  onInbox={() => setPracticeView('inbox')}
                  inboxCount={inbox.items.length}
                  onOpenSettings={openSettings}
                  onHide={() => setShowTranslation(false)}
                />
              </div>
              {treeOpen && <div className="h-full overflow-y-auto bg-blue-50 p-3">
                <CharacterExplorerPanel key={lang} lang={lang} text={directInput || sentenceInput}
                  onLookup={setMeaning} onClose={() => setTreeLang('')} standalone />
              </div>}
              {grammarOpen && <div className="h-full" hidden={treeOpen}><GrammarStudyPanel
                request={grammar}
                openRouterApiKey={openRouterApiKey}
                openRouterModel={openRouterModel}
                onMoveToAnalyzer={handleMoveToAnalyzer}
                onAppendToAnalyzer={handleAppendToAnalyzer}
                tokenizeMiteiru={tokenizeMiteiru}
                setMeaning={setMeaning}
                onClose={() => setGrammar(null)}
              /></div>}
            </div>

            {/* Left Divider */}
            {showStudyColumn && <div
              className="w-1 bg-blue-400 hover:bg-blue-600 cursor-col-resize transition-colors flex-shrink-0 relative group"
              onMouseDown={handleLeftDividerMouseDown}
            >
              <div className="absolute inset-0 w-4 -mx-1.5" />
              <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity">
                <div className="bg-blue-600 text-white px-1 py-2 rounded text-xs whitespace-nowrap">
                  ⇄
                </div>
              </div>
            </div>}

            {/* Middle Column - Main Content */}
            <div 
              className={`flex flex-col overflow-y-auto ${UI_COLUMN_BG}`}
              style={{ width: `${effectiveMiddleWidth}%` }}
            >
              <div className="flex-1 space-y-3 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button type="secondary" size="small" onPress={() => router.push('/home')}>
                    ← Home
                  </Button>
                  {!showStudyColumn && <Button type="primary" size="small" onPress={() => setShowTranslation(true)}>
                    Translate &amp; practice
                  </Button>}
                  {canExplore && <Button type={treeOpen ? "primary" : "secondary"} size="small"
                    title="Explore character components and dictionary radicals offline"
                    onPress={() => setTreeLang(treeOpen ? '' : lang)}>
                    {treeOpen ? 'Hide tree' : 'Character tree'}
                  </Button>}
                  {isJapanese && <Button type={grammarOpen && !treeOpen ? "primary" : "secondary"} size="small"
                    title="Search Japanese grammar offline and review saved lines"
                    onPress={() => grammarOpen ? treeOpen ? setTreeLang('') : setGrammar(null) : openGrammar(null)}>
                    {grammarOpen && !treeOpen ? 'Hide grammar' : 'Grammar'}
                  </Button>}
                  <Button type="secondary" size="small" onPress={openSettings} title="AI key and subtitle look (X)">
                    Settings
                  </Button>
                </div>

                <MiteiruPanel label={`Paste or type ${languageName ? languageName + ' ' : ''}text. Click any word to look it up.`}>
                  <textarea
                    className={UI_TEXTAREA}
                    value={sentenceInput}
                    onChange={val => {
                      const text = val.target.value;
                      const lines = splitIntoLines(text);
                      setSentenceInput(text);
                      setSentences(lines);
                      if (!lines.includes(directInput)) setDirectInput(lines[0] ?? '');
                    }}
                    placeholder="Each line becomes a sentence in the list on the right."
                  />
                </MiteiruPanel>

                <LearnLiveCaptionControl
                  supported={liveCaptions.supported}
                  running={liveCaptions.running}
                  starting={liveCaptions.starting}
                  state={liveCaptions.state}
                  error={liveCaptions.error}
                  refreshIntervalMs={liveCaptions.refreshIntervalMs}
                  onRefreshIntervalChange={liveCaptions.setRefreshIntervalMs}
                  onToggle={liveCaptions.toggle}
                />

                <MiteiruPanel>
                  <MiteiruSubtitleSlot>
                    <PrimarySubtitle
                      setMeaning={setMeaning}
                      currentTime={currentTime}
                      subtitle={primarySub}
                      shift={0}
                      subtitleStyling={primaryStyling}
                      getLearningStateClass={getLearningStateClass}
                      changeLearningState={changeLearningState}
                      setRubyCopyContent={setRubyCopyContent}
                    />
                  </MiteiruSubtitleSlot>
                </MiteiruPanel>

                {isJapanese && contextTokens?.length > 0 && (
                  <GrammarInLine tokens={contextTokens} translation={contextTranslation} onOpen={openGrammar} />
                )}

                {liveCaptions.running && (
                  <MiteiruPanel
                    variant="live"
                    headerAction={
                      <Button
                        type="link"
                        size="small"
                        onPress={handleCopyLiveCaptionToAnalyzer}
                        disabled={!visibleLiveCaption}
                      >
                        → Analyzer
                      </Button>
                    }
                  >
                    <MiteiruSubtitleSlot padX>
                      {visibleLiveCaption ? (
                        <LiveCaptionOverlay
                          caption={liveCaptions.caption}
                          subtitleStyling={primaryStyling}
                          lang={lang}
                          tokenizeMiteiru={tokenizeMiteiru}
                          setMeaning={setMeaning}
                          getLearningStateClass={getLearningStateClass}
                          changeLearningState={changeLearningState}
                          setRubyCopyContent={setRubyCopyContent}
                        />
                      ) : (
                        <div className="text-xs italic text-green-700 text-center">
                          Waiting for live captions…
                        </div>
                      )}
                    </MiteiruSubtitleSlot>
                  </MiteiruPanel>
                )}

                <MiteiruActionBar>
                  <Button type="primary" size="small" onPress={() => handleTranslate(true)}>
                    Google Translate
                  </Button>
                  <Button
                    type={isAutoTranslating ? 'secondary' : 'primary'}
                    size="small"
                    onPress={toggleAutoTranslate}
                  >
                    {isAutoTranslating ? 'Stop auto-translate' : 'Auto-translate'}
                  </Button>
                </MiteiruActionBar>

                {/* Translation Display */}
                {translation && (
                  <div>
                    <TranslationDisplay translation={translation}/>
                  </div>
                )}

                {/* AI tools: folded away until there is an OpenRouter key */}
                <details
                  open={aiToolsOpen}
                  onToggle={(event) => setAiToolsChoice(event.currentTarget.open)}
                  className={UI_SECTION}
                >
                  <summary className={`${UI_SECTION_LABEL} cursor-pointer`}>
                    AI tools (needs an OpenRouter key)
                  </summary>
                  <div className="space-y-2 bg-white px-3 py-2">
                    {hasApiKey ? (
                      <>
                        <p className={UI_HINT_TEXT}>
                          Check a translation in Practice, analyze a sentence or turn it into an Anki card.
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="primary"
                            size="small"
                            onPress={handleAnalyzeSentence}
                            disabled={isAnalyzing || !directInput.trim()}
                          >
                            {isAnalyzing ? '…' : '🤖 Analyze this text'}
                          </Button>
                          <Button
                            type="primary"
                            size="small"
                            onPress={handleBuildAnkiCard}
                            disabled={isBuildingAnkiCard || !directInput.trim()}
                          >
                            {isBuildingAnkiCard ? 'Building…' : '📇 Build an Anki card'}
                          </Button>
                        </div>
                      </>
                    ) : (
                      <>
                        <p className={UI_HINT_TEXT}>
                          Add an OpenRouter key for instant AI feedback, analysis and Anki cards.
                          You can also practice with a connected assistant through the inbox.
                        </p>
                        <Button type="primary" size="small" onPress={openSettings}>Set up AI…</Button>
                      </>
                    )}
                  </div>
                </details>

                {/* Navigation */}
                <div className="flex justify-center mt-4">
                  <Button
                      type={'secondary'}
                      onPress={async () => {
                        // The last video carries on where it stopped (the Watch page opens it).
                        await router.push('/video?continue=1')
                      }}
                  >
                    Back to Video
                  </Button>
                </div>
              </div>
            </div>

            {/* Right Divider */}
            <div
              className="w-1 bg-blue-400 hover:bg-blue-600 cursor-col-resize transition-colors flex-shrink-0 relative group"
              onMouseDown={handleRightDividerMouseDown}
            >
              <div className="absolute inset-0 w-4 -mx-1.5" />
              <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity">
                <div className="bg-blue-600 text-white px-1 py-2 rounded text-xs whitespace-nowrap">
                  ⇄
                </div>
              </div>
            </div>

            {/* Right Column - Sentence List & AI Analysis */}
            <div 
              className="flex flex-col bg-white overflow-hidden"
              style={{ width: `${rightColumnWidth}%` }}
            >
              {/* Sentences Section */}
              <div 
                className="flex min-h-0 flex-col overflow-hidden p-2"
                style={{ height: hasBottomPanel ? `${sentencesSectionHeight}%` : '100%' }}
              >
                <MiteiruPanel
                  fill
                  label="Sentences"
                  headerAction={
                    sentences.length > 0 ? (
                      <span className="text-[11px] font-semibold normal-case tracking-normal text-blue-800">
                        {sentences.length} line{sentences.length !== 1 ? 's' : ''}
                      </span>
                    ) : undefined
                  }
                  className="h-full"
                  bodyClassName="p-2"
                >
                  {/* One line is listed too: the header already counts it, so "No sentences yet" would contradict it. */}
                  {sentences.length > 0 ? (
                    <SentenceList sentences={sentences} onSentenceClick={handleSentenceClick} selected={directInput}/>
                  ) : (
                    <div className="py-8 text-center text-blue-400">
                      <div className="mb-2 text-4xl">📝</div>
                      <div className="text-sm">No sentences yet</div>
                      <div className="mt-1 text-xs">Enter text with multiple lines</div>
                    </div>
                  )}
                </MiteiruPanel>
              </div>

              {/* Vertical Divider */}
              {hasBottomPanel && (
                <div
                  className="h-1 bg-blue-400 hover:bg-blue-600 cursor-row-resize transition-colors flex-shrink-0 relative group"
                  onMouseDown={handleVerticalDividerMouseDown}
                >
                  <div className="absolute inset-0 h-4 -my-1.5" />
                  <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity">
                    <div className="bg-blue-600 text-white px-2 py-1 rounded text-xs whitespace-nowrap">
                      ⇅
                    </div>
                  </div>
                </div>
              )}

              {hasBottomPanel && (
                <div
                  className="flex min-h-0 flex-col overflow-hidden p-2 pt-0"
                  style={{ height: `${100 - sentencesSectionHeight}%` }}
                >
                  {hasAnkiBuilderPanel ? (
                    <AnkiCardBuilderPanel
                      draft={ankiDraft}
                      isBuilding={isBuildingAnkiCard}
                      isOpening={isOpeningAnkiCard}
                      openStatusMessage={ankiOpenStatusMessage}
                      errorMessage={ankiErrorMessage ?? undefined}
                      onUpdateDraft={updateAnkiDraft}
                      onOpen={openAnkiCard}
                      onClose={clearAnkiCard}
                    />
                  ) : (
                    <AIAnalysisPanel
                      analysis={sentenceAnalysis}
                      isAnalyzing={isAnalyzing}
                      errorMessage={analysisErrorMessage ?? undefined}
                      onClose={clearAnalysis}
                    />
                  )}
                </div>
              )}
            </div>
          </div>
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
      </React.Fragment>
  )
}

export default Learn;
