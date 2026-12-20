import React from 'react';
import {cantonesePhrases} from '../../../../../../main/dictionary/learnerPhrases';
import {spokenDefinition} from '../../../../../../main/dictionary/studyPacks';
import {jyutpingReadings} from '../../../../../../main/language/jyutpingReading';
import { joinString } from '../../../../../utils/utils';
import { InfoFieldsEntry, UsageExample } from './EntryLayout';
import type { MeaningContentState } from '../../types';

type ChineseEntryProps = {
  meaningContent: MeaningContentState;
  cantonese?: boolean;
  traditional?: boolean;
};

export const ChineseEntry = ({ meaningContent, cantonese = false, traditional = false }: ChineseEntryProps) => {
  const exampleLang = meaningContent.id?.startsWith('miteiru:yue:') ? 'yue'
    : meaningContent.id?.startsWith('miteiru:zh:') ? (traditional ? 'zh-Hant' : 'zh-CN') : null;
  const variant = exampleLang === 'zh-Hant' && !meaningContent.userDictionary
    ? spokenDefinition('zh', meaningContent.id.slice('miteiru:zh:'.length))?.traditionalExample : undefined;
  const example = exampleLang && (variant ?? meaningContent.comments);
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
        {exampleLang && example && <UsageExample lang={exampleLang} text={example} />}
      </>}
    />
  );
};
