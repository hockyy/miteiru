import React, {useMemo, useState} from 'react';
import {characterRow, fontLanguages, readings, type RadicalData, type Region} from '../../utils/radicals/data';
import {layouts, type Layout} from '../../utils/radicals/ids';
import {characterFamilies, type CharacterFamily} from '../../utils/radicals/families';
import {quickGloss, type CharacterAnalysis} from '../../utils/radicals/tree';

export interface ExploreProps {
  data: RadicalData;
  region: Region;
  onExplore: (glyph: string) => void;
}

export function CharacterResults({items, data, region, onExplore, size = 8}: ExploreProps & {items: string[]; size?: number}) {
  const [page, setPage] = useState(0);
  const last = Math.ceil(items.length / size) - 1;
  const start = Math.min(page, last) * size;
  if (!items.length) return <p className="mt-caption">No matching characters in this set.</p>;
  return <>
    <ul className="mt-results">
      {items.slice(start, start + size).map(item => {
        const row = characterRow(data, item);
        const gloss = quickGloss(data, item);
        return <li key={item}>
          <button type="button" onClick={() => onExplore(item)} title={row?.[5] || item}>
            <span className="mt-glyph" lang={fontLanguages[region]}>{item}</span>
            <span><b lang={fontLanguages[region]}>{readings(row, region)[0]}</b>
              <span>{gloss}</span></span>
          </button>
        </li>;
      })}
    </ul>
    {last > 0 && <div className="mt-pages">
      <button type="button" className="mt-text-action" disabled={page === 0} onClick={() => setPage(page - 1)}>← Previous</button>
      <span aria-live="polite">{start + 1}–{Math.min(start + size, items.length)} of {items.length.toLocaleString()}</span>
      <button type="button" className="mt-text-action" disabled={page >= last} onClick={() => setPage(page + 1)}>Next →</button>
    </div>}
  </>;
}

export function Relatives({analysis, ...props}: ExploreProps & {analysis: CharacterAnalysis}) {
  const {data, region} = props;
  const groups = useMemo(() => characterFamilies(data, analysis, region), [data, analysis, region]);
  const [active, setActive] = useState(0);
  const family: CharacterFamily | undefined = groups[active] ?? groups[0];
  if (!family) return null;
  return <div className="mt-relative">
    <h4>Find a connection</h4>
    <div role="group" aria-label="Shared feature" className="mt-switches">
      {groups.map(({anchor, kind, label}, index) => <button type="button" key={kind + anchor}
        aria-pressed={groups[index] === family} onClick={() => setActive(index)}>
        {kind === 'layout' ? 'Same layout' : <>{label} <span className="mt-glyph">{anchor}</span></>}
      </button>)}
    </div>
    {family.kind === 'sound' && <p className="mt-caption">Compare the readings. These characters share a sound clue.</p>}
    {family.kind === 'layout' && <p className="mt-caption">{layouts[family.anchor as Layout][0]}</p>}
    <CharacterResults key={family.kind + family.anchor} items={family.members} {...props} />
  </div>;
}
