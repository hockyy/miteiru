// bun scripts/nmt/pack.ts [compiled runtime directory] [output directory] [ja|yue|zh-CN]
// Package an existing Windows x64 installation without running it or rebuilding the model.
import {createHash} from "node:crypto";
import {mkdirSync, readFileSync, writeFileSync} from "node:fs";
import {homedir} from "node:os";
import {join, resolve} from "node:path";
import {checkPackKey, contentVersion, listFiles, packFileName, PACK_DATASET_PREFIX, type BuiltPack} from "../data/buildLanguagePacks";
import {writeTable} from "../data/writeTable";
import {profile, readModel} from "./runtime.mjs";

const worker = "miteiru-translate.exe";
const licenses = [
  "Miteiru", "CTranslate2", "SentencePiece", "Ruy", "absl", "darts_clone", "esaxx", "protobuf-lite",
  "cpuinfo", "clog", "cpu_features", "spdlog", "fmt", "THIRD_PARTY_NOTICES",
];
const files = [
  worker,
  ...licenses.map(name => "licenses/" + name + ".txt"),
];
type TranslationPack = BuiltPack & {workerSha256: string; version?: string; modelSha256?: string};
const sha256 = (value: Buffer) => createHash("sha256").update(value).digest("hex");

export function buildTranslationPack(
  runtime = join(homedir(), ".miteiru", "translation", "en-ja"),
  output = resolve(__dirname, "../../dist/translation-packs"),
  lang = "ja",
): TranslationPack {
  const {pair, title} = profile(lang);
  const id = "translation-" + pair + "-win-x64";
  const prefix = "translation/" + pair + "/";
  const model = readModel(join(runtime, "model"), lang);
  // Only the native runtime and its notices belong in the download. An installation
  // may also contain a marker, older Python environments or training artifacts.
  const names = new Set(files);
  for (const license of listFiles(join(runtime, "licenses"))) {
    if (/\.(txt|md)$/i.test(license)) names.add("licenses/" + license);
  }
  const entries = Array.from(names, (relative): [string, Buffer] => {
    const key = checkPackKey(prefix + relative);
    const value = readFileSync(join(runtime, relative));
    if (!value.length) throw new Error("Empty translator file " + relative);
    return [key, value];
  });
  for (const [name, value] of model.entries) entries.push([checkPackKey(prefix + "model/" + name), value]);
  const file = packFileName(id);
  const target = join(output, file);
  mkdirSync(output, {recursive: true});
  const {schema} = writeTable(target, {
    dataset: PACK_DATASET_PREFIX + id,
    version: contentVersion(entries),
    codec: "file",
    source: {
      name: "Miteiru " + title,
      url: "https://github.com/hockyy/miteiru/tree/main/scripts/nmt",
      license: (lang === "ja" ? "Model CC BY-SA 4.0." : "OPUS-MT Apache-2.0. See model/NOTICE.txt for adaptations.")
        + " Miteiru helper CC BY-NC-SA 4.0. See model/NOTICE.txt and licenses/ for credits and dependency licenses.",
    },
  }, entries, {blockBytes: 1024 * 1024, soloBytes: 1024 * 1024, level: 9});
  const bytes = readFileSync(target);
  const pack: TranslationPack = {
    id, ...schema, title, file, bytes: bytes.length, sha256: sha256(bytes),
    workerSha256: sha256(entries.find(([key]) => key === prefix + worker)![1]), plugins: [], languages: [],
    ...model.metadata,
  };
  writeFileSync(join(output, "translation-pack.json"), JSON.stringify(pack, null, 2) + "\n");
  return pack;
}

if (require.main === module) {
  const [runtime, output, lang] = process.argv.slice(2);
  const pack = buildTranslationPack(runtime, output, lang);
  console.log(pack.file, pack.bytes, "bytes, SHA-256", pack.sha256);
}
