// Match the space used by Windows Live Captions. When the oldest phrase
// scrolls out, keep at least 50 characters instead of jumping to a short tail.
const maxCharacters = 70;
const minRetained = 50;
const characters = new Intl.Segmenter("und", {granularity: "grapheme"});

function joinCaption(previous: string, current: string) {
  const text = (previous + " " + current).trim();
  if (text.length <= maxCharacters) return text;

  // Unpunctuated Cantonese and Mandarin still have spaces between utterances.
  // For a single long phrase, never split a combining mark or a surrogate pair.
  const units = Array.from(characters.segment(text), part => part.segment);
  if (units.length <= maxCharacters) return text;
  const start = units.length - maxCharacters;
  for (let i = start; i < units.length - minRetained; i++) {
    // Count the space after punctuation as part of the cut, too.
    if (/[\s。！？、，.!?]/u.test(units[i]) && !/\s/u.test(units[i + 1])) return units.slice(i + 1).join("");
  }
  return units.slice(start).join("");
}

// Conversion to Hong Kong characters may still be pending when the next
// utterance arrives. Only completed phrases belong in the prefix.
type Caption = string | Promise<string>;
export function appendLocalCaption(previous: Caption, current: Caption): Caption {
  if (typeof previous === "string" && typeof current === "string") return joinCaption(previous, current);
  return Promise.all([previous, current]).then(([before, next]) => joinCaption(before, next));
}
