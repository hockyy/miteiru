/** Prepare a data-only release from two local manifests. This script never publishes anything. */
import {createHash} from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {tableHeader} from "../../main/helpers/dataTable";
import {checkTableSchema} from "../../main/helpers/tableSchema.mjs";
import revisions from "../../main/dictionary/studyRevisions.json";
import {STUDY_PACK_LIMIT} from "./buildStudyPacks";
import type {BuiltPack, PackManifest} from "./buildLanguagePacks";

const ids = Object.keys(revisions);

function readManifest(file: string, requireAll: boolean) {
  const data: PackManifest = JSON.parse(fs.readFileSync(file, "utf8"));
  if (data.format !== 1 || !Array.isArray(data.packs) || !data.packs.length) throw new Error(`Invalid manifest ${file}`);
  const entries = new Map<string, BuiltPack & {revision: number}>();
  for (const pack of data.packs) {
    if (!ids.includes(pack.id)) continue;
    const {id, revision} = pack;
    if (entries.has(id) || !revision || !Number.isSafeInteger(revision) || revision < 1 || revision > 0x7fffffff ||
        !/^[a-f0-9]{64}$/.test(pack.sha256) || !Number.isSafeInteger(pack.bytes) || pack.bytes <= 0 ||
        pack.bytes > STUDY_PACK_LIMIT || pack.file !== `Miteiru-language-${id}.mtrpack`) {
      throw new Error(`Invalid ${id} in ${file}`);
    }
    entries.set(id, {...pack, ...checkTableSchema("language-pack/" + id, pack), revision});
  }
  if (requireAll && entries.size !== ids.length) throw new Error("Build all four study packs before staging updates.");
  return entries;
}

export async function stageStudyUpdates(previous: string, current: string, output: string) {
  const baseline = readManifest(previous, false);
  const built = readManifest(current, true);
  const assets = new Map<string, Buffer>();
  if (fs.existsSync(output) && fs.readdirSync(output).length) throw new Error("Choose an empty staging directory.");
  for (const [id, pack] of built) {
    const old = baseline.get(id);
    if (old && pack.revision < old.revision) throw new Error(`${id} revision went backwards`);
    if (old && pack.revision === old.revision && (old.sha256 !== pack.sha256 || old.bytes !== pack.bytes)) {
      throw new Error(`${id} changed without a revision bump in main/dictionary/studyRevisions.json`);
    }
    const source = path.join(path.dirname(current), pack.file);
    const bytes = fs.readFileSync(source);
    if (bytes.length !== pack.bytes || createHash("sha256").update(bytes).digest("hex") !== pack.sha256) {
      throw new Error(`Checksum or size mismatch for ${id}`);
    }
    const header = await tableHeader(source);
    const version = `v1-r${pack.revision}`;
    if (header.dataset !== "language-pack/" + id || header.version !== version || header.schemaVersion !== pack.schemaVersion ||
        header.schemaCategory !== pack.schemaCategory || header.schemaVersion !== 1 ||
        header.codec !== (id === "spoken" ? "file" : "text") || header.entries !== (id === "spoken" ? 1 : pack.terms)) {
      throw new Error(`Wrong header for ${id}`);
    }
    if (old?.revision !== pack.revision) assets.set(`Miteiru-language-${id}-${version}.mtrpack`, bytes);
  }
  fs.mkdirSync(output, {recursive: true});
  for (const [name, bytes] of assets) fs.writeFileSync(path.join(output, name), bytes, {flag: "wx"});
  return [...assets.keys()];
}

if (require.main === module) {
  const [previous, output, current = "dist/study-packs/study-packs.json"] = process.argv.slice(2);
  if (!previous || !output) throw new Error("Usage: bun run stage:study-updates <previous-manifest> <empty-folder> [current-manifest]");
  stageStudyUpdates(previous, current, output).then(files => {
    console.log(files.length ? files.join("\n") : "No study revisions changed.");
  }).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
