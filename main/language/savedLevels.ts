export const SAVED_LEVELS = ["new", "learning", "known"] as const;
export type SavedLevel = typeof SAVED_LEVELS[number];

/** Only for saved records. Older profiles can store 3, which also denotes a temporary frequency hint in subtitles. */
export const savedLevelName = (level: number | undefined): SavedLevel =>
  level === 1 ? "learning" : level === 2 || level === 3 ? "known" : "new";
