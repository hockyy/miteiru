// CantoDict writes a changed tone after an asterisk, e.g. 聽到 teng1 dou3*2.
// Only a complete syllable is eligible. Leave other annotations intact.
export const spokenJyutping = (value: string) =>
  value.replace(/\b([a-z]+)[1-6]\*([1-6])(?=$|[\s/])/gi, "$1$2");

// A Cantonese loan can be a syllable (cap), an initialism (OT), or a
// longer word (email). Keep its spelling together under one ruby label.
export function jyutpingUnits(surface: string) {
  return surface.match(/[A-Za-z]+|[^A-Za-z]/gu) ?? [];
}

export function validJyutpingAlignment(surface: string, reading: string) {
  const units = jyutpingUnits(surface);
  const latin = units.filter(unit => /^[A-Za-z]/.test(unit));
  const syllables = reading.split(" ");
  return latin.length <= 1 && syllables.length >= units.length && syllables.length <= Array.from(surface).length
    && syllables.every(s => /^[a-z]+[1-6]$/.test(s));
}

// Do not put Cantonese readings on a sentence in English or on a
// fragment of a handle. An isolated dictionary headword is still useful.
export function cantoneseLoanContext(tokens: readonly {origin: string}[], start: number, end = start) {
  const previous = tokens[start - 1]?.origin ?? "";
  const next = tokens[end + 1]?.origin ?? "";
  if (/^[A-Za-z]/.test(tokens[start].origin) && /[\w@]$/.test(previous)
    || /[A-Za-z]$/.test(tokens[end].origin) && /^\w/.test(next)) return false;
  for (let i = start; i < end; i++) {
    if (/[A-Za-z]$/.test(tokens[i].origin) && /^[A-Za-z]/.test(tokens[i + 1].origin)) return false;
  }
  if (start !== end || /\p{Script=Han}/u.test(tokens[start].origin)) return true;
  const left = previous.trim() || tokens[start - 2]?.origin || "";
  const right = next.trim() || tokens[end + 2]?.origin || "";
  return /\p{Script=Han}/u.test(left + right) || /^[！？?!，。,、…「」『』]*$/.test(left + right);
}

// Some rows give two alternatives within a reading (做到 zou6 dou3/3*2,
// 悶悶地 mun6 mun6/6*2 dei6*2). Expand one optional change, keeping
// any fixed tone changes. Don't invent combinations of alternatives.
const expandOptionalTone = (value: string) => {
  const optional = /\b([a-z]+)([1-6])\/\2\*([1-6])(?=\s|$)/gi;
  if (value.match(optional)?.length !== 1) return [spokenJyutping(value)];
  return ["$1$2", "$1$3"].map(form => spokenJyutping(value.replace(optional, form)));
};

// Distinguish one syllable per character from an array of full alternatives.
// 返嚟 stores ["faan1", "lai4", ";", "faan1", "lei4"].
export function jyutpingReadings(values: string[], characters: number): string[] {
  if (values.some(s => s.includes(";"))) {
    const groups = values.join(" ").split(/\s*;\s*/);
    if (groups.every(group => group.split(/\s+/).length === characters)) return groups.flatMap(expandOptionalTone);
  }
  const perCharacter = values.length > 1 && values.length === characters && values.every(s => !/\s/.test(s));
  return (perCharacter ? [values.join(" ")] : values).flatMap(expandOptionalTone);
}
