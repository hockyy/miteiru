import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {dirname, join} from "node:path";
import {test} from "node:test";
import {clearTableCaches, openTable, scan} from "../main/helpers/dataTable";
import {buildTranslationPack} from "../scripts/nmt/pack";

const files = [
  "miteiru-translate.exe",
  "licenses/Miteiru.txt", "licenses/CTranslate2.txt", "licenses/SentencePiece.txt", "licenses/extra.md",
  "licenses/Ruy.txt", "licenses/absl.txt", "licenses/darts_clone.txt", "licenses/esaxx.txt",
  "licenses/protobuf-lite.txt", "licenses/cpuinfo.txt", "licenses/clog.txt", "licenses/cpu_features.txt",
  "licenses/spdlog.txt", "licenses/fmt.txt", "licenses/THIRD_PARTY_NOTICES.txt",
  "model/NOTICE.txt", "model/config.json", "model/model.bin", "model/shared_vocabulary.json", "model/source.spm",
];

test("the Windows translation download contains only the native files, model and notices and is reproducible", async t => {
  const root = mkdtempSync(join(tmpdir(), "miteiru-nmt-pack-"));
  t.after(() => {
    clearTableCaches();
    rmSync(root, {recursive: true, force: true});
  });
  const runtime = join(root, "runtime");
  const output = join(root, "pack");
  function put(name: string, data = name) {
    const file = join(runtime, name);
    mkdirSync(dirname(file), {recursive: true});
    writeFileSync(file, data);
  }
  for (const name of [...files, ".miteiru-native-en-ja", ".venv/Scripts/python.exe", "translate.py",
    "model/target.spm", "model/checkpoint.pt", "ctranslate2.dll", "libiomp5md.dll", "licenses/test.py"]) put(name);
  const manifest = buildTranslationPack(runtime, output);
  const path = join(output, manifest.file);
  const bytes = readFileSync(path);
  assert.deepEqual(manifest, {
    id: "translation-en-ja-win-x64", title: "English → Japanese",
    file: "Miteiru-language-translation-en-ja-win-x64.mtrpack",
    bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"),
    workerSha256: createHash("sha256").update("miteiru-translate.exe").digest("hex"), languages: [], plugins: [],
  });
  assert.deepEqual(JSON.parse(readFileSync(join(output, "translation-pack.json"), "utf8")), manifest);
  const {header} = await openTable(path);
  assert.equal(header.dataset, "language-pack/translation-en-ja-win-x64");
  assert.equal(header.codec, "file");
  assert.match(header.version, /^[a-f0-9]{12}$/);
  assert.deepEqual(await scan(path), files.sort().map(file => ["translation/en-ja/" + file, Buffer.from(file)]));

  put("translate.py", "irrelevant change");
  const second = join(root, "second");
  assert.deepEqual(buildTranslationPack(runtime, second), manifest);
  assert.ok(readFileSync(join(second, manifest.file)).equals(bytes));
  put("model/model.bin", "updated weights");
  const updated = buildTranslationPack(runtime, second);
  assert.notEqual(updated.sha256, manifest.sha256);
  assert.equal(updated.workerSha256, manifest.workerSha256);
  put("miteiru-translate.exe", "updated worker");
  assert.notEqual(buildTranslationPack(runtime, second).workerSha256, manifest.workerSha256);

  const invalid = join(root, "invalid");
  put("model/NOTICE.txt", "");
  assert.throws(() => buildTranslationPack(runtime, invalid), /NOTICE\.txt/);
  assert.equal(existsSync(invalid), false);
});
