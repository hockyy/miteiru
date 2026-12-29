/**
 * Every window.miteiru method and the backend channel it invokes. The Tauri bridge builds
 * window.miteiru from this table, so it is the single list of the renderer's backend API
 * (tests/backendShims.test.ts checks each channel has a handler in main/).
 */
export const PLATFORM_API_INVOKE_CHANNELS = {
  googleTranslate: 'gtrans',
  openExternal: 'open-external',
  checkSubtitleFile: 'check-subtitle-file',
  pickMediaFiles: 'pick-media-files',
  parseSubtitle: 'parse-subtitle',
  preprocessSubtitleCapitalization: 'preprocess-subtitle-capitalization',
  findPositionDeltaInFolder: 'find-position-delta-in-folder',
  analyzeMediaFile: 'analyze-media-file',
  extractEmbeddedSubtitle: 'extract-embedded-subtitle',
  cleanupTempSubtitle: 'cleanup-temp-subtitle',
  getUserDataPath: 'get-user-data-path',
  joinPath: 'join-path',
  getDirname: 'get-dirname',
  getBasename: 'get-basename',
  ensureDir: 'ensure-dir',
  writeFile: 'write-file',
  openPath: 'open-path',
  openToolsFolder: 'open-tools-folder',
  showItemInFolder: 'show-item-in-folder',
  revealAnkiImport: 'reveal-anki-import',
  checkFile: 'check-file',
  getYoutubeVideoTitle: 'getYoutubeVideoTitle',
  createGitHubGist: 'createGitHubGist',
  loadGitHubGists: 'loadGitHubGists',
  getGitHubGistContent: 'getGitHubGistContent'
} as const;

export const LIVE_CAPTIONS_INVOKE_CHANNELS = {
  isSupported: 'live-captions:is-supported',
  getState: 'live-captions:get-state',
  getHistory: 'live-captions:get-history',
  listSources: 'live-captions:list-sources',
  leave: 'live-captions:leave',
  clearHistory: 'live-captions:clear-history',
  start: 'live-captions:start',
  stop: 'live-captions:stop'
} as const;

export const LIVE_CAPTIONS_EVENT_CHANNELS = {
  onLevel: 'live-captions:level',
  onCaption: 'live-captions:caption',
  onState: 'live-captions:state',
  onError: 'live-captions:error',
  onDebug: 'live-captions:debug'
} as const;

export const STORE_CHANNELS = {get: 'electron-store-get', set: 'electron-store-set'} as const;

/** The calls that load a language (main/handler/languages/registry.ts, startupChannelPluginIds). */
export const LANGUAGE_LOAD_CHANNELS = ['loadKuromoji', 'loadCantonese', 'loadChinese', 'loadVietnamese'] as const;

/**
 * Sent with one of LANGUAGE_LOAD_CHANNELS when the backend loaded that language by itself (for an AI
 * assistant, main/mcp/deps.ts), so a page reload loads it again as if the page had asked.
 */
export const LANGUAGE_LOADED_EVENT = 'language:loaded';

/**
 * Sent with a language code as saved words are stored (ja, zh-CN, yue, vi) when the backend changed
 * saved words by itself (an assistant's set_word_levels, main/mcp), so the page loads them again.
 */
export const SAVED_WORDS_CHANGED_EVENT = 'learning:saved-words-changed';
