import {validateInfographic, type InfographicContent} from "./model";
import {isRecord} from "./validationJson";

export type SheetFacts = Partial<InfographicContent>;

const blank = (value: unknown) => value === undefined || value === "" || (Array.isArray(value) && !value.length);

/** Fill holes, never overwrite the learner's wording or retokenize their links.
 * The caller pairs facts with the exact Japanese source used for the lookup. */
export function fillDictionary(candidate: unknown, facts: SheetFacts, beforeReply?: unknown) {
  if (!isRecord(candidate) || typeof candidate.source !== "string") return candidate;
  const source = candidate.source;
  const next = {...candidate};
  const previous = isRecord(beforeReply) && beforeReply.source === source && Array.isArray(beforeReply.characters)
    ? beforeReply.characters.filter(row => isRecord(row) && !validateInfographic({source, characters: [row]})
      .some(issue => issue.path.startsWith("/characters"))) : [];
  // An AI edit may omit the dictionary section. An explicit [] removes it.
  if (!Object.hasOwn(next, "characters") && previous.length) next.characters = previous;
  const fill = (row: Record<string, unknown>, key: string, value: unknown) => {
    if (!blank(value) && blank(row[key])) row[key] = value;
  };
  fill(next, "reading", facts.reading);
  fill(next, "meaning", facts.meaning);
  if (Array.isArray(next.words) && facts.words) {
    next.words = next.words.map(row => {
      if (!isRecord(row) || typeof row.text !== "string" || !row.text
        || source.indexOf(row.text) < 0 || source.indexOf(row.text) !== source.lastIndexOf(row.text)) return row;
      const match = facts.words.find(word => word.text === row.text);
      if (!match) return row;
      const copy = {...row};
      for (const key of ["reading", "role", "meaning"] as const) fill(copy, key, match[key]);
      return copy;
    });
  }
  if (Array.isArray(next.characters)) {
    next.characters = next.characters.map(row => {
      if (!isRecord(row) || typeof row.text !== "string" || !source.includes(row.text)) return row;
      const copy = {...row};
      const prior = previous.filter(entry => entry.text === row.text);
      if (prior.length === 1) {
        const old = prior[0];
        for (const key of ["meaning", "memory", "kun", "on", "radical", "components", "reading"]) fill(copy, key, old[key]);
        if (copy.meaning === old.meaning) {
          fill(copy, "mandarin", old.mandarin);
          fill(copy, "jyutping", old.jyutping);
        }
      }
      const match = facts.characters?.find(entry => entry.text === row.text);
      if (!match) return copy;
      for (const key of ["reading", "kun", "on", "meaning", "radical", "components"] as const) fill(copy, key, match[key]);
      if (beforeReply && match.components && Array.isArray(copy.components)
        && copy.components.length === 1 && copy.components[0] === row.text) copy.components = match.components;
      // The local cross-language readings were checked for the dictionary sense.
      // Do not transfer them to a differently glossed card based on glyph alone.
      if (copy.meaning === match.meaning) {
        fill(copy, "mandarin", match.mandarin);
        fill(copy, "jyutping", match.jyutping);
      }
      return copy;
    });
  }
  return next;
}
