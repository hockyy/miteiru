import React, {useMemo, useState} from 'react';
import {characterRow, fontLanguages, readings} from '../../utils/radicals/data';
import {compareCharacters, compareSuggestions, matchingLayer} from '../../utils/radicals/compare';
import {charactersIn} from '../../utils/radicals/ids';
import {analyzeCharacter, quickGloss, type Branch, type CharacterAnalysis} from '../../utils/radicals/tree';
import {ExternalLink} from '../Meaning/MeaningBox/components/shared/ExternalLink';
import {CharacterInk, partColor} from './CharacterInk';
import {readingNames, shortReading} from './CharacterGuide';
import type {ExploreProps} from './Relatives';

interface CompareProps extends ExploreProps {
  focus: CharacterAnalysis;
  nearby: string[];
  onExpand: () => void;
}

export function Compare({focus, nearby, data, region, onExplore, onExpand}: CompareProps) {
  const [query, setQuery] = useState('');
  const [pair, setPair] = useState<[string, string]>(() => [
    focus.glyph, compareSuggestions(data, region, focus, nearby)[0] ?? (focus.glyph === '清' ? '情' : '清'),
  ]);
  const [lit, setLit] = useState<Branch>();
  const [a, b] = pair;
  const suggestions = useMemo(() => compareSuggestions(data, region,
    a === focus.glyph ? focus : analyzeCharacter(data, a, region, {levels: 1}), nearby), [data, region, focus, nearby, a]);
  const items = useMemo(() => compareCharacters(data, region, a, b), [data, region, a, b]);
  const input = charactersIn(query);
  const valid = input.length === 2 || (input.length === 1 && input[0] !== a);
  const main = region === 'zhHant' ? 'zh' : region;
  const languages = [main, ...(['zh', 'yue', 'ja'] as const).filter(value => value !== main)];
  const choose = (left: string, right: string) => {
    setLit(undefined);
    setPair([left, right]);
    setQuery('');
    if (!data.rare && (!characterRow(data, left) || !characterRow(data, right))) onExpand();
  };

  return <div className="mt-finder mt-compare">
    <form className="mt-search-form" onSubmit={event => {
      event.preventDefault();
      if (valid) choose(input.length === 2 ? input[0] : a, input.at(-1)!);
    }}>
      <input type="search" maxLength={48} value={query} onChange={e => setQuery(e.target.value)}
        aria-label="Characters to compare" placeholder={'Pair with ' + a + ' or type two'} />
      <button type="submit" className="mt-primary" disabled={!valid}>Show pair</button>
    </form>
    {query && !valid && <p className="mt-caption" role="status">Enter a different character or two distinct characters.</p>}
    <div className="mt-forms" role="group" aria-label={'Compare with ' + a}>
      <span>Try with {a}</span>
      {suggestions.slice(0, 7).map(value =>
        <button key={value} type="button" lang={fontLanguages[region]} className="mt-glyph"
          aria-pressed={b === value} onClick={() => choose(a, value)}>{value}</button>)}
      <button type="button" className="mt-text-action" onClick={() => choose(b, a)}>Swap</button>
    </div>
    {!items.first.row || !items.second.row ? <p role="status">{data.rare
      ? 'No index entry for ' + (items.first.row ? b : a) + '. Try another character.'
      : 'Loading rare characters…'}</p> : <>
      <div className="mt-pair-tip" aria-live="polite">
        <h3>{items.title}</h3>
        {items.tip && <p>{items.tip}</p>}
        {items.soundTip && <p><strong>{items.soundTip}</strong></p>}
        {items.detail && <p>{items.detail}</p>}
        {items.source && <ExternalLink urlBase={items.source} query="" displayText="Source ↗" />}
      </div>
      <div className="mt-pair">
        {[items.first, items.second].map(({tree, glyph, row, radical, parts}) => {
          const highlight = matchingLayer(tree, lit);
          const selected = parts.includes(lit);
          return <article aria-label={'Character ' + glyph} key={glyph}>
            <CharacterInk tree={tree} region={region} highlight={highlight}
              onHighlight={i => setLit(i === null ? undefined : tree.children[i])}
              onChoose={part => { if (part.target) onExplore(part.target); }} />
            <h4><span className="mt-glyph" lang={fontLanguages[region]}>{glyph}</span>{' '}{quickGloss(data, glyph)}</h4>
            <div className="mt-pair-parts">
              {parts.map((part, i) => {
                const index = matchingLayer(tree, part);
                const layer = index === null ? undefined : tree.children[index];
                const color = layer ? partColor(layer, index) : undefined;
                const position = layer && layer !== part ? layer.position + ' · ' + part.position : part.position;
                const label = [position, part.glyph, part.role, part.target && 'Explore ' + part.target].filter(Boolean).join(' · ');
                return <button type="button" key={i} disabled={!part.target}
                  onClick={() => onExplore(part.target)} style={{color}}
                  onFocus={() => setLit(part)} onBlur={() => setLit(undefined)}
                  onMouseEnter={() => setLit(part)} onMouseLeave={() => setLit(undefined)}
                  data-lit={selected ? lit === part : highlight !== null && highlight === index} title={label} aria-label={label}>
                  <b className="mt-glyph" lang={fontLanguages[region]}>{part.glyph}</b> {part.role}
                </button>;
              })}
            </div>
            <dl>
              <div><dt>Dictionary radical</dt><dd>{radical ? radical.character + ' · ' + radical.meaning : '—'}</dd></div>
              <div><dt>Strokes</dt><dd>{row[1] || '—'}</dd></div>
              {languages.map(code => {
                const value = readings(row, code);
                return <div key={code}><dt>{readingNames[code]}</dt>
                  <dd lang={fontLanguages[code]} title={value.join(' · ')}>{shortReading(value, code) || '—'}</dd>
                </div>;
              })}
            </dl>
            <button type="button" className="mt-text-action" onClick={() => onExplore(glyph)}>Open {glyph} tree</button>
          </article>;
        })}
      </div>
      <p className="mt-caption">Select a part to explore it. Readings vary by word and region.</p>
    </>}
  </div>;
}
