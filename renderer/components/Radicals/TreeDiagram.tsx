import React, {useState} from 'react';
import {fontLanguages, type RadicalData, type Region} from '../../utils/radicals/data';
import {layouts} from '../../utils/radicals/ids';
import {partGloss, type Branch, type CharacterAnalysis} from '../../utils/radicals/tree';
import {CharacterInk, partColor} from './CharacterInk';

interface DiagramProps {
  analysis: CharacterAnalysis;
  data: RadicalData;
  region: Region;
  onExplore?: (glyph: string) => void;
  deep: boolean;
  onDeep?: (next: boolean) => void;
  children?: React.ReactNode;
}

const roleNames = {meaning: 'Meaning clue', sound: 'Sound clue', shape: 'Shape'};

export function TreeDiagram({analysis, data, region, onExplore, deep, onDeep, children}: DiagramProps) {
  const {tree, glyph, fullRadical, canSplit, readings} = analysis;
  const [highlight, setHighlight] = useState<number | null>(null);
  const nextLevel = tree.children.some(child => child.glyph && child.children.length);
  const uniqueRadical = analysis.parts.filter(part => part.radical).length === 1;
  const choose = (branch: Branch) => {
    if (branch.target && branch.target !== glyph) onExplore?.(branch.target);
  };

  function branches(node: Branch, topIndex?: number): React.ReactNode {
    return (
      <ul className="mt-branches" aria-label={(node.glyph ?? glyph) + ' · ' + layouts[node.layout][0]}>
        {node.children.map((part, index) => {
          const owner = topIndex ?? index;
          const color = partColor(tree.children[owner], owner);
          const gloss = partGloss(data, part);
          const canVisit = onExplore && part.target && part.target !== glyph;
          const radical = (onExplore || uniqueRadical) && part.radical;
          const label = [part.position, part.glyph, gloss, roleNames[part.role], radical ? 'Dictionary radical' : '',
            canVisit ? 'Explore ' + part.target : ''].filter(Boolean).join(' · ');
          const content = <>
            <span className="mt-position">{part.position}</span>
            {part.glyph && <span className="mt-glyph mt-part-letter" lang={fontLanguages[region]}>{part.glyph}</span>}
            {gloss && <span className="mt-part-gloss">{gloss}</span>}
            {part.role !== 'shape' && <span className="mt-role">{roleNames[part.role]}</span>}
            {radical && <span className="mt-index-label">Radical {radical.number}</span>}
          </>;
          return <li key={index} className="mt-branch" data-active={highlight === owner}
            style={{'--mt-color': color} as React.CSSProperties}
            onMouseEnter={() => setHighlight(owner)} onMouseLeave={() => setHighlight(null)}>
            {canVisit ? <button type="button" className="mt-part" aria-label={label}
              onFocus={() => setHighlight(owner)} onBlur={() => setHighlight(null)}
              onClick={() => choose(part)}>{content}</button> :
              <div className="mt-part" aria-label={label}>{content}</div>}
            {part.children.length > 0 && (!part.glyph || deep) && branches(part, owner)}
          </li>;
        })}
      </ul>
    );
  }

  return <figure className="mt-diagram">
    <figcaption>
      <span>{tree.layout ? layouts[tree.layout][0] : fullRadical ? 'Radical form' : 'Character'}</span>
      {onDeep && (nextLevel || canSplit || deep) && <button type="button" className="mt-text-action"
        aria-pressed={deep} onClick={() => onDeep(!deep)}>{deep ? 'Simplify' : 'Smaller parts'}</button>}
    </figcaption>
    <div className="mt-tree-scroll" tabIndex={deep || !onExplore ? 0 : undefined}>
      <div className="mt-tree-inner">
        <div className="mt-root">
          {onExplore ? <>
            <span className="sr-only">{glyph}</span>
            <CharacterInk tree={tree} region={region} highlight={highlight} onHighlight={setHighlight} onChoose={choose} />
          </> : <span className="mt-glyph text-5xl" lang={fontLanguages[region]}>{glyph}</span>}
          {readings.length > 0 && <span className="mt-reading">{readings[0]}</span>}
        </div>
        {tree.children.length > 0 && branches(tree)}
      </div>
    </div>
    {tree.children.length > 0 ? (
      <p className="mt-caption">{deep || !onExplore ? 'Smaller shapes show how the character is drawn.' :
        analysis.parts.some(part => part.target) ? 'Select a part to follow its branches.' : 'These marks are stroke shapes.'}</p>
    ) : <p className="mt-caption">{fullRadical ? 'Learn this radical as a whole.' :
      'No verified smaller shapes for this form.'}</p>}
    {children}
  </figure>;
}
