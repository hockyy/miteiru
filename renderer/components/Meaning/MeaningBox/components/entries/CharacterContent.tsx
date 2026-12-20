import React from 'react';
import { videoConstants } from '../../../../../utils/constants';
import { KanjiEntry } from './KanjiEntry';
import { HanziEntry } from './HanziEntry';
import type { CharacterContentState } from '../../types';

type CharacterContentProps = {
  lang: string;
  meaningCharacter: CharacterContentState;
};

/** Routes single-character lookups to the kanji or hanzi renderer. */
export const CharacterContent = ({
  lang,
  meaningCharacter,
}: CharacterContentProps) => {
  if (!meaningCharacter.literal) {
    return null;
  }

  if (lang === videoConstants.japaneseLang) {
    return <KanjiEntry meaningKanji={meaningCharacter} />;
  }

  if (lang === videoConstants.cantoneseLang || lang === videoConstants.chineseLang) {
    return <HanziEntry meaningHanzi={meaningCharacter} />;
  }

  return null;
};
