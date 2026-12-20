import { toHiragana } from '../../main/language/wanakana';
import {
  GrammarLevelFilter,
  JlptLevel,
  JpGrammarCatalog,
  JpGrammarEntry,
} from '../types/jpGrammar';

export const JP_GRAMMAR_CATALOG_URL =
  '/language-assets/japanese/grammar/jp_grammar.json';

export const isJlptLevel = (value: string): value is JlptLevel =>
  value === 'N5' || value === 'N4' || value === 'N3' || value === 'N2' || value === 'N1';

let sharedCatalog: Promise<JpGrammarCatalog> | undefined;

/** One local request shared by Learn, the word popup and export. A failure can be retried. */
export function fetchJpGrammarCatalog(): Promise<JpGrammarCatalog> {
  return sharedCatalog ??= loadCatalog().catch((error) => {
    sharedCatalog = undefined;
    throw error;
  });
}

async function loadCatalog(): Promise<JpGrammarCatalog> {
  const response = await fetch(JP_GRAMMAR_CATALOG_URL);
  if (!response.ok) {
    throw new Error(`Failed to load grammar catalog (${response.status})`);
  }

  const data = (await response.json()) as JpGrammarCatalog;
  if (!Array.isArray(data?.entries) || !data.entries.length ||
      !data.entries.every((entry) => entry && isJlptLevel(entry.level) &&
        [entry.id, entry.form, entry.reading, entry.meaning].every((field) => typeof field === 'string')) ||
      new Set(data.entries.map(entry => entry.id)).size !== data.entries.length) {
    throw new Error('Invalid grammar catalog format');
  }

  return data;
}

const normalize = (value: string) => value.normalize('NFKC').toLowerCase().trim();
const compact = (value: string) => normalize(value).replace(/[\s〜～~…・.-]/gu, '');
const searchKeys = new WeakMap<JpGrammarEntry, { forms: string[]; gloss: string }>();

function keysFor(entry: JpGrammarEntry) {
  const existing = searchKeys.get(entry);
  if (existing) return existing;
  const forms = [entry.form, entry.reading].flatMap(text => text.split(/[/／・]/).map(compact)).filter(Boolean);
  const keys = {
    forms: [...forms, ...forms.map(form => toHiragana(form)), compact(entry.id)],
    gloss: normalize(entry.meaning),
  };
  searchKeys.set(entry, keys);
  return keys;
}

/** Exact form, then prefix, then substring and English. Preserve catalog order within each tier. */
export function searchGrammarEntries(entries: JpGrammarEntry[], query: string): JpGrammarEntry[] {
  const text = normalize(query);
  if (!text) return entries;
  const key = compact(text.replace(/[ァ-ヶ]+/gu, value => toHiragana(value)));
  const buckets: JpGrammarEntry[][] = [[], [], [], []];
  for (const entry of entries) {
    const {forms, gloss} = keysFor(entry);
    if (key && forms.includes(key)) buckets[0].push(entry);
    else if (key && forms.some(form => form.startsWith(key))) buckets[1].push(entry);
    else if (key && forms.some(form => form.includes(key))) buckets[2].push(entry);
    else if (gloss.includes(text)) buckets[3].push(entry);
  }
  return buckets.flat();
}

export function filterGrammarByLevel(
  entries: JpGrammarEntry[],
  levelFilter: GrammarLevelFilter,
): JpGrammarEntry[] {
  if (levelFilter === 'all') {
    return entries;
  }
  return entries.filter((entry) => entry.level === levelFilter);
}

export function pickRandomGrammar(
  entries: JpGrammarEntry[],
): JpGrammarEntry | null {
  if (entries.length === 0) {
    return null;
  }
  const index = Math.floor(Math.random() * entries.length);
  return entries[index] ?? null;
}

export function getAdjacentGrammar(
  entries: JpGrammarEntry[],
  currentId: string,
  direction: -1 | 1,
): JpGrammarEntry | null {
  const currentIndex = entries.findIndex((entry) => entry.id === currentId);
  if (currentIndex < 0) {
    return null;
  }

  const nextIndex = currentIndex + direction;
  if (nextIndex < 0 || nextIndex >= entries.length) {
    return null;
  }

  return entries[nextIndex] ?? null;
}

export const jlptLevelBadgeClass: Record<JlptLevel, string> = {
  N5: 'bg-emerald-100 text-emerald-800 border-emerald-300',
  N4: 'bg-lime-100 text-lime-800 border-lime-300',
  N3: 'bg-amber-100 text-amber-900 border-amber-300',
  N2: 'bg-orange-100 text-orange-900 border-orange-300',
  N1: 'bg-rose-100 text-rose-900 border-rose-300',
};
