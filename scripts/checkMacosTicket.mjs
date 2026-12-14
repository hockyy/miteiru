// One public Apple ticket lookup. Exit 0 when a ticket is available, 2 when
// absent, 1 for errors. Only notarytool, stapler and Gatekeeper gate a release.
// https://github.com/indygreg/apple-platform-rs/blob/0ebbd2ef3b96d5adccc30b1cad4deea38cd735c4/apple-codesign/src/stapling.rs#L186-L208
import {createHash} from 'node:crypto';
import {closeSync, fstatSync, openSync, readSync} from 'node:fs';

const endpoint = 'https://api.apple-cloudkit.com/database/1/com.apple.gk.ticket-delivery/production/public/records/lookup';
const limit = 2 * 1024 * 1024;
const sha256 = bytes => createHash('sha256').update(bytes).digest();
const check = (ok, message) => { if (!ok) throw new Error(message); };

// Miteiru uses a single SHA-256 code page covering the image before its signature.
// Verify the image, requirements and normalized UDIF trailer against the primary
// CodeDirectory. Apple's record uses its first 20 digest bytes, not the DMG hash.
export function dmgRecord(signature, footer, contentHash) {
  const count = signature.readUInt32BE(8);
  check(signature.readUInt32BE(0) === 0xfade0cc0 && signature.readUInt32BE(4) === signature.length &&
    count <= 128 && 12 + count * 8 <= signature.length, 'Invalid signature header');
  const slots = new Map();
  for (let i = 0; i < count; i++) {
    const slot = signature.readUInt32BE(12 + i * 8);
    const pos = signature.readUInt32BE(16 + i * 8);
    check(!slots.has(slot) && pos >= 12 + count * 8 && pos <= signature.length - 8, 'Invalid signature slot');
    const size = signature.readUInt32BE(pos + 4);
    check(size >= 8 && size <= signature.length - pos, 'Invalid signature length');
    slots.set(slot, signature.subarray(pos, pos + size));
  }
  const cd = slots.get(0);
  check(cd?.readUInt32BE(0) === 0xfade0c02 && cd.length >= 44 &&
    slots.get(2)?.readUInt32BE(0) === 0xfade0c01 && slots.get(65536)?.readUInt32BE(0) === 0xfade0b01,
  'Missing signed DMG components');
  const first = cd.readUInt32BE(16);
  const special = cd.readUInt32BE(24);
  check(cd[36] === 32 && cd[37] === 2 && cd[39] === 0 && cd.readUInt32BE(28) === 1 &&
    cd.readUInt32BE(32) === Number(footer.readBigUInt64BE(296)) &&
    special >= 6 && first >= 44 + 32 * special && first + 32 <= cd.length, 'Unsupported DMG CodeDirectory');
  const normalized = Buffer.from(footer);
  normalized.fill(0, 304, 312); // The signed trailer has zero signature length.
  for (const [slot, digest] of [[0, contentHash], [2, sha256(slots.get(2))], [6, sha256(normalized)]]) {
    const offset = first - slot * 32;
    check(cd.subarray(offset, offset + 32).equals(digest), 'DMG CodeDirectory digest mismatch');
  }
  return '2/2/' + sha256(cd).subarray(0, 20).toString('hex');
}

export function recordForFile(file, expected) {
  check(/^[a-f0-9]{64}$/i.test(expected), 'Provide the SHA-256 of the signed submission');
  const fd = openSync(file, 'r');
  try {
    const {size} = fstatSync(fd);
    const read = (position, bytes) => {
      check(readSync(fd, bytes, 0, bytes.length, position) === bytes.length, 'Short DMG read');
      return bytes;
    };
    check(size >= 512, 'Short DMG');
    const footer = read(size - 512, Buffer.alloc(512));
    check(footer.toString('latin1', 0, 4) === 'koly' && footer.readUInt32BE(4) === 4 &&
      footer.readUInt32BE(8) === 512, 'Invalid UDIF trailer');
    const offset = Number(footer.readBigUInt64BE(296));
    const length = Number(footer.readBigUInt64BE(304));
    check(offset > 0 && offset <= 0xffffffff && length >= 12 && length <= limit &&
      offset + length === size - 512 && footer.readBigUInt64BE(216) + footer.readBigUInt64BE(224) === BigInt(offset),
    'Invalid DMG signature range');
    const hash = createHash('sha256');
    const chunk = Buffer.allocUnsafe(Math.min(offset, 1024 * 1024));
    for (let p = 0; p < offset; p += chunk.length) {
      hash.update(read(p, chunk.subarray(0, offset - p)));
    }
    const contentHash = hash.copy().digest();
    const signature = read(offset, Buffer.allocUnsafe(length));
    check(hash.update(signature).update(footer).digest('hex') === expected.toLowerCase(), 'Submission SHA-256 mismatch');
    return dmgRecord(signature, footer, contentHash);
  } finally {
    closeSync(fd);
  }
}

export function ticketAvailable(recordName, response) {
  const records = response?.records;
  check(Array.isArray(records) && records.length === 1 && records[0]?.recordName === recordName,
    'Unexpected Apple ticket response');
  const record = records[0];
  if (record.serverErrorCode === 'NOT_FOUND') return false;
  const field = record.fields?.signedTicket;
  check(!record.serverErrorCode && !record.deleted && record.recordType === 'DeveloperIDTicket' &&
    field?.type === 'BYTES' && typeof field.value === 'string' && field.value.length &&
    Buffer.from(field.value, 'base64').toString('base64') === field.value, 'Invalid Apple ticket response');
  return true;
}

export async function lookupTicket(recordName, request = fetch) {
  check(/^2\/2\/[a-f0-9]{40}$/.test(recordName), 'Expected a record name of the form 2/2/<40 lowercase hex digits>');
  const response = await request(endpoint, {
    method: 'POST', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(15_000),
    headers: {'Content-Type': 'application/json', Accept: 'application/json'},
    body: JSON.stringify({records: [{recordName}]})
  });
  check(response.status === 200, 'Apple ticket service returned HTTP ' + response.status);
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    check(size <= limit, 'Oversized Apple ticket response');
    chunks.push(chunk);
  }
  return ticketAvailable(recordName, JSON.parse(Buffer.concat(chunks).toString('utf8')));
}

if (import.meta.main) {
  try {
    const [file, arg, ...rest] = process.argv.slice(2);
    check(file && arg && !rest.length, 'Usage: bun scripts/checkMacosTicket.mjs <signed.dmg> <sha256> | --record 2/2/<cdhash>');
    const record = file === '--record' ? arg : recordForFile(file, arg);
    const found = await lookupTicket(record);
    console.log(record);
    console.error(found ? 'Ticket available. Confirm with Apple and staple the original image.' :
      'No public ticket yet. This does not distinguish a pending submission from a rejection.');
    process.exitCode = found ? 0 : 2;
  } catch (error) {
    console.error('Ticket lookup inconclusive. ' + error.message);
    process.exitCode = 1;
  }
}
