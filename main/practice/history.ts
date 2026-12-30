import {randomUUID} from "node:crypto";
import * as fs from "node:fs/promises";
import {join} from "node:path";
import {app, BrowserWindow, ipcMain} from "../../renderer/platform/backend/shims/desktop";
import type {PracticeFeedback, PracticeLevel} from "../../renderer/utils/translationPractice";
import type {PracticeTry} from "../mcp/practiceInbox";
import {matchesFeedback, validInput, validRecords} from "./historyValidation";

export interface PrivatePracticeRecord {
  id: string;
  lang: string;
  toEnglish: boolean;
  level: PracticeLevel;
  sentence: string;
  createdAt: number;
  updatedAt: number;
  generated: boolean;
  /** The newest word map. A single map uses the original v1 representation. */
  map?: PracticeFeedback;
  /** Previous distinct word maps for this sentence, oldest first. */
  earlierMaps?: PracticeFeedback[];
  tries: PracticeTry[];
}

export interface PrivatePracticeInput {
  id?: string;
  lang: string;
  toEnglish: boolean;
  level: PracticeLevel;
  sentence: string;
  type: "generate" | "check" | "map";
  feedback?: PracticeFeedback;
}

const errors = {
  corrupt: "Cannot read private practice history.",
  open: "Cannot open private practice history. Check file access and try again.",
  invalid: "Invalid private practice result.",
  full: "Private practice history is full. Remove a record before starting a new sentence.",
  limit: "Private practice history is full. Remove a record to continue.",
  tries: "This sentence already has 10 reviews. Start a new sentence.",
  stale: "This practice record changed or was removed. Reopen History and try again.",
  save: "Cannot save private practice history. Check available storage and try again.",
  recover: "Cannot set aside private practice history. Reopen History and try again."
} as const;

const NEW_LIMIT = 32 * 1024 * 1024;
const MAX_BYTES = 40 * 1024 * 1024;
type Stamp = {size: number; mtimeMs: number};
type Snapshot = {stamp: Stamp | null; records: PrivatePracticeRecord[]};
type SentenceKey = Pick<PrivatePracticeInput, "lang" | "toEnglish" | "sentence">;
type HistoryFiles = Pick<typeof fs, "lstat" | "readFile" | "writeFile" | "rename" | "rm">;

class HistoryError extends Error {}
const sameStamp = (a: Stamp | null, b: Stamp | null) => a?.size === b?.size && a?.mtimeMs === b?.mtimeMs;

// A typed sentence can refer to a saved exercise even before a card knows its ID.
// Resolve the same row for preflight and the commit after a paid request.
function findRecord(records: PrivatePracticeRecord[], id?: string, key?: SentenceKey) {
  const linked = id ? records.find(row => row.id === id) : undefined;
  // Never fall back to a matching sentence when the caller named a deleted
  // record. Only a fresh, detached result may start a row after removal.
  if (id && !linked) throw new HistoryError(errors.stale);
  if (!key) return linked;
  const matches = (row: PrivatePracticeRecord) =>
    row.lang === key.lang && row.toEnglish === key.toEnglish && row.sentence === key.sentence;
  if (linked && !matches(linked)) throw new HistoryError(errors.stale);
  return linked ?? records.find(matches);
}

function checkCapacity(snapshot: Snapshot, row: PrivatePracticeRecord | undefined, type: PrivatePracticeInput["type"]) {
  const size = snapshot.stamp?.size ?? 0;
  if (size >= MAX_BYTES) throw new HistoryError(errors.limit);
  if (!row && size >= NEW_LIMIT) throw new HistoryError(errors.full);
  if (type === "check" && row?.tries.length >= 10) throw new HistoryError(errors.tries);
}

/** Single owner in the backend worker. No settings writes, timers or assistant-facing handlers. */
export function createPracticeHistory(directory: string, notify: () => void, disk: HistoryFiles = fs) {
  if (!directory?.trim()) throw new HistoryError(errors.open);
  const file = join(directory, "practice-history.json");
  let snapshot: Snapshot | undefined;
  let corrupt: Stamp | undefined;
  let tail = Promise.resolve();
  // A paid result may outlive a confirmed removal. Keep only IDs and the
  // result kind for this worker lifetime to identify a lost acknowledgement.
  const removed = new Map<string, {id: string; type: "check" | "map"} | null>();

  // Queue reads too, so that a failed replacement never leaks a tentative
  // result to list(), capacity checks or a subsequent caller retrying a save.
  function ordered<T>(work: () => Promise<T>): Promise<T> {
    const operation = tail.then(work).catch(error => {
      if (error instanceof HistoryError) throw error;
      throw new HistoryError(errors.save);
    });
    tail = operation.then(() => undefined, () => undefined);
    return operation;
  }
  async function drain() {
    let current: Promise<void>;
    do { current = tail; await current; } while (current !== tail);
  }

  async function stat(path: string): Promise<Stamp | null> {
    try {
      const info = await disk.lstat(path);
      if (!info.isFile() || info.isSymbolicLink()) throw new HistoryError(errors.open);
      return {size: info.size, mtimeMs: info.mtimeMs};
    } catch (error) {
      if (error?.code === "ENOENT") return null;
      throw new HistoryError(errors.open);
    }
  }
  async function read(force = false): Promise<Snapshot> {
    const stamp = await stat(file);
    if (!force && snapshot && sameStamp(snapshot.stamp, stamp)) return snapshot;
    snapshot = undefined;
    corrupt = undefined;
    if (!stamp) return snapshot = {stamp: null, records: []};
    if (stamp.size > MAX_BYTES) throw new HistoryError(errors.limit);
    const bytes = await disk.readFile(file).catch(() => { throw new HistoryError(errors.open); });
    if (bytes.byteLength !== stamp.size) throw new HistoryError(errors.open);
    try {
      // Rust's text reader replaces invalid UTF-8. Decode bytes strictly so a
      // damaged sentence cannot be mistaken for an editable, valid record.
      const data = JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(bytes));
      if (data?.version !== 1 || Object.keys(data).length !== 2 || !validRecords(data.records)) throw new Error();
      return snapshot = {stamp, records: data.records};
    } catch {
      // JSON parser errors can quote the learner's text.
      corrupt = stamp;
      throw new HistoryError(errors.corrupt);
    }
  }
  function changed() {
    try { notify(); } catch { /* A closed window cannot undo a successful save. */ }
  }
  async function commit(base: Snapshot, records: PrivatePracticeRecord[]) {
    const temp = file + "." + randomUUID() + ".tmp";
    try {
      const json = JSON.stringify({version: 1, records});
      if (json.length > MAX_BYTES) throw new HistoryError(errors.limit);
      await disk.writeFile(temp, json, {encoding: "utf8", mode: 0o600, flag: "wx"});
      const stamp = await stat(temp);
      if (!stamp) throw new HistoryError(errors.save);
      // Count actual UTF-8 bytes. A result paid for just below the new-sentence
      // threshold can still fit in the reserve for existing work.
      if (stamp.size > MAX_BYTES) throw new HistoryError(errors.limit);
      if (!sameStamp(base.stamp, await stat(file))) throw new HistoryError(errors.stale);
      await disk.rename(temp, file);
      snapshot = {stamp, records};
    } catch (error) {
      await disk.rm(temp, {force: true}).catch(() => undefined);
      throw error;
    }
    changed();
  }

  const list = (lang: string) => ordered(async () =>
    structuredClone((await read()).records.filter(record => record.lang === lang)));

  const check = (id?: string, type: PrivatePracticeInput["type"] = "check", key?: SentenceKey) => ordered(async () => {
    if (!["generate", "check", "map"].includes(type)) throw new HistoryError(errors.invalid);
    if (type === "generate" && id) throw new HistoryError(errors.stale);
    const base = await read();
    const row = type === "generate" ? undefined : findRecord(base.records, id, key);
    checkCapacity(base, row, type);
    return true;
  });

  const save = (input: PrivatePracticeInput, onlyIfRemoved = false) => ordered(async () => {
    if (typeof onlyIfRemoved !== "boolean" || !validInput(input)) throw new HistoryError(errors.invalid);
    const {id, lang, toEnglish, sentence, level, type, feedback} = structuredClone(input);
    const base = await read();
    const prior = findRecord(base.records, onlyIfRemoved ? undefined : id, {lang, toEnglish, sentence});
    if (onlyIfRemoved) {
      const successor = removed.get(id);
      if (!id || type === "generate" || successor === undefined || base.records.some(record => record.id === id)) {
        throw new HistoryError(errors.stale);
      }
      if (successor || prior) {
        // The result that created this row is its first map or its first try.
        // Later additions cannot authorize a different replay from the deleted ID.
        const first = type === "map" ? prior?.earlierMaps?.[0] ?? prior?.map : prior?.tries[0]?.feedback;
        if (!successor || successor.id !== prior?.id || successor.type !== type || !first || !matchesFeedback(feedback)(first)) {
          throw new HistoryError(errors.stale);
        }
        return structuredClone(prior);
      }
    }
    // A cache hit or a retry after a lost acknowledgement must not reorder
    // maps or touch timestamps, even when the file has since filled up.
    if (prior) {
      if (type === "generate" && prior.generated) return structuredClone(prior);
      if (type === "map" && prior.map) {
        const matches = matchesFeedback(feedback);
        if (matches(prior.map) || prior.earlierMaps?.some(matches)) return structuredClone(prior);
      }
      if (type === "check") {
        const matches = matchesFeedback(feedback);
        if (prior.tries.some(t => matches(t.feedback))) return structuredClone(prior);
      }
    }

    checkCapacity(base, prior, type);
    const now = Math.max(Date.now(), (prior?.updatedAt ?? 0) + 1);
    const row: PrivatePracticeRecord = prior ? {...prior, updatedAt: now} : {
      id: randomUUID(), lang, toEnglish, level, sentence, createdAt: now, updatedAt: now, generated: false, tries: []
    };
    if (type === "generate") row.generated = true;
    else if (type === "map") {
      if (row.map) row.earlierMaps = [...(row.earlierMaps ?? []), row.map];
      row.map = feedback;
    } else row.tries = [...row.tries, {id: randomUUID(), createdAt: now, attempt: feedback.attempt, feedback}];
    await commit(base, [row, ...base.records.filter(item => item !== prior)]);
    if (onlyIfRemoved && type !== "generate") removed.set(id, {id: row.id, type});
    return structuredClone(row);
  });

  const remove = (id: string, updatedAt: number) => ordered(async () => {
    const base = await read();
    const row = base.records.find(item => item.id === id);
    if (!row || row.updatedAt !== updatedAt) throw new HistoryError(errors.stale);
    await commit(base, base.records.filter(item => item !== row));
    removed.set(id, null);
    return true;
  });

  // Only the renderer, after its native confirmation, invokes recovery.
  // Re-read first so a stale prompt can never set a restored file aside.
  const recover = () => ordered(async () => {
    const observed = corrupt;
    if (!observed) throw new HistoryError(errors.recover);
    try {
      await read(true);
      throw new HistoryError(errors.recover);
    } catch (error) {
      if (!(error instanceof HistoryError) || error.message !== errors.corrupt
        || !sameStamp(observed, corrupt) || !sameStamp(observed, await stat(file))) throw new HistoryError(errors.recover);
    }
    await disk.rename(file, file + ".corrupt-" + randomUUID()).catch(() => { throw new HistoryError(errors.recover); });
    snapshot = {stamp: null, records: []};
    corrupt = undefined;
    removed.clear();
    changed();
    return true;
  });
  return {list, check, save, remove, recover, drain};
}

export function registerPracticeHistory() {
  const history = createPracticeHistory(app.getPath("userData"), () => {
    for (const win of BrowserWindow.getAllWindows()) win.webContents.send("practice-history:changed");
  });
  ipcMain.handle("practice-history:list", (_, lang) => history.list(lang));
  ipcMain.handle("practice-history:check", (_, id, type, key) => history.check(id, type, key));
  ipcMain.handle("practice-history:save", (_, input, onlyIfRemoved) => history.save(input, onlyIfRemoved));
  ipcMain.handle("practice-history:remove", (_, id, updatedAt) => history.remove(id, updatedAt));
  ipcMain.handle("practice-history:recover", () => history.recover());
  return {drain: history.drain};
}
