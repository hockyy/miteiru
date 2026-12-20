import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  fontLanguages, loadRadicals, regionFor, regionLabels, type RadicalData, type Region,
} from '../../utils/radicals/data';
import {charactersIn} from '../../utils/radicals/ids';
import {practiceCharacters} from '../../utils/radicals/practice';
import {analyzeCharacter} from '../../utils/radicals/tree';
import {TreeDiagram} from './TreeDiagram';
import {CharacterGuide} from './CharacterGuide';
import {CharacterWords} from './CharacterWords';
import {Compare} from './Compare';
import {Finder} from './Finder';
import {Relatives} from './Relatives';
import {Practice} from './Practice';

type Mode = 'tree' | 'compare' | 'find' | 'practice';
const modes: Record<Mode, string> = {tree: 'Tree', compare: 'Compare', find: 'Find', practice: 'Practice'};

interface ExplorerProps {
  lang: string;
  text: string;
  onLookup?: (term: string) => void;
  onClose?: () => void;
  initial?: string;
  standalone?: boolean;
}

function useCharacterData(glyph: string, extended: boolean) {
  const [snapshot, setSnapshot] = useState<{data?: RadicalData; error?: boolean; request: string}>();
  const [retry, setRetry] = useState(0);
  const request = glyph + '/' + extended + '/' + retry;
  const ready = Boolean(snapshot?.data && (snapshot.data.rare || (!extended && snapshot.data.index.characters[glyph])));
  useEffect(() => {
    if (ready) return;
    let current = true;
    loadRadicals(glyph, extended).then(data => {
      if (current) setSnapshot({request, data});
    }).catch(() => {
      if (current) setSnapshot({request, error: true});
    });
    return () => { current = false; };
  }, [glyph, extended, request, ready]);
  return {
    data: ready || snapshot?.request === request || snapshot?.data?.index.characters[glyph] ? snapshot?.data : undefined,
    error: snapshot?.request === request && snapshot.error,
    reload: () => setRetry(old => old + 1),
  };
}

/** The selected region controls drawing and readings. Only an explicit click
 * changes spelling. This matters for one-to-many traditional forms. */
export function CharacterExplorer({lang, text, onLookup, onClose, initial, standalone}: ExplorerProps) {
  const seed = useMemo(() => charactersIn(text), [text]);
  const [history, setHistory] = useState(() => [initial || seed[0] || (lang === 'yue' ? '睇' : lang === 'ja' ? '語' : '清')]);
  const [mode, setMode] = useState<Mode>('tree');
  const [selected, setSelected] = useState<Region | null>(null);
  const [deep, setDeep] = useState(false);
  const [extended, setExtended] = useState(false);
  const glyph = history[history.length - 1];
  const {data, error, reload} = useCharacterData(glyph, extended);
  const region = selected ?? (data ? regionFor(lang, glyph + text, data) : 'zh');
  const dictionaryMatches = region === 'ja' || region === 'yue' ? lang === region : lang.startsWith('zh');
  const section = useRef<HTMLElement>(null);
  const analysis = useMemo(() => data && analyzeCharacter(data, glyph, region, {splitRadical: deep}),
    [data, glyph, region, deep]);

  const go = (next: string[]) => {
    setHistory(next);
    setDeep(false);
    setMode('tree');
    section.current?.focus({preventScroll: true});
    section.current?.scrollIntoView?.({block: 'nearest'});
  };
  const explore = (value: string) => {
    const visited = history.indexOf(value);
    if (visited >= 0) go(history.slice(0, visited + 1));
    else go(history.length < 32 ? [...history, value] : [history[0], ...history.slice(-30), value]);
  };

  return <section className="mtree" aria-label="Character tree" ref={section} tabIndex={-1}>
    <div className="mt-heading">
      <h2><svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
        <path d="M10 6v4m-6 3v-3h12v3" strokeLinejoin="round" />
        <rect x="7" y="1" width="6" height="5" rx="1.3"/><rect x="1" y="13" width="6" height="5" rx="1.3"/>
        <rect x="13" y="13" width="6" height="5" rx="1.3"/>
      </svg>Character tree</h2>
      {onClose && <button type="button" className="mt-text-action" onClick={onClose} aria-label="Close character tree">Close</button>}
    </div>
    {!data && (error ? <p role="alert" className="mt-loading">Character data could not be loaded.{' '}
      <button type="button" className="mt-text-action" onClick={reload}>Try again</button>{' '}
      {(history.length > 1 || extended) && <button type="button" className="mt-text-action" onClick={() => {
        setExtended(false);
        go(extended ? history : history.slice(0, -1));
      }}>Back</button>}
    </p> : <p role="status" className="mt-loading">Loading character shapes…</p>)}
    {data && <>
      <div className="mt-toolbar">
        <div className="mt-modes" role="group" aria-label="Study mode">
          {(Object.keys(modes) as Mode[]).map(value => <button type="button" key={value}
            onClick={() => setMode(value)} aria-pressed={mode === value}>{modes[value]}</button>)}
        </div>
        <select aria-label="Readings and regional shapes" title="Changes readings and regional shapes. Select a related form to change the spelling."
          value={region} onChange={event => {setSelected(event.target.value as Region); setDeep(false);}}>
          {Object.entries(regionLabels).map(([code, label]) => <option value={code} key={code}>{label}</option>)}
        </select>
      </div>
      {mode === 'find' && <Finder data={data} region={region} onExplore={explore}
        nearby={seed.join('') || practiceCharacters[region]} onExpand={() => setExtended(true)} />}
      {mode === 'compare' && <Compare focus={analysis} nearby={seed} region={region} data={data}
        onExplore={explore} onExpand={() => setExtended(true)} />}
      {mode === 'practice' && <Practice key={region} focus={glyph} data={data} region={region} onExplore={explore} />}
      {mode === 'tree' && <>
        <div className="mt-path">
          {history.length > 1 ? <nav aria-label="Character trail">
            <button type="button" className="mt-text-action" onClick={() => go(history.slice(0, -1))}>← Back</button>
            {history.map((item, i) => <React.Fragment key={i}>
              {i > 0 && <span aria-hidden="true">›</span>}
              <button type="button" className="mt-glyph" lang={fontLanguages[region]} onClick={() => go(history.slice(0, i + 1))}
                aria-current={i === history.length - 1 ? 'step' : undefined}>{item}</button>
            </React.Fragment>)}
          </nav> : (seed.length > 1 || (seed.length === 1 && seed[0] !== glyph)) && <div role="group" aria-label="From this text">
            {seed.slice(0, 24).map(item => <button type="button" key={item} className="mt-glyph"
              lang={fontLanguages[region]} aria-pressed={item === glyph} onClick={() => go([item])}>{item}</button>)}
            {seed.length > 24 && <button type="button" className="mt-text-action" onClick={() => setMode('find')}>All characters</button>}
          </div>}
          {onLookup && dictionaryMatches && (standalone || glyph !== text) && <button type="button" className="mt-text-action" onClick={() => onLookup(glyph)}>
            Look up {glyph} ↗
          </button>}
        </div>
        <div key={glyph + region} className="mt-content">
          <div className="mt-upper">
            <TreeDiagram analysis={analysis} region={region} data={data} onExplore={explore} deep={deep} onDeep={setDeep}>
              <CharacterWords data={data} glyph={glyph} region={region} onLookup={dictionaryMatches ? onLookup : undefined} />
            </TreeDiagram>
            <CharacterGuide analysis={analysis} region={region} data={data} onExplore={explore}
              onLookup={dictionaryMatches ? onLookup : undefined} />
          </div>
          <Relatives analysis={analysis} data={data} region={region} onExplore={explore} />
        </div>
      </>}
    </>}
  </section>;
}
