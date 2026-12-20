import React, {useEffect, useState} from 'react';
import {
  japanesePhrases, japaneseSpoken, cantonesePhrases, cantoneseSpoken, mandarinPhrases, mandarinSpoken,
} from '../../../main/dictionary/studyPacks';
import {langpackCharacterWords, type CharacterWord} from '../../platform/languagePacks';
import {fontLanguages, type RadicalData, type Region} from '../../utils/radicals/data';
import {guideWord, type GuideWord} from '../../utils/radicals/guideWords';

const sources = {
  ja: [japanesePhrases, japaneseSpoken],
  yue: [cantonesePhrases, cantoneseSpoken],
  zh: [mandarinPhrases, mandarinSpoken],
};

// Phrases have a translated line. Standalone spoken entries can supply a
// gloss and a line if the optional notes aren't installed.
export function spokenWords(data: RadicalData, region: Region, glyph: string): CharacterWord[] {
  const traditional = region === 'zhHant';
  const scripts = data.index.scripts;
  const otherScript = traditional ? scripts?.simplifiedOnly : region === 'zh' ? scripts?.traditionalOnly : undefined;
  const found: CharacterWord[] = [];
  for (const rows of sources[traditional ? 'zh' : region]) {
    for (const [key, row] of rows) {
      const term = traditional && row.traditional || row.surface;
      if (term !== key || term === glyph || !term.includes(glyph)) continue;
      const sentence = traditional && row.traditionalExample || row.example;
      if (!sentence.includes(term)) continue;
      // An unpaired entry can itself be Traditional (e.g. 點讚). Check
      // its sentence too, since a term such as 白乾 may be ambiguous.
      if (otherScript && !row.traditionalExample && Array.from(sentence).some(c => otherScript.includes(c))) continue;
      found.push('translation' in row
        ? {term, sentence, definition: row.definition ?? row.hint, meaning: row.translation}
        : {term, sentence, definition: row.meaning});
    }
  }
  return found.sort((a, b) => Number(!a.meaning) - Number(!b.meaning)
    || Array.from(a.term).length - Array.from(b.term).length).slice(0, 3);
}

export function combineWords(notes: CharacterWord[], spoken: CharacterWord[], selected: string, guide?: GuideWord) {
  const unique = new Map<string, CharacterWord>();
  // Keep one colloquial expression alongside everyday compounds. A click
  // during a slow disk read must not silently select a different example.
  const choices = [guide, notes[0], spoken[0], ...notes, ...spoken];
  for (const word of choices) {
    if (word && !unique.has(word.term)) unique.set(word.term, word);
  }
  const words = [...unique.values()];
  const index = words.findIndex(word => word.term === selected);
  if (index >= 3) words[2] = words[index];
  return words.slice(0, 3);
}

/** Keyed by character and region in CharacterExplorer. */
export function CharacterWords({data, region, glyph, onLookup}: {
  data: RadicalData; region: Region; glyph: string; onLookup?: (term: string) => void;
}) {
  const [notes, setNotes] = useState<CharacterWord[]>([]);
  const [selected, setSelected] = useState('');
  useEffect(() => {
    let active = true;
    langpackCharacterWords(region, glyph).then(rows => {
      if (active) setNotes(rows);
    }).catch(() => { /* The bundled spoken examples remain available. */ });
    return () => { active = false; };
  }, [region, glyph]);
  const guide = guideWord(glyph, region);
  const rows = combineWords(notes, spokenWords(data, region, glyph), selected, guide);
  const word = rows.find(row => row.term === selected) ?? rows[0];
  if (!word) return null;
  const {sentence, term} = word;
  const start = sentence.indexOf(term);
  const lang = fontLanguages[region];

  return <section className="mt-word-examples" aria-label={'Words with ' + glyph}>
    <h4>Words with <span lang={lang}>{glyph}</span></h4>
    <div className="mt-switches" role="group" aria-label="Choose a word">
      {rows.length === 1 ? <strong lang={lang}>{term}</strong> :
        rows.map(row => <button type="button" key={row.term} lang={lang}
          aria-pressed={row.term === term} onClick={() => setSelected(row.term)}>{row.term}</button>)}
      {onLookup && <button type="button" className="mt-text-action" aria-label={'Look up ' + term}
        onClick={() => onLookup(term)}>Look up ↗</button>}
    </div>
    <div aria-live="polite">
      <p lang="en" className="mt-caption">
        {word === guide && <><span lang={region === 'ja' ? 'ja' : region === 'yue' ? 'yue-Latn' : 'zh-Latn'}>{guide.reading}</span> · </>}
        {word.definition}
      </p>
      <p lang={lang}>{sentence.slice(0, start)}<mark>{term}</mark>{sentence.slice(start + term.length)}</p>
      {word.meaning && <p lang="en">{word.meaning}</p>}
    </div>
  </section>;
}
