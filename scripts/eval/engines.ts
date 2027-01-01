/**
 * The language engines for the evaluation scripts: this checkout's tokenizers, rules and dictionaries,
 * without an installed pack, a profile, saved words or a running app.
 *
 * Needs the addon and the staged language data: bun scripts/miteiru-mcp.mjs --build.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {setStoreFactory} from "../../main/handler/common/storeHandlers";
import {analyzeText} from "../../main/handler/languages/analyzer";
import {loadLanguageEngine, setLanguageAssetRoots} from "../../main/handler/languages/registry";
import {loadSpokenPack} from "../../main/dictionary/studyPacks";
import {KvStore} from "../../main/headless/kvStore";
import {defaultAddonPath, loadAddon} from "../../main/headless/nativeAddon";
import {createNodeSys} from "../../main/headless/nodeSys";
import {toolLanguageInfo, type ToolLanguage} from "../../main/language/languages";
import {setStudyDataRoots} from "../../main/language/studyData";
import {createLanguageDeps} from "../../main/mcp/languageDeps";
import {createLanguageTools} from "../../main/mcp/languageTools";
import {setSys} from "../../renderer/platform/backend/sys";
import {spokenSource} from "../data/spokenSource";

export const root = path.resolve(__dirname, "../..");
export const assets = path.join(root, "dist", "headless", "language-assets");
const scratch = path.join(os.tmpdir(), "miteiru-eval");

/** One token of analyze_text in full detail (docs/LOCAL_API.md), as far as the evaluations read it. */
export interface FullToken {
  s: string;
  word: boolean;
  pos: string;
  tag?: string;
  base?: string;
  reading?: {kana?: string; pinyin?: string; pinyin_num?: string; jyutping?: string};
  gloss?: {en: string[]; source: string} | null;
  reading_check?: string;
  dictionary_readings?: string[];
}

let ready = false;

const prepare = () => {
  if (ready) return;
  ready = true;
  if (!fs.existsSync(assets)) throw new Error(`No language data in ${assets}: run bun scripts/miteiru-mcp.mjs --build`);
  const deny = () => { throw new Error("The evaluations use no profile"); };
  setSys(createNodeSys(loadAddon(defaultAddonPath(root)), new KvStore(deny)));
  setStoreFactory(async () => ({get: (_, fallback) => fallback, set: deny}));
  // MITEIRU_EVAL_ASSETS names a folder with changed data to try first, in the same layout.
  const trial = process.env.MITEIRU_EVAL_ASSETS;
  setLanguageAssetRoots(async () => [...trial ? [{dir: path.resolve(trial)}] : [], {dir: assets}]);
  setStudyDataRoots([path.join(root, "renderer", "public")]);
  loadSpokenPack(spokenSource);
};

/** The language's engine. `tokens` is what the subtitles use, `full` what other programs are given. */
export const openLanguage = async (language: ToolLanguage) => {
  prepare();
  const info = toolLanguageInfo(language);
  const loaded = await loadLanguageEngine(info.pluginId, {appDataDirectory: scratch});
  if (loaded.ok !== 1) throw new Error(loaded.message);
  const tools = createLanguageTools({
    ...createLanguageDeps({appDataDirectory: scratch, learnerLanguage: async () => info.code}),
    ensureLanguage: async () => undefined,
    savedWords: async () => ({}),
    userWords: async () => []
  });
  return {
    info,
    tokens: (text: string): Promise<any[]> => analyzeText(text, {tokenizerMode: info.tokenizerMode, toneType: "num"}),
    full: async (texts: string[]) => {
      const answer = await tools.analyze({language, texts, detail: "full"}, "num") as {results: Array<{text: string; tokens: FullToken[]}>};
      return answer.results;
    }
  };
};
