import {createElement, type ReactNode} from "react";

// A cue has a small formatting vocabulary. Unknown elements keep their text, and
// code, separate documents and foreign content never contribute anything.
const TAGS = new Set(["b", "i", "u", "s", "em", "strong", "small", "sub", "sup", "br", "span", "font", "ruby", "rb", "rt", "rp"]);
const DROP = new Set(["script", "style", "iframe", "object", "template", "noscript", "svg", "math"]);
const COLOR = /(?:^|;)\s*color\s*:\s*(#[0-9a-f]{3,8}|[a-z]+|rgba?\([\d\s.,%]+\))\s*(?:;|$)/i;
const TAG = /<(\/?)([a-z][^\s<>/]*)/iy;
const ATTRIBUTE = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
const MAX_DEPTH = 32;
const MAX_ELEMENTS = 512;

const COMMON: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", lrm: "\u200e", rlm: "\u200f",
  AMP: "&", LT: "<", GT: ">", QUOT: '"', hellip: "…", ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’",
  ldquo: "“", rdquo: "”", copy: "©", reg: "®", eacute: "é", laquo: "«", raquo: "»", hearts: "♥"
};
let decoder: HTMLTextAreaElement | undefined;

// Never send subtitle markup to an HTML sink. Only a single alphanumeric character
// reference can reach the platform's complete named entity table, even for "&lt;script&gt;".
function entities(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(/&(#(?:[xX][0-9a-fA-F]+|[0-9]+)|[a-zA-Z][a-zA-Z0-9]{0,31});?/g, (whole, key: string) => {
    if (key[0] === "#") {
      const hex = key[1] === "x" || key[1] === "X";
      const code = parseInt(key.slice(hex ? 2 : 1), hex ? 16 : 10);
      if (!code || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return "\ufffd";
      if (code >= 128 && code <= 159) return new TextDecoder("windows-1252").decode(Uint8Array.of(code));
      return String.fromCodePoint(code);
    }
    if (Object.hasOwn(COMMON, key) && (whole.endsWith(";") || /^(amp|lt|gt|quot|nbsp|copy|reg)$/i.test(key))) return COMMON[key];
    if (typeof document === "undefined") return whole;
    decoder ??= document.createElement("textarea");
    decoder.innerHTML = whole;
    return decoder.value;
  });
}

type Props = {key: number; color?: string; face?: string; size?: string; style?: {color: string}};
type Group = {name: string; props: Props; children: ReactNode[]};

function attributes(name: string, raw: string, key: number): Props {
  const props: Props = {key};
  if (!raw) return props;
  ATTRIBUTE.lastIndex = 0;
  for (let match; (match = ATTRIBUTE.exec(raw));) {
    const attr = match[1].toLowerCase();
    if (attr === "style") {
      const color = COLOR.exec(entities(match[2] ?? match[3] ?? match[4] ?? ""))?.[1];
      if (color) props.style ??= {color};
    } else if (name === "font" && (attr === "color" || attr === "face" || attr === "size")) {
      props[attr] ??= entities(match[2] ?? match[3] ?? match[4] ?? "");
    }
  }
  return props;
}

// A literal '>' in a quoted srcdoc or title must not end a tag.
function tagEnd(html: string, start: number): number {
  for (let i = start; i < html.length; i++) {
    const c = html[i];
    if (c === ">") return i;
    if (c === '"' || c === "'") {
      i = html.indexOf(c, i + 1);
      if (i === -1) break;
    }
  }
  return -1;
}

/** Plain cues return the original string. Formatted cues produce only safe React nodes, with bounded nesting. */
export function renderSubtitleHtml(html: string): ReactNode {
  if (!html) return "";
  if (!html.includes("<")) return entities(html);
  const root: ReactNode[] = [];
  let children = root;
  const open: Group[] = [];
  const close = () => {
    const group = open.pop()!;
    children = open.at(-1)?.children ?? root;
    children.push(createElement(group.name, group.props, group.children));
  };
  let drop = "";
  let depth = 0;
  let elements = 0;
  let cursor = 0;
  for (let at = html.indexOf("<"); at >= 0; at = html.indexOf("<", cursor)) {
    TAG.lastIndex = at;
    const tag = TAG.exec(html);
    if (!drop && at > cursor) children.push(entities(html.slice(cursor, at)));
    if (!tag) {
      if (html.startsWith("<!--", at)) {
        const end = html.indexOf("-->", at + 4);
        cursor = end < 0 ? html.length : end + 3;
      } else {
        if (!drop) children.push("<");
        cursor = at + 1;
      }
      continue;
    }
    const end = tagEnd(html, TAG.lastIndex);
    cursor = end < 0 ? html.length : end + 1;
    if (end < 0) break;
    const name = tag[2].toLowerCase();
    const closing = Boolean(tag[1]);
    if (drop) {
      if (name === drop && closing && --depth === 0) drop = "";
      else if (name === drop && !closing && html[end - 1] !== "/" && drop !== "script" && drop !== "style") depth++;
      continue;
    }
    if (DROP.has(name) && !closing) {
      if (html[end - 1] !== "/" || (name !== "svg" && name !== "math")) {
        drop = name;
        depth = 1;
      }
      continue;
    }
    if (!TAGS.has(name)) continue;
    if (closing) {
      for (let i = open.length - 1; i >= 0; i--) {
        if (open[i].name !== name) continue;
        while (open.length > i) close();
        break;
      }
    } else if (open.length < MAX_DEPTH && ++elements <= MAX_ELEMENTS) {
      const props = attributes(name, html.slice(TAG.lastIndex, end), at);
      if (name === "br") children.push(createElement("br", props));
      else {
        children = [];
        open.push({name, props, children});
      }
    }
  }
  if (!drop && cursor < html.length) children.push(entities(html.slice(cursor)));
  while (open.length) close();
  return root.length === 1 ? root[0] : root;
}
