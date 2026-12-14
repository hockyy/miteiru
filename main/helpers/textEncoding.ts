import {analyse} from "chardet";

type DecodedText = {text: string; encoding: string};
const strictUtf8 = new TextDecoder("utf-8", {fatal: true});
const lenientUtf8 = new TextDecoder("utf-8");
const DETECTION_SAMPLE_BYTES = 64 * 1024;

// UTF-32 is the only BOM we accept that the platform Encoding Standard omits.
const decodeUtf32 = (bytes: Uint8Array, little: boolean): DecodedText => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let text = "";
  const points: number[] = [];
  for (let i = 4; i + 4 <= bytes.length; i += 4) {
    const point = view.getUint32(i, little);
    points.push(point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff) ? 0xfffd : point);
    if (points.length === 2048) {
      text += String.fromCodePoint(...points);
      points.length = 0;
    }
  }
  return {encoding: little ? "utf-32le" : "utf-32be", text: text + String.fromCodePoint(...points)};
};

/** Without a BOM, timestamps and cue numbers give UTF-16 its alternating zero bytes. */
const bomlessUtf16 = (bytes: Uint8Array): string | null => {
  const sample = bytes.subarray(0, 4096);
  if (sample.length < 16 || sample.indexOf(0) === -1) return null;
  const pairs = sample.length >> 1;
  let even = 0;
  let odd = 0;
  for (let i = 0; i + 1 < sample.length; i += 2) {
    if (sample[i] === 0) even++;
    if (sample[i + 1] === 0) odd++;
  }
  if (odd > pairs * 0.3 && even < pairs * 0.05) return "utf-16le";
  if (even > pairs * 0.3 && odd < pairs * 0.05) return "utf-16be";
  return null;
};

const decode = (bytes: Uint8Array, encoding: string): DecodedText =>
  ({encoding, text: new TextDecoder(encoding).decode(bytes)});

function mostlyUtf8(text: string) {
  // A few damaged bytes in otherwise valid multilingual text should not change the script.
  // Avoid splitting a legacy file into a new array for every replacement character.
  const limit = Math.max(2, text.length / 1000);
  let count = 0;
  for (let at = text.indexOf("\ufffd"); at !== -1; at = text.indexOf("\ufffd", at + 1)) {
    if (++count > limit) return false;
  }
  return /[^\x00-\x7f\ufffd]/.test(text);
}

const CENTRAL_OR_BALTIC = /^(windows-125[07]|ISO-8859-(2|4|13))$/;

function legacyEncoding(sample: Uint8Array): string {
  const candidates = analyse(sample);
  const western = candidates.find((candidate) => candidate.name === "windows-1252");
  for (const candidate of candidates) {
    if (western && CENTRAL_OR_BALTIC.test(candidate.name) && western.confidence >= candidate.confidence * 0.75) {
      return western.name;
    }
    try {
      return new TextDecoder(candidate.name).encoding;
    } catch { /* Unknown in this WebView. Consider the next candidate. */ }
  }
  return "windows-1252";
}

/** Use the WebView's native decoders and code-page tables. Only inspect legacy encodings on failure. */
export function decodeText(bytes: Uint8Array): DecodedText {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return bytes[2] === 0 && bytes[3] === 0 ? decodeUtf32(bytes, true) : decode(bytes, "utf-16le");
  }
  if (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 0xfe && bytes[3] === 0xff) return decodeUtf32(bytes, false);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return decode(bytes, "utf-16be");
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return {text: lenientUtf8.decode(bytes), encoding: "utf-8"};

  const utf16 = bomlessUtf16(bytes);
  if (utf16) return decode(bytes, utf16);
  // ISO-2022-JP is 7 bit and passes UTF-8 validation. Look for its ESC $ shift.
  for (let at = bytes.indexOf(0x1b); at !== -1; at = bytes.indexOf(0x1b, at + 1)) {
    if (bytes[at + 1] === 0x24 && (bytes[at + 2] === 0x40 || bytes[at + 2] === 0x42)) {
      return decode(bytes, "iso-2022-jp");
    }
  }
  try {
    return {text: strictUtf8.decode(bytes), encoding: "utf-8"};
  } catch { /* Corrupt UTF-8 or a legacy encoding. */ }

  const sample = bytes.subarray(0, DETECTION_SAMPLE_BYTES);
  const prefix = lenientUtf8.decode(sample);
  if (mostlyUtf8(prefix) || (sample.length < bytes.length && !prefix.includes("\ufffd"))) {
    const text = sample.length === bytes.length ? prefix : lenientUtf8.decode(bytes);
    if (mostlyUtf8(text)) return {text, encoding: "utf-8"};
  }
  return decode(bytes, legacyEncoding(sample));
}
