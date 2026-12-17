import {
  cantoneseToneMap,
  hanCharacterRegex,
  languageCodes,
  ocrLanguageCodes
} from "../languages/manifest";

// A subtitle loaded with the all-caps fix is read from a sentence-case copy in the temp folder whose
// name starts with this (main/helpers/subtitleCaches.ts).
export const NORMALIZED_SUBTITLE_PREFIX = "miteiru_normalized_";

// The project's GitHub page (home header "Star on GitHub" link, OpenRouter HTTP-Referer).
export const MITEIRU_REPO_URL = "https://github.com/hockyy/miteiru";
export const MITEIRU_PRIVACY_URL = "https://miteiru.hocky.id/privacy";

export const videoConstants = {
  // Everything libmpv plays: containers, and audio files (a song plays with its lyrics as a video does).
  supportedVideoFormats: [
    'mkv', 'mp4', 'webm', 'ogg', 'mov', 'avi', 'flv', '3gp', 'wmv', 'wav', 'hls', 'mp3', 'mp2t', 'ts',
    'm4v', 'm2ts', 'mts', 'mpg', 'mpeg', 'ogv', 'm4a', 'flac', 'opus'
  ],
  supportedSubtitleFormats: [
    'ass', 'ssa', 'srt', 'vrt', 'vtt', 'txt', 'lrc', 'huf'
  ],
  shiftAmount: 100,
  subtitleFramerate: 30,
  subtitleStartPlusMultiplier: 3,
  subtitleEndPlusMultiplier: 8,
  autoPauseMultiplier: 1.02,
  playingClass: ["", "playing"],
  cjkRegex: hanCharacterRegex,
  cantoneseLang: languageCodes.cantonese,
  englishLang: languageCodes.english,
  japaneseLang: languageCodes.japanese,
  chineseLang: languageCodes.mandarin,
  vietnameseLang: languageCodes.vietnamese,
  ocrLang: ocrLanguageCodes,
  cantoneseToneMap,
  learningStateLength: 3
}

export const learningConstants = {
  scoreCorrect: 5,
  scoreWrong: 2
}
