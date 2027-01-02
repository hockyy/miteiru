/**
 * What a learner sees of each word of a text, and how two builds differ in it, for languageGaps.ts.
 *
 * A rule that fits the sentences written for it can still misread plain text, and the test sets are too small to
 * show it. Once the katakana of an unknown word was looked up in hiragana, every トム was 富む "to be rich in".
 */
import Japanese from "../../main/handler/japanese";
import Vietnamese from "../../main/handler/vietnamese";
import {cantoneseEngine, mandarinEngine} from "../../main/handler/chinese";
import {chineseLearningGloss, japaneseLearningGloss, pickVietnameseGloss, type LearningGlossRequest} from "../../main/handler/languages/learningGlosses";
import type {ToolLanguage} from "../../main/language/languages";
import {getSubtitleLanguageSupport} from "../../renderer/components/Subtitle/subtitleLanguageSupport";
import type {FullToken, openLanguage} from "./engines";

type Engine = Awaited<ReturnType<typeof openLanguage>>;

/** A line with its words: as other programs are given them, and with the hint that stands below each one in a subtitle. */
export interface SeenLine {
  text: string;
  words: Array<[text: string, reading: string, meaning: string]>;
  hints: Array<[text: string, hint: string]>;
}

export const ASPECTS = ["cut", "reading", "meaning", "hint"] as const;
export type Aspect = typeof ASPECTS[number];

/** How a word is hinted at below a subtitle. */
const hintOf = (language: ToolLanguage) => {
  if (language === "vi") return async ({target}: LearningGlossRequest) => pickVietnameseGloss(Vietnamese.dictionary.get(target) ?? "");
  if (language === "ja") return (request: LearningGlossRequest) => japaneseLearningGloss(Japanese.Dict.db, request);
  const engine = language === "yue" ? cantoneseEngine : mandarinEngine;
  return (request: LearningGlossRequest) => chineseLearningGloss(engine.Dict.db!, request, engine.languageCode);
};

const readingOf = ({reading}: FullToken) => reading?.jyutping ?? reading?.pinyin_num ?? reading?.kana ?? "";

export const seenLines = async (engine: Engine, language: ToolLanguage, texts: string[]): Promise<SeenLine[]> => {
  const support = getSubtitleLanguageSupport(engine.info.code);
  const hint = hintOf(language);
  const asked = new Map<string, Promise<string>>();
  const full = await engine.full(texts);
  return Promise.all(texts.map(async (text, line) => {
    const tokens = await engine.tokens(text);
    const hints = tokens.map((token, index) => {
      const request = support?.lookup(token, tokens, index);
      if (!request) return "";
      const key = JSON.stringify(request);
      if (!asked.has(key)) asked.set(key, hint(request));
      return asked.get(key)!;
    });
    return {
      text,
      words: full[line].tokens.map((token) => [token.s, readingOf(token), token.gloss?.en[0] ?? ""] as [string, string, string]),
      hints: (await Promise.all(hints)).map((said, index) => [String(tokens[index].origin), said] as [string, string])
    };
  }));
};

export interface Change {
  /** 長 〔long〕 → 〔to grow〕, or 好感|人 → 好|感人. */
  what: string;
  count: number;
  /** The first place it was seen, with the word in brackets. */
  example: string;
}

/** Each row with the characters of the line it stands for. Vietnamese tokens leave out the spaces between words, and may be in lower case. */
const placed = <Row extends readonly [string, ...string[]]>(text: string, rows: readonly Row[]) => {
  const line = text.toLowerCase();
  let at = 0;
  return new Map(rows.map((row) => {
    const start = Math.max(at, line.indexOf(row[0].toLowerCase(), at));
    return [`${start} ${at = start + row[0].length}`, row] as const;
  }));
};
const ends = (rows: Map<string, unknown>) => [...rows.keys()].map((place) => Number(place.split(" ")[1]));

/** What one build says of a word and the other doesn't, the most frequent first. Lines only one of them has are left out. */
export const buildChanges = (before: readonly SeenLine[], after: readonly SeenLine[], aspect: Aspect): Change[] => {
  const found = new Map<string, Change>();
  const add = (what: string, text: string, start: number, end: number) => {
    const change = found.get(what) ?? {what, count: 0, example: `${text.slice(Math.max(0, start - 10), start)}[${text.slice(start, end)}]${text.slice(end, end + 10)}`};
    change.count++;
    found.set(what, change);
  };
  const known = new Map(before.map((line) => [line.text, line]));
  for (const line of after) {
    const was = known.get(line.text);
    if (!was) continue;
    const column = aspect === "meaning" ? 2 : 1;
    const [old, now] = aspect === "hint" ? [placed(line.text, was.hints), placed(line.text, line.hints)] : [placed(line.text, was.words), placed(line.text, line.words)];
    if (aspect !== "cut") {
      for (const [place, row] of now) {
        const [start, end] = place.split(" ").map(Number), previous = old.get(place);
        if (previous && previous[column] !== row[column]) add(`${row[0]} 〔${previous[column]}〕 → 〔${row[column]}〕`, line.text, start, end);
      }
      continue;
    }
    const shared = new Set(ends(old));
    let start = 0;
    for (const end of ends(now).filter((edge) => shared.has(edge))) {
      const within = (rows: typeof now) => [...rows].filter(([place]) => { const [from, to] = place.split(" ").map(Number); return from >= start && to <= end; }).map(([, row]) => row[0]).join("|");
      if (within(old) !== within(now)) add(`${within(old)} → ${within(now)}`, line.text, start, end);
      start = end;
    }
  }
  return [...found.values()].sort((a, b) => b.count - a.count);
};
