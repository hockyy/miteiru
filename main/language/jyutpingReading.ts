// CantoDict writes a changed tone after an asterisk, e.g. 聽到 teng1 dou3*2.
// Only a complete syllable is eligible. Leave other annotations intact.
export const spokenJyutping = (value: string) =>
  value.replace(/\b([a-z]+)[1-6]\*([1-6])(?=$|[\s/])/gi, "$1$2");

// Some older rows give two alternatives for the final syllable (做到
// zou6 dou3/3*2). Both forms are valid. Don't invent combinations of tones.
const expandFinalTone = (value: string) => {
  const match = value.match(/^(.*?\b)([a-z]+)([1-6])\/[1-6]\*([1-6])$/i);
  if (!match) return [spokenJyutping(value)];
  const start = spokenJyutping(match[1]) + match[2];
  return [start + match[3], start + match[4]];
};

// Distinguish one syllable per character from an array of full alternatives.
// 返嚟 stores ["faan1", "lai4", ";", "faan1", "lei4"].
export function jyutpingReadings(values: string[], characters: number): string[] {
  if (values.some(s => s.includes(";"))) {
    const groups = values.join(" ").split(/\s*;\s*/);
    if (groups.every(group => group.split(/\s+/).length === characters)) return groups.flatMap(expandFinalTone);
  }
  const perCharacter = values.length > 1 && values.length === characters && values.every(s => !/\s/.test(s));
  return (perCharacter ? [values.join(" ")] : values).flatMap(expandFinalTone);
}
