export interface AssFontNames {
  names: string[];
  weight: number;
  italic: boolean;
  /** Position in a TrueType/OpenType collection. Standalone faces need no extraction. */
  faceIndex?: number;
}

const TTC = 0x74746366; // ttcf
const SFNT = new Set([0x00010000, 0x74727565, 0x4f54544f]); // TrueType, Apple true, OTTO
const NAME_IDS = new Set([1, 4, 6, 16, 21]); // Family, full, PostScript, typographic and WWS family
const utf16 = new TextDecoder("utf-16be", {fatal: true});
const macRoman = new TextDecoder("macintosh");

interface Table {
  offset: number;
  length: number;
  record: number;
}

// Attachments are untrusted. Limit work even if many records point to the same bytes.
function faceOffsets(view: DataView): number[] {
  if (view.byteLength < 12) return [];
  if (view.getUint32(0) !== TTC) return [0];
  const count = view.getUint32(8);
  if (count > 128 || 12 + 4 * count > view.byteLength) return [];
  return Array.from({length: count}, (_, i) => view.getUint32(12 + 4 * i));
}

function directory(view: DataView, start: number) {
  if (start + 12 > view.byteLength || !SFNT.has(view.getUint32(start))) return;
  const count = view.getUint16(start + 4);
  if (count > 256 || start + 12 + 16 * count > view.byteLength) return;
  const tables = new Map<string, Table>();
  for (let i = 0; i < count; i++) {
    const record = start + 12 + i * 16;
    const tag = String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + record, 4));
    // Even in collections these are file offsets, not relative to the face directory.
    const offset = view.getUint32(record + 8);
    const length = view.getUint32(record + 12);
    if (offset + length > view.byteLength || tables.has(tag)) return;
    tables.set(tag, {offset, length, record});
  }
  return tables;
}

function aliases(view: DataView, table: Table): string[] {
  const {offset, length} = table;
  if (length < 6 || view.getUint16(offset) > 1) return [];
  const count = view.getUint16(offset + 2);
  const pool = view.getUint16(offset + 4);
  if (pool < 6 + 12 * count || pool > length) return [];
  const names = new Set<string>();
  let budget = 64 * 1024;
  for (let i = 0; i < count && names.size < 64; i++) {
    const at = offset + 6 + 12 * i;
    if (!NAME_IDS.has(view.getUint16(at + 6))) continue;
    const platform = view.getUint16(at);
    const encoding = view.getUint16(at + 2);
    const unicode = platform === 0 || (platform === 3 && (encoding === 0 || encoding === 1 || encoding === 10));
    if (!unicode && !(platform === 1 && encoding === 0)) continue;
    const size = view.getUint16(at + 8);
    const from = pool + view.getUint16(at + 10);
    if (!size || size > 1024 || from + size > length || (unicode && size % 2)) continue;
    if ((budget -= size) < 0) break;
    const bytes = new Uint8Array(view.buffer, view.byteOffset + offset + from, size);
    try {
      const name = (unicode ? utf16 : macRoman).decode(bytes).trim();
      if (name && !/[\p{Cc}\ufffd]/u.test(name)) names.add(name);
    } catch {
      // Skip a damaged translation of the name without losing its other aliases.
    }
  }
  return [...names];
}

/** ASS references the font's internal family or face name, often in another language
 * and unrelated to the filename used by the person who attached it. */
export function readAssFontNames(data: Uint8Array): AssFontNames[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const faces: AssFontNames[] = [];
  faceOffsets(view).forEach((start, faceIndex) => {
    const tables = directory(view, start);
    if (!tables) return;
    const name = tables.get("name");
    if (!name) return;
    const names = aliases(view, name);
    if (!names.length) return;

    const os2 = tables.get("OS/2");
    const head = tables.get("head");
    const weightClass = os2 && os2.length >= 6 ? view.getUint16(os2.offset + 4) : 0;
    const selection = os2 && os2.length >= 64 ? view.getUint16(os2.offset + 62) : 0;
    const macStyle = head && head.length >= 46 ? view.getUint16(head.offset + 44) : 0;
    const bold = (selection & 0x20) || (macStyle & 1);
    const italic = Boolean((selection & 0x201) || (macStyle & 2)); // italic or oblique
    const weight = weightClass >= 1 && weightClass <= 1000 ? weightClass : bold ? 700 : 400;
    faces.push({names, weight, italic, ...(view.getUint32(0) === TTC ? {faceIndex} : {})});
  });
  return faces;
}

function checksum(view: DataView, start: number, end: number) {
  let sum = 0;
  for (let i = start; i < end; i += 4) sum = (sum + view.getUint32(i)) >>> 0;
  return sum;
}

/** FontFace needs one standalone SFNT. Copy only the requested TTC face, repacking the
 * shared tables on four-byte boundaries and updating the relocated font's checksum. */
export function extractAssFontFace(data: Uint8Array, faceIndex: number, maxBytes = 64 * 1024 * 1024): Uint8Array<ArrayBuffer> | undefined {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (data.length < 12 || view.getUint32(0) !== TTC || !Number.isInteger(faceIndex)) return;
  const start = faceOffsets(view)[faceIndex];
  if (start === undefined) return;
  const tables = directory(view, start);
  if (!tables) return;
  const head = tables.get("head");
  if (!head || head.length < 12) return;
  const directorySize = 12 + 16 * tables.size;
  const padded = (length: number) => Math.ceil(length / 4) * 4;
  let size = directorySize;
  for (const table of tables.values()) size += padded(table.length);
  if (size > data.length + 3 || size > maxBytes) return;

  const output = new Uint8Array(size);
  output.set(data.subarray(start, start + directorySize));
  const font = new DataView(output.buffer);
  let cursor = directorySize;
  let adjustment = 0;
  let sum = 0;
  for (const table of tables.values()) {
    output.set(data.subarray(table.offset, table.offset + table.length), cursor);
    if (table === head) {
      adjustment = cursor + 8;
      font.setUint32(adjustment, 0);
    }
    const end = cursor + padded(table.length);
    const value = checksum(font, cursor, end);
    font.setUint32(table.record - start + 4, value);
    font.setUint32(table.record - start + 8, cursor);
    sum += value;
    cursor = end;
  }
  font.setUint32(adjustment, 0xb1b0afba - sum - checksum(font, 0, directorySize));
  return output;
}
