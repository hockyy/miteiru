import {useCallback, useEffect, useRef, useState} from 'react';
import type {Draft} from '../../main/infographic/store';
import type {MatchedSheet} from '../../main/infographic/matches';
import {validateInfographic, type InfographicContent} from '../../main/infographic/model';
import {readInfographicImage} from '../platform/infographicMedia';
import {INFOGRAPHIC_DICTIONARY_CREDIT} from '../utils/infographicDictionary';
import {paintInfographic} from '../utils/paintInfographic';

interface Preview {
  key: string;
  canvas?: HTMLCanvasElement;
  omitted?: string[];
  error?: string;
}

const identity = (draft: Draft) => draft.id + '/' + draft.revision;

/** Never display the previous revision's image as a preview of a new revision. */
async function paint(draft: Draft) {
  const content = draft.candidate as InfographicContent;
  if (draft.raw !== undefined || validateInfographic(content).length) {
    throw new Error('Fix the highlighted fields to preview this version.');
  }
  let image: HTMLImageElement | undefined;
  if (draft.image) {
    try {
      image = new Image();
      image.src = await readInfographicImage(draft.image.id);
      await image.decode();
      if (!image.naturalWidth || !image.naturalHeight) throw new Error();
    } catch {
      throw new Error('The picture could not be opened. Replace or remove it before exporting.');
    }
  }
  const matched: MatchedSheet = content.characters?.length || content.comparisons?.length
    ? await window.backend.invoke('infographic:matches', draft.id, draft.revision)
    : {content, omitted: [], characterSenses: {}};
  const canvas = await paintInfographic(matched.content, {
    characterSenses: matched.characterSenses,
    image, credits: [INFOGRAPHIC_DICTIONARY_CREDIT, 'https://creativecommons.org/licenses/by-sa/4.0/'],
  });
  return {canvas, omitted: matched.omitted};
}

export function useInfographicCanvas(draft: Draft | null) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const generation = useRef(0);
  const draw = useCallback(async (record: Draft) => {
    const ticket = ++generation.current;
    const key = identity(record);
    setPreview(null);
    try {
      const result = await paint(record);
      if (ticket !== generation.current) return false;
      setPreview({key, ...result});
      return true;
    } catch (cause) {
      if (ticket === generation.current) {
        setPreview({key, error: cause instanceof Error ? cause.message : 'Could not draw this preview.'});
      }
      return false;
    }
  }, []);
  useEffect(() => {
    if (draft) void draw(draft);
    else setPreview(null);
    return () => { generation.current++; };
  }, [draft, draw]);
  const current = draft && preview?.key === identity(draft) ? preview : null;
  return {
    omitted: current?.omitted ?? [],
    canvas: current?.canvas ?? null, previewError: current?.error ?? '', rendering: !!draft && !current,
    preview: async () => !!draft && draw(draft),
  };
}
