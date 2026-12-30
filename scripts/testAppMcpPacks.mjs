// Test fixtures for the lightweight desktop build. Never download or install into a live profile.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, dirname, join} from 'node:path';
import {scan, tableHeader} from '../main/helpers/dataTable.ts';
import {checkPackHeader} from './data/checkPackHeader.mjs';

const core = ['japanese', 'hanzi', 'mandarin', 'cantonese', 'vietnamese'];
// These five archives use plain ASCII names. Exclude Windows device names and trailing dots too.
const safePart = part => /^[\w-][\w.-]*$/.test(part) && !part.endsWith('.') &&
  !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part);

export async function prepareTestPacks(profile, exe, packDir) {
  const scratch = realpathSync(profile);
  assert.equal(dirname(scratch), realpathSync(tmpdir()));
  assert.match(basename(scratch), /^miteiru-mcp-test-[a-zA-Z0-9]{6}$/);
  assert(!existsSync(join(scratch, 'analyzer-server.json')), 'Test profile is already in use');
  const root = join(scratch, 'language-packs');
  mkdirSync(root); // Exclusive. An existing language-packs directory must never be reused.
  const manifest = JSON.parse(readFileSync(join(dirname(exe), 'language-packs.json'), 'utf8'));
  assert.equal(manifest.format, 1);
  for (const id of core) {
    const pack = manifest.packs.find(row => row.id === id);
    assert.equal(pack?.file, 'Miteiru-language-' + id + '.mtrpack');
    const bytes = readFileSync(join(packDir, pack.file));
    assert.equal(bytes.length, pack.bytes, 'Wrong size for ' + id);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), pack.sha256, 'Wrong SHA256 for ' + id);
    checkPackHeader(pack, bytes);

    // Scan a private copy of the verified bytes, even if another build replaces the original.
    const archive = join(root, pack.file);
    writeFileSync(archive, bytes, {flag: 'wx'});
    const {version, schemaCategory, schemaVersion} = await tableHeader(archive);
    const installedAt = Math.floor(Date.now() / 1000);
    const dir = join(root, [id, pack.sha256.slice(0, 12), installedAt].join('-'));
    const rows = await scan(archive);
    assert(rows.length > 0);
    for (const [key, value] of rows) {
      const parts = key.split('/');
      assert(key.length <= 512 && parts.every(safePart) && pack.plugins.includes(parts[0]), 'Unsafe asset in ' + id);
      const target = join(dir, 'language-assets', ...parts);
      mkdirSync(dirname(target), {recursive: true});
      writeFileSync(target, value, {flag: 'wx'});
    }
    unlinkSync(archive);
    writeFileSync(join(dir, 'pack.json'), JSON.stringify({
      id, schemaCategory, schemaVersion, sha256: pack.sha256, bytes: pack.bytes, version, installedAt,
    }), {flag: 'wx'});
  }
}
