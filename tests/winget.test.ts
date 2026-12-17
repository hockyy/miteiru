import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync, mkdtempSync, readdirSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {prepare} from '../scripts/winget/prepare.mjs';

declare const Bun: {YAML: {parse(text: string): Record<string, any>}};
const tag = 'v10.12.3';
const version = tag.slice(1);
const download = `https://github.com/hockyy/miteiru/releases/download/${tag}/`;
const installer = `Miteiru_${version}_x64-setup.exe`;
const sha256 = createHash('sha256').update('installer').digest('hex');
const parent = 'manifests/h/Hocky/Miteiru';

function fixture(changes = {}) {
  const metadata = JSON.stringify({
    installer, sha256, attestation: 'https://github.com/hockyy/miteiru/attestations/123',
    authenticode: false, publisher: null, ...changes
  });
  const asset = (name: string, hash: string) => ({
    name, state: 'uploaded', browser_download_url: download + name, digest: 'sha256:' + hash
  });
  const release = {
    tag_name: tag, draft: false, prerelease: false,
    assets: [asset(installer, sha256), asset('windows-verification.json', createHash('sha256').update(metadata).digest('hex'))]
  };
  const read = async (url: string) => {
    if (url === `https://api.github.com/repos/hockyy/miteiru/releases/tags/${tag}`) return JSON.stringify(release);
    assert.equal(url, download + 'windows-verification.json');
    return metadata;
  };
  return {release, read};
}

async function withOutput(run: (out: string) => Promise<void>) {
  const out = mkdtempSync(join(tmpdir(), 'miteiru-winget-'));
  try {
    await run(out);
  } finally {
    rmSync(out, {recursive: true, force: true});
  }
}

test('prepare validates all three files, preserves ARP identity and refuses to overwrite a version', () => withOutput(async out => {
  const {read} = fixture();
  const destination = join(out, parent, version);
  let validated = false;
  const check = (dir: string) => {
    assert.equal(existsSync(destination), false);
    const files = readdirSync(dir);
    assert.equal(files.length, 3);
    const manifests = files.map(file => {
      const text = readFileSync(join(dir, file), 'utf8');
      assert.doesNotMatch(text, /@[A-Z0-9]+@|PLACEHOLDER/);
      const data = Bun.YAML.parse(text);
      assert.equal(data.PackageIdentifier, 'Hocky.Miteiru');
      assert.equal(data.PackageVersion, version);
      assert.equal(data.ManifestVersion, '1.28.0');
      return data;
    });
    const [locale, setup, entry] = ['defaultLocale', 'installer', 'version'].map(type =>
      manifests.find(m => m.ManifestType === type)!);
    assert.equal(entry.DefaultLocale, locale.PackageLocale);
    assert.equal(locale.ReleaseNotesUrl, `https://github.com/hockyy/miteiru/releases/tag/${tag}`);
    assert.equal(locale.Publisher, 'hocky');
    assert.equal(setup.Scope, 'user');
    assert.equal(setup.InstallerType, 'nullsoft');
    assert.deepEqual(setup.AppsAndFeaturesEntries, [{DisplayName: 'Miteiru', Publisher: 'hocky', ProductCode: 'Miteiru'}]);
    assert.deepEqual(setup.InstallerSwitches, {Silent: '/S', SilentWithProgress: '/P', Upgrade: '/UPDATE'});
    assert.deepEqual(setup.Installers, [{Architecture: 'x64', InstallerUrl: download + installer, InstallerSha256: sha256.toUpperCase()}]);
    validated = true;
  };
  assert.equal(await prepare(tag, {out, read, check}), destination);
  assert.equal(validated, true);
  await assert.rejects(prepare(tag, {out, read, check}), /Already exists/);
  assert.equal(readdirSync(destination).length, 3);
}));

test('reject draft, prerelease, wrong version, incomplete assets and missing or invalid digests', () => withOutput(async out => {
  await assert.rejects(prepare('v1.2.3/../../etc', {out, read: fixture().read}), /Usage/);
  for (const mutate of [
    r => { r.draft = true; },
    r => { r.prerelease = true; },
    r => { r.tag_name = 'v1.2.3'; },
    r => { r.assets.pop(); },
    r => { r.assets.push(r.assets[0]); },
    r => { r.assets[1].state = 'new'; },
    r => { r.assets[0].browser_download_url = 'https://example.org/app.exe'; },
    r => { r.assets[0].digest = ''; },
    r => { r.assets[0].digest = 'sha256:' + '0'.repeat(64); },
    r => { r.assets[1].digest = 'sha256:' + 'f'.repeat(64); }
  ] as ((release: ReturnType<typeof fixture>['release']) => void)[]) {
    const {release, read} = fixture();
    mutate(release);
    await assert.rejects(prepare(tag, {out, read}), /published stable release|uploaded asset|SHA-256|GitHub digest/);
  }
  assert.deepEqual(readdirSync(out), []);
}));

test('verification must name the same installer and hash and link to a Miteiru attestation', () => withOutput(async out => {
  for (const changes of [
    {installer: 'other.exe'}, {sha256: '1'.repeat(64)}, {sha256: undefined}, {attestation: undefined},
    {attestation: 'https://github.com/hockyy/other/attestations/123'},
    {attestation: 'https://github.com/hockyy/miteiru/attestations/'}
  ]) {
    await assert.rejects(prepare(tag, {out, read: fixture(changes).read}), /disagrees|attestation link/);
  }
  assert.deepEqual(readdirSync(out), []);
}));

test('failed WinGet validation leaves no partial submission', () => withOutput(async out => {
  const check = () => { throw new Error('WinGet rejected'); };
  await assert.rejects(prepare(tag, {out, read: fixture().read, check}), /WinGet rejected/);
  assert.deepEqual(readdirSync(join(out, parent)), []);
}));
