// ESDB groups a headword and its continuations between blank lines. A
// continuation can name a particular spelling, so keep each code separate.
const record = /^(\d+)(?: \[[^\]]*\]| \d+)*: (?:([ABCZ_][vV]?(?: [ABCZ_][vV]?)*): )?([a-z]+(?:['-][a-z]+)*|-) <(n|v|aj)>(?:: (.+))?$/;
const parts: Record<string, string> = {n: "noun", v: "verb", aj: "adj"};

// Check spelling against the supplied form. No missing slot is filled by rule.
function regularS(base: string, form: string) {
  return form === base + "s" || form === base + "es" || form === base.replace(/y$/, "ies");
}

function plural(base: string, form: string) {
  return regularS(base, form) || form === base.replace(/fe?$/, "ves") ||
    form === base.replace(/man$/, "men") || form === base.replace(/is$/, "es") ||
    form === base.replace(/us$/, "i") || form === base.replace(/(?:um|on)$/, "a") ||
    form === base.replace(/a$/, "ae") || form === base.replace(/[ei]x$/, "ices") ||
    form === base.replace(/ouse$/, "ice") || form === base.replace(/tooth$/, "teeth");
}

function regular(base: string, form: string, ending: string) {
  if (!form.endsWith(ending)) return false;
  const stem = form.slice(0, -ending.length);
  return stem === base || stem === base.replace(/e$/, "") ||
    stem === base.replace(ending === "ing" ? /ie$/ : /y$/, ending === "ing" ? "y" : "i") ||
    stem === base.replace(/c$/, "ck") || stem === base.replace(/([bdgklmnprstz])$/, "$1$1");
}

function cellsFor(base: string, pos: string, text: string) {
  const fields = text.split(", ").map(cell => cell === "-" ? "" : cell);
  if (pos === "n") {
    // The remaining columns hold possessives, including singular-only rows.
    const [first, ...possessives] = fields;
    if (possessives.length > 2 || possessives.some(p => p && p !== base + "'s" && p !== first + "'s" && p !== first + "'")) return;
    if (first !== base && plural(base, first)) return [first];
  } else if (pos === "v" && fields.length === 3) {
    const [past, present, third] = fields;
    if ((!past || regular(base, past, "ed")) && (!present || regular(base, present, "ing")) &&
        (!third || (third !== base && regularS(base, third)))) return [past, "", present, third];
  } else if (pos === "aj" && fields.length === 2) {
    const [more, most] = fields;
    if ((!more || regular(base, more, "er")) && (!most || regular(base, most, "est"))) return fields;
  }
}

/** Supplemental LemmInflect rows from the English Speller Database's plain text export. */
export function extraEnglishForms(scowl: string, primary: string): string {
  // An empty noun slot or an -y adjective with no comparisons can be
  // supplemented. Keep every explicit form, including invariant plurals.
  const known = new Set<string>();
  for (const row of primary.split(/\r?\n/)) {
    if (!row.endsWith(",noun,") && !row.endsWith("y,adj,,")) known.add(row.split(",", 2).join(","));
  }
  const rows = new Map<string, string[]>();
  const heads = new Map<string, string>();
  for (const line of scowl.split(/\r?\n/)) {
    if (!line) heads.clear();
    const match = record.exec(line);
    // Tiers are ascending. The allowlist above also excludes AU regions, D
    // spellings, proper-name tags, sense qualifiers and multiword headwords.
    if (!match || Number(match[1]) > 80) continue;
    const [, , spelling, lemma, pos, text] = match;
    const slot = pos + ":" + (spelling ?? "");
    if (lemma !== "-") heads.set(slot, lemma);
    const base = heads.get(slot);
    if (!base || !text) continue;
    const key = base + "," + parts[pos];
    if (known.has(key)) continue;
    const cells = cellsFor(base, pos, text);
    if (!cells || !cells.some(Boolean)) continue;
    const previous = rows.get(key);
    if (previous && cells.some((c, i) => c && previous[i] && previous[i] !== c)) {
      rows.delete(key);
      known.add(key); // Conflicting rows. Never pick one by source order.
    } else {
      rows.set(key, previous ? cells.map((c, i) => c || previous[i]) : cells);
    }
  }
  return [...rows].map(([key, cells]) => [key, ...cells].join(",")).join("\n");
}
