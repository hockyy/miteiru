import {app, ipcMain} from "../../renderer/platform/backend/shims/desktop";
import {Level} from "../../renderer/platform/backend/shims/level";
import path from 'path';
import * as fsPromises from 'node:fs/promises';
import {createHash, randomUUID} from 'node:crypto';
import {DIFFICULTY_INTERVAL_MS, type Difficulty, type GradeResult, type LastGrade, type SavedCard, type UndoResult} from "../../renderer/utils/flashcards";

const TERM_IMAGES_KEY_PREFIX = 'termImages/';
const IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif'];
const UNDO_WINDOW_MS = 24 * 60 * 60 * 1000;

export type SaveIfNewResult = {status: 'saved' | 'unchanged'; card: SavedCard};

// Outside every <language>/<word> range, so loads, exports and language tools never see it.
const journalKey = (lang: string) => `lastGrade:${lang}`;
type GradeJournal = {last: LastGrade; before: string; after: string};
const validDifficulty = (value: unknown): value is Difficulty =>
  typeof value === 'string' && Object.hasOwn(DIFFICULTY_INTERVAL_MS, value);

function parseJournal(raw: string | undefined): GradeJournal | null {
  if (!raw) return null;
  try {
    const {last, before, after} = JSON.parse(raw);
    if (typeof last?.word !== 'string' || !last.word || !validDifficulty(last.difficulty)
      || !Number.isSafeInteger(last.gradedAt) || !Number.isSafeInteger(last.due)
      || typeof before !== 'string' || typeof after !== 'string') return null;
    const card = Learning.parseEntry(after);
    if (card.level <= 0 || card.level !== Learning.parseEntry(before).level || card.updTime !== last.due) return null;
    return {last, before, after};
  } catch {
    return null;
  }
}

const sameGrade = (a: LastGrade, b: LastGrade) =>
  a.word === b.word && a.difficulty === b.difficulty && a.gradedAt === b.gradedAt && a.due === b.due;

const expired = (last: LastGrade) => Date.now() - last.gradedAt >= UNDO_WINDOW_MS;

function safeTermFolder(term: string): string {
  return createHash('sha256').update(term).digest('hex').slice(0, 16);
}

class Learning {
  static dbPath: string;
  static db: Level;

  static setup() {
    // Define the path to the database
    this.dbPath = path.join(app.getPath('userData'), 'learningStateDB');
    this.db = new Level(this.dbPath);
  }

  // Keep every saved-word operation, including loads, in request order inside this worker.
  private static pending = Promise.resolve();
  private static enqueue<T>(work: () => Promise<T>): Promise<T> {
    const result = this.pending.then(work);
    this.pending = result.then(() => undefined, () => undefined);
    return result;
  }

  // A separate --no-proxy process has its own queue. When its edit wins the SQLite write
  // lock, reread the word and journal before deciding whether the review is still valid.
  private static review<T>(work: () => Promise<T>): Promise<T> {
    return this.enqueue(async () => {
      for (let attempt = 1; ; attempt++) {
        try {
          return await work();
        } catch (error) {
          const message = error instanceof Error ? error.message : error;
          if (message !== 'KV_CONFLICT' || attempt >= 3) throw error;
        }
      }
    });
  }

  /** Popup and right-click edits always replace the saved entry. */
  static updateContent(word: string, lang: string, card: SavedCard) {
    return this.enqueue(() => this.db.put(`${lang}/${word}`, JSON.stringify(card)));
  }

  /** Decide which entries to write and commit them before the next operation can read them. */
  private static writeEntries(contents: Record<string, SavedCard>, lang: string,
    shouldWrite: (raw: string | undefined, card: SavedCard, word: string) => boolean) {
    return this.enqueue(async () => {
      const entries = Object.entries(contents);
      const keys = entries.map(([word]) => `${lang}/${word}`);
      const stored = await this.db.getMany(keys);
      const writes = entries.flatMap(([word, card], i) => shouldWrite(stored[i], card, word)
        ? [{type: 'put' as const, key: keys[i], value: JSON.stringify(card)}] : []);
      if (writes.length) await this.db.batch(writes);
      return writes.length;
    });
  }

  /** Progress imports keep the newest entry. A bare numeric level has no time to compare. */
  static async updateContentBatch(contents: Record<string, SavedCard>, lang: string) {
    await this.writeEntries(contents, lang, (raw, card) => {
      if (raw === undefined) return true;
      let time: unknown;
      try {
        time = JSON.parse(raw)?.updTime;
      } catch {
        // A malformed value can be replaced. A database read failure rejects the import.
        return true;
      }
      return typeof time !== 'number' || time < card.updTime;
    });
  }

  /** An explicit level edit takes effect even if a review is scheduled in the future.
   * Read the previous levels in the same queue slot so the tool reports exactly what changed. */
  static async setWordLevels(contents: Record<string, SavedCard>, lang: string) {
    const previous = new Map<string, number>();
    const updated = await this.writeEntries(contents, lang, (raw, card, word) => {
      const level = raw === undefined ? 0 : this.parseEntry(raw).level;
      previous.set(word, level);
      return level !== card.level;
    });
    return {previous, updated};
  }

  /** Only add an absent or explicitly New word. Keep existing schedules and the last grade intact. */
  static saveWordIfNew(word: string, lang: string): Promise<SaveIfNewResult> {
    return this.review<SaveIfNewResult>(async () => {
      if (!word?.trim() || !lang?.trim()) throw new Error('Invalid word or language');
      const key = `${lang}/${word}`;
      const raw = await this.db.get(key);
      if (raw !== undefined) {
        // parseEntry treats corrupt records as New for display. That fallback must never authorize a write.
        const stored = JSON.parse(raw);
        const {level, updTime} = typeof stored === 'number' && /^\d+$/.test(raw.trim())
          ? {level: stored, updTime: 0} : stored;
        if (!Number.isSafeInteger(level) || level < 0 || !Number.isSafeInteger(updTime) || updTime < 0) {
          throw new Error('Invalid saved entry');
        }
        if (level > 0) return {status: 'unchanged', card: {level, updTime}};
      }
      const card = {level: 1, updTime: Date.now()};
      await this.db.batch([
        raw === undefined ? {type: 'absent', key} : {type: 'check', key, value: raw},
        {type: 'put', key, value: JSON.stringify(card)},
      ]);
      return {status: 'saved', card};
    }).catch(() => {
      // Retry conflicts first. Neither a parser nor a storage error may expose the private word over IPC.
      throw new Error('Could not save the word.');
    });
  }

  static gradeCard(word: string, lang: string, difficulty: Difficulty): Promise<GradeResult> {
    return this.review<GradeResult>(async () => {
      if (!lang || !word || !validDifficulty(difficulty)) throw new Error('Invalid flashcard grade');
      const key = `${lang}/${word}`;
      const before = await this.db.get(key);
      const level = before === undefined ? 0 : this.parseEntry(before).level;
      if (level <= 0) return {status: 'changed'};
      const gradedAt = Date.now();
      const due = gradedAt + DIFFICULTY_INTERVAL_MS[difficulty];
      const last = {word, difficulty, gradedAt, due};
      const card = {level, updTime: due};
      const after = JSON.stringify(card);
      await this.db.batch([
        {type: 'check', key, value: before},
        {type: 'put', key, value: after},
        {type: 'put', key: journalKey(lang), value: JSON.stringify({last, before, after})},
      ]);
      return {status: 'saved', card, last};
    });
  }

  static readLastGrade(lang: string): Promise<LastGrade | null> {
    return this.enqueue(async () => {
      const journal = parseJournal(await this.db.get(journalKey(lang)));
      if (!journal || expired(journal.last)) return null;
      const current = await this.db.get(`${lang}/${journal.last.word}`);
      return current === journal.after ? journal.last : null;
    });
  }

  static undoGrade(last: LastGrade, lang: string): Promise<UndoResult> {
    return this.review<UndoResult>(async () => {
      const key = `${lang}/${last.word}`;
      const journal = journalKey(lang);
      const [raw, current] = await this.db.getMany([journal, key]);
      const saved = parseJournal(raw);
      // A stale button must never undo or discard a later grade.
      if (!saved || !sameGrade(saved.last, last)) return {status: 'expired'};
      const checkJournal = {type: 'check' as const, key: journal, value: raw};
      const removeJournal = {type: 'del' as const, key: journal};
      const tooOld = expired(saved.last);
      if (tooOld || current !== saved.after) {
        await this.db.batch([checkJournal, removeJournal]);
        return {status: tooOld ? 'expired' : 'changed'};
      }
      await this.db.batch([
        checkJournal,
        {type: 'check', key, value: saved.after},
        {type: 'put', key, value: saved.before},
        removeJournal,
      ]);
      return {status: 'undone', card: this.parseEntry(saved.before)};
    });
  }

  /**
   * Every saved word of a language with its level and last change; also what the assistant tools read.
   * Only reads: an entry in the old format (a bare level) is read as that level with no edit time, which
   * counts as older than any synced entry, and left as it is stored. It used to be rewritten in the new
   * format here, so tools that only read saved words wrote to the store.
   */
  static loadState(lang: string): Promise<Record<string, SavedCard>> {
    return this.enqueue(async () => {
      const prefix = `${lang}/`;
      const entries: Array<[string, SavedCard]> = [];
      // U+10FFFF: keys order by UTF-8 bytes, so 4-byte first characters sort past U+FFFF.
      for await (const [key, value] of this.db.iterator({gte: prefix, lte: `${prefix}\u{10FFFF}`})) {
        entries.push([key.substring(prefix.length), this.parseEntry(value)]);
      }
      // Word keys such as "__proto__" must be ordinary data properties.
      return Object.fromEntries(entries);
    });
  }

  /** A stored entry: JSON `{level, updTime}`, or the old format, a bare level (no edit time, so updTime 0). */
  static parseEntry(value: string): SavedCard {
    try {
      const parsed = JSON.parse(value);
      if (typeof parsed?.level === 'number') return {level: parsed.level, updTime: typeof parsed.updTime === 'number' ? parsed.updTime : 0};
    } catch {
      // The old format.
    }
    const level = parseInt(value, 10);
    return {level: Number.isFinite(level) ? level : 0, updTime: 0};
  }

  static registerHandler() {
    ipcMain.handle('saveWordIfNew', (_event, word, lang) => this.saveWordIfNew(word, lang));
    ipcMain.handle('gradeCard', (_event, word, lang, difficulty) => this.gradeCard(word, lang, difficulty));
    ipcMain.handle('undoGrade', (_event, last, lang) => this.undoGrade(last, lang));
    ipcMain.handle('readLastGrade', (_event, lang) => this.readLastGrade(lang));

    ipcMain.handle('loadLearningState', async (_event, lang) => {
      if (!lang) return;
      return this.loadState(lang);
    });

    // Handler to update a specific content's learning state
    ipcMain.handle('updateContent', async (_event, content, lang, data) => {
      if (!content) return true;
      try {
        await this.updateContent(content, lang, data);
        return true; // Indicate success
      } catch (error) {
        console.error('Error updating content:', error);
        return false; // Indicate failure
      }
    });

    // Handler to update a batch of contents' learning states
    ipcMain.handle('updateContentBatch', async (_event, contents: Record<string, SavedCard>, lang) => {
      if (!contents) return true;
      try {
        await this.updateContentBatch(contents, lang);
        return true; // Indicate success
      } catch (error) {
        console.error('Error updating content:', error);
        return false; // Indicate failure
      }
    });

    // Term images: save image to appdata and store ref in db
    ipcMain.handle('saveTermImage', async (_event, term: string, lang: string, imageBase64: string, ext: string) => {
      if (!term || !lang || !imageBase64) return null;
      try {
        const userData = app.getPath('userData');
        const safeFolder = safeTermFolder(term);
        const imageId = randomUUID();
        const normalizedExt = IMAGE_EXTS.includes(ext?.toLowerCase()) ? ext.toLowerCase() : 'png';
        const filename = `${imageId}.${normalizedExt}`;
        const dirPath = path.join(userData, 'termImages', lang, safeFolder);
        await fsPromises.mkdir(dirPath, { recursive: true });
        const filePath = path.join(dirPath, filename);
        await fsPromises.writeFile(filePath, Buffer.from(imageBase64, 'base64'));
        const entry = { id: imageId, filename, addedAt: Date.now() };
        const dbKey = `${TERM_IMAGES_KEY_PREFIX}${lang}/${term}`;
        let existing: { images: Array<{ id: string; filename: string; addedAt: number }> } = { images: [] };
        try {
          const raw = await this.db.get(dbKey);
          existing = JSON.parse(raw);
        } catch { /* key doesn't exist */ }
        existing.images = existing.images || [];
        existing.images.push(entry);
        await this.db.put(dbKey, JSON.stringify(existing));
        return { ...entry, path: filePath };
      } catch (error) {
        console.error('Error saving term image:', error);
        return null;
      }
    });

    ipcMain.handle('loadTermImages', async (_event, term: string, lang: string) => {
      if (!term || !lang) return [];
      try {
        const dbKey = `${TERM_IMAGES_KEY_PREFIX}${lang}/${term}`;
        const raw = await this.db.get(dbKey);
        const data = JSON.parse(raw);
        return data?.images || [];
      } catch {
        return [];
      }
    });

    ipcMain.handle('deleteTermImage', async (_event, term: string, lang: string, imageId: string) => {
      if (!term || !lang || !imageId) return false;
      try {
        const dbKey = `${TERM_IMAGES_KEY_PREFIX}${lang}/${term}`;
        const raw = await this.db.get(dbKey);
        const data = JSON.parse(raw);
        const images = (data?.images || []).filter((img: { id: string }) => img.id !== imageId);
        const userData = app.getPath('userData');
        const safeFolder = safeTermFolder(term);
        const entry = (data?.images || []).find((img: { id: string }) => img.id === imageId);
        if (entry?.filename) {
          const filePath = path.join(userData, 'termImages', lang, safeFolder, entry.filename);
          await fsPromises.unlink(filePath).catch(() => {});
        }
        if (images.length === 0) {
          await this.db.del(dbKey);
        } else {
          await this.db.put(dbKey, JSON.stringify({ ...data, images }));
        }
        return true;
      } catch (error) {
        console.error('Error deleting term image:', error);
        return false;
      }
    });

    ipcMain.handle('getTermImageAsDataUrl', async (_event, term: string, lang: string, imageId: string) => {
      if (!term || !lang || !imageId) return null;
      try {
        const dbKey = `${TERM_IMAGES_KEY_PREFIX}${lang}/${term}`;
        const raw = await this.db.get(dbKey);
        const data = JSON.parse(raw);
        const entry = (data?.images || []).find((img: { id: string }) => img.id === imageId);
        if (!entry?.filename) return null;
        const userData = app.getPath('userData');
        const safeFolder = safeTermFolder(term);
        const filePath = path.join(userData, 'termImages', lang, safeFolder, entry.filename);
        const buffer = await fsPromises.readFile(filePath);
        const ext = path.extname(entry.filename).toLowerCase().slice(1);
        const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'png' ? 'image/png' : ext === 'gif' ? 'image/gif' : 'image/webp';
        return `data:${mime};base64,${buffer.toString('base64')}`;
      } catch (error) {
        console.error('Error reading term image:', error);
        return null;
      }
    });
  }
}

export default Learning;
