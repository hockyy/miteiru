import type {CSSProperties} from "react";
import type {AssEvent, AssScript, AssStyle} from "../../../main/helpers/assSubtitles";
import {savedKey, wordKey} from "../../../main/mcp/videoCoverage";

export interface AssWord {
  start: number;
  end: number;
  surface: string;
  lookup: string;
  /** The form its level is saved under, when that isn't `lookup`. `isSaved` tells which words have a level. */
  savedForm?: (isSaved: (word: string) => boolean) => string;
}

/** Tokenizers may omit spaces or change a newline to a space. Keep the original text and
 * intersect word offsets with style runs, including tags in the middle of a word. */
export function assWords(text: string, content: string | any[], language: string): AssWord[] {
  const words: AssWord[] = [];
  // A seek can precede analysis. The tokenizer can also skip parts of the original text.
  // Provide lookup for those stretches without changing the boundaries it did supply.
  let segmenter: Intl.Segmenter;
  const fillGap = (from: number, to: number) => {
    if (to <= from) return;
    const gap = text.slice(from, to);
    if (!/[\p{L}\p{N}]/u.test(gap)) return;
    segmenter ??= new Intl.Segmenter(language || undefined, {granularity: "word"});
    for (const {segment, index, isWordLike} of segmenter.segment(gap)) {
      const start = from + index;
      if (isWordLike) words.push({start, end: start + segment.length, surface: segment, lookup: segment});
    }
  };
  let cursor = 0;
  if (Array.isArray(content)) {
    const source = text.replace(/\s/g, " ");
    for (const token of content) {
      const origin: string = token.origin;
      if (!origin?.trim()) continue;
      const start = source.indexOf(origin.replace(/\s/g, " "), cursor);
      if (start < 0) continue;
      fillGap(cursor, start);
      const end = start + origin.length;
      // 食べる for 食べた, and 咗 for a 左 typed for its sound.
      words.push({start, end, surface: origin, lookup: language === "zh-CN" ? origin : wordKey(token),
        ...(language === "yue" ? {savedForm: (isSaved) => savedKey(token, isSaved)} : {})});
      cursor = end;
    }
  }
  fillGap(cursor, text.length);
  return words;
}

// The containing block is the picture, exclusive of mpv's black bars. Positions use both
// PlayRes axes, while font metrics and outlines scale with the height of the picture.
export function assViewport({width, height}: AssScript): CSSProperties {
  const aspect = `var(--video-aspect, ${width / height})`;
  return {
    containerType: "size",
    width: `min(100vw, 100vh * ${aspect})`,
    height: `min(100vh, 100vw / ${aspect})`,
    fontSize: 0,
    lineHeight: 1.08
  };
}

const length = (amount: number, height: number) => `${100 * amount / height}cqh`;

// ASS sizes the ascent + descent, whereas CSS sizes the em square. At the same numeric
// size Meiryo is about 1.5× as tall in CSS. Measure once per face, independent of zoom.
const fontScales = new Map<string, number>();
let metricsContext: CanvasRenderingContext2D | null;
function fontScale(style: AssStyle, family: string) {
  if (typeof document === "undefined") return 1;
  const font = `${style.italic ? "italic " : ""}${style.bold ? "bold " : ""}100px ${family}, sans-serif`;
  if (fontScales.has(font)) return fontScales.get(font);
  metricsContext ??= document.createElement("canvas").getContext("2d");
  if (!metricsContext) return 1;
  metricsContext.font = font;
  const metrics = metricsContext.measureText("Hg");
  const height = metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent;
  const scale = height > 0 ? 100 / height : 1;
  if (fontScales.size >= 256) fontScales.clear();
  fontScales.set(font, scale);
  return scale;
}

export function assShadow(style: AssStyle, height: number) {
  const offset = length(style.shadow, height);
  return style.shadow ? `${offset} ${offset} 0 ${style.shadowColor}` : undefined;
}

export function assTextStyle(style: AssStyle, height: number, embeddedFont?: string): CSSProperties {
  const outline = length(Math.max(0, style.outline), height);
  const box = style.borderStyle === 3;
  const family = (embeddedFont ? JSON.stringify(embeddedFont) + ", " : "") + JSON.stringify(style.font);
  return {
    fontFamily: `${family}, var(--miteiru-subtitle-font, sans-serif)`,
    fontSize: length(style.size * fontScale(style, family), height),
    lineHeight: length(style.size, height),
    fontWeight: style.bold ? "bold" : "normal",
    fontStyle: style.italic ? "italic" : "normal",
    letterSpacing: length(style.spacing, height),
    color: style.color,
    textDecorationLine: [style.underline && "underline", style.strikeout && "line-through"].filter(Boolean).join(" ") || "none",
    paintOrder: "stroke fill",
    WebkitTextStroke: box ? undefined : `calc(2 * ${outline}) ${style.outlineColor}`,
    backgroundColor: box ? style.outlineColor : undefined,
    boxShadow: box ? `0 0 0 ${outline} ${style.outlineColor}` : undefined
  };
}

export function assTransform({angle, scaleX, scaleY}: AssStyle) {
  return `rotate(${-angle}deg) scale(${scaleX / 100}, ${scaleY / 100})`;
}

export function assOpacity(event: AssEvent, time: number) {
  const {fade, from, to} = event;
  if (!fade) return 1;
  return Math.max(0, Math.min(1, fade.in > 0 ? (time - from) / fade.in : 1, fade.out > 0 ? (to - time) / fade.out : 1));
}

/** ASS alignment numbers follow a numeric keypad: 1 is bottom left, 9 is top right.
 * Unpositioned events on the same layer stack away from their shared edge. */
export function assAnchor(alignment: number) {
  return {x: ((alignment - 1) % 3) * 50, y: (2 - Math.floor((alignment - 1) / 3)) * 50};
}

export function assPlacement(script: AssScript, event: AssEvent, time: number): CSSProperties {
  const {alignment, move, layer} = event;
  const {x, y} = assAnchor(alignment);
  let point = event.position;
  if (move) {
    const progress = Math.min(1, Math.max(0, (time - event.from - move.t1) / Math.max(1, move.t2 - move.t1)));
    point = {x: move.x1 + progress * (move.x2 - move.x1), y: move.y1 + progress * (move.y2 - move.y1)};
  }
  const margin = event.marginV * 100 / script.height;
  const top = y === 50 ? 50 : y === 0 ? margin : 100 - margin;
  return {
    position: "absolute",
    zIndex: layer,
    left: point ? `${100 * point.x / script.width}%` : "0%",
    top: `${point ? 100 * point.y / script.height : top}%`,
    transform: `translate(${point ? -x : 0}%, ${-y}%)`,
    width: point ? "max-content" : "100%",
    maxWidth: event.noWrap ? undefined : "100%",
    display: "flex",
    flexDirection: y === 100 ? "column-reverse" : "column",
    textAlign: x === 0 ? "left" : x === 100 ? "right" : "center"
  };
}
