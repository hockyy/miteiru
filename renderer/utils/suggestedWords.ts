import {toKatakana} from '../../main/language/wanakana';
import {isCountedWord, wordKey} from '../../main/mcp/videoCoverage';
import type {ConversationToken} from '../components/Meaning/relatedPhrases';

export const MAX_SUGGESTED = 6;

const helpers = new Set(['ない', 'する', 'ある', 'いる', 'なる', 'できる', 'れる', 'られる', 'せる', 'させる']);
const excluded = /固有名詞|名詞-数|名詞-代名詞|動詞-接尾|動詞-非自立/;
// Both the visible token and the flashcard key must be plain Japanese words. In particular,
// neither unknown Latin words nor embedded controls belong in the confirmation prompt.
const japanese = /^[ぁ-ゖァ-ヺ\p{Unified_Ideograph}][ぁ-ゖァ-ヺ\p{Unified_Ideograph}々ー]*$/u;
const numeral = /^[零一二三四五六七八九十百千万億兆]+$/;
const kana = /^[ぁ-ゖァ-ヺー]+$/;
const comparable = (text: string) => toKatakana(text.normalize('NFKC'), {passRomaji: true});

function sound(token: ConversationToken) {
  const reading = token.hiragana || token.origin;
  return kana.test(reading.normalize('NFKC')) ? comparable(reading) : '';
}

/** Retain the original tokens for their dictionary forms, readings and position in the sentence. */
export function suggestedTokens(suggestion: ConversationToken[], answer: ConversationToken[],
  answerText: string, spoken: boolean): ConversationToken[] {
  const seen = new Set(answer.map(wordKey));
  const readings = new Set(answer.filter(token => spoken || kana.test(token.origin.normalize('NFKC'))).map(sound));
  // A kana answer can have different word boundaries. Short sounds also occur inside unrelated words.
  const runs: string[] = comparable(answerText).match(/[ァ-ヺー]{3,}/g) ?? [];
  const selected: ConversationToken[] = [];
  for (const token of suggestion) {
    const word = wordKey(token);
    if (!isCountedWord(token) || excluded.test(token.pos ?? '') || helpers.has(word) || seen.has(word)
      || !japanese.test(word) || !japanese.test(token.origin) || numeral.test(word) || numeral.test(token.origin)) continue;
    const reading = sound(token);
    if (reading && (readings.has(reading) || (reading.length >= 3 && runs.some(run => run.includes(reading))))) continue;
    seen.add(word);
    selected.push(token);
    if (selected.length === MAX_SUGGESTED) break;
  }
  return selected;
}
