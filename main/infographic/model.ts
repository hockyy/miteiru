import type {ToolLanguage} from "../language/languages";

export type InfographicWord = {
  text: string;
  reading?: string;
  meaning: string;
  role?: string;
};

/** One sense of an exact source phrase. Its boundaries need not follow the word links. */
export type InfographicComparison = {
  text: string;
  meaning: string;
  reading?: string;
  entries: Array<{language: ToolLanguage; text: string; reading?: string; explanation?: string}>;
};

export type InfographicGrammar = {
  text: string;
  explanation: string;
  /** Zero-based index in the same grammar array. Omit for a root. */
  parent?: number;
};

export type InfographicCharacter = {
  text: string;
  meaning: string;
  reading?: string;
  kun?: string[];
  on?: string[];
  mandarin?: string[];
  jyutping?: string[];
  radical?: string;
  components?: string[];
  memory?: string;
};

/** Snapshot of one Practice try. Source holds the correction and meaning the original prompt. */
export type InfographicReview = {
  attempt: string;
  summary?: string;
  edits: Array<{before?: string; after?: string; explanation: string}>;
};

/** Only study content belongs here. Image bytes and locations are handled separately. */
export type InfographicContent = {
  kind: "kanji" | "word" | "sentence";
  source: string;
  reading?: string;
  meaning: string;
  memory?: string;
  words?: InfographicWord[];
  comparisons?: InfographicComparison[];
  grammar?: InfographicGrammar[];
  characters?: InfographicCharacter[];
  review?: InfographicReview;
  layout?: { theme?: "sky" | "ink" | "sun"; showReadings?: boolean };
  imageCaption?: string;
};

export type Issue = { path: string; code: string; expected: string; message: string };
export type Patch = { op: "add" | "replace" | "remove"; path: string; value?: unknown };

export {infographicSchema} from "./validationSchema";
export {MAX_CANDIDATE_LENGTH} from "./validationJson";
export {parseCandidate, validateInfographic} from "./validation";
export {applyPatches} from "./validationPatches";
