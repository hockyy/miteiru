import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdtempSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {dmgRecord, lookupTicket, recordForFile, ticketAvailable} from "../scripts/checkMacosTicket.mjs";

const digest = (data: Buffer) => createHash("sha256").update(data).digest();
const recordName = "2/2/" + "ab".repeat(20);
const ticket = {recordName, recordType: "DeveloperIDTicket", deleted: false,
  fields: {signedTicket: {type: "BYTES", value: "AQID"}}};

// Synthetic single-page DMG with a short final read and a three-entry slot table.
// The CMS bytes are a placeholder. Apple still verifies the signature separately.
function image() {
  const data = Buffer.alloc(1024 * 1024 + 27, 0x71);
  const footer = Buffer.alloc(512);
  footer.write("koly");
  footer.writeUInt32BE(4, 4);
  footer.writeUInt32BE(512, 8);
  footer.writeUInt32BE(27, 220);
  footer.writeUInt32BE(data.length - 27, 228);
  footer.writeUInt32BE(data.length, 300);
  const blob = (magic: number, size: number) => {
    const b = Buffer.alloc(size);
    b.writeUInt32BE(magic);
    b.writeUInt32BE(size, 4);
    return b;
  };
  const requirements = blob(0xfade0c01, 12);
  const cms = blob(0xfade0b01, 12);
  const first = 52 + 6 * 32;
  const cd = blob(0xfade0c02, first + 32);
  cd.writeUInt32BE(first, 16);
  cd.writeUInt32BE(6, 24);
  cd.writeUInt32BE(1, 28);
  cd.writeUInt32BE(data.length, 32);
  cd[36] = 32;
  cd[37] = 2;
  digest(data).copy(cd, first);
  digest(requirements).copy(cd, first - 2 * 32);
  digest(footer).copy(cd, first - 6 * 32);
  const signature = Buffer.concat([Buffer.alloc(36), cd, requirements, cms]);
  [0xfade0cc0, signature.length, 3, 0, 36, 2, 36 + cd.length, 65536, 36 + cd.length + requirements.length]
    .forEach((v, i) => signature.writeUInt32BE(v, i * 4));
  footer.writeUInt32BE(signature.length, 308);
  const bytes = Buffer.concat([data, signature, footer]);
  return {bytes, signature, footer, dataHash: digest(data), record: "2/2/" + digest(cd).toString("hex").slice(0, 40)};
}

test("lookup ID comes from the primary CodeDirectory of the exact signed DMG", () => {
  const {bytes, footer, record} = image();
  const dir = mkdtempSync(join(tmpdir(), "miteiru-ticket-"));
  const file = join(dir, "signed.dmg");
  try {
    writeFileSync(file, bytes);
    const sha = digest(bytes).toString("hex");
    assert.equal(recordForFile(file, sha.toUpperCase()), record);
    assert.deepEqual(bytes.subarray(-512), footer);
    assert.throws(() => recordForFile(file, "0".repeat(64)), /SHA-256 mismatch/);
    bytes.writeUInt32BE(0xffffffff, bytes.length - 512 + 304);
    writeFileSync(file, bytes);
    assert.throws(() => recordForFile(file, sha), /signature range/);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});

test("invalid slot tables, unsupported hash types and modified content fail closed", () => {
  const {signature, footer, dataHash, record} = image();
  const parse = () => dmgRecord(signature, footer, dataHash);
  assert.equal(parse(), record);
  for (const index of [0, 8, 16, 36 + 37, 36 + 52, signature.length - 13]) {
    signature[index] ^= 0xff;
    assert.throws(parse);
    signature[index] ^= 0xff;
  }
  assert.throws(() => dmgRecord(signature, footer, Buffer.alloc(32)), /digest mismatch/);
  assert.equal(parse(), record);
});

test("only an explicit NOT_FOUND for the requested record means no ticket", () => {
  assert.equal(ticketAvailable(recordName, {records: [ticket]}), true);
  assert.equal(ticketAvailable(recordName, {records: [{recordName, serverErrorCode: "NOT_FOUND"}]}), false);
  for (const records of [[], [ticket, ticket], [{recordName: "other", serverErrorCode: "NOT_FOUND"}],
    [{recordName, serverErrorCode: "TRY_AGAIN"}], [{...ticket, deleted: true}], [{...ticket, fields: {}}],
    [{...ticket, fields: {signedTicket: {type: "BYTES", value: "!"}}}]]) {
    assert.throws(() => ticketAvailable(recordName, {records}));
  }
});

test("one request sends only the public record, rejects redirects and reports service failures", async () => {
  let calls = 0;
  const fake = async (url: string, init: RequestInit) => {
    calls++;
    assert.equal(new URL(url).origin, "https://api.apple-cloudkit.com");
    assert.equal(init.redirect, "error");
    assert.equal(init.credentials, "omit");
    assert.deepEqual(JSON.parse(String(init.body)), {records: [{recordName}]});
    return Response.json({records: [ticket]});
  };
  assert.equal(await lookupTicket(recordName, fake), true);
  await assert.rejects(lookupTicket(recordName + "extra", fake), /record name/);
  assert.equal(calls, 1);
  await assert.rejects(lookupTicket(recordName, async () => new Response("", {status: 404})), /HTTP 404/);
  await assert.rejects(lookupTicket(recordName, async () => new Response("bad json")));
  await assert.rejects(lookupTicket(recordName, async () => new Response(new Uint8Array(2097153))), /Oversized/);
});
