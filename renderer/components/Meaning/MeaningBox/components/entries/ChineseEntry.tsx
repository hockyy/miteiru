import React from 'react';
import {cantonesePhrases} from '../../../../../../main/dictionary/learnerPhrases';
import {jyutpingReadings} from '../../../../../../main/language/jyutpingReading';
import { joinString } from '../../../../../utils/utils';
import { InfoFieldsEntry, UsageExample } from './EntryLayout';
import type { MeaningContentState } from '../../types';

type ChineseEntryProps = {
  meaningContent: MeaningContentState;
  cantonese?: boolean;
};

export const ChineseEntry = ({ meaningContent, cantonese = false }: ChineseEntryProps) => {
  const example = meaningContent.id?.startsWith('miteiru:yue:') && meaningContent.comments;
  const {jyutping, content} = meaningContent;
  const fromPack = cantonese && !meaningContent.userDictionary;
  const readings = fromPack && jyutping
    ? jyutpingReadings(Array.isArray(jyutping) ? jyutping.filter(Boolean) : [jyutping], Array.from(content.split('，')[0]).length)
    : undefined;
  const phrase = fromPack ? cantonesePhrases.get(content) : undefined;
  const corrected = phrase?.packReading && readings?.length === 1 && readings[0] === phrase.packReading;
  return (
    <InfoFieldsEntry
      info={{
        Simplified: meaningContent.simplified,
        Jyutping: corrected ? phrase.reading : readings ?? jyutping,
        CantoDict: corrected ? phrase.packReading : undefined,
        $comments: example ? undefined : meaningContent.comments,
      }}
      gloss={<>
        {joinString(meaningContent.meaning as string | string[])}
        {example && <UsageExample lang="yue" text={example} />}
      </>}
    />
  );
};
