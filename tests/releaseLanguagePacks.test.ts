import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {checkPackHeader} from "../scripts/data/checkPackHeader.mjs";
import {checkManifest, planPacks, releaseLanguagePacks, uploads, verifyPacks} from "../scripts/releaseLanguagePacks.mjs";

const repo = "owner/miteiru";
const tag = "v8.11.1";
const owner = "v8.10.0";
const name = "language-packs.json";
const ids = ["japanese", "hanzi", "mandarin", "cantonese", "vietnamese", "spoken", "notes-ja", "notes-yue", "notes-zh", "notes-en"];
const sha = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
function archive(id: string, fields = {}) {
  const codec = ["notes-ja", "notes-zh", "notes-yue"].includes(id) ? "text" : "file";
  const header = Buffer.from(JSON.stringify({format: 2, dataset: "language-pack/" + id, codec, version: "1",
    compression: "zstd", entries: 0, blocks: [], ...fields}));
  const prefix = Buffer.alloc(12);
  prefix.write("MTRPACK2");
  prefix.writeUInt32LE(header.length, 8);
  return Buffer.concat([prefix, header]);
}
const pack = (id: string) => ({id, file: `Miteiru-language-${id}.mtrpack`, bytes: archive(id).length, sha256: sha(archive(id))});
const manifest = {format: 1, appVersion: tag.slice(1), baseUrl: `https://github.com/${repo}/releases/download/${tag}/`, packs: ids.map(pack)};
const asset = (name: string, bytes: string | Buffer) => ({name, state: "uploaded", digest: "sha256:" + sha(bytes), size: bytes.length});
const existing = (id: string) => asset(pack(id).file, archive(id));
const previous = {tag: owner, draft: false, prerelease: false, published_at: "2026-01-01", assets: ids.slice(0, -1).map(existing)};
const draft = () => ({tag, draft: true, prerelease: false, published_at: null, assets: [] as ReturnType<typeof asset>[]});

test("reuse requires an exact match on a published, older desktop release", () => {
  const en = pack("notes-en");
  const match = existing(en.id);
  for (const changed of [
    {tag: "study-packs-v1"}, {tag}, {tag: "v8.12.0"}, {draft: true}, {prerelease: true}, {published_at: null},
    {assets: [{...match, state: "starter"}]}, {assets: [{...match, name: "x.mtrpack"}]},
    {assets: [{...match, size: match.size + 1}]}, {assets: [{...match, digest: null}]},
    {assets: [{...match, digest: "sha256:" + sha("bad")}]}
  ]) {
    const release = {...previous, assets: [match], ...changed};
    assert.deepEqual(planPacks([en], tag, [release]), [en]);
    if (release.tag !== tag) assert.throws(() => verifyPacks([{...en, releaseTag: release.tag}], tag, [release]));
  }
  const result = planPacks(manifest.packs, tag, [{...previous, tag: "v8.9.0"}, previous]);
  assert.ok(result.slice(0, -1).every(p => p.releaseTag === owner));
  assert.deepEqual(result.at(-1), en);
});

test("the archive must match the category and schema of the release row even with a valid checksum", () => {
  const row = {...pack("notes-ja"), schemaCategory: "study-notes", schemaVersion: 1};
  checkPackHeader(row, archive(row.id));
  checkPackHeader(row, archive(row.id, {schemaCategory: "study-notes", schemaVersion: 1}));
  for (const patch of [{schemaVersion: 2}, {schemaCategory: "spoken"}, {schemaVersion: null},
    {dataset: "language-pack/notes-yue"}, {format: 3}, {codec: "file"}]) {
    assert.throws(() => checkPackHeader(row, archive(row.id, patch)), /schema|header/);
  }
});

test("a modern release requires a complete manifest with local filenames and safe source tags", () => {
  checkManifest(manifest, tag, repo);
  assert.throws(() => checkManifest(manifest, tag, "another/repo"));
  assert.throws(() => checkManifest({...manifest, packs: manifest.packs.slice(0, -1)}, tag, repo), /notes-en/);
  for (const invalid of [{schemaCategory: "spoken"}, {schemaVersion: null}, {schemaVersion: "1"}, {schemaVersion: 2}]) {
    const packs = [{...manifest.packs[0], ...invalid}, ...manifest.packs.slice(1)];
    assert.throws(() => checkManifest({...manifest, packs}, tag, repo), /Unsupported schema/);
  }
  for (const bad of [{releaseTag: "v1.2.3/../.."}, {releaseTag: tag}, {file: "../wrong"}, {bytes: 0}, pack("hanzi")]) {
    const packs = [{...manifest.packs[0], ...bad}, ...manifest.packs.slice(1)];
    assert.throws(() => checkManifest({...manifest, packs}, tag, repo));
  }
});

test("unchanged builds upload only the manifest and retain any duplicate files already on the draft", () => {
  const all = {...previous, assets: ids.map(existing)};
  const current = draft();
  for (const existingCount of [0, 3, ids.length]) {
    current.assets = all.assets.slice(0, existingCount);
    const packs = planPacks(manifest.packs, tag, [current, all]);
    const bytes = Buffer.from(JSON.stringify({...manifest, packs}));
    assert.equal(packs.filter(p => p.releaseTag).length, ids.length - existingCount);
    assert.deepEqual(uploads(packs, bytes, current), [name]);
    verifyPacks(packs, tag, [current, all]);
    current.assets.push(asset(name, bytes));
    assert.deepEqual(uploads(packs, bytes, current), []);
  }
});

test("draft upload, retry, publication checks and offline download all use the installer manifest", () => {
  const work = mkdtempSync(join(tmpdir(), "miteiru-reuse-"));
  const dest = join(work, "offline");
  const current = draft();
  const releases = [previous]; // GitHub's release list can lag behind creation of a draft.
  const uploaded = new Map<string, Buffer<ArrayBuffer>>();
  const requests: string[][] = [];
  const gh = (...args: string[]) => {
    if (args[0] === "api") {
      assert.ok(args.includes("repos/" + repo + "/releases?per_page=100") && args.includes("--paginate"));
      return Buffer.from(releases.map(r => JSON.stringify(r)).join("\n"));
    }
    assert.equal(args[0], "release");
    assert.ok(args.includes(repo));
    const source = args[2];
    if (args[1] === "view") {
      assert.equal(source, tag);
      assert.ok(args.includes("tagName,assets"));
      return Buffer.from(JSON.stringify(current));
    }
    if (args[1] === "upload") {
      assert.equal(source, tag);
      for (const file of args.slice(5)) {
        const bytes = readFileSync(file);
        const key = file.slice(work.length + 1);
        assert.ok(!uploaded.has(key));
        uploaded.set(key, bytes);
        current.assets.push(asset(key, bytes));
      }
    } else {
      assert.equal(args[1], "download");
      if (args.includes("--output")) return uploaded.get(name)!;
      const files = args.flatMap((v, i) => v === "--pattern" ? [args[i + 1]] : []);
      requests.push([source, ...files]);
      for (const file of files) writeFileSync(join(dest, file), archive(manifest.packs.find(p => p.file === file)!.id));
    }
    return Buffer.alloc(0);
  };
  const run = (action: string, dir = work) => releaseLanguagePacks([action, tag, dir], gh, repo);
  try {
    mkdirSync(dest);
    const reset = () => writeFileSync(join(work, name), JSON.stringify(manifest));
    reset();
    for (const p of manifest.packs) writeFileSync(join(work, p.file), archive(p.id));
    run("plan");
    run("upload");
    assert.deepEqual([...uploaded.keys()], [pack("notes-en").file, name]);
    run("upload"); // Even before the list catches up, no second upload is allowed.
    releases.unshift(current);
    run("verify");
    // A platform retry keeps the original URLs even if another older release has since appeared.
    releases.push({...previous, tag: "v8.11.0"});
    reset();
    run("plan");
    run("upload");
    run("verify");
    run("download", dest);
    assert.deepEqual(requests, [[owner, ...previous.assets.map(a => a.name)], [tag, pack("notes-en").file]]);
    assert.deepEqual(readFileSync(join(dest, name)), uploaded.get(name));
    const both = [current.assets[0], previous.assets[0], current.assets[1]];
    for (const row of both) {
      const saved = row.digest;
      row.digest = "sha256:" + sha("changed");
      assert.throws(() => run("verify"), /mismatch/);
      if (current.assets.includes(row)) assert.throws(() => run("upload"), /Refusing to replace/);
      row.digest = saved;
    }
    writeFileSync(join(work, pack("vietnamese").file), "wrong");
    assert.throws(() => run("verify"), /Wrong local bytes/);
  } finally {
    rmSync(work, {recursive: true, force: true});
  }
});
