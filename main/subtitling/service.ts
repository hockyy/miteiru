import {randomUUID} from "node:crypto";
import * as fs from "node:fs/promises";
import {basename, join} from "node:path";
import {ToolError} from "../mcp/protocol";
import {type Check, checkLine} from "./check";
import {type Clip, type ClipFiles, createClipReader, distinguishClips, shortHash} from "./clips";
import {type HufLine, type Translation, TRANSLATIONS} from "./huf";
import {lineDone, unfinishedTrack} from "./progress";
import {type Analyze, type LineWord, readLine} from "./reference";
import {parseSubtitleFeedback, subtitleInstructions, TRANSLATION_NAMES} from "./review";
import {createDraftStore, type DraftFiles, type JapaneseDraft, type Saved, type SavedClip, type SavedLine, type TranslationDraft} from "./store";
import type {ClipCard, ClipView, Draft, Ending, LineSummary, LineUpdate, LineView, Shelf, Track, TranslationView} from "./types";

const FOLDER = "subtitling.folder";
const MAX_TEXT = 1000;
const MAX_TRIES = 20;
const MAX_REVIEWS = 10;
const MAX_WAITING = 50;
const TRACKS: Track[] = ["ja", ...TRANSLATIONS];

interface Settings {get: (key: string, fallback?: unknown) => unknown; set: (key: string, value: unknown) => unknown}
export interface SubtitlingDeps {
  userData: string;
  documents: string;
  analyze: Analyze;
  settings: () => Promise<Settings>;
  /** A reply reached this line. */
  notify: (clip: string, line: string, lang: Translation, covered: boolean) => void;
  disk?: ClipFiles & DraftFiles;
}

const newJapanese = (): JapaneseDraft => ({text: "", tries: [], opened: {}, open: true});
const RANK: Record<Ending, number> = {shown: 0, helped: 1, caught: 2};
const better = (a: Ending | undefined, b: Ending): Ending => a && RANK[a] > RANK[b] ? a : b;
const fingerprint = (line: HufLine) => shortHash(line.text);
const kanaOf = (word: LineWord) => word.free ? "" : word.beats.map(beat => beat.kana).join("");

/** Japanese is supplied by default. Reference translations stay here until the learner compares their own. */
export function createSubtitling({userData, documents, analyze, settings, notify, disk = fs}: SubtitlingDeps) {
  const reader = createClipReader(disk);
  const store = createDraftStore(userData, disk);
  const standard = join(documents, "Miteiru", "Subtitling");
  let clips = new Map<string, Clip>();
  /** Reading a line takes a trip through the tokenizer, so keep the recent ones. */
  const lineWords = new Map<string, Promise<LineWord[]>>();
  const checks = new Map<string, Promise<Check>>();
  const remember = <T>(cache: Map<string, Promise<T>>, key: string, make: () => Promise<T>) => {
    let value = cache.get(key);
    if (!value) {
      if (cache.size > 400) cache.clear();
      cache.set(key, value = make());
      value.catch(() => cache.delete(key));
    }
    return value;
  };
  const wordsOf = (line: HufLine) => remember(lineWords, JSON.stringify([line.startMs, line.endMs, line.words]), () => readLine(line, analyze));
  const check = (line: HufLine, attempt: string) => remember(checks, JSON.stringify([line.startMs, line.endMs, line.words, attempt]),
    async () => checkLine(attempt, await wordsOf(line), analyze));

  const isFolder = (path: string) => disk.stat(path).then(info => info.isDirectory(), () => false);

  /** The learner's own choice, else a folder in this profile (tests keep theirs there), else the standard one. */
  async function currentFolder(): Promise<{path: string; missing: boolean}> {
    const chosen = (await settings()).get(FOLDER);
    if (typeof chosen === "string" && chosen) return {path: chosen, missing: !await isFolder(chosen)};
    for (const path of [join(userData, "Subtitling"), standard]) if (await isFolder(path)) return {path, missing: false};
    return {path: "", missing: false};
  }

  const preferredLanguage = async (): Promise<Translation> => (await settings()).get("subtitling.language") === "id" ? "id" : "en";

  /** The shelf and the editor must agree, including for older clips last opened on Japanese. */
  function resume(clip: Clip, preferred: Translation, saved?: SavedClip): {index: number; track: Track} {
    const index = Math.max(0, clip.lines.findIndex(line => line.id === saved?.line));
    const track = saved?.track && TRACKS.includes(saved.track) ? saved.track : "ja";
    if (!clip.translationOnly || track !== "ja") return {index, track};
    const line = clip.lines[index];
    if (!line) return {index, track: preferred};
    const row = summary(clip, index, saved?.lines[line.id]);
    return {index, track: unfinishedTrack(row, preferred) ?? preferred};
  }

  function card(clip: Clip, preferred: Translation, saved?: SavedClip): ClipCard {
    const {index, track} = resume(clip, preferred, saved);
    const done: Record<Track, number> = {ja: 0, en: 0, id: 0};
    const result: ClipCard = {
      id: clip.key, title: clip.title, people: clip.people, lines: clip.lines.length, seconds: Math.ceil((clip.lines.at(-1)?.endMs ?? 0) / 1000),
      translationOnly: clip.translationOnly, done, complete: 0, remaining: 0, missed: 0, next: index + 1, track,
      updatedAt: saved?.updatedAt ?? null, ...(clip.problem ? {problem: clip.problem} : {}),
    };
    for (const [index, line] of clip.lines.entries()) {
      const row = summary(clip, index, saved?.lines[line.id]);
      for (const track of clip.translationOnly ? TRANSLATIONS : TRACKS) if (row.drafts[track].done) done[track]++;
      if (row.ending && row.ending !== "caught") result.missed++;
      if (lineDone(row)) result.complete++;
      if (unfinishedTrack(row, "en")) result.remaining++;
    }
    return result;
  }

  async function shelf(): Promise<Shelf> {
    const {path, missing} = await currentFolder();
    let unpaired: string[] = [];
    let found: Clip[] = [];
    if (path && !missing) ({clips: found, unpaired} = await reader.scan(path));
    const resolved = await store.read(saved => distinguishClips(found, saved));
    // A copy must not inherit the original's drafts or pending reviews when the original drive disappears.
    if (resolved.pins.size) await store.update(saved => {
      for (const [key, stemKey] of resolved.pins) Object.assign(saved[key], {conflict: true, stemKey});
    });
    clips = new Map(resolved.clips.map(clip => [clip.key, clip]));
    const preferred = await preferredLanguage();
    return store.read(saved => ({
      folder: path ? basename(path) : null, missing, standard: path === standard, unpaired, clips: resolved.clips.map(clip => card(clip, preferred, saved[clip.key])),
    }));
  }

  /** A folder from the native picker or dropped on the window. The learner chose it either way. */
  async function useFolder(path: string | null) {
    if (path !== null && !await isFolder(path)) throw new Error("Choose a folder.");
    await (await settings()).set(FOLDER, path ?? "");
    return shelf();
  }

  async function find(clipId: string): Promise<Clip> {
    if (!clips.has(clipId)) await shelf();
    const clip = clips.get(clipId);
    if (!clip) throw new Error("This clip is no longer in the folder.");
    if (clip.problem) throw new Error(clip.problem);
    return clip;
  }
  async function findLine(clipId: string, lineId: string) {
    const clip = await find(clipId);
    const index = clip.lines.findIndex(line => line.id === lineId);
    if (index < 0) throw new Error("This line is no longer in the clip.");
    return {clip, line: clip.lines[index], index};
  }

  const draft = (value: JapaneseDraft | TranslationDraft | undefined, finished: boolean): Draft => ({
    // While a finished line is tried again, its last version still plays in the learner's subtitles.
    text: value?.text ?? "", subtitle: (value?.text.trim() || !value?.kept ? value?.text : value.kept)?.trim() ?? "", done: finished,
    ...(value && ("open" in value ? value.open && finished : value.retry || value.verdict === "again") ? {retry: true} : {}),
  });
  function summary(clip: Clip, index: number, saved?: SavedLine): LineSummary {
    const line = clip.lines[index];
    const {ja, translations} = saved ?? {};
    const source = clip.translationOnly ? {text: line.text, subtitle: line.text, done: true} : draft(ja, !!ja?.ending);
    return {
      id: line.id, number: index + 1, startMs: line.startMs, endMs: line.endMs, ending: clip.translationOnly ? null : ja?.ending ?? null,
      drafts: {ja: source, en: draft(translations?.en, !!translations?.en?.done), id: draft(translations?.id, !!translations?.id?.done)},
    };
  }

  function translation(line: HufLine, lang: Translation, open: boolean, value?: TranslationDraft): TranslationView {
    const reference = line.translations[lang];
    const reviews = value?.reviews ?? [];
    const covered = open ? reviews.length : value?.retry?.reviews ?? 0;
    const request = value?.request;
    return {
      text: value?.text ?? "", offered: !!reference, compared: !!value?.compared, verdict: value?.verdict ?? null,
      ...(value?.compared && reference ? {reference} : {}),
      waiting: request ? {id: request.id, ...(value?.retry?.waiting === request.id ? {} : {attempt: request.attempt})} : null,
      reviews: reviews.slice(covered), covered,
    };
  }

  /** Everything the window may know about one line. The one place that decides it. */
  async function view(clip: Clip, index: number, saved?: SavedLine): Promise<LineView> {
    const line = clip.lines[index];
    // Keep old dictation work untouched. The source always follows the current HUF, even after a correction.
    const ja: JapaneseDraft = clip.translationOnly ? {...newJapanese(), text: line.text, open: false} : saved?.ja ?? newJapanese();
    const translations = Object.fromEntries(TRANSLATIONS.map(lang => [lang, translation(line, lang, ja.open, saved?.translations?.[lang])])) as LineView["translations"];
    const result: LineView = {
      id: line.id, number: index + 1, startMs: line.startMs, endMs: line.endMs, changed: !!saved && saved.ref !== fingerprint(line), translations,
      ja: {text: ja.text, open: ja.open, ending: ja.ending ?? null, tries: ja.tries, ...(ja.checked !== undefined ? {checked: ja.checked} : {})},
    };
    if (ja.checked === undefined && ja.open) return result;
    const words = await wordsOf(line);
    const checked = ja.checked !== undefined ? await check(line, ja.checked) : undefined;
    if (checked) {
      result.ja.check = {...checked, tiles: checked.tiles.map((tile, i) => {
        const [{text, beats, startMs, endMs}, level] = [words[i], ja.opened[i]];
        return {
          ...tile, startMs, endMs, ...(level ? {sound: beats[0]?.kana ?? text[0]} : {}),
          ...(level === 2 ? {word: {text, reading: kanaOf(words[i])}} : {}),
        };
      })};
    }
    if (!ja.open) {
      result.answer = {text: line.text, words: words.map((word, i) => ({
        text: word.text, reading: kanaOf(word), ...(word.romaji ? {romaji: word.romaji} : {}),
        startMs: word.startMs, endMs: word.endMs, caught: checked?.tiles[i].state === "caught" && ja.opened[i] !== 2,
      }))};
    }
    return result;
  }

  const editable = (text: unknown) => {
    if (typeof text !== "string" || text.length > MAX_TEXT) throw new Error(`Keep a subtitle under ${MAX_TEXT} characters.`);
    // One line of speech is one subtitle. Windows line ends would also break the exported file.
    return text.replace(/\r\n?/g, "\n");
  };
  const languageOf = (lang: Track): Translation => {
    if (!TRANSLATIONS.includes(lang as Translation)) throw new Error("Choose English or Indonesian.");
    return lang as Translation;
  };

  const updated = async (clip: Clip, index: number, saved?: SavedLine): Promise<LineUpdate> =>
    ({line: await view(clip, index, saved), summary: summary(clip, index, saved)});

  function requireEditableTrack(clip: Clip, track: Track) {
    if (clip.translationOnly && track === "ja") throw new Error("Japanese is provided. Choose English or Indonesian.");
  }

  /** Change one saved line and return what the window may see of it. */
  async function edit(clipId: string, lineId: string, track: Track, change: (saved: SavedLine, line: HufLine, all: Saved, clip: Clip) => void | Promise<void>) {
    const {clip, line, index} = await findLine(clipId, lineId);
    requireEditableTrack(clip, track);
    const saved = await store.update(async all => {
      const own = all[clipId] ??= {title: clip.title, updatedAt: 0, lines: {}};
      const row = own.lines[lineId] ??= {ref: fingerprint(line)};
      await change(row, line, all, clip);
      // The first edit can come before go(), including when resuming a legacy Japanese exercise.
      if (clip.translationOnly && (!own.line || (own.line === lineId && own.track === "ja"))) Object.assign(own, {line: lineId, track});
      own.title = clip.title;
      own.stemKey = clip.stemKey;
      own.updatedAt = Date.now();
      return row;
    });
    return updated(clip, index, saved);
  }
  const japanese = (saved: SavedLine) => saved.ja ??= newJapanese();
  const translationOf = (saved: SavedLine, lang: Translation) => (saved.translations ??= {})[lang] ??= {text: "", reviews: []};
  const putTranslation = (own: TranslationDraft, text: string) => {
    if (own.text.trim() !== text.trim()) delete own.verdict;
    own.text = text;
  };
  const finish = (ja: JapaneseDraft, ending: Ending) => {
    ja.open = false;
    ja.ending = better(ja.ending, ending);
    if (ja.text.trim()) ja.kept = ja.text.trim();
  };

  async function open(clipId: string): Promise<ClipView> {
    const clip = await find(clipId);
    const preferred = await preferredLanguage();
    return store.read(async all => {
      const saved = all[clipId];
      const {index, track} = resume(clip, preferred, saved);
      return {
        id: clipId, title: clip.title, people: clip.people, video: clip.video, translationOnly: clip.translationOnly, track,
        lines: clip.lines.map((line, i) => summary(clip, i, saved?.lines[line.id])), line: await view(clip, index, saved?.lines[clip.lines[index].id]),
      };
    });
  }

  function retryJapanese(ja: JapaneseDraft) {
    if (ja.open) return;
    if (ja.text.trim()) ja.kept = ja.text.trim();
    Object.assign(ja, {text: "", opened: {}, open: true});
    delete ja.checked;
  }

  /** Cover a missed line before it ever reaches the new screen. */
  async function go(clipId: string, lineId: string, track: Track, retry = false) {
    const {clip, index} = await findLine(clipId, lineId);
    if (!TRACKS.includes(track)) throw new Error("Choose a subtitle track.");
    requireEditableTrack(clip, track);
    if (retry && track !== "ja") throw new Error("Choose Japanese to replay a missed line.");
    const saved = await store.update(all => {
      const own = all[clipId] ??= {title: clip.title, updatedAt: Date.now(), lines: {}};
      Object.assign(own, {line: lineId, track, stemKey: clip.stemKey});
      const ja = own.lines[lineId]?.ja;
      if (retry && ja) retryJapanese(ja);
      return own.lines[lineId];
    });
    return updated(clip, index, saved);
  }

  const write = (clipId: string, lineId: string, track: Track, value: string) => edit(clipId, lineId, track, saved => {
    const text = editable(value);
    if (track === "ja") japanese(saved).text = text;
    else putTranslation(translationOf(saved, languageOf(track)), text);
  });

  const checkAnswer = (clipId: string, lineId: string, value: string) => edit(clipId, lineId, "ja", async (saved, line) => {
    const ja = japanese(saved);
    if (!ja.open) throw new Error("This line is already finished. Try it again to check a new answer.");
    const text = editable(value);
    // A corrected file can cut its words differently, so words opened in the old one mean nothing here.
    if (saved.ref !== fingerprint(line)) ja.opened = {};
    const result = await check(line, text);
    // An empty check shows the blanks: how many words there are, and how long each one is.
    if (text.trim() && text !== ja.checked) ja.tries = [...ja.tries, {at: Date.now(), caught: result.caught, total: result.total}].slice(-MAX_TRIES);
    Object.assign(ja, {text, checked: text});
    saved.ref = fingerprint(line);
    if (result.done) finish(ja, Object.values(ja.opened).includes(2) ? "helped" : "caught");
  });

  const hint = (clipId: string, lineId: string, word: number) => edit(clipId, lineId, "ja", async (saved, line) => {
    const ja = japanese(saved);
    const words = await wordsOf(line);
    if (!ja.open || ja.checked === undefined || !Number.isInteger(word) || !words[word]) throw new Error("Check your answer before asking for a word.");
    ja.opened[word] = ja.opened[word] ? 2 : 1;
  });

  const reveal = (clipId: string, lineId: string) => edit(clipId, lineId, "ja", saved => {
    const ja = japanese(saved);
    if (ja.open) finish(ja, "shown");
  });

  /** The file can be wrong, and so can the check. The learner has the last word on what they heard. */
  const accept = (clipId: string, lineId: string) => edit(clipId, lineId, "ja", saved => {
    const ja = japanese(saved);
    if (ja.open || !ja.text.trim()) throw new Error("Look at the line before counting it as caught.");
    ja.ending = "caught";
  });

  const again = (clipId: string, lineId: string, track: Track) => edit(clipId, lineId, track, saved => {
    if (track === "ja") {
      retryJapanese(japanese(saved));
      return;
    }
    const own = translationOf(saved, languageOf(track));
    if (own.text.trim()) own.kept = own.text.trim();
    own.text = "";
    own.retry = {reviews: own.reviews.length, waiting: own.request?.id};
    delete own.compared;
    delete own.verdict;
  });

  /** Finish a translation and, when the clip has one, bring its version out from under the cover. */
  const compare = (clipId: string, lineId: string, track: Track, value: string) => edit(clipId, lineId, track, saved => {
    const own = translationOf(saved, languageOf(track));
    const text = editable(value);
    if (!text.trim()) throw new Error("Write your own version first.");
    putTranslation(own, text);
    Object.assign(own, {compared: true, done: true, kept: text.trim()});
    delete own.retry;
  });

  const judge = (clipId: string, lineId: string, track: Track, verdict: "works" | "again") => edit(clipId, lineId, track, saved => {
    const own = translationOf(saved, languageOf(track));
    if (!own.compared || !["works", "again"].includes(verdict)) throw new Error("Compare your version first.");
    own.verdict = verdict;
  });

  /** Queue the learner's subtitle for a connected assistant. Nothing is shared before this. */
  const ask = (clipId: string, lineId: string, track: Track, value: string) => edit(clipId, lineId, track, (saved, _line, all, clip) => {
    const text = editable(value).trim();
    if (!text) throw new Error("Write your own version first.");
    // A review quotes the Japanese, so an unfinished line would be given away.
    if (!clip.translationOnly && saved.ja?.open !== false) throw new Error("Finish the Japanese line before asking for a review.");
    const own = translationOf(saved, languageOf(track));
    if (own.reviews.length >= MAX_REVIEWS) throw new Error(`This subtitle already has ${MAX_REVIEWS} reviews.`);
    if (!own.request && waitingIn(all).length >= MAX_WAITING) throw new Error("Too many subtitles are waiting for a review.");
    putTranslation(own, value);
    Object.assign(own, {done: true, kept: text, request: {id: randomUUID(), at: Date.now(), attempt: text}});
  });

  const withdraw = (clipId: string, lineId: string, track: Track) => edit(clipId, lineId, track, saved => {
    delete translationOf(saved, languageOf(track)).request;
  });

  const waitingIn = (all: Saved) => Object.entries(all).flatMap(([clipId, clip]) => Object.entries(clip.lines).flatMap(([lineId, line]) =>
    TRANSLATIONS.flatMap(lang => {
      const own = line.translations?.[lang];
      return own?.request ? [{clipId, lineId, lang, own, request: own.request}] : [];
    })));

  /** For the assistant tools: the subtitles the learner chose to send, oldest first. */
  async function pending(limit: number, id?: string) {
    const waiting = (await store.read(waitingIn)).filter(item => id === undefined || item.request.id === id).sort((a, b) => a.request.at - b.request.at);
    if (waiting.length && !clips.size) await shelf().catch(() => undefined);
    const requests = await store.read(all => waiting.flatMap(({clipId, lineId, lang, request}) => {
      const clip = clips.get(clipId);
      if (!clip) return [];
      const index = clip.lines.findIndex(line => line.id === lineId);
      if (index < 0) return [];
      const finished = (line: HufLine) => {
        const row = all[clipId]?.lines[line.id];
        return clip.translationOnly ? TRANSLATIONS.some(lang => row?.translations?.[lang]?.done) : row?.ja?.open === false;
      };
      const before = clip.lines.slice(Math.max(0, index - 2), index).filter(finished).map(line => line.text);
      const reference = all[clipId]?.lines[lineId]?.translations?.[lang]?.compared && clip.lines[index].translations[lang];
      return [{
        id: request.id, createdAt: request.at, type: "check", source: "Japanese", target: TRANSLATION_NAMES[lang],
        sentence: clip.lines[index].text, attempt: request.attempt, ...(before.length ? {before} : {}),
        ...(reference ? {clipTranslation: reference} : {}), instructions: subtitleInstructions(lang),
      }];
    }));
    return {total: requests.length, requests: requests.slice(0, limit)};
  }

  /** Returns null when the request isn't one of these, so the practice inbox can answer it. */
  async function answer(id: string, response: string) {
    const item = (await store.read(waitingIn)).find(({request}) => request.id === id);
    if (!item) return null;
    const {clip, line} = await findLine(item.clipId, item.lineId).catch(() => { throw new ToolError("This clip is no longer in the learner's folder.", 409); });
    const feedback = parseSubtitleFeedback(response, line.text, item.request.attempt);
    if (!feedback || Array.from(feedback.translation).length > MAX_TEXT) {
      throw new ToolError("Return JSON with a boolean correct, a translation, an explanation and changes.");
    }
    const covered = await store.update(all => {
      const row = all[item.clipId]?.lines[item.lineId];
      const own = row?.translations?.[item.lang];
      if (own?.request?.id !== id) throw new ToolError("This practice request is no longer pending.", 409);
      own.reviews.push({id, at: Date.now(), attempt: item.request.attempt, feedback});
      if (own.retry?.waiting === id) own.retry.reviews = own.reviews.length;
      delete own.request;
      return (!clip.translationOnly && row.ja?.open !== false) || own.retry?.waiting === id;
    });
    try { notify(item.clipId, item.lineId, item.lang, covered); } catch { /* A closed window can't undo a saved review. */ }
    return {id, answered: true};
  }

  return {
    shelf, useFolder, open, go, write, check: checkAnswer, hint, reveal, accept, again, compare, judge, ask, withdraw, pending, answer,
    drain: store.drain, wasSetAside: store.wasSetAside,
  };
}
export type Subtitling = ReturnType<typeof createSubtitling>;
