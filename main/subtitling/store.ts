import {randomUUID} from "node:crypto";
import * as fs from "node:fs/promises";
import {join} from "node:path";
import type {Translation} from "./huf";
import type {Ending, SubtitleReview, Track} from "./types";

export interface JapaneseDraft {
  text: string;
  /** The answer the marks on screen belong to. */
  checked?: string;
  tries: {at: number; caught: number; total: number}[];
  /** Word index → 1 when its first sound was asked for, 2 when the word was opened. */
  opened: Record<string, 1 | 2>;
  open: boolean;
  ending?: Ending;
  /** The finished subtitle, kept while the learner tries again from an empty line. */
  kept?: string;
}

export interface TranslationDraft {
  text: string;
  compared?: boolean;
  verdict?: "works" | "again";
  done?: boolean;
  kept?: string;
  request?: {id: string; at: number; attempt: string};
  /** Reviews before Start over, including a reply still in flight. Released on the next comparison. */
  retry?: {reviews: number; waiting?: string};
  reviews: SubtitleReview[];
}

export interface SavedLine {
  /** A fingerprint of the clip's text, to notice when a corrected file replaces it. */
  ref: string;
  ja?: JapaneseDraft;
  translations?: Partial<Record<Translation, TranslationDraft>>;
}

export interface SavedClip {
  title: string;
  /** The last file used. Only pinned when two HUF files have claimed this clip's ID. */
  stemKey?: string;
  conflict?: boolean;
  updatedAt: number;
  line?: string;
  track?: Track;
  lines: Record<string, SavedLine>;
}
export type Saved = Record<string, SavedClip>;
export type DraftFiles = Pick<typeof fs, "readFile" | "writeFile" | "rename" | "rm" | "stat">;

const isRecord = (value: unknown): value is Record<string, any> => !!value && typeof value === "object" && !Array.isArray(value);
const valid = (data: unknown): data is {version: 1; clips: Saved} => isRecord(data) && data.version === 1 && isRecord(data.clips)
  && Object.values(data.clips).every(clip => isRecord(clip) && isRecord(clip.lines) && Object.values(clip.lines).every(line => isRecord(line)
    && typeof line.ref === "string" && (line.ja === undefined || (isRecord(line.ja) && typeof line.ja.text === "string"
      && Array.isArray(line.ja.tries) && isRecord(line.ja.opened) && typeof line.ja.open === "boolean"))
    && (line.translations === undefined || (isRecord(line.translations) && Object.values(line.translations).every(draft =>
      isRecord(draft) && typeof draft.text === "string" && Array.isArray(draft.reviews))))));

/**
 * The learner's subtitles, in `subtitling.json` in their profile. One ordered writer replaces the file as a whole, so
 * a crash leaves either the old version or the new one.
 */
export function createDraftStore(directory: string, disk: DraftFiles = fs) {
  const file = join(directory, "subtitling.json");
  let saved: Saved | undefined;
  let tail: Promise<unknown> = Promise.resolve();
  /** Set once when a damaged file had to be put aside. */
  let setAside = false;

  async function load(): Promise<Saved> {
    if (saved) return saved;
    let bytes: Buffer;
    try {
      bytes = await disk.readFile(file) as Buffer;
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return saved = {};
      throw new Error("Could not open your saved subtitles. Check that the profile folder is readable.");
    }
    try {
      const data = JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(bytes));
      if (!valid(data)) throw new Error();
      return saved = data.clips;
    } catch {
      // Never write over work that can't be read. It stays next to the new file.
      await disk.rename(file, `${file}.unreadable-${randomUUID()}`).catch(() => {
        throw new Error("Your saved subtitles can't be read, and the file could not be set aside.");
      });
      setAside = true;
      return saved = {};
    }
  }

  function ordered<T>(work: () => Promise<T>): Promise<T> {
    const operation = tail.then(work);
    tail = operation.catch(() => undefined);
    return operation;
  }

  const read = <T>(use: (clips: Saved) => T | Promise<T>) => ordered(async () => use(await load()));

  /** `change` edits a copy. It becomes the learner's work only once it is on disk. */
  const update = <T>(change: (clips: Saved) => T | Promise<T>) => ordered(async () => {
    const next = structuredClone(await load());
    const result = await change(next);
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
      await disk.writeFile(temporary, JSON.stringify({version: 1, clips: next}), {encoding: "utf8", mode: 0o600});
      await disk.rename(temporary, file);
    } catch {
      await disk.rm(temporary, {force: true}).catch(() => undefined);
      throw new Error("Could not save your subtitles. Check the free space on this disk.");
    }
    saved = next;
    return result;
  });

  return {read, update, drain: () => ordered(async () => undefined), wasSetAside: () => setAside};
}
