import { useEffect, useState } from 'react';
import { isIdeograph } from '../../../../utils/radicals/ids';
import { videoConstants } from '../../../../utils/constants';
import { getMeaningEntries } from '../../meaningEntries';
import {
  INITIAL_CHARACTER_CONTENT,
  INITIAL_MEANING_CONTENT,
} from '../constants';
import type {
  CharacterContentState,
  MeaningContentState,
} from '../types';

/**
 * Loads dictionary + single-character data whenever `meaning` or `lang` changes.
 * Resets state when the box is closed (`meaning === ''`).
 */
export const useMeaningLookup = (meaning: string, lang: string, showMeaning: boolean, usage?: string) => {
  const [meaningContent, setMeaningContent] =
    useState<MeaningContentState>(INITIAL_MEANING_CONTENT);
  const [meaningCharacter, setMeaningCharacter] =
    useState<CharacterContentState>(INITIAL_CHARACTER_CONTENT);
  const [otherMeanings, setOtherMeanings] = useState<MeaningContentState[]>([]);
  const [meaningIndex, setMeaningIndex] = useState(0);
  const [tags, setTags] = useState<Record<string, string>>({});
  const [dictionaryRevision, setDictionaryRevision] = useState(0);
  const [loadedTerm, setLoadedTerm] = useState('');

  useEffect(() => {
    if (!meaning) return;
    return window.backend.on('user-dictionary:changed', (change: {language?: string; surfaces?: string[]}) => {
      if (change.language && change.language !== lang) return;
      if (change.surfaces?.length && !change.surfaces.includes(meaning)) return;
      setDictionaryRevision((revision) => revision + 1);
    });
  }, [lang, meaning]);

  useEffect(() => {
    // The worker answers lookups concurrently; a slow one for a previous word must not land on this one.
    let cancelled = false;

    const fetchCharacterData = async () => {
      // Some commonly transcribed Cantonese particles, such as 𠺝, use a surrogate pair.
      if (!showMeaning || !isIdeograph(meaning)) {
        setMeaningCharacter(INITIAL_CHARACTER_CONTENT);
        return;
      }

      if (lang === videoConstants.japaneseLang) {
        const result = await window.backend.invoke('queryKanji', meaning);
        if (cancelled) return;
        setMeaningCharacter(result?.literal ? result : INITIAL_CHARACTER_CONTENT);
        return;
      }

      if (lang === videoConstants.cantoneseLang || lang === videoConstants.chineseLang) {
        const result = await window.backend.invoke('queryHanzi', meaning);
        if (cancelled) return;
        setMeaningCharacter({
          ...result,
          literal: meaning,
        });
        return;
      }

      setMeaningCharacter(INITIAL_CHARACTER_CONTENT);
    };

    const fetchMeaningData = async () => {
      const entries = (await getMeaningEntries(meaning, lang, usage)) as MeaningContentState[];
      const nextTags = lang === videoConstants.japaneseLang
        ? await window.backend.invoke('japaneseTags')
        : null;
      if (cancelled) return;
      if (nextTags) setTags(nextTags);
      setOtherMeanings(entries);
      setMeaningContent(entries[0] ?? INITIAL_MEANING_CONTENT);
      setLoadedTerm(meaning);
      setMeaningIndex(0);
    };

    if (meaning === '') {
      setLoadedTerm('');
      setMeaningContent(INITIAL_MEANING_CONTENT);
      setMeaningCharacter(INITIAL_CHARACTER_CONTENT);
      return () => {
        cancelled = true;
      };
    }

    // A failed lookup must not leave the previous word's content showing.
    fetchCharacterData().catch((error) => {
      console.error('Character lookup failed:', error);
      if (!cancelled) setMeaningCharacter(INITIAL_CHARACTER_CONTENT);
    });
    fetchMeaningData().catch((error) => {
      console.error('Meaning lookup failed:', error);
      if (cancelled) return;
      setLoadedTerm('');
      setOtherMeanings([]);
      setMeaningContent(INITIAL_MEANING_CONTENT);
      setMeaningIndex(0);
    });

    return () => {
      cancelled = true;
    };
  }, [lang, meaning, showMeaning, dictionaryRevision, usage]);

  const goToPreviousMeaning = () => {
    if (meaningIndex <= 0) {
      return;
    }
    setMeaningIndex((current) => {
      const nextIndex = current - 1;
      setMeaningContent(otherMeanings[nextIndex]);
      return nextIndex;
    });
  };

  const goToNextMeaning = () => {
    if (meaningIndex >= otherMeanings.length - 1) {
      return;
    }
    setMeaningIndex((current) => {
      const nextIndex = current + 1;
      setMeaningContent(otherMeanings[nextIndex]);
      return nextIndex;
    });
  };

  return {
    meaningContent,
    meaningCharacter,
    otherMeanings,
    meaningIndex,
    tags,
    goToPreviousMeaning,
    goToNextMeaning,
    // Do not show or act on the last word's results while this lookup is in flight.
    isOpen: meaning !== '' && loadedTerm === meaning && meaningContent.single.length > 0,
  };
};
