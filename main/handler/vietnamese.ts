/**
 * Vietnamese Language Handler for Miteiru
 * 
 * Implements Vietnamese tokenization using longest-match suffix algorithm
 * with dictionary lookup from VNEDict (54,375+ entries).
 * 
 * Documentation:
 * - Language Implementation Guide: docs/LANGUAGE_IMPLEMENTATION.md
 * - Vietnamese Implementation Details: docs/VIETNAMESE_IMPLEMENTATION.md
 * - Token Structure Reference: docs/TOKEN_STRUCTURES.md
 * - Language Support Overview: README_LANGUAGES.md
 */

import {ipcMain} from "../../renderer/platform/backend/shims/desktop";
import {glossAll, pickVietnameseGloss} from "./languages/learningGlosses";
import path from "path";
import {readTextAsset} from "../helpers/assetFiles";
import {lookupUserDictionaryEntry, userVietnameseDictionaryResult} from "../helpers/userDictionary";

interface VietnameseTokenResult {
  origin: string;
  meaning: string;
  separation: { main: string; meaning?: string }[];
}

/** A suffix cannot cover more syllables than the longest key in this dictionary. */
class VietnameseDictionary extends Map<string, string> {
  maxSyllables = 1;

  override set(term: string, meaning: string) {
    let syllables = 1;
    for (let i = 0; i < term.length; i++) if (term[i] === " ") syllables++;
    this.maxSyllables = Math.max(this.maxSyllables, syllables);
    return super.set(term, meaning);
  }
}

class Vietnamese {
  static dictionary: Map<string, string> = new VietnameseDictionary();
  static dictPath: string;
  static isLoaded = false;

  static getVietnameseSettings = (appDataDirectory: string, replacements: any = {}) => {
    return {
      dictPath: path.join(__dirname, 'vietnamese/vnedict.txt'),
      ...replacements
    }
  }

  static async setup(settings: any) {
    try {
      this.dictPath = settings.dictPath;
      await this.loadDictionary();
      this.isLoaded = true;
      return null; // No error
    } catch (e) {
      console.error('Vietnamese setup error:', e);
      return e.message;
    }
  }

  static async loadDictionary() {
    try {
      const data = await readTextAsset(this.dictPath);
      const dictionary = new VietnameseDictionary();
      // Scan one line at a time to avoid materializing every line and its split fields.
      for (let start = 0; start < data.length;) {
        const newline = data.indexOf('\n', start);
        const end = newline < 0 ? data.length : newline;
        const line = data.slice(start, end).trim();
        start = end + 1;
        const separator = line.indexOf(' : ');
        if (separator < 0) continue;
        const next = line.indexOf(' : ', separator + 3);
        const english = line.slice(separator + 3, next < 0 ? line.length : next);
        if (english) dictionary.set(line.slice(0, separator).trim(), english.trim());
      }
      this.dictionary = dictionary;
    } catch (e) {
      console.error('Error loading Vietnamese dictionary:', e);
      throw e;
    }
  }

  /**
   * Exact dictionary key for a term, falling back to a lowercase first letter
   * (sentence-initial "Nước Nga" → "nước Nga") and then to all lowercase.
   */
  static findDictionaryKey(term: string): string | null {
    if (this.dictionary.has(term)) return term;
    const initial = term.charAt(0).toLowerCase();
    if (initial !== term.charAt(0)) {
      const candidate = initial + term.slice(1);
      if (this.dictionary.has(candidate)) return candidate;
    }
    const lowercase = term.toLowerCase();
    return lowercase !== term && this.dictionary.has(lowercase) ? lowercase : null;
  }

  /**
   * Tokenize Vietnamese sentence using longest match algorithm from suffix.
   * Punctuation around a syllable is ignored for matching ("Nga," matches "Nga") but kept
   * in `separation` for display; a multi-syllable match never spans punctuation.
   * `origin` is the matched dictionary key, so lookups and learning state use it directly.
   */
  static tokenizeLongestSuffix(sentence: string): VietnameseTokenResult[] {
    if (!sentence?.trim()) {
      return [];
    }

    const chunks = sentence.split(/\s+/).filter(Boolean).map((raw) => {
      const [, lead, core, trail] = raw.match(/^([\p{P}\p{S}]*)(.*?)([\p{P}\p{S}]*)$/u);
      return {raw, lead, core, trail};
    });
    const maxSyllables = this.dictionary instanceof VietnameseDictionary ? this.dictionary.maxSyllables : chunks.length;

    const result: VietnameseTokenResult[] = [];
    for (let i = chunks.length - 1; i >= 0; i--) {
      // Extend left only across unbroken syllables. Keep the longest match seen.
      let term = "";
      let key: string | null = null;
      let first = i;
      for (let j = i; j >= 0 && i - j < maxSyllables; j--) {
        const {core, lead, trail} = chunks[j];
        if (!core || (j < i && trail)) break;
        term = term ? core + " " + term : core;
        const candidate = this.findDictionaryKey(term);
        if (candidate) {
          key = candidate;
          first = j;
        }
        if (lead) break;
      }
      if (key) {
        result.push({
          origin: key,
          meaning: this.dictionary.get(key) || '',
          separation: chunks.slice(first, i + 1).map((chunk) => ({main: chunk.raw}))
        });
        i = first;
      } else {
        result.push({
          origin: chunks[i].core || chunks[i].raw,
          meaning: '',
          separation: [{main: chunks[i].raw}]
        });
      }
    }
    result.reverse();
    return result;
  }

  static registerHandlers() {
    ipcMain.handle('queryVietnamese', async (event, query: string) => {
      const custom = await lookupUserDictionaryEntry("vi", query);
      if (custom) return [userVietnameseDictionaryResult(custom)];
      if (!this.isLoaded) {
        return [];
      }

      try {
        // Only return exact matches for Vietnamese
        if (this.dictionary.has(query)) {
          return [{
            content: query,
            meaning: this.dictionary.get(query) || ''
          }];
        }
        
        return [];
        
      } catch (e) {
        console.error('Vietnamese query error:', e);
        return [];
      }
    });

    // Short glosses for every word of a learning-mode subtitle chunk, in request order.
    ipcMain.handle('learningGlossesVietnamese', async (_event, requests) => {
      return glossAll(requests, async ({target}) => (await lookupUserDictionaryEntry("vi", target))?.meaning
        ?? (this.isLoaded ? pickVietnameseGloss(this.dictionary.get(target) ?? '') : ""));
    });
  }
}

export default Vietnamese;
