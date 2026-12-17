// Build a WinGet submission from a published Windows release. No uploads or installs.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

const here = path.dirname(fileURLToPath(import.meta.url));
const defaultOut = path.resolve(here, '../../dist/winget-submission');
const repository = 'hockyy/miteiru';
const usage = 'Usage: bun scripts/winget/prepare.mjs vX.Y.Z [--out <directory>]';

async function download(url) {
  const headers = {'User-Agent': 'Miteiru-WinGet'};
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  if (token && new URL(url).origin === 'https://api.github.com') headers.Authorization = `Bearer ${token}`;
  const response = await fetch(url, {headers, signal: AbortSignal.timeout(30000)});
  if (!response.ok) throw new Error(`HTTP ${response.status} fetching ${url}`);
  return response.text();
}

async function releaseHash(tag, version, read) {
  const release = JSON.parse(await read(`https://api.github.com/repos/${repository}/releases/tags/${tag}`));
  if (release.tag_name !== tag || release.draft !== false || release.prerelease !== false) {
    throw new Error(`Expected a published stable release for ${tag}.`);
  }
  const asset = name => {
    const matches = release.assets.filter(item => item.name === name);
    const url = `https://github.com/${repository}/releases/download/${tag}/${name}`;
    if (matches.length !== 1 || matches[0].state !== 'uploaded' || matches[0].browser_download_url !== url) {
      throw new Error(`Expected one uploaded asset at ${url}`);
    }
    return matches[0];
  };
  const installer = asset(`Miteiru_${version}_x64-setup.exe`);
  const hash = /^sha256:([a-f0-9]{64})$/i.exec(installer.digest)?.[1].toUpperCase();
  if (!hash || /^0+$/.test(hash)) throw new Error(`Missing or invalid GitHub SHA-256 for ${installer.name}`);

  const metadata = asset('windows-verification.json');
  const text = await read(metadata.browser_download_url);
  if (metadata.digest && metadata.digest !== 'sha256:' + createHash('sha256').update(text).digest('hex')) {
    throw new Error('windows-verification.json does not match its GitHub digest.');
  }
  const details = JSON.parse(text);
  if (details.installer !== installer.name || typeof details.sha256 !== 'string' || details.sha256.toUpperCase() !== hash) {
    throw new Error('windows-verification.json disagrees with the published installer name or SHA-256.');
  }
  if (typeof details.attestation !== 'string' ||
      !/^https:\/\/github\.com\/hockyy\/miteiru\/attestations\/[1-9]\d*$/.test(details.attestation)) {
    throw new Error('Missing or invalid Miteiru GitHub attestation link.');
  }
  return hash;
}

function validate(dir) {
  execFileSync('winget', ['validate', '--manifest', dir, '--disable-interactivity'], {stdio: 'inherit', windowsHide: true});
}

export async function prepare(tag, {out = defaultOut, read = download, check = validate} = {}) {
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error(usage);
  const version = tag.slice(1);
  const parent = path.resolve(out, 'manifests/h/Hocky/Miteiru');
  const destination = path.join(parent, version);
  if (existsSync(destination)) throw new Error(`Already exists: ${destination}. Choose another --out directory.`);
  const hash = await releaseHash(tag, version, read);

  // Keep the version directory absent until all three files have passed validation.
  mkdirSync(parent, {recursive: true});
  const staging = mkdtempSync(path.join(parent, '.prepare-'));
  try {
    for (const file of ['Hocky.Miteiru.yaml', 'Hocky.Miteiru.installer.yaml', 'Hocky.Miteiru.locale.en-US.yaml']) {
      const template = readFileSync(path.join(here, file + '.in'), 'utf8');
      writeFileSync(path.join(staging, file), template.replaceAll('@VERSION@', version).replaceAll('@SHA256@', hash));
    }
    check(staging);
    renameSync(staging, destination);
    return destination;
  } finally {
    rmSync(staging, {recursive: true, force: true});
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const {positionals, values} = parseArgs({allowPositionals: true, options: {out: {type: 'string'}}});
    if (positionals.length !== 1 || values.out === '') throw new Error(usage);
    console.log(await prepare(positionals[0], {out: values.out}));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
