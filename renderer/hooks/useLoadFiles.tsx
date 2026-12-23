import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  isCurrentSubtitle,
  Line,
  setGlobalSubtitleId,
  SubtitleContainer
} from "../components/Subtitle/DataStructures";
import {isAssFile, type SubtitlePreprocessOptions} from "../types/subtitlePreprocess";
import {v4 as uuidv4} from 'uuid';
import {TOAST_TIMEOUT} from "../components/VideoPlayer/Toast";
import {isDomainUri, isLocalPath, isSubtitle, isVideo, isYoutube} from "../utils/utils";
import {findPositionDeltaInFolder} from "../utils/folderUtils";
import {useSerialRunner} from "./useSerialRunner";
import {isLearningSubtitleLanguage} from "../components/Subtitle/subtitleLanguageSupport";
import {
  buildVideoSource,
  getLanguageDisplayName,
  isMiteiruTempSubtitle,
  knownSubtitleTarget,
  matchingSubtitleForVideo,
  normalizeDroppedPath,
  NOT_YOUTUBE_LINK_MESSAGE,
  subtitleSuffixAfterVideo,
  type SubtitleTarget,
  unsupportedFileMessage
} from "../utils/mediaUtils";
import {mainSubtitleName, TRANSLATION_NAME} from "../utils/subtitleLabels";
import {videoConstants} from "../utils/constants";
import {findCachedYoutubeLyricsPath} from "../utils/lyricsUtils";
import {filePathOf, type LastVideo} from "../utils/continueWatching";

const DEFAULT_SUBTITLE_PREPROCESS_OPTIONS: SubtitlePreprocessOptions = {
  titleCaseAllCaps: true
};

const useLoadFiles = (setToastInfo, primarySub, setPrimarySub,
                      secondarySub, setSecondarySub,
                      primaryStyling,
                      tokenizeMiteiru, setEnableSeeker, changeTimeTo, player, lang, setFrequencyPrimary,
                      toneType) => {
  const [videoSrc, setVideoSrc] = useState({
    src: '',
    type: '',
    path: ''
  });
  const runSerially = useSerialRunner();
  // The language being learned by name ("Japanese"): the main subtitle is called after it.
  const currentAppLanguage = useMemo(() => getLanguageDisplayName(lang), [lang]);
  const mainName = mainSubtitleName(currentAppLanguage);
  // Where a video opened by "Continue watching" starts; used once, when that video's metadata loads.
  const pendingStart = useRef<{ path: string; seconds: number } | null>(null);

  // Counts the videos opened. A load that began for an earlier one (a slow subtitle, a step's later subtitles)
  // checks it and gives up rather than land on the video that replaced it.
  const loadGeneration = useRef(0);
  // True from the moment a next/previous step starts until its video and subtitles are all loaded, so the
  // step buttons stay off for that whole time.
  const stepping = useRef(false);

  const [lastPrimarySubPath, setLastPrimarySubPath] = useState([{path: ''}]);
  const [lastSecondarySubPath, setLastSecondarySubPath] = useState([{path: ''}]);
  
  // Ask before parsing. A single drop can contain two ASS files with different style choices.
  const [pendingPaths, setPendingPaths] = useState<string[]>([]);
  const pendingSubtitlePath = pendingPaths[0] ?? '';
  const [subtitlePreprocessOptions, setSubtitlePreprocessOptions] = useState<SubtitlePreprocessOptions>(DEFAULT_SUBTITLE_PREPROCESS_OPTIONS);
  // Reloads and the next episode keep each slot's own choices.
  const slotRevision = useRef({primary: 0, secondary: 0});
  const slotPreprocessOptions = useRef<Partial<Record<SubtitleTarget, SubtitlePreprocessOptions>>>({});
  // Helper functions
  const resetSub = useCallback((subSetter) => {
    subSetter(new SubtitleContainer(''));
  }, []);

  const showToast = useCallback((message: string) => {
    setToastInfo({
      message,
      update: uuidv4()
    });
  }, [setToastInfo]);

  const isLearningLanguage = useCallback(isLearningSubtitleLanguage, []);

  const createSubtitleContainer = useCallback(async (filePath: string, preprocessOptions: SubtitlePreprocessOptions = DEFAULT_SUBTITLE_PREPROCESS_OPTIONS) => {
    // The sentence-case copy is SRT, so original ASS must always read the source.
    const originalAss = isAssFile(filePath) && preprocessOptions.originalAss === true;
    const subtitlePath = !originalAss && preprocessOptions.titleCaseAllCaps
      ? await window.miteiru.preprocessSubtitleCapitalization(filePath)
      : filePath;

    const tmpSub = await SubtitleContainer.create(subtitlePath, lang, primaryStyling.forceSimplified, originalAss);
    if (!tmpSub) {
      throw new Error(`Subtitle parser returned no data for: ${subtitlePath}`);
    }
    // The subtitle is named after the user's file (window title), not the sentence-case copy it was read from.
    tmpSub.path = filePath;
    return tmpSub;
  }, [lang, primaryStyling.forceSimplified]);

  const playerRef = useRef(player);
  playerRef.current = player;
  const processSubtitleForLearning = useCallback(async (tmpSub) => {
    try {
      // Read the player when asked: it may not exist yet when preparation starts.
      await tmpSub.adjustForLearning(tokenizeMiteiru, () => (playerRef.current?.currentTime() ?? 0) * 1000);

      // A newer subtitle may have replaced this one while it was processing.
      if (!isCurrentSubtitle(tmpSub.id)) return;
      setFrequencyPrimary(tmpSub.frequency);
      showToast('Subtitles ready: click any word');
    } catch (error) {
      console.error('Error processing subtitle:', error);
      if (isCurrentSubtitle(tmpSub.id)) {
        showToast(`Couldn't get the ${currentAppLanguage} subtitles ready: ${error.message}`);
      }
    }
  }, [tokenizeMiteiru, setFrequencyPrimary, showToast, currentAppLanguage]);

  const loadSubtitleAsPrimary = useCallback((tmpSub, sourcePath) => {
    setPrimarySub(tmpSub);
    setLastPrimarySubPath([{path: sourcePath}]);
    setGlobalSubtitleId(tmpSub.id);
    // Until this subtitle is analysed, the previous one's frequent words must not be highlighted.
    setFrequencyPrimary(new Map());

    showToast(`${mainName} loaded`);

    if (isLearningLanguage(tmpSub.language)) {
      processSubtitleForLearning(tmpSub);
    }
  }, [setPrimarySub, showToast, isLearningLanguage, processSubtitleForLearning, setFrequencyPrimary, mainName]);

  const loadSubtitleAsSecondary = useCallback((tmpSub, sourcePath) => {
    setSecondarySub(tmpSub);
    setLastSecondarySubPath([{path: sourcePath}]);
    
    showToast(`${TRANSLATION_NAME} loaded`);
  }, [setSecondarySub, showToast]);

  const loadIntoSlot = useCallback(async (filePath: string, target: SubtitleTarget,
      options: SubtitlePreprocessOptions = DEFAULT_SUBTITLE_PREPROCESS_OPTIONS) => {
    const generation = loadGeneration.current;
    const revision = ++slotRevision.current[target];
    const current = () => generation === loadGeneration.current && revision === slotRevision.current[target];
    const progress = setInterval(() => {
      if (current()) showToast('Still loading subtitle, please wait!');
    }, TOAST_TIMEOUT);
    try {
      const subtitle = await createSubtitleContainer(filePath, options);
      if (!current()) return;
      slotPreprocessOptions.current[target] = options;
      if (target === 'primary') loadSubtitleAsPrimary(subtitle, filePath);
      else loadSubtitleAsSecondary(subtitle, filePath);
    } catch (error) {
      if (current()) showToast(`Failed to load subtitle: ${error.message}`);
    } finally {
      clearInterval(progress);
    }
  }, [createSubtitleContainer, loadSubtitleAsPrimary, loadSubtitleAsSecondary, showToast]);

  const setOriginalAss = useCallback((target: SubtitleTarget, originalAss: boolean) => {
    const path = target === 'primary' ? primarySub.path : secondarySub.path;
    if (!path || !isAssFile(path)) return;
    return loadIntoSlot(path, target, {...slotPreprocessOptions.current[target], originalAss});
  }, [primarySub.path, secondarySub.path, loadIntoSlot]);

  const tryAutoLoadYoutubeLyrics = useCallback(async (videoPath: string) => {
    try {
      const lyricsPath = await findCachedYoutubeLyricsPath(videoPath, window.miteiru);
      if (!lyricsPath) {
        return;
      }
      console.log(`[useLoadFiles] Auto-loading cached YouTube lyrics: ${lyricsPath}`);
      await loadIntoSlot(lyricsPath, 'primary');
    } catch (error) {
      console.error('[useLoadFiles] Failed to auto-load YouTube lyrics:', error);
    }
  }, [loadIntoSlot]);

  const prevToneTypeRef = useRef(toneType);
  const prevForceSimplifiedRef = useRef(primaryStyling.forceSimplified);
  useEffect(() => {
    const toneChanged = prevToneTypeRef.current !== toneType;
    const simplifiedChanged = prevForceSimplifiedRef.current !== primaryStyling.forceSimplified;
    prevToneTypeRef.current = toneType;
    prevForceSimplifiedRef.current = primaryStyling.forceSimplified;
    if (!toneChanged && !simplifiedChanged) return;

    // A slot with no subtitle in it (removed, or the video changed) has nothing to reload.
    const primaryPath = primarySub.path ? lastPrimarySubPath[0]?.path : '';
    const secondaryPath = secondarySub.path ? lastSecondarySubPath[0]?.path : '';
    if (primaryPath) {
      loadIntoSlot(primaryPath, 'primary', slotPreprocessOptions.current.primary);
    }
    if (secondaryPath) {
      loadIntoSlot(secondaryPath, 'secondary', slotPreprocessOptions.current.secondary);
    }
  }, [toneType, primaryStyling.forceSimplified, lastPrimarySubPath, lastSecondarySubPath, primarySub.path,
    secondarySub.path, loadIntoSlot]);

  useEffect(() => {
    Line.removeHearingImpairedFlag = primaryStyling.removeHearingImpaired
  }, [primaryStyling.removeHearingImpaired])

  const loadVideoFile = useCallback((currentPath: string, pathUri: string) => {
    const source = buildVideoSource(currentPath, pathUri);
    console.log('[video-load] source created', {
      currentPath,
      pathUri,
      source
    });
    loadGeneration.current += 1;
    setVideoSrc(source);
    resetSub(setPrimarySub);
    resetSub(setSecondarySub);
    // The old subtitle's word analysis stops, and its files are not reloaded onto this video.
    setGlobalSubtitleId('');
    setFrequencyPrimary(new Map());
    setLastPrimarySubPath([{path: ''}]);
    setLastSecondarySubPath([{path: ''}]);
    // A "Load subtitle as…" question still open belongs to the previous video; a subtitle that
    // comes with this one (loaded after it) asks again.
    setPendingPaths([]);
    setSubtitlePreprocessOptions(DEFAULT_SUBTITLE_PREPROCESS_OPTIONS);
  }, [resetSub, setPrimarySub, setSecondarySub, setFrequencyPrimary]);

  const loadSubtitleFile = useCallback(async (path: string, target?: SubtitleTarget, originalAss?: boolean) => {
    // Even a manually picked show.en.ass needs a style choice. Automatically paired files,
    // episode steps and reloads already have a target and remain prompt-free.
    const slot = isAssFile(path) && !isMiteiruTempSubtitle(path)
      ? target : knownSubtitleTarget(path, lang, videoConstants.englishLang, target);
    if (!slot) {
      setPendingPaths(paths => [...paths, path]);
      return;
    }
    const options = slotPreprocessOptions.current[slot] ?? DEFAULT_SUBTITLE_PREPROCESS_OPTIONS;
    await loadIntoSlot(path, slot, originalAss === undefined ? options : {...options, originalAss});
  }, [lang, loadIntoSlot]);

  const onLoadFiles = useCallback((acceptedFiles) => runSerially(async () => {
    try {
      // A subtitle queued for a video that has since been replaced is dropped.
      const forGeneration = acceptedFiles[0]?.forGeneration;
      if (forGeneration !== undefined && forGeneration !== loadGeneration.current) return;

      const droppedPath = await acceptedFiles[0]?.path;
      if (!droppedPath) {
        console.error('[file-load] dropped file has no filesystem path', acceptedFiles[0]);
        showToast('Could not read the dropped file path');
        return;
      }

      const {currentPath, pathUri} = normalizeDroppedPath(droppedPath);
      console.log('[video-load] path normalized', {
        droppedPath,
        currentPath,
        pathUri,
        isVideo: isVideo(currentPath),
        isYoutube: isYoutube(currentPath)
      });
      if (isVideo(currentPath) || isYoutube(currentPath)) {
        loadVideoFile(currentPath, pathUri);
      }

      if (isYoutube(currentPath)) {
        await tryAutoLoadYoutubeLyrics(currentPath);
      } else if (isSubtitle(currentPath)) {
        await loadSubtitleFile(currentPath, acceptedFiles[0]?.target, acceptedFiles[0]?.originalAss);
      } else if (!isVideo(currentPath)) {
        // Neither a video, a subtitle nor a YouTube link: say so rather than do nothing.
        showToast(isDomainUri(currentPath) ? NOT_YOUTUBE_LINK_MESSAGE : unsupportedFileMessage(currentPath));
      }
    } catch (error) {
      console.error('[useLoadFiles] Error in file loading pipeline:', error);
      showToast(`Error: ${error.message}`);
    }
  }), [runSerially, loadVideoFile, loadSubtitleFile, tryAutoLoadYoutubeLyrics, showToast]);

  const loadPath = useCallback((lyricsPath) => {
    if (lyricsPath) {
      loadIntoSlot(lyricsPath, 'primary');
    }
  }, [loadIntoSlot]);

  /**
   * Loads the video `delta` files away in the same folder and moves each loaded subtitle the same
   * number of files along in its own folder; true if there was such a video. With none, nothing moves.
   */
  const onVideoChangeHandler = useCallback(async (delta: number = 1) => {
    // The seek bar was switched off for the step; it is back whether or not there is a video to step to
    // (a YouTube video has no neighbours, and ending it must not leave the bar dead).
    if (!videoSrc.path || !isLocalPath(videoSrc.path)) {
      setEnableSeeker(true);
      return false;
    }
    stepping.current = true;
    try {
      const nextVideo = await findPositionDeltaInFolder(videoSrc.path, delta);
      if (nextVideo === '') return false;
      // Step from the file each subtitle was loaded from: the loaded one may be a sentence-case copy
      // in the temp folder, whose neighbours are unrelated files. Files Miteiru extracted to the temp
      // folder have no next episode beside them.
      // The next episode's subtitles go into the same slots, without asking again.
      const sources: [string, SubtitleTarget][] = [
        [primarySub.path, lastPrimarySubPath[0]?.path, 'primary'] as const,
        [secondarySub.path, lastSecondarySubPath[0]?.path, 'secondary'] as const
      ].filter(([loaded, source]) => loaded && source && !isMiteiruTempSubtitle(source))
        .map(([, source, target]) => [source, target]);
      await onLoadFiles([{path: nextVideo}]);
      const generation = loadGeneration.current;
      const stale = () => generation !== loadGeneration.current;
      // A subtitle named after its video (ep01.ja.srt) goes to the same part of the next one (ep02.ja.srt),
      // or to nothing; any other name keeps stepping through the folder's subtitle files.
      let besideNext: string[] | undefined;
      for (const [source, target] of sources) {
        let nextSubtitle: string;
        if (subtitleSuffixAfterVideo(videoSrc.path, source) !== null) {
          besideNext ??= await window.miteiru.checkSubtitleFile(nextVideo);
          nextSubtitle = matchingSubtitleForVideo(videoSrc.path, source, nextVideo, besideNext);
        } else {
          nextSubtitle = await findPositionDeltaInFolder(source, delta);
        }
        if (stale()) break;
        if (nextSubtitle !== '') await onLoadFiles([{path: nextSubtitle, target, forGeneration: generation}]);
        if (stale()) break;
      }
      return true;
    } finally {
      stepping.current = false;
      setEnableSeeker(true);
    }
  }, [videoSrc.path, primarySub.path, secondarySub.path, lastPrimarySubPath, lastSecondarySubPath, onLoadFiles,
    setEnableSeeker]);

  useEffect(() => {
    if (player) {
      const enableSeeker = () => {
        console.log('[video-load] loadedmetadata', {
          currentSrc: player.currentSrc(),
          duration: player.duration()
        });
        setEnableSeeker(true);
        const start = pendingStart.current;
        pendingStart.current = null;
        // An embed taking over from mpv resumes at the position where the stream failed.
        changeTimeTo(start && filePathOf(start.path) === filePathOf(videoSrc.path) ? start.seconds : player.initialTime ?? 0);
      }
      player.on('loadedmetadata', enableSeeker)
      return () => {
        // A step in progress turns the bar back on itself, once its subtitles are loaded too.
        if (!stepping.current) setEnableSeeker(true);
        player.off('loadedmetadata', enableSeeker)
      }
    }
  }, [changeTimeTo, player, setEnableSeeker, videoSrc.path])

  /** Opens the last video with its subtitles in their slots, at the position it was left. */
  const continueVideo = useCallback(async (last: LastVideo) => {
    pendingStart.current = {path: last.path, seconds: last.position};
    await onLoadFiles([{path: last.path}]);
    // Another video opened meanwhile owns the subtitle slots now.
    const forGeneration = loadGeneration.current;
    for (const target of ['primary', 'secondary'] as const) {
      const path = last.subtitles[target];
      if (path) await onLoadFiles([{path, target, forGeneration, originalAss: Boolean(last.originalAss?.[target])}]);
    }
  }, [onLoadFiles]);

  // Reloading puts the subtitle back in its slot without asking.
  const reloadLastPrimarySubtitle = useCallback(() => {
    if (lastPrimarySubPath[0]?.path) {
      onLoadFiles([{path: lastPrimarySubPath[0].path, target: 'primary'}]);
    }
  }, [lastPrimarySubPath, onLoadFiles]);

  const reloadLastSecondarySubtitle = useCallback(() => {
    if (lastSecondarySubPath[0]?.path) {
      onLoadFiles([{path: lastSecondarySubPath[0].path, target: 'secondary'}]);
    }
  }, [lastSecondarySubPath, onLoadFiles]);

  // Modal handlers
  const cleanupModal = useCallback(() => {
    setPendingPaths(paths => paths.slice(1));
    setSubtitlePreprocessOptions(DEFAULT_SUBTITLE_PREPROCESS_OPTIONS);
  }, []);

  const loadPendingSubtitleAs = useCallback(async (target: SubtitleTarget) => {
    if (!pendingSubtitlePath) return;
    cleanupModal();
    await loadIntoSlot(pendingSubtitlePath, target, subtitlePreprocessOptions);
  }, [pendingSubtitlePath, subtitlePreprocessOptions, loadIntoSlot, cleanupModal]);

  const handleSelectPrimary = useCallback(async () => {
    await loadPendingSubtitleAs('primary');
  }, [loadPendingSubtitleAs]);

  const handleSelectSecondary = useCallback(async () => {
    await loadPendingSubtitleAs('secondary');
  }, [loadPendingSubtitleAs]);

  const handleCloseModal = useCallback(() => {
    cleanupModal();
    showToast('Subtitle loading cancelled');
  }, [cleanupModal, showToast]);

  return {
    onLoadFiles,
    continueVideo,
    videoSrc,
    onVideoChangeHandler,
    reloadLastPrimarySubtitle,
    reloadLastSecondarySubtitle,
    loadPath,
    // Subtitle modal state and handlers
    showSubtitleModal: Boolean(pendingSubtitlePath),
    pendingSubtitlePath,
    currentAppLanguage,
    subtitlePreprocessOptions,
    setSubtitlePreprocessOptions,
    handleSelectPrimary,
    handleSelectSecondary,
    handleCloseModal,
    setOriginalAss,
    loadEmbeddedSubtitle: loadIntoSlot
  }
};

export default useLoadFiles;
