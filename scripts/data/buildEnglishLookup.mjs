// bun scripts/data/buildEnglishLookup.mjs [output folder]
// A reverse index for sentence practice. No dictionary download or import at runtime.
import {copyFileSync, existsSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const script = fileURLToPath(import.meta.url);
const publicDir = fileURLToPath(new URL('../../renderer/public/', import.meta.url));
const asset = 'english-ja.json';
const excluded = new Set(['arch', 'obs', 'rare', 'dated', 'hist', 'obsc', 'derog', 'vulg', 'off', 'sl', 'chn', 'sens']);
const usable = form => !form.tags.some(tag => ['oK', 'ok', 'rK', 'rk', 'ik', 'iK', 'io'].includes(tag));
const applies = (list, text) => list.includes('*') || list.includes(text);

// JMdict qualifies even everyday words, e.g. "cat (esp. the domestic cat, Felis catus)".
// Remove parenthetical qualifiers, but never index the separate words in a phrase.
function keyFor(text) {
  let key = text.toLowerCase();
  while (/\([^()]*\)/.test(key)) key = key.replace(/\([^()]*\)/g, '');
  key = key.trim();
  return /^[a-z]+(?: [a-z]+)?$/.test(key) ? key : '';
}

function headword(entry, sense) {
  const spellings = entry.kanji.filter(k => usable(k) && applies(sense.appliesToKanji, k.text));
  const readings = entry.kana.filter(k => usable(k) && applies(sense.appliesToKana, k.text));
  readings.sort((a, b) => Number(b.common) - Number(a.common));
  spellings.sort((a, b) => Number(b.common) - Number(a.common));
  for (const spelling of spellings) {
    const reading = readings.find(r => applies(r.appliesToKanji, spelling.text));
    if (!reading) continue;
    return {
      word: sense.misc.includes('uk') ? reading.text : spelling.text,
      reading: reading.text, common: spelling.common || reading.common,
    };
  }
  if (readings.length && (!entry.kanji.length || sense.misc.includes('uk'))) {
    const {text, common} = readings[0];
    return {word: text, reading: text, common};
  }
}

export function makeEnglishIndex(dict, levels = {}) {
  const difficulty = new Map();
  for (const [id, level] of levels.jlpt ?? []) difficulty.set(String(id), level);
  const frequency = new Map();
  for (const [bucket, words] of levels.frequency ?? []) {
    for (const word of words) frequency.set(word, 600 - bucket);
  }
  const terms = new Map();
  for (const entry of dict.words) {
    entry.sense.forEach((sense, position) => {
      if (sense.dialect.length || sense.misc.some(tag => excluded.has(tag)) ||
          sense.partOfSpeech.some(tag => /^(?:v[24]|adj-(?:ku|kari|shiku|nari)$)/.test(tag))) return;
      let form;
      sense.gloss.forEach((gloss, order) => {
        if (gloss.lang !== 'eng' || gloss.type) return;
        const key = keyFor(gloss.text);
        if (!key) return;
        form ??= headword(entry, sense);
        if (!form) return;
        const {word, reading, common} = form;
        if (!common && !frequency.has(word) && !difficulty.has(entry.id)) return;
        // A short set of common compounds lets the learner see "global warming"
        // together, while preserving both individual dictionary rows.
        const compound = key.includes(' ') && !key.startsWith('to ');
        if (compound && (!common || position || order || !sense.partOfSpeech.includes('n'))) return;
        // Give everyday vocabulary a lead, then prefer a primary sense to a passing synonym.
        const score = (common ? 1000 : 0) + (difficulty.get(entry.id) ?? 0) * 18
          + (frequency.get(word) ?? 0) / 4 - position * 36 - order * 14
          - (sense.field.length ? 60 : 0) - (sense.misc.some(tag => tag !== 'uk') ? 30 : 0);
        if (!terms.has(key)) terms.set(key, new Map());
        const candidates = terms.get(key);
        if (!candidates.has(word) || candidates.get(word).score < score) {
          candidates.set(word, {word, reading, score, common});
        }
      });
    });
  }
  const entries = Object.create(null);
  for (const key of [...terms.keys()].sort()) {
    const ranked = [...terms.get(key).values()].sort((a, b) => b.score - a.score);
    const best = ranked[0];
    entries[key] = ranked.filter(item => item.common === best.common && item.score >= best.score - 70)
      .slice(0, 2).map(({word, reading}) => word === reading ? [word] : [word, reading]);
  }
  return {
    meta: {
      source: 'JMdict © Electronic Dictionary Research and Development Group (EDRDG)',
      url: 'https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project',
      date: dict.dictDate, via: 'https://github.com/scriptin/jmdict-simplified',
      changes: 'Selected English glosses indexed by word and ranked for study.',
      ranking: levels.meta, notices: '/study-data/japanese-levels/NOTICE-wordfreq.md',
      license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    },
    entries,
  };
}

export function buildEnglishLookup(sourceDir, outputDir, packsDir) {
  const source = join(sourceDir, 'language-assets/japanese/dict/jmdict.json');
  const levels = join(sourceDir, 'study-data/japanese-levels/words.json');
  const target = join(outputDir, asset);
  if (!existsSync(source)) {
    const supplied = packsDir && join(packsDir, asset);
    if (supplied && existsSync(supplied) && resolve(supplied) !== resolve(target)) copyFileSync(supplied, target);
    return;
  }
  const inputs = [source, levels, script].filter(existsSync);
  if (!packsDir && existsSync(target) && inputs.every(file => statSync(file).mtimeMs <= statSync(target).mtimeMs)) return;
  const read = file => JSON.parse(readFileSync(file, 'utf8'));
  const result = makeEnglishIndex(read(source), existsSync(levels) ? read(levels) : undefined);
  writeFileSync(target, JSON.stringify(result));
  console.log('[english-ja] Indexed', Object.keys(result.entries).length, 'glosses in', statSync(target).size, 'bytes');
}

if (process.argv[1] && resolve(process.argv[1]) === script) {
  buildEnglishLookup(publicDir, process.argv[2] || publicDir, process.env.MITEIRU_LANGUAGE_PACKS_DIR);
}
