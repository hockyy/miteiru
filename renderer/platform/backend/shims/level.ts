/**
 * `level` replacement over the kv_* commands (SQLite on the Rust side). It follows level 10's
 * behavior for what main/ uses: opens on construction, `get` resolves undefined for a missing key,
 * `getMany` gives undefined for missing keys, iterators are async-iterable and paged.
 */
import {sys} from '../sys';
import {SYS_KV_BATCH} from '../protocol';
import {nodeError, type NodeError} from './errors';

const PAGE_SIZE = 5000;

const utf8 = new TextEncoder();
const batchKinds = {put: 0, del: 1, check: 2, absent: 3} as const;

/**
 * kv_batch's body (src-tauri/src/sys/kv.rs decode_batch): the operation count (u32), then for each
 * a kind byte (0 put, 1 del, 2 check, 3 absent), the key and, for put or check, a value as its UTF-8 byte length
 * (u32) and bytes. Little-endian. Raw bytes travel to Rust about twice as fast as the same batch
 * as JSON, and a dictionary import sends a few hundred megabytes.
 */
export const encodeBatch = (operations: { type: keyof typeof batchKinds; key: unknown; value?: unknown }[]): ArrayBuffer => {
  const texts: string[] = [];
  // UTF-8 takes at most 3 bytes per UTF-16 unit, so the strings always fit in this many bytes.
  let room = 4;
  for (const op of operations) {
    if (!Object.hasOwn(batchKinds, op.type)) {
      throw nodeError(`EINVAL: invalid argument, kv batch op '${String(op.type)}'`);
    }
    const key = String(op.key);
    texts.push(key);
    room += 5 + 3 * key.length;
    if (op.type === 'put' || op.type === 'check') {
      if (op.value === undefined) throw nodeError(`EINVAL: invalid argument, kv batch ${op.type} without value`);
      const value = String(op.value);
      texts.push(value);
      room += 4 + 3 * value.length;
    }
  }
  // Encoded in place (encodeInto): no buffer per string, about 3x faster on an import.
  const bytes = new Uint8Array(room);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, operations.length, true);
  let at = 4;
  let next = 0;
  const text = () => {
    const {written} = utf8.encodeInto(texts[next++], bytes.subarray(at + 4));
    view.setUint32(at, written, true);
    at += 4 + written;
  };
  for (const op of operations) {
    bytes[at++] = batchKinds[op.type];
    text();
    if (op.type === 'put' || op.type === 'check') text();
  }
  return bytes.buffer.slice(0, at);
};

export interface RangeOptions {
  gt?: string;
  gte?: string;
  lt?: string;
  lte?: string;
  /** -1 (the default) means no limit. */
  limit?: number;
  reverse?: boolean;
  keys?: boolean;
  values?: boolean;
}

export type BatchOperation<K = string, V = string> =
  | { type: 'put'; key: K; value: V }
  | { type: 'del'; key: K }
  | { type: 'check'; key: K; value: V }
  | { type: 'absent'; key: K };

type Entry = [string | null, string | null];
type Status = 'opening' | 'open' | 'closing' | 'closed';

const databaseNotOpen = (): NodeError => {
  const error: NodeError = new Error('Database is not open');
  error.code = 'LEVEL_DATABASE_NOT_OPEN';
  return error;
};

const notFound = (key: string): NodeError => {
  const error: NodeError = new Error(`Entry not found: ${key}`);
  error.code = 'LEVEL_NOT_FOUND';
  error.notFound = true;
  return error;
};

type Kind = 'entries' | 'keys' | 'values';

class RangeIterator<T> implements AsyncIterableIterator<T> {
  private buffer: Entry[] = [];
  private position = 0;
  private exhausted = false;
  private delivered = 0;
  private lower: { gt?: string; gte?: string };
  private upper: { lt?: string; lte?: string };
  private readonly limit: number;
  private readonly reverse: boolean;

  constructor(
    private readonly handle: () => Promise<number>,
    options: RangeOptions,
    private readonly kind: Kind
  ) {
    this.lower = {gt: options.gt, gte: options.gte};
    this.upper = {lt: options.lt, lte: options.lte};
    this.limit = options.limit ?? -1;
    this.reverse = Boolean(options.reverse);
  }

  private async fill() {
    const remaining = this.limit < 0 ? PAGE_SIZE : Math.min(PAGE_SIZE, this.limit - this.delivered);
    if (remaining <= 0) {
      this.exhausted = true;
      return;
    }
    const page = await this.query(remaining);
    this.buffer = page;
    this.position = 0;
    if (page.length < remaining) this.exhausted = true;
    const last = page.at(-1);
    if (!last) return;
    // The next page starts just past the last key we saw, in the direction of travel.
    // Pages always carry keys (even for a values iterator) so the next page can start after this one.
    if (this.reverse) this.upper = {lt: last[0]};
    else this.lower = {gt: last[0]};
  }

  private async query(limit: number): Promise<Entry[]> {
    const handle = await this.handle();
    const bounds = Object.entries({...this.lower, ...this.upper}).filter(([, bound]) => bound !== undefined);
    return sys('kv_range', {
      handle,
      opts: {...Object.fromEntries(bounds), limit, reverse: this.reverse, keys: true, values: this.kind !== 'keys'}
    }) as Promise<Entry[]>;
  }

  async next(): Promise<IteratorResult<T>> {
    if (this.position >= this.buffer.length && !this.exhausted) await this.fill();
    if (this.position >= this.buffer.length) return {done: true, value: undefined};
    const [key, value] = this.buffer[this.position++];
    this.delivered++;
    const result = this.kind === 'keys' ? key : this.kind === 'values' ? value : [key, value];
    return {done: false, value: result as T};
  }

  async all(): Promise<T[]> {
    const items: T[] = [];
    for await (const item of this) items.push(item);
    return items;
  }

  async close() {
    this.exhausted = true;
    this.buffer = [];
  }

  [Symbol.asyncIterator]() {
    return this;
  }
}

export class Level<K = string, V = string> {
  readonly location: string;
  private state: Status = 'opening';
  private opened: Promise<number>;

  constructor(location: string) {
    this.location = location;
    this.opened = this.openHandle();
    // A failed open surfaces on the first operation; the constructor must not leave it unhandled.
    this.opened.catch(() => undefined);
  }

  get status(): Status {
    return this.state;
  }

  private async openHandle(): Promise<number> {
    try {
      const handle = await sys('kv_open', {location: this.location}) as number;
      this.state = 'open';
      return handle;
    } catch (error) {
      this.state = 'closed';
      throw nodeError(error);
    }
  }

  /** Re-opens a closed database (a fresh `new Level(location)` does the same). */
  async open() {
    if (this.state === 'closed') {
      this.state = 'opening';
      this.opened = this.openHandle();
      this.opened.catch(() => undefined);
    }
    await this.opened;
  }

  async close() {
    if (this.state === 'closed' || this.state === 'closing') return;
    const handle = await this.opened.catch(() => null);
    this.state = 'closing';
    try {
      if (handle !== null) await sys('kv_close', {handle});
    } finally {
      this.state = 'closed';
    }
  }

  private handle = async (): Promise<number> => {
    if (this.state === 'closed' || this.state === 'closing') throw databaseNotOpen();
    return this.opened;
  };

  /** The value, or undefined when the key is missing (level 10 semantics). */
  async get(key: K): Promise<V | undefined> {
    const value = await sys('kv_get', {handle: await this.handle(), key}) as string | null;
    return value === null ? undefined : (value as unknown as V);
  }

  /** Like `get`, but throws the `LEVEL_NOT_FOUND` error of older level versions for a missing key. */
  async getOrThrow(key: K): Promise<V> {
    const value = await this.get(key);
    if (value === undefined) throw notFound(String(key));
    return value;
  }

  async getMany(keys: K[]): Promise<(V | undefined)[]> {
    if (keys.length === 0) return [];
    const values = await sys('kv_get_many', {handle: await this.handle(), keys}) as (string | null)[];
    return values.map((value) => (value === null ? undefined : (value as unknown as V)));
  }

  async put(key: K, value: V): Promise<void> {
    await sys('kv_put', {handle: await this.handle(), key, value});
  }

  async del(key: K): Promise<void> {
    await sys('kv_del', {handle: await this.handle(), key});
  }

  /** A failed `check` (exact value) or `absent` (missing key) rejects the entire batch with `KV_CONFLICT`. */
  async batch(operations: BatchOperation<K, V>[]): Promise<void> {
    if (operations.length === 0) return;
    const data = encodeBatch(operations);
    await sys(SYS_KV_BATCH, {handle: await this.handle(), data});
  }

  /**
   * Not in `level`: imports a bundled dictionary file into this (empty) store in Rust
   * (src-tauri/src/sys/dict_import.rs) and returns its dictDate and version.
   */
  async importDictionary(path: string, layout: string): Promise<Record<string, string>> {
    return await sys('kv_import_dictionary', {handle: await this.handle(), path, layout}) as Record<string, string>;
  }

  /** Not in `level`: bulk mode for building a database from scratch (src-tauri/src/sys/kv.rs set_bulk). */
  async bulkLoad(on: boolean): Promise<void> {
    await sys('kv_bulk', {handle: await this.handle(), on});
  }

  iterator(options: RangeOptions = {}) {
    return new RangeIterator<[K, V]>(this.handle, options, 'entries');
  }

  keys(options: RangeOptions = {}) {
    return new RangeIterator<K>(this.handle, options, 'keys');
  }

  values(options: RangeOptions = {}) {
    return new RangeIterator<V>(this.handle, options, 'values');
  }

  async clear(options: RangeOptions = {}): Promise<void> {
    await sys('kv_clear', {handle: await this.handle(), opts: options});
  }
}

/** What a read-only table store offers: the part of `Level` the dictionary queries use. */
export interface ReadOnlyTable {
  get(key: string): Promise<string | undefined>;
  getMany(keys: string[]): Promise<(string | undefined)[]>;
  /** Values in key order within [gte, lt); `limit` < 0 means all. */
  values(options?: { gte?: string; lt?: string; limit?: number }): { all(): Promise<string[]> };
  close(): Promise<void>;
}

/**
 * Not in `level`: opens a data table (docs/DATA_FORMAT.md) read-only, through the Rust table engine
 * (src-tauri/src/sys/table.rs). The bundled dictionaries are tables; each query is one IPC call,
 * answered from Rust's block cache. Same return shapes as `Level`: a missing key is undefined.
 */
export const openReadOnlyTable = async (path: string): Promise<ReadOnlyTable> => {
  let handle: number;
  try {
    handle = await sys('table_open', {path}) as number;
  } catch (error) {
    throw nodeError(error);
  }
  let open = true;
  const live = () => {
    if (!open) throw databaseNotOpen();
    return handle;
  };
  return {
    async get(key) {
      const [value] = await sys('table_get_many', {handle: live(), keys: [key]}) as (string | null)[];
      return value === null || value === undefined ? undefined : value;
    },
    async getMany(keys) {
      if (keys.length === 0) return [];
      const values = await sys('table_get_many', {handle: live(), keys}) as (string | null)[];
      return values.map((value) => (value === null ? undefined : value));
    },
    values({gte, lt, limit = -1} = {}) {
      return {
        all: async () => await sys('table_values', {handle: live(), gte: gte ?? null, lt: lt ?? null, limit}) as string[]
      };
    },
    async close() {
      if (!open) return;
      open = false;
      await sys('table_close', {handle});
    }
  };
};

export default {Level, openReadOnlyTable};
