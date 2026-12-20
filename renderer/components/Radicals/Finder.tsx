import React, {useMemo, useState} from 'react';
import {fontLanguages} from '../../utils/radicals/data';
import {findByParts, findRadicals, parsePartQuery} from '../../utils/radicals/families';
import {charactersIn, isIdeograph} from '../../utils/radicals/ids';
import {partNames} from '../../utils/radicals/partNames';
import {CharacterResults, type ExploreProps} from './Relatives';

type FinderMode = 'text' | 'parts' | 'radicals';
const names: Record<FinderMode, string> = {text: 'Characters', parts: 'Combine parts', radicals: '214 radicals'};
const prompts: Record<FinderMode, string> = {
  text: 'Paste text or enter a code point like U+6E05',
  parts: 'Try 氵 青 or a name and a shape',
  radicals: 'Try water, 氵, sanzui or #85',
};

function parseCharacters(query: string) {
  const code = query.trim().match(/^U\+([0-9A-F]{4,6})$/i);
  if (!code) return charactersIn(query);
  const number = parseInt(code[1], 16);
  const glyph = number <= 0x10ffff ? String.fromCodePoint(number) : '';
  return isIdeograph(glyph) ? [glyph] : [];
}

export function Finder({onExpand, nearby, ...props}: ExploreProps & {onExpand: () => void; nearby: string}) {
  const {data, region, onExplore} = props;
  const [mode, setMode] = useState<FinderMode>('text');
  const [terms, setTerms] = useState({text: '', parts: '', radicals: ''});
  const query = terms[mode].trim();
  const items = useMemo(() => {
    if (mode === 'text') return parseCharacters(query || nearby);
    if (mode === 'parts') return findByParts(data, region, query || '氵青');
    return [];
  }, [mode, data, region, query, nearby]);
  const radicals = useMemo(() => mode === 'radicals' ? findRadicals(data, region, query) : [],
    [mode, data, region, query]);
  const setQuery = (value: string) => setTerms({...terms, [mode]: value});
  const parsed = mode === 'parts' ? parsePartQuery(query) : [];
  const tooMany = parsed.length > 6;
  const sample = {zh: '三点水', zhHant: '三點水', ja: 'さんずい', yue: '三點水'}[region];

  return <div className="mt-finder">
    <div className="mt-switches" role="group" aria-label="Search method">
      {(Object.keys(names) as FinderMode[]).map(value =>
        <button type="button" key={value} aria-pressed={value === mode} onClick={() => setMode(value)}>{names[value]}</button>)}
    </div>
    <form className="mt-search-form" onSubmit={event => {
      event.preventDefault();
      const first = mode === 'radicals' ? radicals[0]?.character : items[0];
      if (first) onExplore(first);
    }}>
      <input type="search" value={terms[mode]} maxLength={mode === 'text' ? 2000 : 64}
        onChange={event => setQuery(event.target.value)} aria-label={names[mode]} placeholder={prompts[mode]} />
      <button type="submit" className="mt-primary" disabled={!items.length && !radicals.length}>Open</button>
    </form>
    {mode === 'parts' && <p className="mt-caption">
      {tooMany ? 'Combine up to six shapes.' : query && !parsed.length ?
        'Separate a component name and the next shape with a space.' :
        <>Try <button type="button" className="mt-text-action" onClick={() => setQuery(sample + ' 青')}>{sample} 青</button>
          {' '}to find 清. A name can specify a position, such as the left side of a character.</>}
    </p>}
    {mode === 'radicals' ? (
      <>
        <div className="mt-kicker" role="status">{radicals.length} of 214 dictionary radicals</div>
        <ul className="mt-radical-list">
          {radicals.map(({number, character, meaning, variants}) => (
            <li key={number}>
              <button type="button" onClick={() => onExplore(character)} title={meaning}>
                <span className="mt-kicker">#{number}</span>
                <span className="mt-glyph" lang={fontLanguages[region]}>{character}
                  <small>{variants.join(' ')}</small></span>
                <span>{meaning}</span>
                {partNames.filter(name => name.number === number).map(name =>
                  <span className="mt-caption" key={name.position} lang={fontLanguages[region]}>{name.labels[region]}</span>)}
              </button>
            </li>
          ))}
        </ul>
      </>
    ) : <>
      {mode === 'text' && !query && <span className="mt-kicker">Explore a character</span>}
      {!tooMany && <CharacterResults {...props} key={mode + query} items={items} size={16} />}
      {mode === 'parts' && !data.rare && <button type="button" className="mt-text-action" onClick={onExpand}>
        Include rare characters
      </button>}
    </>}
  </div>;
}
