import type {CharacterWord} from '../../platform/languagePacks';
import type {Region} from './data';

export type GuideWord = CharacterWord & {reading: string};

// The opening pair teaches a particular sense of each character. Keep a
// matching word available even before any optional lessons have loaded.
const mood = {
  term: '心情', reading: 'xīnqíng', definition: 'Mood, state of mind',
  sentence: '我今天心情很好。', meaning: 'I’m in a good mood today.',
};
const guideWords: Record<string, Record<Region, GuideWord>> = {
  '情': {
    zh: mood,
    zhHant: mood,
    yue: {
      term: '心情', reading: 'sam1 cing4', definition: 'Mood, state of mind',
      sentence: '我今日心情幾好。', meaning: 'I’m in a pretty good mood today.',
    },
    ja: {
      term: '感情', reading: 'かんじょう', definition: 'Emotion, feelings',
      sentence: '感情がすぐ顔に出ちゃう。', meaning: 'My feelings show on my face right away.',
    },
  },
  '清': {
    zh: {
      term: '清楚', reading: 'qīngchu', definition: 'Clear, clearly',
      sentence: '这次我听清楚了。', meaning: 'I heard it clearly this time.',
    },
    zhHant: {
      term: '清楚', reading: 'qīngchǔ', definition: 'Clear, clearly',
      sentence: '這次我聽清楚了。', meaning: 'I heard it clearly this time.',
    },
    yue: {
      term: '清楚', reading: 'cing1 co2', definition: 'Clear, clearly',
      sentence: '聽清楚未呀？', meaning: 'Did you hear that clearly?',
    },
    ja: {
      term: '清潔', reading: 'せいけつ', definition: 'Cleanliness, clean',
      sentence: '部屋はいつも清潔にしてるよ。', meaning: 'I always keep my room clean.',
    },
  },
};

export const guideWord = (glyph: string, region: Region): GuideWord | undefined => guideWords[glyph]?.[region];
