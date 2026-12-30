import assert from "node:assert/strict";
import {existsSync, mkdtempSync, readFileSync, rmdirSync} from "node:fs";
import os from "node:os";
import path from "node:path";
import {test} from "node:test";
import {setStoreFactory} from "../main/handler/common/storeHandlers";
import Japanese from "../main/handler/japanese";
import {setLanguageAssetRoots} from "../main/handler/languages/registry";
import {KvStore} from "../main/headless/kvStore";
import {defaultAddonPath, loadAddon} from "../main/headless/nativeAddon";
import {createNodeSys} from "../main/headless/nodeSys";
import {enrichInfographic} from "../main/infographic/dictionary";
import {validateInfographic} from "../main/infographic/model";
import {createLanguageDeps} from "../main/mcp/languageDeps";
import {setSys} from "../renderer/platform/backend/sys";

// Optional parity check against a checkout's already prepared tables. No downloads, imports,
// app profile, learner-selected packs, or building an addon as a side effect of this test.
const root = path.resolve(__dirname, "..");
const assets = path.join(root, "dist/headless/language-assets");
const addon = defaultAddonPath(root);
const skip = [addon, ...["base.dat.gz", "jmdict.pack", "kanjidic.pack"].map(name =>
  path.join(assets, "japanese/dict", name))].every(existsSync) ? false : "local addon and Japanese tables not present";

test("real worker language dependencies, IPADIC, JMdict, KANJIDIC2, IDS and native Jyutping in an empty profile", {skip}, async () => {
  const forbidden = (): never => { throw new Error("Unexpected profile access"); };
  const bridge = createNodeSys(loadAddon(addon), new KvStore(forbidden));
  setSys(bridge);
  setStoreFactory(async () => ({get: (_key, fallback) => fallback, set: forbidden}));
  setLanguageAssetRoots(async () => [{dir: assets, plugins: ["japanese", "han-character-core"]}]);
  const appDataDirectory = mkdtempSync(path.join(os.tmpdir(), "miteiru-infographic-"));
  try {
    const language = createLanguageDeps({appDataDirectory, learnerLanguage: forbidden});
    const layouts = JSON.parse(readFileSync(path.join(root, "renderer/public/study-data/miteiru-radicals/structures.json"), "utf8"));
    const deps = {...language, structures: async () => layouts};
    const single = await enrichInfographic("屋", deps);
    assert.deepEqual(single, {meaning: "roof, house, shop", characters: [
      {text: "屋", meaning: "roof, house, shop", radical: "尸", components: ["尸", "至"],
        kun: ["や"], on: ["オク"], mandarin: ["wū"], jyutping: ["uk1"]}
    ]});
    const source = "部屋が散らかっている。";
    const facts = await enrichInfographic(source, deps);
    assert.equal(facts.reading, "へやがちらかっている。");
    assert.deepEqual(facts.words.map(word => word.text), ["部屋", "が", "散らかっている"]);
    assert.equal(facts.words[0].meaning, "room");
    assert.match(facts.words[1].meaning, /subject/);
    assert.equal(facts.words[2].reading, "ちらかっている");
    assert.match(facts.words[2].meaning, /disorder|scattered/);
    assert.deepEqual(facts.characters[1], single.characters[0]);
    assert.equal(facts.characters[2].reading, "ち");
    assert.deepEqual(validateInfographic({kind: "sentence", source, ...facts, meaning: "The room is messy."}), []);
    assert.equal(language.chineseDictionary("zh-CN"), null);
    assert.equal(language.chineseDictionary("yue"), null);
  } finally {
    await Japanese.closeDictionaries();
    setLanguageAssetRoots(async () => []);
    rmdirSync(appDataDirectory);
  }
});
