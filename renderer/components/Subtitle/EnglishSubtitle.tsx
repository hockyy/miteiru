import React from "react";
import {englishWords, type EnglishLookup, type EnglishSelection} from "../../utils/englishDefinitions";
import {renderSubtitleHtml} from "../../utils/subtitleHtml";

export function englishButton(selection: EnglishSelection, lookup: EnglishLookup, children: React.ReactNode) {
  return <button key={selection.start} type="button" className="english-subtitle-word" lang="en"
    aria-haspopup="dialog" onMouseDown={event => event.preventDefault()}
    onClick={() => lookup(selection)}>{children}</button>;
}

// Work only on the sanitizer's text nodes. Formatting tags never become
// dictionary terms and their allowed attributes stay on the original nodes.
export function englishCaption(html: string, lookup: EnglishLookup): React.ReactNode {
  const safe = renderSubtitleHtml(html);
  const fragments: string[] = [];
  function visit(node: React.ReactNode, render: (value: string) => React.ReactNode): React.ReactNode {
    if (typeof node === "string") return render(node);
    if (Array.isArray(node)) return node.map(child => visit(child, render));
    if (!React.isValidElement<{children?: React.ReactNode}>(node)) return node;
    if (node.type === "br") {
      render("\n");
      return node;
    }
    return React.cloneElement(node, {}, visit(node.props.children, render));
  }
  visit(safe, value => fragments.push(value));
  const text = fragments.join("");
  const words = englishWords(text);
  let offset = 0;
  let index = 0;
  return visit(safe, value => {
    const result: React.ReactNode[] = [];
    const limit = offset + value.length;
    while (offset < limit && index < words.length && words[index].start < limit) {
      const {start, end} = words[index];
      if (start > offset) result.push(text.slice(offset, start));
      result.push(englishButton({text, start, end}, lookup, text.slice(Math.max(start, offset), Math.min(end, limit))));
      offset = Math.min(end, limit);
      if (end <= limit) index++;
    }
    if (offset < limit) result.push(text.slice(offset, limit));
    offset = limit;
    return result;
  });
}
