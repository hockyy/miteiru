import type {SubtitleEntry} from "./subtitleParser";
import {parseAssFonts, type AssFontAttachment} from "./assFonts";
import {applyOverrides, parseStyle, type AssEvent, type Layout, type NamedStyle} from "./assStyles";

export type {AssEvent, AssStyle} from "./assStyles";

export interface AssScript {
  width: number;
  height: number;
  events: AssEvent[];
  fonts?: AssFontAttachment[];
}

// The last field is free text and may contain commas. SSA's Marked column and custom
// field orders are handled by the Events Format line.
const STANDARD = "layer,start,end,style,name,marginl,marginr,marginv,effect,text".split(",");
const TIME = /^(\d+):(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?$/;
const DIALOGUE = /^dialogue\s*:/i;
const FORMAT = /^format\s*:/i;
const fieldsOf = (line: string) => line.slice(line.indexOf(":") + 1).split(",").map((field) => field.trim());

function milliseconds(value: string): number {
  const time = TIME.exec(value.trim());
  if (!time) return NaN;
  const seconds = (Number(time[1]) * 60 + Number(time[2])) * 60 + Number(time[3]);
  return seconds * 1000 + Number((time[4] ?? "").padEnd(3, "0"));
}

function expand(text: string, wrap: number) {
  return text.includes("\\") ? text.replace(/\\([Nnh])/g, (_, c) =>
    c === "h" ? "\u00a0" : c === "N" || wrap === 2 ? "\n" : " ") : text;
}

// The learning path skips style parsing and allocation entirely. Both paths must agree
// on where the text ends and a vector drawing begins, including across override blocks.
function visibleText(text: string, layout?: Layout): string {
  let open = text.indexOf("{");
  if (!layout && open < 0) return expand(text, 0);
  let drawing = false;
  let cursor = 0;
  let visible = "";
  for (;;) {
    const close = open === -1 ? -1 : text.indexOf("}", open + 1);
    if (!drawing) {
      const part = expand(text.slice(cursor, close < 0 ? text.length : open), layout?.wrap ?? 0);
      visible += part;
      if (layout && part) {
        const runs = layout.event.runs;
        const last = runs.at(-1);
        if (last?.style === layout.style) last.text += part;
        else runs.push({text: part, style: layout.style});
      }
    }
    if (close < 0) return visible;
    // \p enables ASS vector commands. \pos and \pbo are unrelated.
    const block = text.slice(open + 1, close);
    if (block.includes("\\p") || block.includes("\\r")) {
      for (const tag of block.matchAll(/\\(?:p\s*(\d+)|r)/g)) drawing = Number(tag[1] ?? 0) > 0;
    }
    if (layout) applyOverrides(block, layout);
    cursor = close + 1;
    open = text.indexOf("{", cursor);
  }
}

function scanAss(
  content: string,
  dialogue: (from: number, to: number, text: string, fields?: Record<string, string>) => void,
  header?: (section: string, line: string) => void
) {
  let columns = STANDARD;
  let textColumn = columns.indexOf("text");
  let section = "[events]"; // Also allow a bare Events excerpt.
  let cursor = 0;
  while (cursor < content.length) {
    let end = content.indexOf("\n", cursor);
    if (end < 0) end = content.length;
    const line = content.slice(cursor, end).trim();
    cursor = end + 1;
    if (line.startsWith("[") && line.endsWith("]")) {
      section = line.toLowerCase();
      columns = STANDARD;
      textColumn = columns.indexOf("text");
      continue;
    }
    if (section !== "[events]") {
      if (header && (section === "[script info]" || section === "[v4+ styles]" || section === "[v4 styles]")) {
        header(section, line);
      }
      continue;
    }
    if (FORMAT.test(line)) {
      columns = fieldsOf(line.toLowerCase());
      textColumn = columns.indexOf("text");
      continue;
    }
    if (!DIALOGUE.test(line) || textColumn < 0 || textColumn > 64) continue;
    const fields = header ? Object.create(null) : undefined;
    let from = NaN;
    let to = NaN;
    let start = line.indexOf(":") + 1;
    for (let i = 0; i < textColumn; i++) {
      const comma = line.indexOf(",", start);
      if (comma < 0) {
        start = -1;
        break;
      }
      if (columns[i] === "start") from = milliseconds(line.slice(start, comma));
      else if (columns[i] === "end") to = milliseconds(line.slice(start, comma));
      else if (fields) fields[columns[i]] = line.slice(start, comma).trim();
      start = comma + 1;
    }
    if (start < 0 || !Number.isSafeInteger(from) || !Number.isSafeInteger(to) || to < from) continue;
    dialogue(from, to, line.slice(start).trim(), fields);
  }
}

export function parseAssEntries(content: string): SubtitleEntry[] {
  const entries: SubtitleEntry[] = [];
  scanAss(content, (from, to, raw) => {
    const text = visibleText(raw);
    if (text) entries.push({id: String(entries.length), from, to, text});
  });
  return entries;
}

const margin = (value: string, fallback: number) => +value > 0 && Number.isFinite(+value) ? +value : fallback;

/** Preserve authored times, including overlapping signs and dialogue. Only original
 * styling needs the embedded fonts. The worker clones their bytes as typed arrays. */
export function parseAssScript(content: string): AssScript {
  const events: AssEvent[] = [];
  const styles = new Map<string, NamedStyle>();
  styles.set("default", parseStyle({}, false));
  let width = 0;
  let height = 0;
  let wrap = 0;
  let styleColumns: string[] | undefined;
  scanAss(content, (from, to, raw, fields) => {
    const named = styles.get(fields.style?.toLowerCase()) ?? styles.get("default");
    const {style, alignment} = named;
    const event: AssEvent = {
      from, to, text: "", runs: [], alignment,
      layer: Number.isSafeInteger(+fields.layer) ? +fields.layer : 0,
      marginL: margin(fields.marginl, named.marginL),
      marginR: margin(fields.marginr, named.marginR),
      marginV: margin(fields.marginv, named.marginV)
    };
    const layout = {event, styles, base: style, style, wrap};
    event.text = visibleText(raw, layout);
    if (layout.wrap === 2) event.noWrap = true;
    if (event.text) events.push(event);
  }, (section, line) => {
    if (section === "[script info]") {
      const info = /^(PlayResX|PlayResY|WrapStyle)\s*:\s*(\d+)/i.exec(line);
      if (!info || !Number.isSafeInteger(+info[2])) return;
      const name = info[1].toLowerCase();
      if (name === "playresx") width = +info[2];
      if (name === "playresy") height = +info[2];
      if (name === "wrapstyle") wrap = +info[2];
    } else if (FORMAT.test(line)) {
      styleColumns = fieldsOf(line.toLowerCase());
    } else if (/^style\s*:/i.test(line)) {
      const legacy = section === "[v4 styles]";
      const values = fieldsOf(line);
      const columns = styleColumns ?? (legacy ? SSA_STYLE : ASS_STYLE);
      const fields = Object.fromEntries(columns.map((name, i) => [name, values[i]]));
      if (fields.name) styles.set(fields.name.toLowerCase(), parseStyle(fields, legacy));
    }
  });
  // libass infers a missing dimension using 4:3, except for the 1280×1024 preset.
  if (!height) height = !width ? 288 : width === 1280 ? 1024 : Math.round(width * 3 / 4);
  if (!width) width = height === 1024 ? 1280 : Math.round(height * 4 / 3);
  events.sort((a, b) => a.from - b.from);
  const fonts = parseAssFonts(content);
  return fonts.length ? {width, height, events, fonts} : {width, height, events};
}

const ASS_STYLE = ("name,fontname,fontsize,primarycolour,secondarycolour,outlinecolour,backcolour,bold,italic," +
  "underline,strikeout,scalex,scaley,spacing,angle,borderstyle,outline,shadow,alignment,marginl,marginr,marginv,encoding").split(",");
const SSA_STYLE = ("name,fontname,fontsize,primarycolour,secondarycolour,tertiarycolour,backcolour,bold,italic," +
  "borderstyle,outline,shadow,alignment,marginl,marginr,marginv,alphalevel,encoding").split(",");
