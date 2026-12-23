import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {gunzipSync} from "node:zlib";

// Build inputs only. Neither the app nor a lookup makes a request to these hosts.
const sources = {
  webster: {
    url: "https://github.com/cschweda/w1913/releases/download/v0.17.2/w1913-lookup-0.7.json.gz",
    sha256: "a0675f4e5e32b981278c1bcd384312532b9e75b1457fcfb8a5cd52276f29380f"
  },
  inflections: {
    url: "https://raw.githubusercontent.com/bjascob/LemmInflect/45beb5e5570732204cc813a6a50285f7095ae1ff/lemminflect/resources/infl_lu.csv.gz",
    sha256: "fcfa58ac32f3ab2f843c1bab389dce189e5521c6693b4702e96e4925f2c1bc76"
  },
  spellings: {
    url: "https://raw.githubusercontent.com/en-wl/wordlist/92f7c7b7943e0f51d29a267cb5f402d5ed78f28b/data/scowl-pre.txt",
    sha256: "a5fe3f11682a6ab9d31f2ea2a185833b1a01be7af83409c671bd0756a870f6c7"
  }
};

export function englishSource(name: keyof typeof sources) {
  const {url, sha256} = sources[name];
  const cache = path.resolve(__dirname, "../../dist/dictionary-sources", path.basename(url));
  const local = fs.existsSync(cache);
  const bytes = local ? fs.readFileSync(cache) : execFileSync("curl", [
    "--proto", "=https", "-fsSL", "--retry", "3", "--max-time", "180", url
  ], {maxBuffer: 20 * 1024 * 1024, windowsHide: true});
  if (createHash("sha256").update(bytes).digest("hex") !== sha256) throw new Error("Invalid English dictionary source: " + cache);
  if (!local) {
    fs.mkdirSync(path.dirname(cache), {recursive: true});
    fs.writeFileSync(cache, bytes);
  }
  return (url.endsWith(".gz") ? gunzipSync(bytes) : bytes).toString("utf8");
}

export type Sense = [part: string, meaning: string, example?: string];
export type Lexeme = {
  senses: Sense[];
  source?: "WordNet" | "Webster";
  hint?: string;
  unchangedTenses?: string;
  note?: {definition: string; note: string};
  related?: {word: string; label: string}[];
};
const word = /^[a-z]+(?:['-][a-z]+)*$/;
const display = (w: string) => w.replaceAll("_", " ");
const parts = {n: "noun", v: "verb", a: "adj", r: "adv"};
type Synset = {terms: string[]; sense: Sense; pointers: string[]};

// The index orders senses by frequency within each part of speech. Keep lexical
// pointers specific to the source/target word numbers in the synset.
export function wordNet() {
  const root = path.resolve(__dirname, "../../node_modules/wordnet-db/dict");
  const lines = (file: string) => fs.readFileSync(path.join(root, file), "utf8").split(/\r?\n/);
  const records = new Map<string, Synset>();
  const entries = new Map<string, Lexeme>();
  const relations = new Map<string, Set<string>>();
  for (const [pos, part] of Object.entries(parts)) {
    for (const line of lines("data." + part)) {
      if (!/^\d/.test(line)) continue;
      const split = line.indexOf("|");
      const fields = line.slice(0, split).trimEnd().split(/\s+/);
      const end = 4 + parseInt(fields[3], 16) * 2;
      const terms: string[] = [];
      for (let i = 4; i < end; i += 2) terms.push(fields[i].replace(/\((?:a|p|ip)\)$/, ""));
      const [definition, example] = line.slice(split + 1).trim().split(/; "/, 2);
      const sense: Sense = example ? [part, definition, example.split('"')[0]] : [part, definition];
      records.set(pos + fields[0], {terms, sense, pointers: fields.slice(end + 1, end + 1 + Number(fields[end]) * 4)});
    }
  }
  function connect(key: string, target: string) {
    if (!relations.has(key)) relations.set(key, new Set());
    relations.get(key)!.add(target);
  }
  for (const [pos, part] of Object.entries(parts)) {
    for (const line of lines("index." + part)) {
      if (!/^[a-z]/.test(line)) continue;
      const [key, , count, , ...fields] = line.trim().split(/\s+/);
      if (!word.test(key)) continue;
      const entry: Lexeme = entries.get(key) ?? {source: "WordNet", senses: []};
      entries.set(key, entry);
      for (const offset of fields.slice(-Number(count))) {
        const {terms, sense, pointers} = records.get(pos + offset)!;
        const primary = entry.senses.length === 0;
        if (entry.senses.filter(s => s[0] === part).length < 3) entry.senses.push(sense);
        if (primary) {
          const synonyms = terms.filter(term => term.toLowerCase() !== key).slice(0, 2).map(term => "“" + display(term) + "”");
          if (synonyms.length) entry.hint = "Similar in this sense to " + synonyms.join(" and ") + ".";
        }
        for (let i = 0; i < pointers.length; i += 4) {
          const [type, ref, other, indices] = pointers.slice(i, i + 4);
          if (!["+", "!", "\\", "=", "^", "@", "@i", "&"].includes(type)) continue;
          const from = parseInt(indices.slice(0, 2), 16);
          const to = parseInt(indices.slice(2), 16);
          if (from && terms[from - 1].toLowerCase() !== key) continue;
          const targets = records.get(other + ref)?.terms;
          if (!targets?.length) continue;
          const target = targets[to ? to - 1 : 0];
          if (type === "@" || type === "@i" || type === "&") {
            if (primary && type === "&" && !entry.hint && target.toLowerCase() !== key) {
              entry.hint = "Similar in meaning to “" + display(target) + "”.";
            } else if (primary && part === "noun" && !entry.hint && target.toLowerCase() !== key) {
              entry.hint = "The broader category is “" + display(target) + "”.";
            }
            continue;
          }
          if (primary && !entry.hint && target.toLowerCase() !== key && (type === "!" || type === "\\")) {
            entry.hint = (type === "!" ? "The opposite is “" : "Related to “") + display(target) + "”.";
          }
          for (const term of to ? [target] : targets) {
            const base = term.toLowerCase();
            if (base === key || !word.test(base)) continue;
            connect(key, base);
            connect(base, key);
          }
        }
      }
    }
  }
  return {entries, relations};
}

type Page = [slug: string, title: string, senses: [part: string | null, meanings: [number | null, string][]][]];
const websterPart = (part: string) => {
  if (/^v\./.test(part)) return "verb";
  if (/^n\./.test(part)) return "noun";
  if (/^a\./.test(part)) return "adj";
  if (/^adv\./.test(part)) return "adv";
  return part || "word";
};

// Use historical entries only for extra vocabulary. Skip empty redirects,
// obsolete-only fragments and OCR debris rather than presenting them as glosses.
export function addWebster(entries: Map<string, Lexeme>, raw: string) {
  const db: {pages: Page[]; licence: string; edition: string} = JSON.parse(raw);
  if (db.licence !== "CC0-1.0" || db.edition !== "0.7") throw new Error("Unexpected Webster edition");
  for (const [, title, groups] of db.pages) {
    const key = title.toLowerCase();
    if (entries.has(key) || !word.test(key) || key.length < 3) continue;
    const senses: Sense[] = [];
    let hint: string | undefined;
    for (const [part, meanings] of groups) {
      if (!part || !/^(?:n|v|a|adv|prep|interj|conj|pron)\./.test(part)) continue;
      for (const [, text] of meanings) {
        const gloss = text.split(/ — |; as, | “| "/)[0].trim().replace(/[;,]$/, ".");
        if (gloss.length < 5 || gloss.length > 340 || /\[Obs\.?|\*|[<>]|^(?:see |(?:the )?same as |pl\.? |imp\.|p\. p\.|alt\. |sing\. |fem\. )/i.test(gloss)) continue;
        if (/\([^)]*$|\[[^\]]*$/.test(gloss)) continue;
        if (!senses.length) hint = part === "v. t." ? "This verb takes an object, the person or thing affected by the action."
          : part === "v. i." ? "This verb can stand on its own without a direct object." : undefined;
        const example = text.split("; as, ")[1]?.split(/[.;]/)[0].trim();
        senses.push(example && example.length < 100 && !/[*"\[\]]/.test(example) && example.toLowerCase().includes(key)
          ? [websterPart(part), gloss, example] : [websterPart(part), gloss]);
        break;
      }
      if (senses.length === 2) break;
    }
    if (senses.length) entries.set(key, {senses, source: "Webster", ...(hint ? {hint} : {})});
  }
}
