import {useEffect, useState} from 'react';
import {fillDictionary, type SheetFacts} from '../../main/infographic/fill';
import {isRecord} from '../../main/infographic/validationJson';
import {sheetRadicals} from '../utils/infographicTree';
import type {RadicalData} from '../utils/radicals/data';
import {charactersIn, isIdeograph} from '../utils/radicals/ids';

// The shared editor and its native controls can ask for the same text in one
// render. Share the work, then drop the key as soon as the lookup completes.
const inFlight = new Map<string, Promise<SheetFacts>>();
export function useSheetDictionary(candidate: unknown, typing = false) {
  const source = isRecord(candidate) && typeof candidate.source === 'string' ? candidate.source : '';
  const [result, setResult] = useState<{source: string; facts: SheetFacts}>();
  useEffect(() => {
    if (!source || Array.from(source).length > 80 || typeof window === 'undefined' || !window.backend) return;
    let active = true;
    function lookup() {
      const job = inFlight.get(source) ?? window.backend.invoke('infographic:enrich', source)
        .finally(() => inFlight.delete(source));
      inFlight.set(source, job);
      void job.then(facts => { if (active) setResult({source, facts}); }, () => undefined);
    }
    const timer = typing ? setTimeout(lookup, 250) : undefined;
    if (!typing) lookup();
    return () => { active = false; clearTimeout(timer); };
  }, [source, typing]);
  const facts = result?.source === source ? result.facts : undefined;
  const filled = facts ? fillDictionary(candidate, facts) : candidate;
  return {facts, filled: filled !== candidate && JSON.stringify(filled) !== JSON.stringify(candidate) ? filled : undefined};
}

export function useInfographicTrees(candidate: unknown) {
  const [data, setData] = useState<RadicalData>();
  const source = isRecord(candidate) && typeof candidate.source === 'string' ? candidate.source : '';
  const rows = isRecord(candidate) && Array.isArray(candidate.characters) ? candidate.characters : [];
  const glyphs = charactersIn(source + rows.map(row =>
    isRecord(row) && typeof row.text === 'string' && isIdeograph(row.text) ? row.text : '').join('')).join('');
  useEffect(() => {
    if (!glyphs) return;
    let active = true;
    void sheetRadicals(glyphs).then(next => { if (active) setData(next); });
    return () => { active = false; };
  }, [glyphs]);
  // A load can supply a dictionary, never an edit to a possibly outdated row.
  return data;
}
