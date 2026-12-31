import {useEffect, useState} from 'react';
import {isRecord} from '../../main/infographic/validationJson';
import {sheetRadicals} from '../utils/infographicTree';
import type {RadicalData} from '../utils/radicals/data';
import {charactersIn, isIdeograph} from '../utils/radicals/ids';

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
