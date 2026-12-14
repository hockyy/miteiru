import type {SubtitleEntry} from "./subtitleParser";

// Miteiru needs the spoken text and two timestamps, not a typesetting or animation tree.
// The last field is free text and may contain commas. SSA's Marked column and custom
// field orders are handled by the Events Format line.
const STANDARD = {start: 1, end: 2, text: 9};
const TIME = /^(\d+):(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?$/;
const DIALOGUE = /^dialogue\s*:/i;
const FORMAT = /^format\s*:/i;

function milliseconds(value: string): number {
  const time = TIME.exec(value.trim());
  if (!time) return NaN;
  const seconds = (Number(time[1]) * 60 + Number(time[2])) * 60 + Number(time[3]);
  return seconds * 1000 + Number((time[4] ?? "").padEnd(3, "0"));
}

function visibleText(text: string): string {
  let open = text.indexOf("{");
  if (open !== -1) {
    let drawing = false;
    let cursor = 0;
    let visible = "";
    while (open !== -1) {
      const close = text.indexOf("}", open + 1);
      if (close === -1) break;
      if (!drawing) visible += text.slice(cursor, open);
      // \p enables ASS vector commands. \pos and \pbo are unrelated.
      const block = text.slice(open + 1, close);
      if (block.includes("\\p") || block.includes("\\r")) {
        for (const tag of block.matchAll(/\\(?:p\s*(\d+)|r)/g)) drawing = Number(tag[1] ?? 0) > 0;
      }
      cursor = close + 1;
      open = text.indexOf("{", cursor);
    }
    text = drawing ? visible : visible + text.slice(cursor);
  }
  return text.includes("\\") ? text.replace(/\\([Nnh])/g, (_, c) => c === "N" ? "\n" : c === "h" ? "\u00a0" : " ") : text;
}

export function parseAssEntries(content: string): SubtitleEntry[] {
  const entries: SubtitleEntry[] = [];
  let columns = STANDARD;
  let events = true; // Also allow a bare Events excerpt.
  let cursor = 0;
  while (cursor < content.length) {
    let end = content.indexOf("\n", cursor);
    if (end < 0) end = content.length;
    const line = content.slice(cursor, end).trim();
    cursor = end + 1;
    if (line.startsWith("[")) {
      events = line.toLowerCase() === "[events]";
      columns = STANDARD;
      continue;
    }
    if (!events) continue;
    if (FORMAT.test(line)) {
      const fields = line.slice(line.indexOf(":") + 1).toLowerCase().split(",").map((name) => name.trim());
      columns = {start: fields.indexOf("start"), end: fields.indexOf("end"), text: fields.indexOf("text")};
      continue;
    }
    if (!DIALOGUE.test(line) || columns.text < 0 || columns.text > 64) continue;
    let from = NaN;
    let to = NaN;
    let start = line.indexOf(":") + 1;
    for (let i = 0; i < columns.text; i++) {
      const comma = line.indexOf(",", start);
      if (comma < 0) {
        start = -1;
        break;
      }
      if (i === columns.start) from = milliseconds(line.slice(start, comma));
      if (i === columns.end) to = milliseconds(line.slice(start, comma));
      start = comma + 1;
    }
    if (start < 0 || !Number.isSafeInteger(from) || !Number.isSafeInteger(to) || to < from) continue;
    const text = visibleText(line.slice(start).trim());
    if (text) entries.push({id: String(entries.length), from, to, text});
  }
  return entries;
}
