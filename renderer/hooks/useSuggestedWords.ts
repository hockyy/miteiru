import {useEffect, useMemo, useState} from 'react';
import {japaneseBaseReading, japaneseUsage} from '../../main/language/japaneseUsage';
import {wordKey} from '../../main/mcp/videoCoverage';
import type {ConversationToken} from '../components/Meaning/relatedPhrases';
import {suggestedTokens} from '../utils/suggestedWords';

export interface SuggestedWord { word: string; reading: string; meaning: string }

interface SuggestedWordsInput {
  lang: string;
  suggestion: string;
  answer: string;
  spoken: boolean;
  active: boolean;
}

interface SuggestedWords {
  words: SuggestedWord[] | null;
  token: string;
  failed: boolean;
}

const hidden: SuggestedWords = {words: [], token: '', failed: false};
const loading: SuggestedWords = {words: null, token: '', failed: false};

async function analyze(text: string): Promise<ConversationToken[]> {
  const tokens = await window.backend.invoke('analyzeText', text);
  if (!Array.isArray(tokens) || tokens.some(token => typeof token?.origin !== 'string'
    || 'pinyin' in token || 'jyutping' in token)) throw new Error('Japanese analysis unavailable.');
  return tokens;
}

function readingOf(token: ConversationToken, word: string) {
  // A surface reading such as きました does not belong on a card for 来る. Leave uncertain readings blank.
  const reading = word === token.origin ? token.hiragana : japaneseBaseReading(token, word);
  return reading && /^[ぁ-ゖァ-ヺー]+$/.test(reading) ? reading : '';
}

async function gloss(selected: ConversationToken[], sentence: ConversationToken[]): Promise<SuggestedWord[]> {
  const rows = selected.map(token => {
    const word = wordKey(token);
    const reading = readingOf(token, word);
    const meaning = token.userDictionaryMeaning ?? '';
    const usage = japaneseUsage(sentence, sentence.indexOf(token), word);
    const lookup = {target: word, reading, pos: token.pos, ...(usage && {usage})};
    return {word, reading, meaning, lookup};
  });
  const pending = rows.filter(row => !row.meaning);
  if (pending.length) {
    const meanings = await window.backend.invoke('learningGlossesJapanese', pending.map(row => row.lookup));
    if (!Array.isArray(meanings) || meanings.length !== pending.length || meanings.some(value => typeof value !== 'string')) {
      throw new Error('Japanese definitions unavailable.');
    }
    pending.forEach((row, i) => { row.meaning = meanings[i]; });
  }
  // The definition can appear in a native prompt as well as on the card.
  return rows.map(({word, reading, meaning}) => ({
    word, reading, meaning: /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(meaning) ? '' : meaning.trim(),
  }));
}

export function useSuggestedWords({lang, suggestion, answer, spoken, active}: SuggestedWordsInput): SuggestedWords {
  const request = useMemo(() => active && lang === 'ja' && suggestion.trim() && answer.trim()
    ? {suggestion, answer, spoken} : null, [active, lang, suggestion, answer, spoken]);
  const [result, setResult] = useState<{request: typeof request; list: SuggestedWords} | null>(null);
  useEffect(() => {
    if (!request) { setResult(null); return; }
    let cancelled = false;
    async function load() {
      const [tokens, tried] = await Promise.all([analyze(request.suggestion), analyze(request.answer)]);
      if (cancelled) return;
      const selected = suggestedTokens(tokens, tried, request.answer, request.spoken);
      const words = await gloss(selected, tokens);
      if (!cancelled) setResult({request, list: {words, token: crypto.randomUUID(), failed: false}});
    }
    void load().catch(() => {
      if (!cancelled) setResult({request, list: {...hidden, failed: true}});
    });
    return () => { cancelled = true; };
  }, [request]);

  // A change of card must invalidate the prior token before the new effect has run.
  return !request ? hidden : result?.request === request ? result.list : loading;
}
