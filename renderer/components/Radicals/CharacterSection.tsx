import React, {useMemo, useState} from 'react';
import dynamic from 'next/dynamic';
import {charactersIn} from '../../utils/radicals/ids';
import {namedParts} from '../../utils/radicals/partNames';
import {languageCodes} from '../../languages/manifest';
import {useAppControls} from '../../hooks/useAppControls';

export const CharacterExplorerPanel = dynamic(() => import('./CharacterExplorer').then(module => module.CharacterExplorer), {
  loading: () => <p role="status" className="p-3 text-sm text-blue-900">Loading character tree…</p>,
});

export const supportsCharacterTree = (lang: string) =>
  lang === languageCodes.japanese || lang === languageCodes.mandarin || lang === languageCodes.cantonese ||
  /^zh-(?:TW|HK|Hant)/i.test(lang);

/** Key this by lookup term. Compound words start with a compact picker, so
 * grammar, notes and definitions stay easy to reach while watching video. */
export function CharacterSection({lang, text, onLookup, popup}: {
  lang: string; text: string; onLookup: (glyph: string) => void;
  popup?: boolean;
}) {
  const glyphs = useMemo(() => charactersIn(text), [text]);
  const examples = useMemo(() => namedParts(text).map(part => part.example), [text]);
  const [selected, setSelected] = useState(() => glyphs[0] === text ? text : '');
  const available = !!(glyphs.length || examples.length) && supportsCharacterTree(lang);
  const choices = [...new Set([...glyphs.slice(0, 24), ...examples])];
  useAppControls(!available || selected ? null : {
    scope: 'characterPicker', modal: popup && 'lookup',
    state: {choices},
    actions: {
      open: {
        label: 'Open the tree for a character in this entry.',
        args: {glyph: {type: 'string', enum: choices}}, run: ({glyph}) => setSelected(glyph),
      },
    },
  });
  if (!available) return null;
  return selected
    ? <CharacterExplorerPanel visible popup={popup} lang={lang} text={text} initial={selected} onLookup={onLookup} onClose={() => setSelected('')} />
    : <div className="mtree mt-inline">
      <button className="mt-text-action" type="button" onClick={() => setSelected(examples[0] ?? glyphs[0])}>Character tree</button>
      {examples.map(item => <button key={item} className="mt-text-action" type="button"
        onClick={() => setSelected(item)}>See in {item}</button>)}
      <div className="mt-forms">{glyphs.slice(0, 24).map(glyph => (
        <button type="button" key={glyph} className="mt-glyph" aria-label={'Explore ' + glyph}
          onClick={() => setSelected(glyph)}>{glyph}</button>
      ))}</div>
    </div>;
}
