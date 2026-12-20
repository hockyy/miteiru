import {isIdeograph} from './ids';

export type Region = 'zh' | 'zhHant' | 'yue' | 'ja';
export const regionLabels: Record<Region, string> = {
  zh: 'Mandarin · Simplified',
  zhHant: 'Mandarin · Traditional',
  yue: 'Cantonese · Hong Kong',
  ja: 'Japanese',
};
export const fontLanguages: Record<Region, string> = {
  zh: 'zh-Hans', zhHant: 'zh-Hant-TW', yue: 'zh-Hant-HK', ja: 'ja',
};

export type CharacterRow = [
  radical: number, strokes: number, variants?: string, mandarin?: string,
  cantonese?: string, english?: string, japanese?: string,
];
export type StructureRow = [ids: string, semantic?: string, phonetic?: string, formation?: string, hint?: string];
export type HistoricalRow = [headword: string, sourceId: number, quote: string, semantic: string, phonetic: string];
export interface CharacterIndex {
  version: 1;
  radicals: Record<string, string>;
  characters: Record<string, CharacterRow>;
  alternateRadicals: Record<string, number[]>;
  familiar?: {zh: string; yue: string; ja: string};
  scripts?: {traditionalOnly: string; simplifiedOnly: string; japaneseForms?: string};
}
export interface Structures {
  version: 1;
  characters: Record<string, StructureRow>;
  overrides: Record<Exclude<Region, 'zh'>, Record<string, string>>;
  historical: Record<string, HistoricalRow>;
}
export interface CharacterData {
  index: CharacterIndex;
  structures: Structures;
}
export interface RadicalData extends CharacterData {
  rare?: CharacterData;
}

export const characterRow = (data: RadicalData, glyph: string) =>
  data.index.characters[glyph] ?? data.rare?.index.characters[glyph];
export const structureRow = (data: RadicalData, glyph: string) =>
  data.structures.characters[glyph] ?? data.rare?.structures.characters[glyph];
export const historyRow = (data: RadicalData, glyph: string) =>
  data.structures.historical[glyph] ?? data.rare?.structures.historical[glyph];
export const alternateRadicals = (data: RadicalData, glyph: string) =>
  data.index.alternateRadicals[glyph] ?? data.rare?.index.alternateRadicals[glyph] ?? [];

export function description(data: RadicalData, glyph: string, region: Region) {
  if (region !== 'zh') {
    const override = data.structures.overrides[region]?.[glyph] ?? data.rare?.structures.overrides[region]?.[glyph];
    if (override !== undefined) return override;
  }
  return structureRow(data, glyph)?.[0] ?? '';
}

export function regionFor(lang: string, text: string, data: RadicalData): Region {
  if (lang === 'ja' || lang === 'yue') return lang;
  if (/^zh-(?:Hant|TW|HK)/i.test(lang)) return 'zhHant';
  for (const glyph of text) {
    const scripts = data.index.scripts;
    if (scripts?.traditionalOnly.includes(glyph)) return 'zhHant';
    if (scripts?.simplifiedOnly.includes(glyph)) return 'zh';
  }
  return 'zh';
}

export function readings(row: CharacterRow | undefined, region: Region) {
  const value = row?.[region === 'ja' ? 6 : region === 'yue' ? 4 : 3];
  return typeof value === 'string' ? value.split(/\s+/).filter(Boolean) : [];
}

const assetRoot = '/study-data/miteiru-radicals/';
type Fetcher = (path: string) => Promise<Pick<Response, 'ok' | 'json'>>;

/** Share in-flight loads across Learn and popups. A damaged or missing asset can
 * be retried, and ordinary lookups never need to parse the extension tables. */
export function createRadicalLoader(fetcher: Fetcher = path => fetch(path)) {
  let base: Promise<RadicalData> | undefined;
  let extended: Promise<RadicalData> | undefined;

  const json = async (name: string) => {
    const response = await fetcher(assetRoot + name + '.json');
    if (!response.ok) throw new Error('Missing character data');
    const value = await response.json();
    if (value?.version !== 1 || !value.characters || typeof value.characters !== 'object') {
      throw new Error('Unsupported character data');
    }
    return value;
  };

  async function load(prefix: string): Promise<CharacterData> {
    const [index, structures] = await Promise.all([json(prefix + 'index'), json(prefix + 'structures')]);
    if (!index.radicals || !index.alternateRadicals || !structures.overrides || !structures.historical ||
        (!prefix && (!index.characters['水'] || !structures.characters['清']))) {
      throw new Error('Incomplete character data');
    }
    return {index, structures};
  }

  return async function getData(glyph = '', includeRare = false): Promise<RadicalData> {
    const common = await (base ??= load('').catch(error => {
      base = undefined;
      throw error;
    }));
    if (!includeRare && (common.index.characters[glyph] || !isIdeograph(glyph))) return common;
    return extended ??= load('rare-').then(rare => ({...common, rare})).catch(error => {
      extended = undefined;
      throw error;
    });
  };
}

export const loadRadicals = createRadicalLoader();
