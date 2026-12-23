type Link = {word: string; label: string};

// LemmInflect infl_lu uses fixed columns per part of speech. Slashes mark
// alternative spellings. An empty past participle repeats the past tense.
const comparison = ["comparative", "superlative"];
const columns = new Map([
  ["noun", ["plural"]],
  ["verb", ["past tense", "past participle", "present participle", "third-person singular"]],
  ["adj", comparison], ["adv", comparison],
]);

// Missing forms and corrections to the source table, in its original column
// order. In particular, "has run" and "has lain" differ from "ran" and "lay".
const corrections = new Map([
  ["be,verb", "was/were,been,being,is"],
  ["have,verb", "had,had,having,has"],
  ["do,verb", "did,done,doing,does"],
  ["run,verb", "ran,run,running,runs"],
  ["broadcast,verb", "broadcast/broadcasted,broadcast,broadcasting,broadcasts"],
  ["forbid,verb", "forbade/forbad,forbidden,forbidding,forbids"],
  ["overcome,verb", "overcame,overcome,overcoming,overcomes"],
  ["plead,verb", "pleaded/pled,pleaded/pled,pleading,pleads"],
  ["lie,verb", "lay/lied,lain/lied,lying,lies"],
  ["stay,verb", "stayed,,staying,stays"],
  ["sneak,verb", "sneaked/snuck,sneaked/snuck,sneaking,sneaks"],
  ["prove,verb", "proved,proved/proven,proving,proves"],
  ["disprove,verb", "disproved,disproved/disproven,disproving,disproves"],
  ["program,verb", "programmed/programed,,programming/programing,programs"],
  ["control,verb", "controlled,,controlling,controls"],
  ["occur,verb", "occurred,,occurring,occurs"],
  ["refer,verb", "referred,,referring,refers"],
  ["inlay,verb", "inlaid,inlaid,inlaying,inlays"],
  ["joyride,verb", "joyrode,joyridden,joyriding,joyrides"],
  ["joy-ride,verb", "joy-rode,joy-ridden,joy-riding,joy-rides"],
  ["typeset,verb", "typeset,typeset,typesetting,typesets"],
  ["torpedo,verb", "torpedoed,,torpedoing,torpedoes"],
  ["person,noun", "people/persons"],
  ["ox,noun", "oxen"],
  ["axis,noun", "axes"],
  ["half,noun", "halves"],
  ["leaf,noun", "leaves"],
  ["advice,noun", ""], ["aircraft,noun", ""], ["bacteria,noun", ""],
  ["deer,noun", ""], ["equipment,noun", ""], ["information,noun", ""],
  ["many,adj", "more,most"],
  ["little,adj", "less/littler,least/littlest"],
  ["little,adv", "less,least"],
  ["badly,adv", "worse,worst"],
  ["less,adj", ","], ["less,adv", ","], ["wrong,adj", ","],
]);

// Only single words that the subtitle tokenizer can select. Never turn a
// proper name into an apparent dictionary word by folding its case.
const wordPattern = /^[a-z][\p{Ll}\p{M}]*(?:['-][\p{Ll}\p{M}]+)*$/u;

export function englishInflections(csv: string, dictionary: ReadonlyMap<string, readonly string[]>,
  onUnchanged?: (lemma: string, tenses: string) => void): Map<string, Link[]> {
  const forms = new Map<string, Map<string, Set<string>>>();
  function add(lemma: string, word: string, label: string) {
    // “re-read” and “reread” are spellings of the same base word. Linking
    // each to the other as a past tense would also create a false cycle.
    if (!wordPattern.test(word) || word.replaceAll("-", "") === lemma.replaceAll("-", "")) return;
    if (!forms.has(lemma)) forms.set(lemma, new Map());
    const linked = forms.get(lemma)!;
    if (!linked.has(word)) linked.set(word, new Set());
    linked.get(word)!.add(label);
  }

  function read(row: string, corrected = false) {
    const [lemma, part, ...cells] = row.split(",");
    const labels = columns.get(part);
    if (!labels || labels.length !== cells.length || !wordPattern.test(lemma) || !dictionary.get(lemma)?.includes(part)) return;
    if (!corrected && corrections.has(lemma + "," + part)) return;
    if (part === "verb" && !cells[1]) cells[1] = cells[0];
    // "I cut", "I have cut" and "I have run" need a label even though
    // there is no different spelling to navigate to.
    if (part === "verb" && onUnchanged) {
      const same = labels.slice(0, 2).filter((_, index) => cells[index].split("/").includes(lemma));
      if (same.length) onUnchanged(lemma, same.join(" and "));
    }
    for (const [index, cell] of cells.entries()) {
      for (const word of cell.split("/")) {
        add(lemma, word, labels[index]);
        // Some rows list just the irregular participle alongside a regular
        // alternate past tense, as in learned/learnt,learnt.
        if (part === "verb" && index === 0 && cell.includes("/") && word.endsWith("ed")) add(lemma, word, "past participle");
      }
    }
  }

  for (const row of csv.split(/\r?\n/)) read(row);
  for (const [key, cells] of corrections) read(key + "," + cells, true);
  if (dictionary.get("be")?.includes("verb")) {
    add("be", "am", "first-person singular");
    add("be", "are", "second-person or plural present");
  }
  for (const [modal, past] of [["can", "could"], ["will", "would"], ["may", "might"], ["shall", "should"]]) {
    if (dictionary.get(modal)?.includes("verb")) add(modal, past, "past tense");
  }

  const links = new Map<string, Link[]>();
  function link(from: string, word: string, label: string) {
    if (!links.has(from)) links.set(from, []);
    links.get(from)!.push({word, label});
  }
  for (const [lemma, related] of forms) {
    for (const [word, labels] of related) {
      const label = [...labels].join(" and ");
      link(lemma, word, label);
      link(word, lemma, label + " of");
    }
  }
  // Show "saw → see" ahead of "saw → sawing" when the form has its own entry.
  for (const row of links.values()) {
    row.sort((a, b) => Number(b.label.endsWith(" of")) - Number(a.label.endsWith(" of")));
  }
  return links;
}
