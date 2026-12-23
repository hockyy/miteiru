import assert from "node:assert/strict";
import {test} from "node:test";
import {extractAssFontFace, readAssFontNames} from "../renderer/utils/assFontNames";
import {face, names} from "./helpers/assFont";

test("localized ASS family and face names are deduplicated and matched with OS/2 style", () => {
  const font = Buffer.alloc(520).subarray(8);
  const os2 = Buffer.alloc(64);
  os2.writeUInt16BE(650, 4);
  os2.writeUInt16BE(0x200, 62); // Oblique
  face(font, 0, [["OS/2", 64, os2], ["name", 128, names(
    [1, "明朝"], [1, "Mincho", 0], [4, "Mincho Bold"], [6, "Mincho-Bold"],
    [16, "Mincho"], [21, "Mincho Pro"], [1, "Caf\x8e", 1], [2, "Bold"], [4, "\ud800"]
  )]]);
  font.write("OTTO");
  assert.deepEqual(readAssFontNames(font), [{
    names: ["明朝", "Mincho", "Mincho Bold", "Mincho-Bold", "Mincho Pro", "Café"],
    weight: 650, italic: true
  }]);
});

test("missing font style fields fall back to head flags or regular", () => {
  const font = Buffer.alloc(256);
  const head = Buffer.alloc(54);
  head.writeUInt16BE(3, 44);
  face(font, 0, [["head", 64, head], ["name", 128, names([1, "Family"])]]);
  assert.deepEqual(readAssFontNames(font), [{names: ["Family"], weight: 700, italic: true}]);
  face(font, 0, [["name", 128, names([1, "Family"])]]);
  assert.deepEqual(readAssFontNames(font), [{names: ["Family"], weight: 400, italic: false}]);
  assert.equal(extractAssFontFace(font, 0), undefined);
});

test("malformed fonts and invalid name offsets are skipped", () => {
  const font = Buffer.alloc(128);
  face(font, 0, [["name", 64, names([1, "Test"])]]);
  for (const length of [0, 11, 20, 65, 89]) {
    assert.deepEqual(readAssFontNames(font.subarray(0, length)), []);
  }
  font.writeUInt16BE(0xffff, 64 + 16);
  assert.deepEqual(readAssFontNames(font), []);
  font.writeUInt32BE(0xffffffff, 20);
  assert.deepEqual(readAssFontNames(font), []);
  font.write("ttcf");
  font.writeUInt32BE(0xffffffff, 8);
  assert.deepEqual(readAssFontNames(font), []);
});

test("TTC faces preserve their indices and shared tables when extracted as standalone fonts", () => {
  const font = Buffer.alloc(520).subarray(8);
  font.write("ttcf");
  font.writeUInt32BE(0x10000, 4);
  font.writeUInt32BE(3, 8);
  font.writeUInt32BE(32, 12);
  font.writeUInt32BE(0xffffffff, 16); // A damaged face between two valid ones
  font.writeUInt32BE(96, 20);
  const head = Buffer.alloc(54);
  head.writeUInt16BE(2, 44);
  face(font, 32, [["head", 160, head], ["name", 224, names([1, "Sans"])]]);
  face(font, 96, [["head", 160, head], ["name", 288, names([1, "Serif"])]]);
  const original = Buffer.from(font);
  const faces = readAssFontNames(font);
  assert.deepEqual(faces, [
    {names: ["Sans"], weight: 400, italic: true, faceIndex: 0},
    {names: ["Serif"], weight: 400, italic: true, faceIndex: 2}
  ]);
  for (const {faceIndex, ...metadata} of faces) {
    assert.ok(faceIndex !== undefined);
    const extracted = extractAssFontFace(font, faceIndex);
    assert.ok(extracted);
    assert.deepEqual(readAssFontNames(extracted), [metadata]);
    const bytes = Buffer.from(extracted);
    let sum = 0;
    for (let i = 0; i < bytes.length; i += 4) sum += bytes.readUInt32BE(i);
    assert.equal(sum >>> 0, 0xb1b0afba);
  }
  for (const invalid of [-1, 0.5, 1, 3]) assert.equal(extractAssFontFace(font, invalid), undefined);
  assert.deepEqual(font, original);
  assert.equal(extractAssFontFace(font, 0, 100), undefined, "honor the remaining expansion budget");
});
