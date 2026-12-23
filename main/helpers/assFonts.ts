export interface AssFontAttachment {
  name: string;
  data: Uint8Array<ArrayBuffer>;
}

// Allow large CJK fonts while bounding the additional memory used per subtitle.
export const MAX_FONT_BYTES = 32 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 64 * 1024 * 1024;
export const MAX_FONTS = 64;
const PAYLOAD = /^[!-`]+$/;

// ASS packs bytes most-significant bit first in six-bit digits starting at ASCII 33.
// The lines have already been validated; ignore their whitespace without joining them.
function decode(source: string, start: number, end: number, size: number) {
  const data = new Uint8Array(size);
  let value = 0;
  let bits = 0;
  let offset = 0;
  for (let i = start; i < end; i++) {
    const digit = source.charCodeAt(i) - 33;
    if (digit < 0 || digit > 63) continue;
    value = (value << 6) | digit;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      data[offset++] = value >>> bits;
    }
  }
  return data;
}

/** Decode only [Fonts] records. A broken attachment must not hide later fonts or cues. */
export function parseAssFonts(source: string): AssFontAttachment[] {
  const fonts: AssFontAttachment[] = [];
  if (!/^[\t \uFEFF]*\[fonts\][\t ]*$/im.test(source)) return fonts;
  let inFonts = false;
  let name = "";
  let start = 0;
  let digits = 0;
  let total = 0;
  const finish = (end: number) => {
    const size = Math.floor(digits * 3 / 4);
    // A final group may contain two, three or four digits. One cannot form a byte.
    if (name && size && digits % 4 !== 1 && size <= MAX_FONT_BYTES && total + size <= MAX_TOTAL_BYTES) {
      fonts.push({name, data: decode(source, start, end, size)});
      total += size;
    }
    name = "";
    digits = 0;
  };

  for (const row of source.matchAll(/[^\r\n]+/g)) {
    const line = row[0].trim();
    if (!line) continue;
    // '[' and ']' are valid digits. A wrapped payload can look like a bracketed section.
    if (line.startsWith("[") && line.endsWith("]") &&
        (!PAYLOAD.test(line) || /^\[(fonts|graphics|events)\]$/i.test(line))) {
      finish(row.index);
      inFonts = /^\[fonts\]$/i.test(line);
    } else if (inFonts && /^fontname\s*:/i.test(line)) {
      finish(row.index);
      const filename = line.slice(line.indexOf(":") + 1).trim();
      if (filename.length <= 255 && !/[\0/\\]/.test(filename)) name = filename;
      start = row.index + row[0].length;
    } else if (name) {
      if (PAYLOAD.test(line)) digits += line.length;
      else name = "";
    }
    if (fonts.length >= MAX_FONTS || total >= MAX_TOTAL_BYTES) return fonts;
  }
  finish(source.length);
  return fonts;
}
