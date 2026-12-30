/**
 * The backend: main/'s handlers running in a Web Worker. main/ talks to the shims in ./shims (directly
 * or via scripts/buildBackendWorker.mjs aliases for Node modules), which call Rust through the main thread.
 */
import {setSys, sys} from './sys';
import {loadSpokenPack, type SpokenPack} from '../../../main/dictionary/studyPacks';
import {createAssetProbe} from './assetProbe';
import type {AnalyzerRequestEvent, WorkerInbound, WorkerOutbound} from './protocol';
import type {AnalyzerRequest, AnalyzerResponse} from '../../../main/handler/languages/analyzerServer';
import {SYS_KV_BATCH, SYS_WRITE_BYTES, SYS_ZSTD_DECOMPRESS} from './protocol';
import {appRoot, initRuntime, type SysInfo} from './shims/runtime';
import {dispatchInvoke, dispatchSend, ipcMain, setEventSink} from './shims/desktop';
import {dispatchProcEvent} from './shims/childProcess';
import {installFetch} from './shims/httpFetch';
import {openStore} from './shims/store';
import fsImpl from './shims/fsPromises';
import pathe from 'pathe';

const scope = self as unknown as {
  postMessage: (message: WorkerOutbound, transfer?: Transferable[]) => void;
  onmessage: ((event: MessageEvent<WorkerInbound>) => void) | null;
};

const post = (message: WorkerOutbound, transfer: Transferable[] = []) => scope.postMessage(message, transfer);

// ---- syscalls: worker -> main thread -> Rust -------------------------------------------------

let nextSysId = 1;
const pendingSys = new Map<number, { resolve: (value: unknown) => void; reject: (error: unknown) => void }>();

setSys((cmd, args) => new Promise((resolve, reject) => {
  const id = nextSysId++;
  pendingSys.set(id, {resolve, reject});
  const transfer: Transferable[] = [];
  // The raw-bytes commands hand their buffer over instead of copying it (their callers made it for the call).
  if ((cmd === SYS_WRITE_BYTES || cmd === SYS_KV_BATCH || cmd === SYS_ZSTD_DECOMPRESS) && args?.data instanceof ArrayBuffer) transfer.push(args.data);
  post({kind: 'sys', id, cmd, args}, transfer);
}));

// ---- renderer events: webContents.send -------------------------------------------------------

setEventSink((channel, args) => {
  try {
    post({kind: 'event', channel, args});
  } catch {
    // Not structured-cloneable (a class instance with methods): JSON is what Electron's IPC would send anyway.
    post({kind: 'event', channel, args: JSON.parse(JSON.stringify(args))});
  }
});

// ---- boot ------------------------------------------------------------------------------------

/**
 * The folder holding `language-assets/` (what Electron's `__dirname` was): the repo's renderer/public
 * in a dev run, so `tauri dev` needs no bundling, and the resource directory when packaged
 * (scripts/stageTauriResources.mjs). A build that ships language packs instead of the data has no
 * language-assets folder at all, which is not worth a warning; its data is read from the installed
 * packs (setLanguageAssetRoots below).
 */
const resolveAssetRoot = async (info: SysInfo) => {
  const candidates = info.isPackaged ? [info.resources] : [pathe.join(appRoot(), 'renderer/public'), info.resources];
  for (const candidate of candidates) {
    try {
      if ((await fsImpl.stat(pathe.join(candidate, 'language-assets'))).isDirectory()) return candidate;
    } catch {
      // Not here; try the next place.
    }
  }
  // Only a build that should have carried the data says so: one with no language-packs.json (a build
  // that bundles no languages and installs none) is a development run without downloaded assets.
  const hasPacks = await fsImpl.stat(pathe.join(info.resources, 'language-packs.json')).then(() => true, () => false);
  if (!hasPacks) console.warn('[backend] language-assets was not found; looked in', candidates);
  return info.resources;
};

const boot = async () => {
  const info = await new Promise<SysInfo>((resolve, reject) => {
    const id = nextSysId++;
    pendingSys.set(id, {resolve: resolve as (value: unknown) => void, reject});
    post({kind: 'sys', id, cmd: 'sys_info'});
  });
  initRuntime(info);
  installFetch();

  // Load the same snapshot before the first Japanese preload, API call or
  // subtitle lookup. A damaged supplement must not disable the base packs.
  let spoken: SpokenPack | undefined;
  try {
    const bundled = process.env.NODE_ENV === 'development'
      ? (await import('../../../scripts/data/spokenSource')).spokenSource : undefined;
    const raw = await sys('langpack_study_data').catch(error => {
      if (!bundled) throw error;
    });
    if (raw || bundled) spoken = loadSpokenPack(raw ? JSON.parse(raw) : bundled);
  } catch (error) {
    console.error('[backend] Could not load the spoken dictionary:', error);
  }

  // main/ reads __dirname for its bundled assets; it is a free variable here, so it is set before main/ loads.
  (globalThis as { __dirname?: string }).__dirname = await resolveAssetRoot(info);

  // Loaded only now: some of these modules read process.platform or __dirname when they load.
  const [
    {registerCommonHandlers},
    {notifyLiveCaptionsLanguageChange, installCaptionSink},
    {registerStartupHandlers},
    {default: Japanese},
    {default: Chinese},
    {default: Vietnamese},
    {default: Learning},
    {registerAnalyzerHandlers},
    {getStore, setStoreFactory},
    {setLanguageAssetRoots, japaneseDictionaryFolder},
    {registerAssistantHandlers, registerAppControls},
    {registerInfographicHandlers},
    {createMiteiruTools},
    {createMiteiruToolDeps},
    {createLanguageDeps, languageStates},
    {BrowserWindow},
    {SAVED_WORDS_CHANGED_EVENT}
  ] = await Promise.all([
    import('../../../main/handler/common'),
    import('../../../main/handler/common/liveCaptionsHandlers'),
    import('../../../main/handler/startup'),
    import('../../../main/handler/japanese'),
    import('../../../main/handler/chinese'),
    import('../../../main/handler/vietnamese'),
    import('../../../main/handler/learning'),
    import('../../../main/handler/languages/analyzerHandlers'),
    import('../../../main/handler/common/storeHandlers'),
    import('../../../main/handler/languages/registry'),
    import('../../../main/mcp/handlers'),
    import('../../../main/infographic/handlers'),
    import('../../../main/mcp/tools'),
    import('../../../main/mcp/deps'),
    import('../../../main/mcp/languageDeps'),
    import('./shims/desktop'),
    import('../platformApiChannels')
  ]);

  // Language data is read from the bundled folder and from each installed language pack
  // (src-tauri/src/sys/langpack.rs), looked up at each language load so a fresh install is seen.
  const bundledAssets = pathe.join((globalThis as { __dirname?: string }).__dirname ?? info.resources, 'language-assets');
  // Each pack's root is only asked for the plugin folders it carries, and a build that bundles no
  // language data skips its empty folder: every probe costs a round trip to Rust.
  const bundledPresent = await fsImpl.stat(bundledAssets).then(() => true, () => false);
  setLanguageAssetRoots(async () => {
    const bundled = bundledPresent ? [{dir: bundledAssets}] : [];
    try {
      const status = await sys('langpack_status') as { packs: Array<{ dir: string | null; state: string; plugins: string[] }> };
      const installed = status.packs
        .filter((pack) => pack.dir && pack.plugins.length && (pack.state === 'installed' || pack.state === 'outdated'))
        .map((pack) => ({dir: pathe.join(pack.dir as string, 'language-assets'), plugins: pack.plugins}));
      return [...bundled, ...installed];
    } catch (error) {
      console.error('[backend] langpack_status failed; reading the bundled language data only:', error);
      return [{dir: bundledAssets}];
    }
  }, createAssetProbe());

  const settings = openStore();
  setStoreFactory(() => settings);

  const appDataDirectory = info.userData;
  const packageJson = {version: info.version};
  let tokenizerCommand = '';
  let updateCaptionLanguage: (() => void) | undefined;
  const setTokenizer = (value: string) => {
    tokenizerCommand = value;
    updateCaptionLanguage?.();
    // On a first visit or a switch to Japanese, overlap loading with navigation.
    if (value === 'kuromoji' && !Japanese.kuromojiTokenizerPromise) {
      void Japanese.loadKuromojiTokenizer().catch((error) => console.error('[backend] Japanese preload failed:', error));
    }
    notifyLiveCaptionsLanguageChange();
  };
  const getTokenizer = () => tokenizerCommand;
  const getToneType = async () => {
    const store = await getStore();
    return store.get('toneType', 'num') as string;
  };

  // Rust reads MKV/WebM and MP4 timed text. Keep the original IPC command names.
  const {setNativeSubtitleReader} = await import('../../../main/helpers/mediaAnalyzer');
  setNativeSubtitleReader({
    tracks: (path) => sys('mkv_tracks', {path}),
    extract: (path, index) => sys('mkv_extract_subtitle', {path, index})
  });

  registerCommonHandlers(getTokenizer, packageJson, appDataDirectory);
  registerStartupHandlers(setTokenizer, appDataDirectory);
  registerAnalyzerHandlers({getTokenizer, getToneType});
  const practice = registerAssistantHandlers();
  const {registerPracticeHistory} = await import('../../../main/practice/history');
  const privatePractice = registerPracticeHistory();
  const {registerSubtitling, withSubtitles} = await import('../../../main/subtitling/handlers');
  const subtitling = registerSubtitling();
  Japanese.registerHandlers();
  Chinese.registerHandlers();
  Vietnamese.registerHandlers();

  Learning.setup();
  Learning.registerHandler();

  // The assistant tools (main/mcp), served over MCP and REST by the local API below. The language tools
  // load each language's engine on its own and never change the player's language.
  const toolDeps = createMiteiruToolDeps({appDataDirectory, version: info.version, getTokenizer, setTokenizer, getToneType});
  // IPADIC and the JMdict overlay stay resident once loaded. Only prewarm them
  // on launch for a returning Japanese learner.
  void toolDeps.rememberedLanguage().then(async (language) => {
    if (language?.tokenizerMode !== 'kuromoji' || getTokenizer()) return;
    const folder = await japaneseDictionaryFolder();
    if (!getTokenizer()) await Japanese.preloadKuromoji(folder);
  }).catch((error) => console.error('[backend] Japanese preload failed:', error));
  const learnerLanguage = async () => (toolDeps.loadedLanguage() ?? await toolDeps.rememberedLanguage())?.code ?? null;
  const language = createLanguageDeps({
    appDataDirectory,
    learnerLanguage,
    // An assistant changed saved words: the window colours its subtitles and My words from them again.
    onSavedWordsChanged: (code) => BrowserWindow.getAllWindows().forEach((window) => window.webContents.send(SAVED_WORDS_CHANGED_EVENT, code))
  });
  const infographics = registerInfographicHandlers(language);
  ipcMain.handle('app:prepare-quit', async () => {
    // Wait for submitted Practice, study sheet and subtitle writes before draining settings.
    await Promise.all([practice.list(), infographics.list(), privatePractice.drain(), subtitling.drain()]);
    await (await settings).flushForQuit();
    return true;
  });
  if (info.platform === 'win32') {
    const {registerCaptionSharing} = await import('../../../main/handler/common/captionSharing');
    const sharing = registerCaptionSharing({installCaptionSink, language, source: () => toolDeps.loadedLanguage()?.code});
    updateCaptionLanguage = sharing.languageChanged;
  }
  const tools = createMiteiruTools({
    ...toolDeps,
    appControl: registerAppControls(),
    practice: withSubtitles(practice, subtitling),
    infographics,
    language,
    toneType: getToneType,
    languages: languageStates,
    server: 'app'
  });

  // The local API (docs/LOCAL_API.md). Rust owns the socket and forwards requests here.
  const {startAnalyzerServer} = await import('../../../main/handler/languages/analyzerServer');
  await startAnalyzerServer(
    {
      appDataDirectory, version: info.version, pid: info.pid, getTokenizer, getToneType,
      // The MCP and REST routes check each call's arguments against its definition first.
      callTool: (name, args) => tools[name](args)
    },
    async (handle) => {
      analyzerHandle = handle;
      return {port: await sys('analyzer_start') as number, close: async () => undefined};
    }
  ).catch((error) => console.error('[backend] the analyzer server did not start:', error));
  return spoken;
};

let analyzerHandle: ((request: AnalyzerRequest) => Promise<AnalyzerResponse>) | null = null;

const answerAnalyzer = async ({id, method, path, token, body}: AnalyzerRequestEvent) => {
  await booted.catch(() => undefined);
  const {status, value} = analyzerHandle
    ? await analyzerHandle({method, path, token: token ?? undefined, body})
    : {status: 503, value: {ok: false, error: 'Miteiru could not start its analyzer.'}};
  // No value is an empty body (JSON.stringify(undefined) is not a string, which the Rust command expects).
  await sys('analyzer_respond', {id, status, body: value === undefined ? '' : JSON.stringify(value)})
    .catch((error) => console.error('[backend] analyzer reply failed:', error));
};

const booted = boot().then(
  (spoken) => post({kind: 'ready', spoken}),
  (error) => {
    console.error('[backend] boot failed:', error);
    post({kind: 'boot-error', error: error instanceof Error ? error.message : String(error)});
    throw error;
  }
);
booted.catch(() => undefined);

// ---- messages from the main thread -----------------------------------------------------------

const replyToInvoke = async (id: number, channel: string, args: unknown[]) => {
  try {
    await booted;
    const value = await dispatchInvoke(channel, args);
    try {
      post({kind: 'invoke-result', id, ok: true, value});
    } catch {
      post({kind: 'invoke-result', id, ok: true, value: value === undefined ? undefined : JSON.parse(JSON.stringify(value))});
    }
  } catch (error) {
    post({kind: 'invoke-result', id, ok: false, error: error instanceof Error ? error.message : String(error)});
  }
};

scope.onmessage = (event) => {
  const message = event.data;
  switch (message.kind) {
    case 'sys-result': {
      const pending = pendingSys.get(message.id);
      pendingSys.delete(message.id);
      if (!pending) return;
      if (message.ok) pending.resolve(message.value);
      else pending.reject(message.error);
      return;
    }
    case 'invoke':
      void replyToInvoke(message.id, message.channel, message.args);
      return;
    case 'send':
      booted.then(() => dispatchSend(message.channel, message.args), () => undefined);
      return;
    case 'analyzer-request':
      void answerAnalyzer(message.payload);
      return;
    case 'proc-event':
      dispatchProcEvent(message.event, message.payload as never);
      return;
  }
};

