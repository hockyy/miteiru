import React, { useCallback, useState, useEffect } from 'react';
import Head from 'next/head';
import { KeyboardHelp } from "../components/VideoPlayer/KeyboardHelp";
import useLastVideo from "../hooks/useLastVideo";
import useMiteiruVersion from "../hooks/useMiteiruVersion";
import { useToolsCheck } from "../hooks/useToolsCheck";
import { useLanguageLoader } from "../hooks/useLanguageLoader";
import { useLanguagePacks } from "../hooks/useLanguagePacks";
import { useCacheManager } from "../hooks/useCacheManager";
import { MainMenu } from "../components/Home/MainMenu";
import { HomeSystemPanel } from "../components/Home/HomeSystemPanel";
import { HOME_PAGE_BG } from "../components/Home/homeMenuTheme";
import { getMiteiruAppName } from "../utils/utils";
import {useAppControls} from '../hooks/useAppControls';
import {isLanguageAvailable} from '../utils/languagePacks';
import {languageCodes} from '../languages/manifest';

// One honest question: nothing here touches the learner's own data.
const confirmOldDictionaryClear = () => (
  window.confirm('Removes dictionary files left by older versions. Your saved words and notes stay.')
);

function Home() {
  const { miteiruVersion } = useMiteiruVersion();
  const { toolsCheck, isChecking: toolsCheckInProgress, isDownloading, checkMediaTools, downloadTool } = useToolsCheck();
  const packs = useLanguagePacks();
  const {
    notice,
    noticeDetails,
    tokenizerMode,
    setTokenizerMode,
    isLoadingLanguage,
    languageModes,
    ableToProceedToVideo,
    languageLoaded,
    loadLanguage,
    handleLanguageButtonClick,
    handleContinueVideo,
    handleOpenLearn,
    handleOpenCaptions,
    handleOpenFlash,
    handleOpenSubtitling,
  } = useLanguageLoader(packs.packsEnabled ? packs.status : null);
  const { setPreferredLanguage } = packs;
  const selectedPluginId = languageModes.find((mode) => mode.id === tokenizerMode)?.pluginId ?? null;
  useEffect(() => {
    setPreferredLanguage(selectedPluginId);
  }, [selectedPluginId, setPreferredLanguage]);
  const { isRemovingCache, handleRemoveCache } = useCacheManager();
  const { last: lastVideo } = useLastVideo();

  const [cacheCheck, setCacheCheck] = useState({ ok: 0, message: '🐸 ゲロゲロ' });
  const [liveCaptionsSupported, setLiveCaptionsSupported] = useState(false);

  useEffect(() => {
    let mounted = true;

    // Independent checks. A slow filesystem lookup must not delay Live Captions.
    void checkMediaTools();
    window.miteiru.liveCaptions.isSupported()
      .then((supported) => {
        if (!mounted) return;
        setLiveCaptionsSupported(supported);
      })
      .catch(() => {
        if (!mounted) return;
        setLiveCaptionsSupported(false);
      });

    return () => {
      mounted = false;
    };
  }, [checkMediaTools]);

  const clearOldDictionaries = useCallback(async () => {
    setCacheCheck({
      ok: 2,
      message: 'Clearing old dictionary data…'
    });

    const result = await handleRemoveCache();
    // The handler's own wording is technical; say it plainly.
    setCacheCheck(result.ok === 1 ? { ok: 1, message: 'Old dictionary data cleared.' } : result);
  }, [handleRemoveCache]);

  const showCacheStatus = cacheCheck.ok !== 0 || cacheCheck.message !== '🐸 ゲロゲロ';
  const mediaTools = {
    toolsCheckInProgress,
    toolsCheckDetails: toolsCheck.details,
    isDownloading,
    onRefreshTools: () => checkMediaTools(true),
    onOpenToolsFolder: () => { window.miteiru.openToolsFolder?.(); },
    onDownloadTool: downloadTool,
  };

  const languages = languageModes.map(mode => ({
    code: mode.languageCode, name: mode.englishName, nativeName: mode.nativeName,
    available: isLanguageAvailable(packs.status, mode.pluginId),
  }));
  const selected = languages[languageModes.findIndex(mode => mode.id === tokenizerMode)];
  const ready = ableToProceedToVideo && selected?.available;
  // Subtitling checks Japanese by ear. The other languages have no such check yet.
  const canSubtitle = selected?.code === languageCodes.japanese;
  const open = (destination: Parameters<typeof loadLanguage>[1]) => async () => {
    if (!await loadLanguage(tokenizerMode, destination)) {
      throw new Error('Could not load the selection or navigate. Check state.home.notice with inspect_app.');
    }
  };
  useAppControls({
    scope: 'home',
    idleForQuit: languageLoaded && !isLoadingLanguage && !packs.busy && !isDownloading && !isRemovingCache,
    state: {
      selected: languageLoaded ? selected : null, languages, loading: isLoadingLanguage,
      notice: notice ?? packs.error?.message ?? packs.readyMessage,
      mediaTools: {checking: toolsCheckInProgress, available: toolsCheck.availableTools},
      cache: showCacheStatus ? cacheCheck.message : null,
    },
    actions: {
      selectLanguage: ableToProceedToVideo && {
        label: 'Select the visible language card on Home',
        args: {language: {type: 'string', enum: languages.map(item => item.code)}},
        run: ({language}) => setTokenizerMode(languageModes.find(mode => mode.languageCode === language)!.id)
      },
      loadLanguage: ready && {label: 'Load the selected language and stay on Home', run: open(null)},
      study: ready && {label: 'Study a text', run: open('/learn')},
      watch: ready && {label: 'Watch a video', run: open('/video')},
      continue: ready && !!lastVideo && {label: 'Continue watching', resumesVideo: true, run: open('/video?continue=1')},
      flash: ready && {label: 'Flashcards', run: open('/flash')},
      subtitle: ready && canSubtitle && {label: 'Subtitle a clip: write down Japanese by ear, then translate it', run: open('/subtitle')},
      live: ready && liveCaptionsSupported && {
        label: 'Open Live captions without starting capture', confirm: 'Show your caption history in Miteiru?', run: open('/learn?live=1')
      },
      download: languageLoaded && !selected?.available && !packs.busy && !!selectedPluginId && {
        label: 'Download missing dictionaries for this language',
        confirm: `Download the missing dictionaries for ${selected?.name} from GitHub?`,
        run: () => { void packs.install(selectedPluginId); }
      }
    }
  });

  return (
    <React.Fragment>
      <Head>
        <title>{getMiteiruAppName()} v{miteiruVersion}</title>
      </Head>
      <div className={HOME_PAGE_BG}>
        {/* pb-16: the page scrolls far enough for the settings to clear the floating Shortcuts button. */}
        <div className="mx-auto flex min-h-full w-full max-w-4xl flex-col gap-4 pb-16">
          <MainMenu
            miteiruVersion={miteiruVersion}
            languageNotice={notice}
            languageNoticeDetails={noticeDetails}
            languageModes={languageModes}
            tokenizerMode={tokenizerMode}
            isLoadingLanguage={isLoadingLanguage}
            ableToProceedToVideo={ableToProceedToVideo}
            languageKnown={languageLoaded}
            onLanguageChange={setTokenizerMode}
            onOpenVideo={handleLanguageButtonClick}
            onOpenLearn={handleOpenLearn}
            onOpenCaptions={liveCaptionsSupported ? handleOpenCaptions : undefined}
            onOpenFlash={handleOpenFlash}
            onOpenSubtitling={canSubtitle ? handleOpenSubtitling : undefined}
            lastVideo={lastVideo}
            onContinue={handleContinueVideo}
            packs={packs}
            mediaTools={mediaTools}
          />

          <HomeSystemPanel
            liveCaptionsSupported={liveCaptionsSupported}
            toolsCheckOk={toolsCheck.ok}
            toolsCheckMessage={toolsCheck.message}
            {...mediaTools}
            isRemovingCache={isRemovingCache}
            cacheCheckOk={cacheCheck.ok}
            cacheCheckMessage={cacheCheck.message}
            showCacheStatus={showCacheStatus}
            onRemoveDictCaches={() => { if (confirmOldDictionaryClear()) void clearOldDictionaries(); }}
            onApprovedClear={clearOldDictionaries}
            languageBusy={isLoadingLanguage}
          />
        </div>
        <KeyboardHelp languageName={languageModes.find((mode) => mode.id === tokenizerMode)?.englishName} />
      </div>
    </React.Fragment>
  );
}

export default Home;
