import React, {useCallback, useEffect, useMemo, useRef, useState} from "react";
import {useRouter} from "next/router";
import {NativeVideo} from "../components/VideoPlayer/NativeVideo";
import {YouTubeVideo} from "../components/VideoPlayer/YouTubeVideo";
import MiteiruDropzone from "../components/VideoPlayer/MiteiruDropzone";
import MeaningBox from "../components/Meaning/MeaningBox";
import {EnglishMeaning} from "../components/Meaning/EnglishMeaning";
import {hasEnglishTranslation, type EnglishSelection} from "../utils/englishDefinitions";
import {VideoController} from "../components/VideoPlayer/VideoController";
import Toast from "../components/VideoPlayer/Toast";
import {Sidebar} from "../components/VideoPlayer/Sidebar";
import useKeyBind from "../hooks/useKeyBind";
import useSubtitle from "../hooks/useSubtitle";
import useLoadFiles from "../hooks/useLoadFiles";
import useMenuDisplay from "../hooks/useMenuDisplay";
import useReadyPlayerCallback from "../hooks/useReadyPlayerCallback";
import useMiteiruToast from "../hooks/useMiteiruToast";
import useMeaning from "../hooks/useMeaning";
import Head from "next/head";
import {adjustTimeWithShift, getMiteiruAppName, getMiteiruVideoTitle, isLocalPath, isYoutube, SubtitleMode} from "../utils/utils";
import {activeLineIndicesAt, setGlobalSubtitleId, SubtitleContainer} from "../components/Subtitle/DataStructures";
import {useStoreData} from "../hooks/useStoreData";
import {lookupPauseStep} from "../utils/lookupPause";
import {rightClickSaveMessage} from "../utils/vocabSaveLevels";
import VideoTopBar from "../components/VideoPlayer/VideoTopBar";
import ShortcutSheet, {useShortcutSheetKey} from "../components/VideoPlayer/ShortcutSheet";
import useLastVideo from "../hooks/useLastVideo";
import useSaveLastVideo from "../hooks/useSaveLastVideo";
import {useYoutubeTitle} from "../hooks/useYoutubeTitle";
import {
  useVideoKeyboardControls,
  useVideoPlayingToggle,
  useVideoTimeChanger
} from "../hooks/useVideoController";
import {usePlayNextAfterEnd} from "../hooks/usePlayNextAfterEnd";
import {useIdleControls} from "../hooks/useIdleControls";
import useMiteiruTokenizer from "../hooks/useMiteiruTokenizer";
import useLearningState from "../hooks/useLearningState";
import usePauseAndRepeat from "../hooks/usePauseAndRepeat";
import useTranslationLinks from "../hooks/useTranslationLinks";
import useContentString from "../hooks/useContentString";
import useVocabSidebar from "../hooks/useVocabSidebar";
import VocabSidebar from "../components/VideoPlayer/VocabSidebar";
import {RIGHT_SIDEBAR_WIDTH, VOCAB_SIDEBAR_WIDTH} from "../components/VideoPlayer/SidebarShell";
import {useSubtitleMode} from "../hooks/useSubtitleMode";
import {SubtitleDisplay} from "../components/Subtitle/SubtitleDisplay";
import LyricsSearchModal from "../components/Lyrics/LyricsSearchModal";
import SubtitleSelectionModal from "../components/Utils/SubtitleSelectionModal";
import MediaTrackSelectionModal from "../components/Utils/MediaTrackSelectionModal";
import AudioTrackModal from "../components/Utils/AudioTrackModal";
import CommandPalette from "../components/Utils/CommandPallete";
import useWordOfTheDay from "../hooks/useWordOfTheDay";
import WordOfTheDay from "../components/WordOfTheDay/WordOfTheDay";
import useMediaAnalysis from "../hooks/useMediaAnalysis";
import useLiveCaptions from "../hooks/useLiveCaptions";
import {LiveCaptionOverlay} from "../components/Subtitle/LiveCaptionOverlay";
import {LiveCaptionControl} from "../components/Subtitle/LiveCaptionControl";
import {useMediaTrackSubtitleSelection} from "../hooks/useMediaTrackSubtitleSelection";
import {getFileNameFromPath, loadMediaPaths} from "../utils/mediaUtils";
import PlaybackFailedPanel from "../components/VideoPlayer/PlaybackFailedPanel";
import {analysisFailureMessage} from "../utils/toolSetup";
import {useYoutubeTranscription} from '../hooks/useYoutubeTranscription';
import {useSubtitleForecast} from '../hooks/useSubtitleForecast';
import {useUserDictionary} from '../hooks/useUserDictionary';
import {useSubtitleRetokenization} from '../hooks/useSubtitleRetokenization';
import {YoutubeTranscriptionControl} from '../components/VideoPlayer/YoutubeTranscriptionControl';
import {UserDictionaryPanel} from '../components/VideoPlayer/UserDictionaryPanel';
import {BoxTipsOverlay} from '../components/VideoPlayer/BoxTipsOverlay';
import {useAssistantOpenVideo} from '../hooks/useAssistantOpenVideo';
import {useAppControls} from '../hooks/useAppControls';
import {useCaptionControls} from '../hooks/useCaptionControls';
import {activeVideoLines, translationWord, waitForPlayer} from '../utils/videoAppControls';

function Video() {
  const {
    hasShownContent,
    getContentString,
    setExternalContent,
    getRubyContent,
    setRubyCopyContent
  } = useContentString();
  const {
    subtitleMode,
    setSubtitleMode
  } = useSubtitleMode();
  const {
    tokenizerMode,
    tokenizerModeLoaded,
    tokenizeMiteiru,
    lang,
    toneType,
    setToneType
  } = useMiteiruTokenizer();
  const {
    openDeepL,
    openGoogleTranslate
  } = useTranslationLinks(getContentString, lang);
  const {
    toastInfo,
    setToastInfo
  } = useMiteiruToast();
  const {
    readyCallback,
    metadata,
    player,
    clock
  } = useReadyPlayerCallback();

  const {
    showVocabSidebar,
    setShowVocabSidebar,
  } = useVocabSidebar();

  const {
    primarySub,
    setPrimarySub,
    secondarySub,
    setSecondarySub,
    primaryShift,
    setPrimaryShift,
    secondaryShift,
    setSecondaryShift,
    primaryStyling,
    setPrimaryStyling,
    secondaryStyling,
    setSecondaryStyling,
    showPrimarySub,
    setShowPrimarySub,
    showSecondarySub,
    setShowSecondarySub
  } = useSubtitle();
  const {
    getLearningStateClass,
    changeLearningState,
    setLearningLevel,
    setFrequencyPrimary,
    learningPercentage,
    setLearningPercentage,
    getLearningState,
    refreshTrigger,
    savedWords,
  } = useLearningState(lang);
  const {
    dailyWords,
    isLoading: isDailyWordsLoading,
    dateString,
    generateDailyWords
  } = useWordOfTheDay(lang, savedWords);
  // Right-click on a subtitle word changes its level; say what it did, since only its colour changes.
  const saveWordByRightClick = useCallback((content: string) => {
    const level = changeLearningState(content);
    if (level !== undefined) setToastInfo({message: rightClickSaveMessage(content, level), update: String(Date.now())});
  }, [changeLearningState, setToastInfo]);
  // Removing the primary subtitle (Subtitles… menu) also clears its word frequencies.
  const primaryCleared = primarySub.lines.length === 0;
  useEffect(() => {
    if (primaryCleared) setFrequencyPrimary(new Map());
  }, [primaryCleared, setFrequencyPrimary]);
  const {
    meaning,
    setMeaning: setPrimaryMeaning,
    undo: undoPrimary,
    canGoBack
  } = useMeaning();
  const [englishWord, setEnglishWord] = useState<EnglishSelection | null>(null);
  const setMeaning = useCallback((word: string) => {
    setEnglishWord(null);
    setPrimaryMeaning(word);
  }, [setPrimaryMeaning]);
  const undo = useCallback(() => {
    if (englishWord) setEnglishWord(null);
    else undoPrimary();
  }, [englishWord, undoPrimary]);
  useEffect(() => { setEnglishWord(null); }, [secondarySub, showSecondarySub]);
  const [pauseOnLookup, setPauseOnLookup] = useStoreData('video.pauseOnLookup', true);
  const {
    duration,
    deltaTime,
    changeTimeTo,
    enableSeeker,
    setEnableSeeker
  } = useVideoTimeChanger(player, clock, metadata);
  const {
    videoSrc,
    onLoadFiles,
    continueVideo,
    onVideoChangeHandler,
    reloadLastPrimarySubtitle,
    reloadLastSecondarySubtitle,
    loadPath,
    showSubtitleModal,
    pendingSubtitlePath,
    currentAppLanguage,
    handleSelectPrimary,
    handleSelectSecondary,
    handleCloseModal,
    subtitlePreprocessOptions,
    setSubtitlePreprocessOptions,
    setOriginalAss,
    loadEmbeddedSubtitle
  } = useLoadFiles(setToastInfo,
      primarySub, setPrimarySub,
      secondarySub, setSecondarySub,
      primaryStyling,
      tokenizeMiteiru, setEnableSeeker, changeTimeTo, player, lang, setFrequencyPrimary,
      toneType);
  const generatedAhead = useYoutubeTranscription({
    videoPath: videoSrc.path, openedVideo: videoSrc, lang, clock, player, primarySub, setPrimarySub,
    tokenizeMiteiru, forceSimplified: primaryStyling.forceSimplified, setFrequencyPrimary
  });
  const forecast = useSubtitleForecast({subtitle: primarySub, lang, clock, videoPath: videoSrc.path, shiftMs: primaryShift});
  const userDictionary = useUserDictionary(lang);
  useSubtitleRetokenization({subtitle: primarySub, enabled: forecast.dictionaryEnabled, aiRetokenizations: forecast.retokenizations, tokenizeMiteiru, clock, setFrequencyPrimary});
  const [showDictionary, setShowDictionary] = useState(false);
  const {
    showController,
    setShowController,
    showSidebar,
    setShowSidebar,
    showLyricsSearch,
    setShowLyricsSearch,
    showCommandPalette,
    setShowCommandPalette
  } = useMenuDisplay();
  // The top bar opens Settings straight on the AI tab; a new nonce makes the sidebar switch tab again.
  const [settingsRequest, setSettingsRequest] = useState<{tab: 'ai'; nonce: number}>();
  const openAiSettings = useCallback(() => {
    setSettingsRequest((old) => ({tab: 'ai', nonce: (old?.nonce ?? 0) + 1}));
    setShowSidebar(true);
  }, [setShowSidebar]);

  const {
    togglePlay,
    isPlaying,
    setIsPlaying
  } = useVideoPlayingToggle(player, metadata);

  const {
    mediaInfo,
    showTrackSelectionModal,
    showAudioTrackModal,
    handleTrackSelection,
    handleCloseTrackSelectionModal,
    openTrackSelectionModal,
    handleAudioTrackSkip,
    handleAudioTrackSelect,
    openAudioTrackModal,
    audioPickerReason,
    playingAudioIndex
  } = useMediaAnalysis(videoSrc.path, videoSrc);
  const liveCaptions = useLiveCaptions(lang);
  const visibleLiveCaption = liveCaptions.caption.trim();
  const hasVideo = Boolean(videoSrc.path && videoSrc.path !== '');
  const showPrimarySubtitle = useMemo(
      () => showPrimarySub && visibleLiveCaption.length === 0,
      [showPrimarySub, visibleLiveCaption]
  );
  const videoOptions = useMemo(() => ({
    muted: typeof window !== 'undefined' && window.__MITEIRU_START_MUTED__ === true,
    sources: [videoSrc]
  }), [videoSrc]);

  const handleMediaTrackSelection = useMediaTrackSubtitleSelection({
    videoPath: videoSrc.path,
    handleTrackSelection,
    handleCloseTrackSelectionModal,
    loadEmbeddedSubtitle,
    setToastInfo,
    languageName: currentAppLanguage
  });
  // A video an AI assistant asked for (main/mcp), opened with the captions it chose.
  useAssistantOpenVideo({
    ready: tokenizerModeLoaded && tokenizerMode !== '' && lang !== '',
    continueVideo,
    videoSource: videoSrc,
    handleMediaTrackSelection
  });
  const pendingSubtitleFileName = useMemo(
      () => getFileNameFromPath(pendingSubtitlePath),
      [pendingSubtitlePath]
  );
  // A YouTube video goes by its title, not the end of its link (watch?v=…).
  const youtubeTitle = useYoutubeTitle(videoSrc.path);
  const mediaFileName = useMemo(
      () => youtubeTitle ?? (isYoutube(videoSrc.path) ? 'YouTube video' : getFileNameFromPath(videoSrc.path)),
      [videoSrc.path, youtubeTitle]
  );
  const mediaVideoUrl = useMemo(
      () => isYoutube(videoSrc.path) ? videoSrc.path : undefined,
      [videoSrc.path]
  );
  // A failed AI batch pauses the tools until Retry, so say so where the learner is looking.
  const retryForecast = useRef(forecast.retry);
  retryForecast.current = forecast.retry;
  useEffect(() => {
    if (!forecast.error) return;
    setToastInfo({
      message: `AI study tools paused: ${forecast.error}`,
      update: String(Date.now()),
      action: {label: 'Retry', onPress: () => retryForecast.current()}
    });
  }, [forecast.error, setToastInfo]);
  useEffect(() => {
    if (!mediaVideoUrl) return;
    setToastInfo({
      message: 'YouTube captions load in the background.',
      update: String(Date.now()),
      action: {label: 'Choose subtitles', onPress: openTrackSelectionModal}
    });
  }, [mediaVideoUrl, openTrackSelectionModal, setToastInfo]);
  const {
    autoPause,
    setAutoPause,
    backToHead
  } = usePauseAndRepeat(showPrimarySubtitle ? primarySub : undefined, clock, primaryShift, setIsPlaying, changeTimeTo);

  const router = useRouter();
  const goHome = useCallback(() => router.push('/home'), [router]);
  const openFiles = useCallback(async () => {
    try {
      await loadMediaPaths(await window.miteiru.pickMediaFiles(), onLoadFiles, lang);
    } catch (error) {
      console.error('[video] opening files failed', error);
      setToastInfo({message: `Could not open the files: ${error.message}`, update: String(Date.now())});
    }
  }, [onLoadFiles, setToastInfo, lang]);

  // A short message for the settings panel (imports, styles).
  const notify = useCallback((message: string) => {
    setToastInfo({message, update: String(Date.now())});
  }, [setToastInfo]);

  // The tracks inside the video could not be read (no FFmpeg, usually): say so, and offer a subtitle file.
  // Once per analysis: a ref keeps the toast from coming back whenever the open function is rebuilt.
  const openFilesRef = useRef(openFiles);
  openFilesRef.current = openFiles;
  useEffect(() => {
    if (!mediaInfo.error) return;
    setToastInfo({
      message: analysisFailureMessage(mediaInfo.error),
      update: String(Date.now()),
      action: {label: 'Open a subtitle file', onPress: () => openFilesRef.current()}
    });
  }, [mediaInfo, setToastInfo]);

  // "Open a subtitle file instead…" in the subtitle picker: close it, then pick.
  const openSubtitleFileInstead = useCallback(() => {
    handleCloseTrackSelectionModal();
    openFiles();
  }, [handleCloseTrackSelectionModal, openFiles]);

  // mpv could not play this local file: a panel instead of a black screen. The reason is set when the
  // player itself couldn't start (no libmpv, for one), which no other file would fix either.
  const [failedPath, setFailedPath] = useState('');
  const [failureReason, setFailureReason] = useState('');
  const playbackFailed = hasVideo && failedPath === videoSrc.path;
  // Opening a file again (the same one too) is a retry: its earlier failure no longer stands.
  useEffect(() => {
    setFailedPath('');
  }, [videoSrc]);

  const commands = useKeyBind(setMeaning, setShowController, setShowSidebar, undo,
      setShowPrimarySub, setShowSecondarySub, primaryStyling, setPrimaryStyling,
      openDeepL, openGoogleTranslate, reloadLastPrimarySubtitle, reloadLastSecondarySubtitle,
      setShowVocabSidebar, getRubyContent, getContentString, setShowLyricsSearch, openFiles, currentAppLanguage);
  useVideoKeyboardControls(togglePlay, deltaTime, setPrimaryShift, setSecondaryShift,
      setToastInfo, backToHead, setIsPlaying, currentAppLanguage);
  usePlayNextAfterEnd(player, onVideoChangeHandler, setEnableSeeker, setIsPlaying);


  // Subtitles sit between the open side panels rather than under them (Subtitle reads these).
  useEffect(() => {
    const root = document.documentElement.style;
    root.setProperty('--subtitle-inset-left', showVocabSidebar ? VOCAB_SIDEBAR_WIDTH : '0px');
    root.setProperty('--subtitle-inset-right', showSidebar ? RIGHT_SIDEBAR_WIDTH : '0px');
  }, [showSidebar, showVocabSidebar]);
  useEffect(() => () => {
    document.documentElement.style.removeProperty('--subtitle-inset-left');
    document.documentElement.style.removeProperty('--subtitle-inset-right');
  }, []);

  const [showShortcuts, setShowShortcuts] = useState(false);
  const toggleShortcuts = useCallback(() => setShowShortcuts(old => !old), []);
  const closeShortcuts = useCallback(() => setShowShortcuts(false), []);
  useShortcutSheetKey(toggleShortcuts);
  const [showSubtitleMenu, setShowSubtitleMenu] = useState(false);
  const [showCaptionSettings, setShowCaptionSettings] = useState(false);

  // While a video plays, the controls fade out when the mouse rests; not while a panel or dialog is open.
  const lookupOpen = meaning !== '' || !!englishWord;
  const panelOpen = showSidebar || showVocabSidebar || showCommandPalette || lookupOpen ||
      showSubtitleModal || showLyricsSearch || showTrackSelectionModal || showAudioTrackModal ||
      showShortcuts || showSubtitleMenu || showDictionary || generatedAhead.isOpen ||
      liveCaptions.history.open || showCaptionSettings;
  const {controlsRef} = useIdleControls<HTMLDivElement>(hasVideo && Boolean(isPlaying), !panelOpen);

  // Looking up a word pauses the video, and closing the popup resumes it, but only if Miteiru paused it.
  const lookupState = useRef({wasOpen: false, pausedByUs: false});
  const lookupTime = meaning !== '' && showPrimarySubtitle ? clock.get() : undefined;
  // A styled sign and dialogue may be on screen together. Keep both available for lookup.
  const lookupTokens = lookupTime !== undefined
    ? activeLineIndicesAt(primarySub.lines, adjustTimeWithShift(lookupTime, primaryShift)).flatMap(i => {
        const content = primarySub.lines[i].content;
        return Array.isArray(content) ? content : [];
      })
    : undefined;
  const lookupTranslation = lookupTime !== undefined && showSecondarySub
    ? activeLineIndicesAt(secondarySub.lines, adjustTimeWithShift(lookupTime, secondaryShift))
        .map(i => secondarySub.lines[i].text).join('\n') || undefined
    : undefined;
  useEffect(() => {
    const step = lookupPauseStep({
      open: lookupOpen,
      wasOpen: lookupState.current.wasOpen,
      playing: hasVideo && Boolean(isPlaying),
      enabled: pauseOnLookup,
      pausedByUs: lookupState.current.pausedByUs
    });
    lookupState.current = {wasOpen: lookupOpen, pausedByUs: step.pausedByUs};
    if (step.pause) setIsPlaying(0);
    if (step.resume) setIsPlaying(1);
  }, [lookupOpen, hasVideo, isPlaying, pauseOnLookup, setIsPlaying]);

  // Local track choices pause the file. YouTube captions can be chosen while it keeps playing.
  useEffect(() => {
    if ((showTrackSelectionModal && !isYoutube(videoSrc.path)) || showAudioTrackModal) {
      setIsPlaying(0);
    }
  }, [showTrackSelectionModal, showAudioTrackModal, videoSrc.path, setIsPlaying]);

  // Once, when the first subtitle line shows: how to look a word up and how to save it.
  const [wordHintShown, setWordHintShown, wordHintLoaded] = useStoreData('hint.wordLookupShown', false);
  useEffect(() => {
    if (!wordHintLoaded || wordHintShown || !hasShownContent) return;
    setWordHintShown(true);
    setToastInfo({
      message: 'Click a word to look it up · Right-click to save it',
      update: String(Date.now()),
      duration: 9000
    });
  }, [wordHintLoaded, wordHintShown, hasShownContent, setWordHintShown, setToastInfo]);

  // Removing a subtitle can be undone from the toast that says it happened.
  const removeSubtitle = useCallback((slot: 'primary' | 'secondary') => {
    const toast = (message: string, restore: () => void) => setToastInfo({
      message,
      update: String(Date.now()),
      action: {label: 'Undo', onPress: restore}
    });
    if (slot === 'primary') {
      const removed = primarySub;
      const empty = new SubtitleContainer('');
      setPrimarySub(empty);
      setGlobalSubtitleId(empty.id);
      toast(`Removed the ${currentAppLanguage} subtitle`, () => {
        setPrimarySub(removed);
        setGlobalSubtitleId(removed.id);
        setFrequencyPrimary(removed.frequency);
      });
    } else {
      const removed = secondarySub;
      setSecondarySub(new SubtitleContainer(''));
      toast('Removed the translation', () => setSecondarySub(removed));
    }
  }, [primarySub, secondarySub, setPrimarySub, setSecondarySub, setFrequencyPrimary, setToastInfo, currentAppLanguage]);
  const removePrimarySubtitle = useCallback(() => removeSubtitle('primary'), [removeSubtitle]);
  const removeSecondarySubtitle = useCallback(() => removeSubtitle('secondary'), [removeSubtitle]);

  // Continue watching: the last video is saved while this page is open, and offered on the Watch page.
  const {last: lastVideo, loaded: lastVideoLoaded} = useLastVideo();
  // The path whose own playback has started. Comparing paths (not a flag reset in an effect) means the
  // render right after a path change already counts as "not started", while the clock still holds the
  // previous video's time.
  const [startedPath, setStartedPath] = useState('');
  useEffect(() => {
    if (metadata > 0) setStartedPath(videoSrc.path);
    // Only a new load of metadata marks the current path as started.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metadata]);
  const videoStarted = startedPath === videoSrc.path;
  useSaveLastVideo({
    path: videoSrc.path,
    title: mediaFileName,
    primarySubtitle: primarySub.path,
    secondarySubtitle: secondarySub.path,
    primaryOriginalAss: Boolean(primarySub.ass),
    secondaryOriginalAss: Boolean(secondarySub.ass),
    clock,
    durationMs: duration,
    playing: hasVideo && Boolean(isPlaying),
    started: videoStarted
  });
  const continueLastVideo = useCallback(() => {
    if (lastVideo) return continueVideo(lastVideo);
  }, [lastVideo, continueVideo]);
  // "Continue" on Home, and "Back to Video" on Study a text, arrive here as /video?continue=1.
  const continueHandled = useRef(false);
  const continueRequested = router.isReady && router.query.continue === '1';
  useEffect(() => {
    if (!continueRequested || !lastVideoLoaded || tokenizerMode === '' || lang === '' || continueHandled.current) return;
    continueHandled.current = true;
    router.replace('/video', undefined, {shallow: true});
    if (lastVideo && !hasVideo) continueVideo(lastVideo);
  }, [continueRequested, lastVideoLoaded, lastVideo, tokenizerMode, lang, hasVideo, continueVideo, router]);

  const languageReady = tokenizerModeLoaded && !!lang;
  const ready = hasVideo && !!player && videoStarted && !playbackFailed;
  const seekable = ready && enableSeeker && Number.isFinite(duration) && duration > 0;
  const secondaryVisible = showSecondarySub && subtitleMode !== SubtitleMode.Karaoke;
  const translation = () => activeVideoLines(secondarySub.lines, clock.get(), secondaryShift, secondaryVisible);
  const observedTime = () => player.observedTime ? player.observedTime() : player.currentTime();
  const play = async (playing: boolean) => {
    setIsPlaying(playing ? 1 : 0);
    await waitForPlayer(() => player.paused() !== playing);
  };
  const paidTools = forecast.hasApiKey && (forecast.tipsEnabled || forecast.dictionaryEnabled);
  const paidNotice = paidTools || generatedAhead.enabled
    ? 'AI study tools are on. Continuing can send media or subtitles to a paid service. Proceed?' : undefined;
  const pickerNotice = ['Open the native file picker? You choose which video or subtitles to load.', paidNotice]
    .filter(Boolean).join(' ');
  // The popup registers its controls before the lookup-pause effect runs for the first time.
  const willPauseForLookup = lookupOpen && !lookupState.current.wasOpen && pauseOnLookup && hasVideo && !!isPlaying;
  const resumeConsent = lookupState.current.pausedByUs || willPauseForLookup ? paidNotice : undefined;
  useAppControls({
    scope: 'video',
    state: {
      language: lang, languageReady, hasVideo, title: hasVideo ? mediaFileName : null, ready,
      playbackFailed, durationSeconds: ready && Number.isFinite(duration) ? duration / 1000 : null,
      get playing() { return ready && !player.paused(); },
      get seconds() { return ready ? clock.get() : null; },
      get playerSeconds() { return ready ? observedTime() : null; },
      controller: showController, settingsOpen: showSidebar, wordsOpen: showVocabSidebar, lookup: meaning || null,
      audioTrack: mediaInfo.audioTracks.length ? playingAudioIndex : null, subtitleMenu: showSubtitleMenu,
      subtitleMode: SubtitleMode[subtitleMode], autoPause, pauseOnLookup, learningStyle: Boolean(primaryStyling.learning),
      get primary() {
        return {count: primarySub.lines.length, enabled: showPrimarySub, shiftMs: primaryShift,
          active: activeVideoLines(primarySub.lines, clock.get(), primaryShift, showPrimarySubtitle)};
      },
      get secondary() {
        return {count: secondarySub.lines.length, enabled: showSecondarySub, shiftMs: secondaryShift, active: translation()};
      },
      dailyWords: !hasVideo && !isDailyWordsLoading ? dailyWords.map(({word, level}) => ({word, level})) : [],
      liveCaptions: {supported: liveCaptions.supported, running: liveCaptions.running, starting: liveCaptions.starting},
      paidTools, generatingSubtitles: generatedAhead.enabled,
    },
    actions: {
      study: languageReady && {label: 'Open Study a text', leavesPage: true, run: () => router.push('/learn')},
      flash: languageReady && {label: 'Open Flashcards', leavesPage: true, run: () => router.push('/flash')},
      openFiles: languageReady && {label: 'Ask the learner to choose video or subtitle files in Miteiru', run: openFiles,
        confirm: pickerNotice},
      continue: languageReady && !hasVideo && !!lastVideo && {
        label: 'Continue the last video', run: continueLastVideo, confirm: paidNotice,
      },
      play: ready && {label: 'Play', run: () => play(true), confirm: paidNotice},
      pause: ready && {label: 'Pause', run: () => play(false)},
      seek: seekable && {label: 'Seek to a position in seconds', confirm: paidNotice,
        args: {seconds: {type: 'number', minimum: 0, maximum: duration / 1000}},
        run: async ({seconds}) => {
          if (clock.isPreviewing()) throw new Error('The learner is using the seek bar.');
          changeTimeTo(seconds);
          await waitForPlayer(() => {
            const observed = observedTime();
            return observed !== null && Math.abs(observed - seconds) < (player.paused() ? 0.25 : 1);
          });
        }},
      repeat: seekable && showPrimarySubtitle && !primaryCleared && {
        label: 'Repeat the current subtitle line', confirm: paidNotice, run: () => {
          if (!activeLineIndicesAt(primarySub.lines, adjustTimeWithShift(clock.get(), primaryShift)).length) {
            throw new Error('No subtitle line is active.');
          }
          backToHead();
          return play(true);
        }},
      step: seekable && isLocalPath(videoSrc.path) && !isYoutube(videoSrc.path) && {
        label: 'Play a neighboring video in this folder', args: {direction: {type: 'string', enum: ['next', 'previous']}},
        confirm: 'Open a neighboring video and its matching subtitles from this folder?' + (paidNotice ? ' ' + paidNotice : ''),
        run: async ({direction}) => {
          setEnableSeeker(false);
          if (!await onVideoChangeHandler(direction === 'next' ? 1 : -1)) throw new Error('No video in that direction.');
        }},
      controller: hasVideo && {label: 'Show or hide playback controls', args: {show: {type: 'boolean'}},
        run: ({show}) => setShowController(show)},
      subtitles: hasVideo && {label: 'Open the Subtitles menu', run: () => setShowSubtitleMenu(true)},
      showSubtitle: {label: 'Show or hide a subtitle', args: {
        slot: {type: 'string', enum: ['primary', 'secondary']}, show: {type: 'boolean'},
      }, run: ({slot, show}) => (slot === 'primary' ? setShowPrimarySub : setShowSecondarySub)(show)},
      shift: {label: 'Set subtitle timing in milliseconds. Positive values delay the subtitle.', confirm: paidNotice, args: {
        slot: {type: 'string', enum: ['primary', 'secondary']}, milliseconds: {type: 'integer', minimum: -3600000, maximum: 3600000},
      }, run: ({slot, milliseconds}) => (slot === 'primary' ? setPrimaryShift : setSecondaryShift)(milliseconds)},
      lookup: languageReady && !lookupOpen && {label: 'Open the word popup in the study language',
        args: {word: {type: 'string', maxLength: 120}}, run: ({word}) => {
          if (!word.trim()) throw new Error('Enter a word to look up.');
          setMeaning(word.trim());
        }},
      english: !lookupOpen && secondaryVisible && hasEnglishTranslation(secondarySub.path, secondarySub.lines) && {
        label: 'Look up a word in the visible English translation', args: {word: {type: 'string', maxLength: 120}},
        run: ({word}) => setEnglishWord(translationWord(translation(), word)),
      },
      shortcuts: {label: 'Open keyboard shortcuts', run: () => setShowShortcuts(true)},
      commands: {label: 'Search video commands', run: () => setShowCommandPalette(true)},
      dictionary: languageReady && {label: 'Open your dictionary', run: () => setShowDictionary(true)},
      lyrics: hasVideo && {label: 'Open lyrics search', run: () => setShowLyricsSearch(true),
        confirm: isYoutube(videoSrc.path) ? 'Open lyrics search and request the video title from YouTube?' : undefined},
      captionSettings: liveCaptions.supported && {label: 'Open live caption settings', run: () => setShowCaptionSettings(true)},
      captionHistory: liveCaptions.supported && {label: 'Show caption history in Miteiru', run: () => liveCaptions.history.setOpen(true),
        confirm: 'Show your live caption history in Miteiru?'},
    },
  });
  useCaptionControls(liveCaptions, showCaptionSettings, true);
  // Keep microphone and application choices and transcript contents in the window.
  useAppControls(showCaptionSettings || liveCaptions.history.open ? {
    scope: 'captionPanel', modal: true, state: {panel: showCaptionSettings ? 'settings' : 'history'},
    actions: {close: {label: 'Close live caption panel', run: () => {
      setShowCaptionSettings(false);
      liveCaptions.history.setOpen(false);
    }}},
  } : null);

  return (
      <React.Fragment>
        <Head>
          <title>{hasVideo
              ? getMiteiruVideoTitle(videoSrc.path, primarySub.path, secondarySub.path, youtubeTitle ?? undefined)
              : `${getMiteiruAppName()} - Watch`}</title>
        </Head>
        <div>
          <Toast info={toastInfo}/>
          {hasVideo && <VideoTopBar
              onHome={goHome}
              onOpenFiles={openFiles}
              pickerNotice={pickerNotice}
              onShowMyWords={() => setShowVocabSidebar(old => !old)}
              onShowShortcuts={toggleShortcuts}
              subtitleMenuOpen={showSubtitleMenu}
              setSubtitleMenuOpen={setShowSubtitleMenu}
              canChooseTracks={mediaInfo.subtitleTracks.length > 0 || isYoutube(videoSrc.path)}
              isYoutube={isYoutube(videoSrc.path)}
              onChooseTracks={openTrackSelectionModal}
              canChooseAudio={mediaInfo.audioTracks.length > 1 && !isYoutube(videoSrc.path)}
              onChooseAudio={openAudioTrackModal}
              languageName={currentAppLanguage}
              hasPrimarySubtitle={primarySub.lines.length > 0}
              hasSecondarySubtitle={secondarySub.lines.length > 0}
              onRemovePrimary={removePrimarySubtitle}
              onRemoveSecondary={removeSecondarySubtitle}
              onOpenAiSettings={openAiSettings}
              aiActive={forecast.tipsEnabled || forecast.dictionaryEnabled || generatedAhead.enabled}
              onGenerateAhead={isYoutube(videoSrc.path) ? generatedAhead.open : undefined}
              learningStyleEnabled={Boolean(primaryStyling.learning)}
              onLearningStyleChange={(enabled) => setPrimaryStyling({...primaryStyling, learning: enabled})}/>}
          <BoxTipsOverlay key={videoSrc.path} tips={forecast.tips} clock={clock} enabled={forecast.tipsEnabled} shiftMs={primaryShift}
                          placement={primaryStyling.positionFromTop ? "middle" : "top"}/>
          {englishWord && <EnglishMeaning selection={englishWord} onClose={() => setEnglishWord(null)} resumeConsent={resumeConsent}/>}
          <MeaningBox meaning={meaning} setMeaning={setMeaning} tokenizeMiteiru={tokenizeMiteiru}
                      contextTokens={lookupTokens?.length ? lookupTokens : undefined}
                      contextTranslation={lookupTranslation}
                      hskEnabled={Boolean(primaryStyling.mandarinHsk)}
                      lang={lang} setLearningLevel={setLearningLevel}
                      getLearningState={getLearningState}
                      onBack={canGoBack ? undo : null}
                      showCloseButton resumeConsent={resumeConsent}
                      sentenceCopyKey="C"
                      sidebarInsets={{
                        left: showVocabSidebar ? VOCAB_SIDEBAR_WIDTH : "0",
                        right: showSidebar ? RIGHT_SIDEBAR_WIDTH : "0",
                      }}/>

          {!hasVideo && !isDailyWordsLoading && (
            <WordOfTheDay
                dailyWords={dailyWords}
                dateString={dateString}
                lang={lang}
                setMeaning={setMeaning}
                tokenizeMiteiru={tokenizeMiteiru}
                onRefresh={generateDailyWords}
                onOpenFiles={openFiles}
                onHome={goHome}
                lastVideo={lastVideo}
                onContinue={continueLastVideo}
            />
          )}

          {!hasVideo && isDailyWordsLoading && (
            <div className="flex flex-col items-center justify-center min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100">
              <div className="text-center p-8 bg-white rounded-xl shadow-lg border-2 border-blue-200">
                <div className="text-6xl mb-4">⏳</div>
                <h2 className="text-2xl font-bold text-gray-800 mb-2">Loading Word of the Day...</h2>
                <p className="text-gray-600">{dateString}</p>
              </div>
            </div>
          )}

          {hasVideo && (
            // Local files play in libmpv. YouTube does too when yt-dlp finds its streams, and in the
            // YouTube embed otherwise.
            videoSrc.type === 'video/youtube'
                ? <YouTubeVideo options={videoOptions} onReady={readyCallback} clock={clock}/>
                : <NativeVideo options={videoOptions} onReady={readyCallback} clock={clock}
                               onError={(_seconds, reason) => {
                                 setFailedPath(videoSrc.path);
                                 setFailureReason(reason ?? '');
                               }}/>
          )}
          {playbackFailed && <PlaybackFailedPanel fileName={mediaFileName} reason={failureReason} onTryAnother={openFiles}/>}

          <div>
            <SubtitleDisplay
                videoPath={videoSrc.path}
                // Primary subtitle props
                showPrimarySub={showPrimarySubtitle}
                setMeaning={setMeaning}
                clock={clock}
                primarySub={primarySub}
                primaryShift={primaryShift}
                primaryStyling={primaryStyling}
                getLearningStateClass={getLearningStateClass}
                changeLearningState={saveWordByRightClick}
                setExternalContent={setExternalContent}
                setRubyCopyContent={setRubyCopyContent}

                // Secondary subtitle props
                onEnglishWord={setEnglishWord}
                showSecondarySub={showSecondarySub}
                secondarySub={secondarySub}
                secondaryShift={secondaryShift}
                secondaryStyling={secondaryStyling}

                // Mode
                subtitleMode={subtitleMode}
            />
            <LiveCaptionOverlay
                caption={liveCaptions.caption}
                localVideo={!!liveCaptions.source && liveCaptions.source.options.kind !== "windows"}
                subtitleStyling={primaryStyling}
                lang={lang}
                tokenizeMiteiru={tokenizeMiteiru}
                setMeaning={setMeaning}
                getLearningStateClass={getLearningStateClass}
                changeLearningState={saveWordByRightClick}
                setExternalContent={setExternalContent}
                setRubyCopyContent={setRubyCopyContent}
            />
          </div>
          <LiveCaptionControl
              className={liveCaptions.running ? '' : 'autohide'}
              supported={liveCaptions.supported}
              running={liveCaptions.running}
              starting={liveCaptions.starting}
              state={liveCaptions.state}
              error={liveCaptions.error}
              history={liveCaptions.history}
              floating={liveCaptions.floating}
              floatingFont={liveCaptions.floatingFont}
              sharing={liveCaptions.sharing}
              source={liveCaptions.source}
              settingsOpen={showCaptionSettings}
              onSettingsOpenChange={setShowCaptionSettings}
              debugMessages={liveCaptions.debugMessages}
              refreshIntervalMs={liveCaptions.refreshIntervalMs}
              onRefreshIntervalChange={liveCaptions.setRefreshIntervalMs}
              onToggle={liveCaptions.toggle}
          />
          <div className={"autohide flex flex-col justify-end bottom-0 z-[15] fixed"} ref={controlsRef}>
            {hasVideo && player && <VideoController
                isPlaying={isPlaying}
                duration={duration}
                changeTimeTo={changeTimeTo}
                deltaTime={deltaTime}
                togglePlay={togglePlay}
                player={player}
                clock={clock}
                showController={showController}
                setShowSidebar={setShowSidebar}
                enableSeeker={enableSeeker}
                setEnableSeeker={setEnableSeeker}
                onVideoChangeHandler={onVideoChangeHandler}
                canStepVideos={isLocalPath(videoSrc.path) && !isYoutube(videoSrc.path)}
                backToHead={backToHead}
                primaryLines={primarySub.lines}
                tipRanges={forecast.tipsEnabled ? forecast.tips : undefined}
                primaryShift={primaryShift}/>}
          </div>
          {tokenizerMode !== '' && <MiteiruDropzone onDrop={onLoadFiles} deltaTime={deltaTime} lang={lang}/>}
        </div>

        <LyricsSearchModal
            isOpen={showLyricsSearch}
            onClose={() => setShowLyricsSearch(false)}
            videoSrc={videoSrc}
            onLyricsDownloaded={loadPath}
        />
        <SubtitleSelectionModal
            isOpen={showSubtitleModal}
            paidNotice={paidNotice}
            onClose={handleCloseModal}
            onSelectPrimary={handleSelectPrimary}
            onSelectSecondary={handleSelectSecondary}
            fileName={pendingSubtitleFileName}
            currentAppLanguage={currentAppLanguage}
            preprocessOptions={subtitlePreprocessOptions}
            onPreprocessOptionsChange={setSubtitlePreprocessOptions}
        />
        <UserDictionaryPanel isOpen={showDictionary} onClose={() => setShowDictionary(false)} dictionary={userDictionary}
          languageName={currentAppLanguage}/>
        <YoutubeTranscriptionControl isOpen={generatedAhead.isOpen} onClose={generatedAhead.close}
          onStart={() => {setShowPrimarySub(true); generatedAhead.start();}} onStop={generatedAhead.stop} onRetry={generatedAhead.retry}
          enabled={generatedAhead.enabled} state={generatedAhead.state} hasApiKey={generatedAhead.hasApiKey}
          asrModel={generatedAhead.asrModel} setAsrModel={generatedAhead.setAsrModel} asrModelOptions={generatedAhead.asrModelOptions}/>
        <MediaTrackSelectionModal
            isOpen={showTrackSelectionModal}
            paidNotice={paidNotice}
            pickerNotice={pickerNotice}
            onClose={handleCloseTrackSelectionModal}
            onConfirm={handleMediaTrackSelection}
            fileName={mediaFileName}
            subtitleTracks={mediaInfo.subtitleTracks}
            currentAppLanguage={currentAppLanguage}
            appLanguageCode={lang}
            videoUrl={mediaVideoUrl}
            onOpenSubtitleFile={openSubtitleFileInstead}
        />
        <AudioTrackModal
            isOpen={showAudioTrackModal}
            onClose={handleAudioTrackSkip}
            onSelect={handleAudioTrackSelect}
            fileName={mediaFileName}
            audioTracks={mediaInfo.audioTracks}
            appLanguageCode={lang}
            mode={audioPickerReason}
            currentIndex={playingAudioIndex}
        />
        <CommandPalette
            showCommandPalette={showCommandPalette}
            setShowCommandPalette={setShowCommandPalette}
            commands={commands}
        />
        <Sidebar showSidebar={showSidebar} setShowSidebar={setShowSidebar}
                 paidNotice={paidNotice}
                 primarySub={primarySub}
                 primaryStyling={primaryStyling}
                 setPrimaryStyling={setPrimaryStyling}
                 secondaryStyling={secondaryStyling}
                 setSecondaryStyling={setSecondaryStyling}
                 autoPause={autoPause}
                 setAutoPause={setAutoPause}
                 learningPercentage={learningPercentage}
                 setLearningPercentage={setLearningPercentage} lang={lang} toneType={toneType}
                 tokenizeMiteiru={tokenizeMiteiru}
                 setToneType={setToneType} subtitleMode={subtitleMode}
                 setSubtitleMode={setSubtitleMode}
                 setShowLyricsSearch={setShowLyricsSearch}
                 pauseOnLookup={pauseOnLookup}
                 setPauseOnLookup={setPauseOnLookup}
                 secondarySub={secondarySub}
                 setOriginalAss={setOriginalAss}
                 primaryShift={primaryShift} setPrimaryShift={setPrimaryShift}
                 secondaryShift={secondaryShift} setSecondaryShift={setSecondaryShift}
                 languageName={currentAppLanguage}
                 notify={notify}
                 requestedTab={settingsRequest}
                 forecast={forecast}
                 dictionaryCount={userDictionary.entries.length}
                 onOpenDictionary={() => setShowDictionary(true)}/>
        <ShortcutSheet isOpen={showShortcuts} onClose={closeShortcuts} languageName={currentAppLanguage}/>
        <VocabSidebar
            showVocabSidebar={showVocabSidebar}
            setShowVocabSidebar={setShowVocabSidebar}
            lang={lang}
            setMeaning={setMeaning}
            tokenizeMiteiru={tokenizeMiteiru}
            refreshTrigger={refreshTrigger}
            languageLoaded={tokenizerModeLoaded}
        />
      </React.Fragment>
  );
}

export default Video
