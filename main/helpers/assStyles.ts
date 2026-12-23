export interface AssStyle {
  font: string;
  size: number;
  color: string;
  outlineColor: string;
  shadowColor: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikeout: boolean;
  scaleX: number;
  scaleY: number;
  spacing: number;
  angle: number;
  borderStyle: number;
  outline: number;
  shadow: number;
}

interface Placement {
  alignment: number;
  marginL: number;
  marginR: number;
  marginV: number;
}

export interface NamedStyle extends Placement {
  style: AssStyle;
}

export interface AssEvent extends Placement {
  from: number;
  to: number;
  text: string;
  layer: number;
  noWrap?: boolean;
  position?: {x: number; y: number};
  move?: {x1: number; y1: number; x2: number; y2: number; t1: number; t2: number};
  fade?: {in: number; out: number};
  runs: {text: string; style: AssStyle}[];
}

export interface Layout {
  event: AssEvent;
  styles: Map<string, NamedStyle>;
  base: AssStyle;
  style: AssStyle;
  wrap: number;
}

const number = (value: string, fallback: number) => value && Number.isFinite(+value) ? +value : fallback;
const ssaAlignment = [0, 1, 2, 3, 0, 7, 8, 9, 0, 4, 5, 6];
const byte = (n: number) => (n & 255).toString(16).padStart(2, "0");
const opacity = (alpha: number) => alpha ? byte(255 - alpha) : "";

// ASS uses AABBGGRR, with 00 fully opaque. SSA also permits signed decimal values.
function packed(value: string): number {
  if (/^&?h[0-9a-f]{1,8}&?$/i.test(value)) return parseInt(value.replace(/^&?h/i, ""), 16);
  return /^-?\d+$/.test(value) && Number.isSafeInteger(+value) ? +value >>> 0 : NaN;
}

function color(value: string, fallback: string, alpha?: string): string {
  const n = packed(value);
  if (Number.isNaN(n)) return fallback;
  return "#" + byte(n) + byte(n >> 8) + byte(n >> 16) + (alpha ?? opacity(n >>> 24));
}

export function parseStyle(fields: Record<string, string>, legacy: boolean): NamedStyle {
  const alignment = number(fields.alignment, 2);
  const alpha = legacy ? opacity(number(fields.alphalevel, 0)) : undefined;
  const shadowColor = color(fields.backcolour, "#000000", alpha);
  return {
    alignment: legacy ? ssaAlignment[alignment] || 2 : alignment >= 1 && alignment <= 9 ? alignment : 2,
    marginL: number(fields.marginl, 10),
    marginR: number(fields.marginr, 10),
    marginV: number(fields.marginv, 10),
    style: {
      font: fields.fontname || "Arial",
      size: number(fields.fontsize, 20),
      color: color(fields.primarycolour, "#ffffff", alpha),
      outlineColor: legacy ? shadowColor : color(fields.outlinecolour, "#000000"),
      shadowColor,
      bold: !!number(fields.bold, 0),
      italic: !!number(fields.italic, 0),
      underline: !!number(fields.underline, 0),
      strikeout: !!number(fields.strikeout, 0),
      scaleX: number(fields.scalex, 100),
      scaleY: number(fields.scaley, 100),
      spacing: number(fields.spacing, 0),
      angle: number(fields.angle, 0),
      borderStyle: number(fields.borderstyle, 1),
      outline: number(fields.outline, 2),
      shadow: number(fields.shadow, 2)
    }
  };
}

// Placement and fades act on the whole event. All times are relative to its start.
function placement(event: AssEvent, name: string, args: string) {
  const parts = args.split(",", 8).map((arg) => number(arg.trim(), NaN));
  if (!parts.every(Number.isFinite)) return;
  const duration = event.to - event.from;
  if (name === "fad" && parts.length === 2) {
    event.fade = {in: parts[0], out: parts[1]};
  } else if (name === "fade" && parts.length === 7) {
    // The long form of \fad: fade in from invisible, then fade out to invisible.
    const [a1, a2, a3, t1, t2, t3, t4] = parts;
    if (a1 === 255 && a2 === 0 && a3 === 255 && t1 === 0 && t4 === duration) {
      event.fade = {in: t2, out: duration - t3};
    }
  } else if (!event.position && !event.move) {
    const [x1, y1, x2, y2, t1, t2] = parts;
    if (name === "pos" && parts.length === 2) event.position = {x: x1, y: y1};
    if (name === "move" && (parts.length === 4 || parts.length === 6)) {
      const whole = !t1 && !t2;
      event.move = {x1, y1, x2, y2, t1: whole ? 0 : t1, t2: whole ? duration : t2};
    }
  }
}

const colors = ["color", "outlineColor", "shadowColor"] as const;
const numeric = {
  fs: "size", fscx: "scaleX", fscy: "scaleY", fsp: "spacing", fr: "angle", frz: "angle",
  bord: "outline", shad: "shadow"
} as const;
const flags = {b: "bold", i: "italic", u: "underline", s: "strikeout"} as const;

// Colour and opacity can be set and reset independently. Only \alpha sets all channels.
function overrideColor(style: AssStyle, base: AssStyle, name: string, value: string) {
  const selected = name[0] === "3" ? "outlineColor" : name[0] === "4" ? "shadowColor" : "color";
  const next = {...style};
  for (const key of colors) {
    if (key !== selected && name !== "alpha") continue;
    if (name.endsWith("c")) {
      const rgb = value ? color(value, style[key], "") : base[key];
      next[key] = rgb.slice(0, 7) + style[key].slice(7);
    } else {
      const alpha = packed(value);
      if (!value || Number.isFinite(alpha)) {
        next[key] = style[key].slice(0, 7) + (value ? opacity(alpha & 255) : base[key].slice(7));
      }
    }
  }
  return next;
}

export function applyOverrides(block: string, layout: Layout) {
  // Consume parenthesized arguments as a unit, so tags inside unsupported animations
  // (\t) don't become unconditional overrides. A change must never mutate earlier runs.
  const {event, styles, base} = layout;
  let style = layout.style;
  for (const [, raw, args] of block.matchAll(/\\([^\\(]+)(?:\(([^)]*)(?:\)|$))?/g)) {
    const tag = raw.trim();
    if (args !== undefined) {
      if (tag === "pos" || tag === "move" || tag === "fad" || tag === "fade") placement(event, tag, args);
    } else if (tag.startsWith("r")) {
      style = styles.get(tag.slice(1).trim().toLowerCase())?.style ?? base;
    } else if (tag.startsWith("fn")) {
      style = {...style, font: tag.slice(2).trim() || base.font};
    } else if (/^an[1-9]$/.test(tag)) {
      event.alignment = +tag[2];
    } else if (/^a\d+$/.test(tag)) {
      event.alignment = ssaAlignment[+tag.slice(1)] || event.alignment;
    } else if (/^q[0-3]$/.test(tag)) {
      layout.wrap = +tag[1];
    } else {
      const paint = /^([134]?c|[134]a|alpha)\s*(&?h[0-9a-f]{1,8}&?|-?\d+)?$/i.exec(tag);
      if (paint) {
        style = overrideColor(style, base, paint[1].toLowerCase(), paint[2]);
        continue;
      }
      const match = /^([a-z]+)\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))?$/.exec(tag);
      if (!match || (match[2] && !Number.isFinite(+match[2]))) continue;
      const [, name, value] = match;
      if (Object.hasOwn(flags, name)) {
        const key = flags[name];
        style = {...style, [key]: value ? !!+value : base[key]};
      } else if (Object.hasOwn(numeric, name)) {
        const key = numeric[name];
        // Relative \fs values are tenths of the current size.
        const n = name === "fs" && /^[+-]/.test(value) ? style.size * (1 + +value / 10) : +value;
        style = {...style, [key]: value && Number.isFinite(n) ? n : base[key]};
      }
    }
  }
  layout.style = style;
}
