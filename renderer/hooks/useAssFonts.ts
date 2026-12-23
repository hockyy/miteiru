import {useEffect, useMemo, useState} from "react";
import {invoke} from "@tauri-apps/api/core";
import {MAX_FONT_BYTES, MAX_FONTS, MAX_TOTAL_BYTES} from "../../main/helpers/assFonts";
import type {AssScript} from "../../main/helpers/assSubtitles";
import {extractAssFontFace, readAssFontNames} from "../utils/assFontNames";
import {isTauri, nativeMediaPath} from "../utils/nativePlayer";

type FontBytes = Uint8Array<ArrayBuffer>;

// The native command returns repeated little-endian lengths and SFNT payloads.
// A view into the response keeps large CJK fonts off the JSON and copying paths.
export function unpackMkvFonts(buffer: ArrayBuffer): FontBytes[] {
  const fonts: FontBytes[] = [];
  const view = new DataView(buffer);
  let cursor = 0;
  let remaining = MAX_TOTAL_BYTES;
  while (cursor + 4 <= buffer.byteLength && fonts.length < MAX_FONTS) {
    const size = view.getUint32(cursor, true);
    cursor += 4;
    if (!size || size > MAX_FONT_BYTES || size > remaining || cursor + size > buffer.byteLength) break;
    fonts.push(new Uint8Array(buffer, cursor, size));
    cursor += size;
    remaining -= size;
  }
  return fonts;
}

async function videoFonts(path: string): Promise<FontBytes[]> {
  if (!path || !isTauri() || !/\.(mkv|mka|mks|mk3d|webm)$/i.test(path) || /^[a-z][\w+.-]*:\/\//i.test(path)) return [];
  try {
    const buffer = await invoke<ArrayBuffer>("mkv_extract_fonts", {path: nativeMediaPath(path)});
    return unpackMkvFonts(buffer);
  } catch {
    // A missing attachment or unreadable container should never suppress dialogue.
    return [];
  }
}

const fontKey = (name: string) => name.trim().replace(/^@/, "").replace(/^[A-Z]{6}\+/, "")
  .replace(/\s+/g, " ").toLowerCase();
let nextFamily = 0;

type Families = ReadonlyMap<string, string>;
type ReadFonts = () => Promise<FontBytes[]>;

async function loadFace(name: string, family: string, source: FontBytes, weight: number, italic: boolean) {
  const face = new FontFace(family, source, {weight: String(weight), style: italic ? "italic" : "normal"});
  await face.load();
  return {name, face};
}

// Register only names used by visible tracks, including inline \fn overrides. Give
// each family a private name so it cannot change the UI or another script's font.
async function loadFaces(data: FontBytes[], wanted: Set<string>) {
  const aliases = new Map<string, string>();
  const pending: Promise<{name: string; face: FontFace}>[] = [];
  let remaining = MAX_TOTAL_BYTES;
  for (const bytes of data) {
    for (const {names, weight, italic, faceIndex} of readAssFontNames(bytes)) {
      if (pending.length >= MAX_FONTS || !remaining) break;
      const matches = [...new Set(names.map(fontKey).filter(name => wanted.has(name)))];
      if (!matches.length) continue;
      const source = faceIndex === undefined ? bytes : extractAssFontFace(bytes, faceIndex, remaining);
      if (!source) continue;
      for (const name of matches) {
        // Tables can be shared by many collection faces. Bound the expanded total too.
        if (pending.length >= MAX_FONTS || source.length > remaining) break;
        remaining -= source.length;
        const family = aliases.get(name) ?? `MiteiruASS${++nextFamily}`;
        aliases.set(name, family);
        pending.push(loadFace(name, family, source, weight, italic));
      }
    }
  }
  return Promise.allSettled(pending);
}

function useFamilies(first?: AssScript, second?: AssScript, read?: ReadFonts): Families | undefined {
  // Keep only the identity in state. Previous scripts and large attachments can be
  // collected even when the replacement has no fonts.
  const source = useMemo(() => ({first, second, read, id: Symbol()}), [first, second, read]);
  const [loaded, setLoaded] = useState<{id: symbol; families: Families}>();
  useEffect(() => {
    const {first, second, read, id} = source;
    if (typeof FontFace === "undefined" || !document.fonts || (!read && !first?.fonts?.length)) return;
    const wanted = new Set<string>();
    for (const script of [first, second]) {
      for (const event of script?.events ?? []) {
        for (const {style} of event.runs) wanted.add(fontKey(style.font));
      }
    }
    if (!wanted.size) return;
    const registered: FontFace[] = [];
    let disposed = false;
    const load = async () => {
      const data = read ? await read() : first.fonts.map(font => font.data);
      if (disposed || !data.length) return;
      const results = await loadFaces(data, wanted);
      if (disposed) return;
      const families = new Map<string, string>();
      for (const result of results) {
        if (result.status === "rejected") continue;
        const {name, face} = result.value;
        document.fonts.add(face);
        registered.push(face);
        families.set(name, face.family);
      }
      if (families.size) setLoaded({id, families});
    };
    void load();
    return () => {
      disposed = true;
      for (const face of registered) document.fonts.delete(face);
    };
  }, [source]);
  return loaded?.id === source.id ? loaded.families : undefined;
}

export type AssFontLookup = (font: string, primary: boolean) => string | undefined;

export function useAssFonts(videoPath: string, primary?: AssScript, secondary?: AssScript): AssFontLookup {
  // Both slots use the same attachments, even if the second track is opened later.
  const read = useMemo(() => {
    let request: Promise<FontBytes[]>;
    return () => request ??= videoFonts(videoPath);
  }, [videoPath]);
  const shared = useFamilies(primary, secondary, read);
  const main = useFamilies(primary);
  const translation = useFamilies(secondary);
  return (font, isPrimary) => {
    const name = fontKey(font);
    return (isPrimary ? main : translation)?.get(name) ?? shared?.get(name);
  };
}
