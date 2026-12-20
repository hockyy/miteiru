import React, { useEffect, useMemo, useState } from 'react';
import MakeMeAHanziDisplay from '../../../MakeMeAHanziDisplay';
import HanziStrokeStepsRow from '../../../HanziStrokeStepsRow';
import { MEANING_GLOSS_INDEX } from '../../../meaningBoxTheme';
import { ExternalLink } from '../shared/ExternalLink';
import { EntryFieldList } from './EntryPrimitives';
import { CharacterEntryShell } from './EntryLayout';

type HanziEntryProps = {
  meaningHanzi: Record<string, any>;
};

/** Cantonese / Mandarin dictionary metadata and stroke order. Shape analysis lives in CharacterExplorer. */
export const HanziEntry = ({
  meaningHanzi,
}: HanziEntryProps) => {
  // Both displays use the same file, named with the complete Unicode code point.
  const literal: string = meaningHanzi.literal;
  const [strokes, setStrokes] = useState<{literal: string; svg: string} | null>(null);
  useEffect(() => {
    const code = literal?.codePointAt(0);
    if (code === undefined || !window.backend?.invoke) return;
    let current = true;
    window.backend.invoke('readHanziSVG', code + '.svg').then((svg: string) => {
      if (current) setStrokes(typeof svg === 'string' && svg.includes('<svg') ? {literal, svg} : null);
    }).catch(() => {
      if (current) setStrokes(null);
    });
    return () => { current = false; };
  }, [literal]);
  const svgMarkup = strokes?.literal === literal ? strokes.svg : '';
  const metadataTags = [
    meaningHanzi.cantodict_id ? `CantoDict ${meaningHanzi.cantodict_id}` : '',
    meaningHanzi.dialect ? `${meaningHanzi.dialect} dialect` : '',
    meaningHanzi.stroke_count ? `${meaningHanzi.stroke_count} strokes` : '',
    meaningHanzi.freq ? `${meaningHanzi.freq} appearances` : '',
  ].filter(Boolean) as string[];

  const detailFields = useMemo(() => {
    return {
      urls: [
        <ExternalLink
          key="cantonese"
          urlBase="https://cantonese.org/search.php?q="
          displayText="Cantonese.org"
          query={meaningHanzi.literal}
        />,
      ],
      pinyin: meaningHanzi.pinyin,
      jyutping: meaningHanzi.jyutping,
      notes: meaningHanzi.notes,
      variants: meaningHanzi.variants,
      similar: meaningHanzi.similar,
    };
  }, [meaningHanzi]);

  return (
    <CharacterEntryShell tags={metadataTags}>
      <div className="flex flex-wrap">
        <MakeMeAHanziDisplay svgMarkup={svgMarkup} />
        <div className="flex min-w-0 flex-1 basis-64 flex-col gap-3 p-4">
          <HanziStrokeStepsRow svgMarkup={svgMarkup} />

          <div className="flex flex-col gap-1">
            {(meaningHanzi.meaning ? meaningHanzi.meaning : []).map((val: string, idx: number) => (
              <div key={idx} className="font-semibold text-red-700">
                <span className={MEANING_GLOSS_INDEX}>{idx + 1}.</span>
                {val}
              </div>
            ))}
          </div>

          <EntryFieldList fields={detailFields} skipEmptyArrays />
        </div>
      </div>
    </CharacterEntryShell>
  );
};
