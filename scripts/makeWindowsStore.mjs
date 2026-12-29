// Package an existing x64 Tauri release for Partner Center. No rebuild, signing or upload.
// See docs/WINDOWS_STORE.md for the four values to copy from Product identity.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {constants, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tauri = path.join(root, 'src-tauri');
const readJson = file => JSON.parse(readFileSync(file, 'utf8'));
const {version} = readJson(path.join(root, 'package.json'));
const {bundle, plugins} = readJson(path.join(tauri, 'tauri.conf.json'));
const {resources} = readJson(path.join(tauri, 'tauri.release.conf.json')).bundle;
const exe = path.join(tauri, 'target/release/miteiru.exe');

const flags = ['identity', 'publisher', 'publisher-name', 'display-name'];
const {values} = parseArgs({options: Object.fromEntries(flags.map(name => [name, {type: 'string'}]))});
for (const name of flags) {
  if (!values[name]?.trim()) throw new Error(`Missing --${name}. See docs/WINDOWS_STORE.md for Partner Center values.`);
}
if (process.platform !== 'win32') throw new Error('Run this on Windows with the Windows SDK installed.');
if (!/^[a-z0-9][a-z0-9.-]{2,49}$/i.test(values.identity) || !/^CN=.+/i.test(values.publisher)) {
  throw new Error('Use Package/Identity/Name and Package/Identity/Publisher (CN=...) from Partner Center.');
}
if (!/^\d+\.\d+\.\d+$/.test(version) || plugins.updater.pubkey) {
  throw new Error('Store packages need a three-part release version and a build without GitHub app updates.');
}
const manifest = readJson(path.join(tauri, 'resources/language-packs.json'));
if (manifest.appVersion !== version || manifest.baseUrl !== `https://github.com/hockyy/miteiru/releases/download/v${version}/`
    || !['japanese', 'hanzi', 'mandarin', 'cantonese', 'vietnamese', 'spoken', 'notes-ja', 'notes-yue', 'notes-zh', 'notes-en']
      .every(id => manifest.packs.some(p => p.id === id))) {
  throw new Error('The staged language packs must match the GitHub release for this version.');
}

const metadata = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', String.raw`
  $ErrorActionPreference = 'Stop'
  $tool = Get-ChildItem "$([Environment]::GetFolderPath('ProgramFilesX86'))\Windows Kits\10\bin\10.*\x64\MakeAppx.exe" |
    Sort-Object { [version]$_.Directory.Parent.Name } -Descending | Select-Object -First 1
  $product = (Get-Item -LiteralPath src-tauri/target/release/miteiru.exe).VersionInfo
  @{tool = $tool.FullName; product = $product.ProductName; version = $product.ProductVersion} | ConvertTo-Json -Compress
`], {cwd: root, encoding: 'utf8', windowsHide: true});
const sdk = JSON.parse(metadata);
if (!sdk.tool) throw new Error('Install the Windows SDK, including x64 MakeAppx.exe.');
if (sdk.product !== 'Miteiru' || sdk.version !== version) throw new Error(`Expected the Miteiru ${version} release executable.`);

const xml = value => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const name = xml(values['display-name']);
const appx = String.raw`<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"
  xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
  xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
  IgnorableNamespaces="uap rescap">
  <Identity Name="${values.identity}" Publisher="${xml(values.publisher)}" Version="${version}.0" ProcessorArchitecture="x64" />
  <Properties>
    <DisplayName>${name}</DisplayName>
    <PublisherDisplayName>${xml(values['publisher-name'])}</PublisherDisplayName>
    <Logo>Assets\50x50.png</Logo>
  </Properties>
  <Dependencies>
    <TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.19041.0" MaxVersionTested="10.0.26100.0" />
  </Dependencies>
  <Resources><Resource Language="en-US" /></Resources>
  <Applications>
    <Application Id="Miteiru" Executable="miteiru.exe" EntryPoint="Windows.FullTrustApplication">
      <uap:VisualElements DisplayName="${name}" Description="${xml(bundle.shortDescription)}"
        BackgroundColor="transparent" Square44x44Logo="Assets\44x44.png" Square150x150Logo="Assets\150x150.png" />
    </Application>
  </Applications>
  <Capabilities><rescap:Capability Name="runFullTrust" /></Capabilities>
</Package>
`;

const output = path.join(root, 'dist/windows-store', `${values.identity}_${version}.0_x64.msix`);
if (existsSync(output)) throw new Error(`Move aside the existing package before running again: ${output}`);
const work = mkdtempSync(path.join(tmpdir(), 'miteiru-store-'));
const stage = path.join(work, 'payload');
const unpacked = path.join(work, 'unpacked');
const packed = path.join(work, 'Miteiru.msix');
const run = (cmd, args) => execFileSync(cmd, args, {cwd: root, stdio: 'inherit', windowsHide: true});
const digest = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const copy = (source, relative) => {
  const dest = path.join(stage, relative);
  mkdirSync(path.dirname(dest), {recursive: true});
  copyFileSync(source, dest, constants.COPYFILE_EXCL);
};
try {
  copy(exe, 'miteiru.exe');
  // Match the regular release's layout without shipping development files or an offline dictionary dump.
  const directories = {
    'libmpv/': ['libmpv-2.dll', 'LICENSE.LGPL'],
    'live-captions/': [
      ...['exe', 'dll', 'deps.json', 'runtimeconfig.json'].map(ext => `MiteiruLiveCaptionsBridge.${ext}`),
      'NAudio.Core.dll', 'NAudio.Wasapi.dll', 'sherpa-onnx.dll', 'sherpa-onnx-c-api.dll', 'onnxruntime.dll',
      'licenses/NAudio.txt', 'licenses/onnxruntime.txt', 'licenses/sherpa-onnx.txt',
    ]
  };
  for (const [source, dest] of Object.entries(resources)) {
    if (dest.endsWith('/')) {
      if (!directories[dest]) throw new Error(`Review new resource directory for Store packaging: ${dest}`);
      if (dest === 'live-captions/' && existsSync(path.join(tauri, source, 'model'))) {
        const files = ['model.int8.onnx', 'tokens.txt', 'silero_vad.onnx', 'LICENSE', 'MODEL_LICENSE.md',
          'LICENSE.silero', 'LICENSE.sherpa-onnx', 'NOTICE.txt'];
        for (const file of files) copy(path.join(tauri, source, 'model', file), path.join(dest, 'model', file));
      }
      for (const file of directories[dest]) copy(path.join(tauri, source, file), path.join(dest, file));
    } else {
      copy(path.join(tauri, source), dest);
    }
  }
  for (const file of ['miteiru.exe', 'libmpv/libmpv-2.dll', 'live-captions/MiteiruLiveCaptionsBridge.exe']) {
    const bytes = readFileSync(path.join(stage, file));
    const offset = bytes.readUInt32LE(60);
    if (bytes.readUInt32LE(offset) !== 0x4550 || bytes.readUInt16LE(offset + 4) !== 0x8664) {
      throw new Error(`Expected an x64 Windows binary: ${file}`);
    }
  }
  run('bun', ['run', 'tauri', 'icon', 'resources/icon.png', '-o', path.join(stage, 'Assets'), '-p', '44', '-p', '50', '-p', '150']);
  writeFileSync(path.join(stage, 'AppxManifest.xml'), appx);
  run(sdk.tool, ['pack', '/d', stage, '/p', packed, '/h', 'SHA256']);
  run(sdk.tool, ['unpack', '/p', packed, '/d', unpacked]);
  for (const file of readdirSync(stage, {recursive: true, withFileTypes: true}).filter(entry => entry.isFile())) {
    const original = path.join(file.parentPath, file.name);
    const relative = path.relative(stage, original);
    if (digest(original) !== digest(path.join(unpacked, relative))) throw new Error(`Unpacked bytes differ: ${relative}`);
  }
  mkdirSync(path.dirname(output), {recursive: true});
  copyFileSync(packed, output, constants.COPYFILE_EXCL);
  console.log(`Verified unsigned Store package: ${output}\nSHA-256: ${digest(output)}`);
} finally {
  rmSync(work, {recursive: true, force: true});
}
