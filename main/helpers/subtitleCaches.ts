import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";
import {NORMALIZED_SUBTITLE_PREFIX} from "../../renderer/utils/constants";

export {NORMALIZED_SUBTITLE_PREFIX};

export type FileIdentity = {
  mtimeMs: number;
  size: number;
};

export class FileIdentityCache<T> {
  private readonly entries = new Map<string, {identity: FileIdentity; value: T}>();
  private sourceBytes = 0;

  /** Size is the source length. The entry count also bounds per-file object overhead. */
  constructor(private readonly capacity = 8, private readonly maxSourceBytes = Infinity) {}

  delete(key: string) {
    const entry = this.entries.get(key);
    if (entry) {
      this.sourceBytes -= entry.identity.size;
      this.entries.delete(key);
    }
  }

  get(key: string, identity: FileIdentity): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.identity.mtimeMs !== identity.mtimeMs || entry.identity.size !== identity.size) {
      this.delete(key);
      return undefined;
    }
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: string, identity: FileIdentity, value: T) {
    this.delete(key);
    if (this.capacity <= 0 || !Number.isFinite(identity.size) || identity.size < 0 || identity.size > this.maxSourceBytes) return;
    while (this.entries.size > 0 && (this.entries.size >= this.capacity || this.sourceBytes + identity.size > this.maxSourceBytes)) {
      this.delete(this.entries.keys().next().value);
    }
    this.entries.set(key, {identity, value});
    this.sourceBytes += identity.size;
  }
}

export const isNormalizedSubtitlePath = (filePath: string) => (
  path.basename(filePath).startsWith(NORMALIZED_SUBTITLE_PREFIX)
);

export const normalizedSubtitleOutputPath = (sourcePath: string, tmpDir = os.tmpdir()) => {
  const hash = crypto
    .createHash("sha1")
    .update(path.normalize(sourcePath))
    .digest("hex")
    .slice(0, 16);
  return path.join(tmpDir, `${NORMALIZED_SUBTITLE_PREFIX}${hash}.srt`);
};

export const identityFromStat = (stat: {mtimeMs: number; size: number}): FileIdentity => ({
  mtimeMs: stat.mtimeMs,
  size: stat.size
});
