import {toHiragana} from "../../language/wanakana";
import {cacheTokenReading} from "../../language/wanakana/cacheTokenReading";
import {splitOkuriganaCompact, type MiteiruJapaneseSeparation} from "../../../renderer/utils/japaneseOkurigana";

export {splitOkuriganaCompact};
export type {MiteiruJapaneseSeparation};

export interface MiteiruJapaneseWord {
  origin: string;
  hiragana: string;
  basicForm: string;
  pos: string;
  conjugatedType?: string;
  counterReading?: JapaneseToken["counter_reading"];
}


export interface MiteiruJapaneseWordWithSeparations extends MiteiruJapaneseWord {
  separation: MiteiruJapaneseSeparation[];
}

/** Serialized miteiru_tokenizer::japanese::Token. Rust omits absent readings and pronunciations. */
export interface JapaneseToken {
  word_id: number;
  word_type: string;
  word_position: number;
  surface_form: string;
  pos: string;
  pos_detail_1: string;
  pos_detail_2: string;
  pos_detail_3: string;
  conjugated_type: string;
  conjugated_form: string;
  basic_form: string;
  reading?: string;
  pronunciation?: string;
  counter_reading?: {number: string; counter: string; base: string};
}


// Modern loanwords like スクショ can be in JMdict even when IPADIC returns "*".
// Only plain katakana is its own reading. Don't guess kanji or names in Latin script.
const unknownKatakana = (item: JapaneseToken) => item.basic_form === "*" && item.pos === "名詞"
  && /^[ァ-ヶ][ァ-ヶー]+$/.test(item.surface_form);
const kuromojiReading = (item: JapaneseToken): string =>
  item.reading ?? item.pronunciation ?? (unknownKatakana(item) ? item.surface_form : "");

/**
 * IPADIC's `pronunciation` is the spoken form (ハ → ワ, オオキイ → オーキイ).
 * Romaji keeps its sound changes but not its long-vowel marks, which would
 * otherwise read 大きい as "oukii" and 先生 as "sensee".
 */
const spokenKana = (reading: string, pronunciation?: string): string => {
  if (!pronunciation || pronunciation === reading) return reading;
  const written = Array.from(reading);
  const spoken = Array.from(pronunciation);
  if (spoken.length !== written.length) return reading;
  return written.map((char, index) => (spoken[index] === "ー" ? char : spoken[index])).join("");
};

// Furigana follows the dictionary reading; ー stays as written (ホーム → ほーむ, not ほうむ).
const toFuriganaHiragana = cacheTokenReading(kana => toHiragana(kana, {convertLongVowelMark: false}));

export const kuromojinToJapaneseWords = (texts: JapaneseToken[]): MiteiruJapaneseWord[] => texts.map((item) => ({
  origin: item.surface_form,
  hiragana: toFuriganaHiragana(kuromojiReading(item)),
  basicForm: unknownKatakana(item) ? item.surface_form : item.basic_form,
  // The same written ending られる can be part of a godan stem + れる.
  // Preserve IPADIC's distinction for grammar highlights on these tokens.
  ...(item.pos === "動詞" && item.surface_form.includes("られ") && item.conjugated_type !== "*"
    ? {conjugatedType: item.conjugated_type} : {}),
  ...(item.counter_reading ? {counterReading: item.counter_reading} : {}),
  pos: item.pos
    + (item.pos_detail_1 !== "*" ? `-${item.pos_detail_1}` : "")
    + (item.pos_detail_2 !== "*" ? `-${item.pos_detail_2}` : "")
    + (item.pos_detail_3 !== "*" ? `-${item.pos_detail_3}` : "")
}));

export const processKuromojinToSeparations = (
  texts: JapaneseToken[]
): MiteiruJapaneseWordWithSeparations[] => kuromojinToJapaneseWords(texts).map((word, index) => ({
  ...word,
  separation: splitOkuriganaCompact(
    word.origin,
    word.hiragana,
    spokenKana(kuromojiReading(texts[index]), texts[index].pronunciation)
  )
}));
