import React, {useState} from 'react';
import {characterRow, fontLanguages, readings, type RadicalData, type Region} from '../../utils/radicals/data';
import {type CharacterAnalysis} from '../../utils/radicals/tree';
import {radicalInsights} from '../../utils/radicals/insights';
import {componentNames, partHeadword, partLabel} from '../../utils/radicals/partNames';
import {ExternalLink} from '../Meaning/MeaningBox/components/shared/ExternalLink';

interface GuideProps {
  analysis: CharacterAnalysis;
  data: RadicalData;
  region: Region;
  onExplore: (glyph: string) => void;
  onLookup?: (term: string) => void;
}

export const readingNames = {zh: 'Pinyin', yue: 'Jyutping', ja: 'Japanese'};

export function shortReading(values: string[], region: Region) {
  if (region === 'ja') {
    const on = values.find(value => /^[ァ-ヴ]/u.test(value));
    const kun = values.find(value => /^[ぁ-ゔ]/u.test(value));
    if (on && kun) return [on, kun].join(' · ');
  }
  return values.slice(0, 2).join(' · ');
}

function CharacterForms({items, onExplore, label}: {items: string[]; onExplore: (glyph: string) => void; label: string}) {
  return items.length ? <div className="mt-forms">
    <span>{label}</span>
    {items.map(item => <button type="button" className="mt-glyph" key={item}
      aria-label={'Explore ' + item} onClick={() => onExplore(item)}>{item}</button>)}
  </div> : null;
}

export function CharacterGuide({data, analysis, region, onExplore, onLookup}: GuideProps) {
  const {glyph, row, radical, radicalPart, soundPart, meaningPart, historical, variants, alternateRadicals, tip} = analysis;
  const insight = radicalInsights[glyph];
  const [credits, setCredits] = useState('');
  const main = region === 'zhHant' ? 'zh' : region;
  const languages = [main, ...(['zh', 'yue', 'ja'] as const).filter(code => code !== main)];
  const variant = radicalPart && radicalPart.glyph !== radical?.character ? radicalPart.glyph : '';
  const names = componentNames(analysis);
  const gloss = row?.[5]?.replace(/;?\s*(?:Kangxi\s+)?radical (?:number )?\d+\s*$/i, '')
    .replaceAll('; ', ' · ');
  const soundReading = soundPart && readings(characterRow(data, soundPart.glyph), region)[0];

  return <div className="mt-guide">
    <header>
      <h3><span className="mt-glyph" lang={fontLanguages[region]}>{glyph}</span>
        <span>{gloss || (analysis.fullRadical?.meaning ?? 'Character details')}</span></h3>
      {row?.[1] > 0 && <span className="mt-strokes">{row[1]} {row[1] === 1 ? 'stroke' : 'strokes'}</span>}
    </header>
    <dl className="mt-readings">
      {languages.map(code => {
        const value = readings(row, code);
        if (!value.length) return null;
        return <div key={code} title={value.join(' · ')}>
          <dt>{readingNames[code]}</dt><dd lang={fontLanguages[code]}>{shortReading(value, code)}</dd>
        </div>;
      })}
    </dl>

    {tip && <p>{tip}</p>}
    {(meaningPart || soundPart) && <div className="mt-clues">
      {meaningPart && <p className="mt-meaning-clue"><strong>Meaning clue</strong> <b className="mt-glyph">{meaningPart.glyph}</b>
        {meaningPart.radical && ' · ' + meaningPart.radical.meaning}</p>}
      {soundPart && <p className="mt-sound-clue"><strong>Sound clue</strong> <b className="mt-glyph">{soundPart.glyph}</b>
        {soundReading && ' · ' + soundReading}</p>}
      {soundPart && <p className="mt-caption">{soundReading
        ? 'The reading beside ' + soundPart.glyph + ' belongs to the component. The whole character can sound different.'
        : 'Sound clues can vary by language, tone and time period.'}</p>}
    </div>}

    {radical && <div className="mt-dictionary-key">
      <div className="mt-kicker">Dictionary radical · {radical.number}</div>
      <div className="mt-radical-name">
        {variant && <><span className="mt-glyph">{variant}</span><span aria-label="form of">→</span></>}
        {radical.character === glyph ? <span className="mt-glyph">{radical.character}</span> :
          <button type="button" className="mt-glyph" onClick={() => onExplore(radical.character)}
            aria-label={'Explore radical ' + radical.character}>{radical.character}</button>}
        <strong>{radical.meaning}</strong>
      </div>
      {names.map(name => {
        const term = partHeadword(name, region);
        return <div key={name.position} className="mt-part-name">
          {onLookup ? <button type="button" className="mt-text-action mt-lookup" lang={fontLanguages[region]}
            onClick={() => onLookup(term)} aria-label={'Look up ' + term}>
            {partLabel(name, region)} ↗
          </button> : <span lang={fontLanguages[region]}>{partLabel(name, region)}</span>}
          {name.example !== glyph && <button type="button" className="mt-text-action"
            onClick={() => onExplore(name.example)} aria-label={'See this part in ' + name.example}>
            {name.position} in <b className="mt-glyph" lang={fontLanguages[region]}>{name.example}</b>
          </button>}
        </div>;
      })}
      <p>{radical.tip}</p>
      <CharacterForms label="Examples" items={radical.examples.filter(item => item !== glyph)} onExplore={onExplore} />
      <CharacterForms label="Also indexed under" items={alternateRadicals.map(item => item.character)} onExplore={onExplore} />
    </div>}

    <CharacterForms label="Related forms" items={variants} onExplore={onExplore} />
    {insight && <aside className="mt-insight">
      <div className="mt-kicker">
        {{history: 'From the historical record', shape: 'Spot the difference', sound: 'Listen for the pattern'}[insight.kind]}
      </div>
      <p>{insight.text}</p>
      <CharacterForms label="Compare" items={insight.compare.filter(item => item !== glyph)} onExplore={onExplore} />
      <ExternalLink urlBase={insight.source} query="" displayText="Source ↗" />
    </aside>}

    <details className="mt-details">
      <summary>{historical ? 'Historical account and sources' : 'Readings and sources'}</summary>
      {historical && <div className="mt-source">
        <strong>說文解字 · {historical[0]}</strong>
        <blockquote lang="zh-Hant">{historical[2]}</blockquote>
        {historical[3] && historical[4] && <p>The entry for {historical[0]} links {historical[3]} to meaning and {historical[4]} to sound.</p>}
        <p>This is an early dictionary account. Modern shapes, pronunciations and interpretations can differ.</p>
        <ExternalLink urlBase="https://www.shuowen.org/view/" query={String(historical[1])} displayText="Read the entry ↗" />
      </div>}
      {languages.map(code => {
        const value = readings(row, code);
        return value.length > 0 && <p key={code}><strong>{readingNames[code]}</strong> {value.join(' · ')}</p>;
      })}
      {names.map(name => <div key={name.position}>
        <strong>Component name · {name.position.toLowerCase()} in {name.example}</strong>
        {languages.map(code => {
          const locale = code === 'zh' && region !== 'zh' ? 'zhHant' : code;
          return <p key={code}>{readingNames[code]} · <span lang={fontLanguages[locale]}>{partLabel(name, locale)}</span></p>;
        })}
      </div>)}
      {analysis.ids && <p><strong>Layout</strong> <span className="mt-glyph" lang={fontLanguages[region]}>{analysis.ids}</span></p>}
      <p>Unicode {('U+' + glyph.codePointAt(0).toString(16).toUpperCase())}. Readings include uncommon forms.
        Stroke counts and indexing can vary by dictionary. Related forms can have different meanings.</p>
      <div className="mt-links">
        <ExternalLink urlBase="https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=" query={glyph.codePointAt(0).toString(16)} displayText="Unihan ↗" />
        <ExternalLink urlBase="https://www.babelstone.co.uk/CJK/IDS_16.TXT" query="" displayText="BabelStone layouts ↗" />
        <ExternalLink urlBase="https://github.com/rime/rime-cantonese/" query="" displayText="CanCLID ↗" />
      </div>
      <details className="mt-credits" onToggle={event => {
        if (!event.currentTarget.open || credits) return;
        fetch('/study-data/miteiru-radicals/NOTICE.txt').then(response => {
          if (!response.ok) throw new Error();
          return response.text();
        }).then(setCredits).catch(() => setCredits('Source credits are unavailable.'));
      }}>
        <summary>Data credits and licences</summary>
        <pre>{credits || 'Loading credits…'}</pre>
      </details>
    </details>
  </div>;
}
