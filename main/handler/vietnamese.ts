/**
 * Vietnamese Language Handler for Miteiru
 * 
 * Cuts a line into the words of VNEDict (54,375+ entries) and of the spoken pack that are the most
 * common together, and looks them up.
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
import {vietnameseWords} from "../dictionary/studyPacks";
import {cheapestCut, otherSpellings} from "../language/vietnamese";

interface VietnameseTokenResult {
  origin: string;
  meaning: string;
  separation: { main: string; meaning?: string }[];
}

// The price of a word falls by one each time it is twice as common. A syllable no dictionary has is the last resort.
const PRICE = 24;
const UNSEEN = -3;
const UNKNOWN = 3;

/** A word cannot cover more syllables than the longest key in this dictionary. */
class VietnameseDictionary extends Map<string, string> {
  maxSyllables = 1;
  /** Names by their lowercase spelling, as people type them in a hurry (hà nội). */
  names = new Map<string, string>();

  override set(term: string, meaning: string) {
    let syllables = 1;
    for (let i = 0; i < term.length; i++) if (term[i] === " ") syllables++;
    this.maxSyllables = Math.max(this.maxSyllables, syllables);
    const lowercase = term.toLowerCase();
    if (lowercase !== term) this.names.set(lowercase, term);
    return super.set(term, meaning);
  }
}

class Vietnamese {
  static dictionary: Map<string, string> = new VietnameseDictionary();
  /** The words that VNEDict lacks, and where they are from. */
  static added = new Map<string, "Miteiru" | "Wiktionary">();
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
      this.added.clear();
      for (const [word, meaning] of vietnameseWords.meanings) {
        const own = vietnameseWords.own.has(word);
        if (!own && dictionary.has(word)) continue;
        dictionary.set(word, meaning);
        this.added.set(word, own ? "Miteiru" : "Wiktionary");
      }
      this.dictionary = dictionary;
    } catch (e) {
      console.error('Error loading Vietnamese dictionary:', e);
      throw e;
    }
  }

  /**
   * The dictionary's key for a term: as written, with a lowercase first letter (sentence-initial "Nước Nga" →
   * "nước Nga"), all lowercase, in another spelling (hoá → hóa, kĩ → kỹ), or as a name written small. `odd` is false
   * for a term that is known to have no other spelling.
   */
  static findDictionaryKey(term: string, odd = true): string | null {
    if (this.dictionary.has(term)) return term;
    const initial = term.charAt(0).toLowerCase();
    if (initial !== term.charAt(0)) {
      const candidate = initial + term.slice(1);
      if (this.dictionary.has(candidate)) return candidate;
    }
    const lowercase = term.toLowerCase();
    if (lowercase !== term && this.dictionary.has(lowercase)) return lowercase;
    const names = this.dictionary instanceof VietnameseDictionary ? this.dictionary.names : undefined;
    const spelled = odd ? otherSpellings(lowercase).find((spelling) => this.dictionary.has(spelling) || names?.has(spelling)) : undefined;
    return names?.get(spelled ?? lowercase) ?? spelled ?? null;
  }

  /** What a word costs in a cut. Without the spoken pack's levels all words cost the same, so the longest win. */
  private static price(key: string) {
    if (!vietnameseWords.levels.size) return PRICE;
    return PRICE - (vietnameseWords.levels.get(key.toLowerCase()) ?? UNSEEN);
  }

  /**
   * Cuts a sentence into words: of all the ways the dictionary allows, the one whose words are the most common
   * together. Punctuation around a syllable is ignored for matching ("Nga," matches "Nga") but kept in `separation`
   * for display, and a word of several syllables never spans punctuation.
   * `origin` is the matched dictionary key, so lookups and learning state use it directly.
   */
  static tokenize(sentence: string): VietnameseTokenResult[] {
    if (!sentence?.trim()) {
      return [];
    }

    // Some keyboards write ế as three characters. The dictionary has one for it. A comma without a space after it
    // still ends a word.
    const chunks = sentence.replace(/([,;:!?…”)\]]|\.{2,})(?=\p{L})/gu, "$1 ").split(/\s+/).filter(Boolean).map((raw) => {
      const [, lead, core, trail] = raw.normalize("NFC").match(/^([\p{P}\p{S}]*)(.*?)([\p{P}\p{S}]*)$/u);
      return {raw, lead, core, trail, odd: otherSpellings(core.toLowerCase()).length > 0};
    });
    const longest = this.dictionary instanceof VietnameseDictionary ? this.dictionary.maxSyllables : chunks.length;
    const words: Array<Map<number, string>> = [];
    for (let to = 1; to <= chunks.length; to++) {
      const found = new Map<number, string>();
      let term = "";
      let odd = false;
      for (let from = to - 1; from >= 0 && to - from <= longest; from--) {
        const chunk = chunks[from];
        // Only the outer edges of a word may touch punctuation.
        if (!chunk.core || (term && chunk.trail)) break;
        term = term ? `${chunk.core} ${term}` : chunk.core;
        odd ||= chunk.odd;
        const key = this.findDictionaryKey(term, odd);
        // An entry such as của anh is two words.
        if (key && !(from < to - 1 && vietnameseWords.phrases.has(key.toLowerCase()))) found.set(from, key);
        if (chunk.lead) break;
      }
      words[to] = found;
    }

    const ends = cheapestCut(chunks.length, longest, (from, to) => {
      const key = words[to].get(from);
      return key ? this.price(key) : to - from > 1 ? undefined : PRICE - UNSEEN + UNKNOWN;
    });

    let from = 0;
    return ends.map((to) => {
      const parts = chunks.slice(from, to);
      const key = words[to].get(from);
      from = to;
      return {
        origin: key ?? (parts[0].core || parts[0].raw),
        meaning: key ? this.dictionary.get(key) || "" : "",
        separation: parts.map((chunk) => ({main: chunk.raw}))
      };
    });
  }

  static registerHandlers() {
    ipcMain.handle('queryVietnamese', async (event, query: string) => {
      const custom = await lookupUserDictionaryEntry("vi", query);
      if (custom) return [userVietnameseDictionaryResult(custom)];
      if (!this.isLoaded) {
        return [];
      }

      try {
        // Only exact matches for Vietnamese, in any spelling of the word
        const key = this.findDictionaryKey(query.normalize("NFC"));
        if (key) {
          return [{
            content: key,
            meaning: this.dictionary.get(key) || ''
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
