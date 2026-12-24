// Keep the complete pack set for local smoke tests. On GitHub a pack lives on
// the first release that needs those bytes. Each later manifest links directly
// to the asset, so installs never need an API call or a chain of manifests.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkTableSchema} from '../main/helpers/tableSchema.mjs';
import {checkPackHeader} from './data/checkPackHeader.mjs';

const manifestFile = 'language-packs.json';
const required = ['japanese', 'hanzi', 'mandarin', 'cantonese', 'vietnamese', 'spoken', 'notes-ja', 'notes-yue', 'notes-zh', 'notes-en'];
const tagPattern = /^v\d+\.\d+\.\d+$/;
const compare = (a, b) => a.localeCompare(b, 'en', {numeric: true});
const legacy = tag => compare(tag, 'v8.11.1') < 0;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const assetFor = (release, name) => release?.assets.find(a => a.name === name && a.state === 'uploaded');
const matches = (asset, pack) => asset?.size === pack.bytes && asset.digest === 'sha256:' + pack.sha256;

function stableBefore(release, tag) {
  return release && !release.draft && !release.prerelease && release.published_at &&
    tagPattern.test(release.tag) && compare(release.tag, tag) < 0;
}

export function checkManifest(data, tag, repo) {
  if (!tagPattern.test(tag) || data.format !== 1 || data.appVersion !== tag.slice(1) ||
      data.baseUrl !== `https://github.com/${repo}/releases/download/${tag}/` || !Array.isArray(data.packs)) {
    throw new Error(`Invalid ${manifestFile} for ${repo} ${tag}`);
  }
  const ids = new Set();
  for (const p of data.packs) {
    if (typeof p.id !== 'string' || !/^[a-z0-9-]+$/.test(p.id) || ids.has(p.id) || p.file !== `Miteiru-language-${p.id}.mtrpack` ||
        !Number.isSafeInteger(p.bytes) || p.bytes <= 0 || !/^[0-9a-f]{64}$/.test(p.sha256) ||
        (p.releaseTag !== undefined && (typeof p.releaseTag !== 'string' || !tagPattern.test(p.releaseTag) || compare(p.releaseTag, tag) >= 0))) {
      throw new Error(`Invalid or repeated pack ${p.id}`);
    }
    checkTableSchema('language-pack/' + p.id, p);
    ids.add(p.id);
  }
  if (!legacy(tag)) {
    for (const id of required) if (!ids.has(id)) throw new Error(`Missing pack ${id}`);
  }
  if (!ids.size) throw new Error('No packs in the release manifest');
  return data.packs;
}

/** Only older, public desktop releases in this repository can supply matching bytes. */
export function planPacks(packs, tag, releases) {
  const older = releases.filter(r => stableBefore(r, tag)).sort((a, b) => compare(b.tag, a.tag));
  const current = releases.find(r => r.tag === tag);
  return packs.map(pack => {
    const row = {...pack};
    delete row.releaseTag;
    // Retain existing assets for a one-platform rebuild or a retry.
    if (!assetFor(current, pack.file)) {
      const owner = older.find(r => matches(assetFor(r, pack.file), pack));
      if (owner) row.releaseTag = owner.tag;
    }
    return row;
  });
}

/** Re-check GitHub just before publication, including assets on earlier releases. */
export function verifyPacks(packs, tag, releases) {
  for (const pack of packs) {
    const owner = pack.releaseTag ?? tag;
    const release = releases.find(r => r.tag === owner);
    if ((owner !== tag && !stableBefore(release, tag)) || !matches(assetFor(release, pack.file), pack)) {
      throw new Error(`Missing, unpublished or mismatched ${pack.file} on ${owner}`);
    }
  }
}

const github = (...args) => execFileSync('gh', args, {maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit']});

function inventory(gh, repo) {
  // Use a compact row per release. A repository with many old builds spans multiple pages.
  const query = '.[] | {tag: .tag_name,draft,prerelease,published_at,assets:[.assets[] | {name,state,size,digest}]} | @json';
  return gh('api', '--paginate', `repos/${repo}/releases?per_page=100`, '--jq', query)
    .toString().trim().split(/\r?\n/).filter(Boolean).map(row => JSON.parse(row));
}

function verifyFiles(packs, dir) {
  for (const pack of packs) {
    const bytes = readFileSync(path.join(dir, pack.file));
    if (bytes.length !== pack.bytes || digest(bytes) !== pack.sha256) throw new Error(`Wrong local bytes for ${pack.file}`);
    checkPackHeader(pack, bytes);
  }
}

// A retry must never replace an asset that an existing installer may reference.
export function uploads(packs, manifest, current) {
  const files = packs.filter(p => !p.releaseTag);
  files.push({file: manifestFile, bytes: manifest.length, sha256: digest(manifest)});
  return files.filter(p => {
    const asset = assetFor(current, p.file);
    if (asset && !matches(asset, p)) throw new Error(`Refusing to replace ${p.file} on ${current.tag}`);
    return !asset;
  }).map(p => p.file);
}

export function releaseLanguagePacks([action, tag, target], gh = github, repo = process.env.GITHUB_REPOSITORY || 'hockyy/miteiru') {
  if (!tagPattern.test(tag) || !['plan', 'upload', 'verify', 'download', 'asset'].includes(action)) {
    throw new Error('Usage: node scripts/releaseLanguagePacks.mjs plan|upload|verify|download|asset vX.Y.Z [directory or asset name]');
  }
  // Planning queried the release list only seconds before creating the draft.
  // That list can still be cached without the new draft. Upload needs only
  // the exact tag and its assets, including anything left by an earlier try.
  const releases = action === 'upload'
    ? [JSON.parse(gh('release', 'view', tag, '--repo', repo, '--json', 'tagName,assets', '--jq', '{tag:.tagName,assets}').toString())]
    : inventory(gh, repo);
  const current = releases.find(r => r.tag === tag);
  if (!current && action !== 'plan') throw new Error(`No release for ${tag}`);
  const dir = target || 'dist/language-packs';
  const local = path.join(dir, manifestFile);
  const remote = action === 'download' || action === 'asset';
  if (remote && legacy(tag)) {
    // Old installers load every pack from their own release and have no manifest asset.
    if (action === 'download') gh('release', 'download', tag, '--repo', repo, '--pattern', '*.mtrpack', '--dir', dir);
    else {
      const asset = assetFor(current, target);
      if (!asset) throw new Error(`No ${target} on ${tag}`);
      console.log(JSON.stringify({...asset, tag}));
    }
    return;
  }
  const downloadManifest = () => gh('release', 'download', tag, '--repo', repo, '--pattern', manifestFile, '--output', '-');
  const manifest = remote ? downloadManifest() : readFileSync(local);
  const data = JSON.parse(manifest.toString());
  const packs = checkManifest(data, tag, repo);
  if (!remote) verifyFiles(packs, dir);
  if (action === 'plan') {
    if (assetFor(current, manifestFile)) {
      // Rebuilding a single platform must use the other installers' exact source tags.
      const saved = JSON.parse(downloadManifest().toString());
      const pinned = checkManifest(saved, tag, repo);
      data.packs = packs.map(p => ({...p, releaseTag: pinned.find(old => old.id === p.id)?.releaseTag}));
      if (JSON.stringify(data) !== JSON.stringify(saved)) throw new Error(`The pack manifest for ${tag} changed`);
    } else {
      data.packs = planPacks(packs, tag, releases);
    }
    for (const p of data.packs) console.log(`${p.file} from ${p.releaseTag ?? tag}`);
    writeFileSync(local, JSON.stringify(data, null, 2) + '\n');
    return;
  }
  if (action === 'upload') {
    const files = uploads(packs, manifest, current);
    if (files.length) gh('release', 'upload', tag, '--repo', repo, ...files.map(name => path.join(dir, name)));
    return;
  }
  if (!legacy(tag) && !matches(assetFor(current, manifestFile), {bytes: manifest.length, sha256: digest(manifest)})) {
    throw new Error(`Missing or mismatched ${manifestFile} on ${tag}`);
  }
  verifyPacks(packs, tag, releases);
  if (action === 'asset') {
    const p = packs.find(row => row.file === target);
    if (!p) throw new Error(`No ${target} on ${tag}`);
    console.log(JSON.stringify({tag: p.releaseTag ?? tag, name: p.file, size: p.bytes, digest: 'sha256:' + p.sha256}));
    return;
  }
  if (action === 'download') {
    for (const owner of new Set(packs.map(p => p.releaseTag ?? tag))) {
      const files = packs.filter(p => (p.releaseTag ?? tag) === owner);
      gh('release', 'download', owner, '--repo', repo, '--dir', dir, ...files.flatMap(p => ['--pattern', p.file]));
    }
    verifyFiles(packs, dir);
    writeFileSync(local, manifest);
  }
  console.log(`Verified ${packs.length} language packs for ${tag} (${packs.filter(p => p.releaseTag).length} reused).`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) releaseLanguagePacks(process.argv.slice(2));
