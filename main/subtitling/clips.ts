import {createHash} from "node:crypto";
import * as fs from "node:fs/promises";
import {basename, join} from "node:path";
import {decodeText} from "../helpers/textEncoding";
import {type HufClip, parseHuf} from "./huf";

export interface Clip extends HufClip {
  key: string;
  title: string;
  video: string;
  problem?: string;
}

/** The clip's video formats, best first when a clip has more than one. */
const VIDEO = [".mp4", ".m4v", ".mov", ".mkv", ".webm"];
const MAX_HUF = 8 * 1024 * 1024;
const MAX_CLIPS = 500;
export type ClipFiles = Pick<typeof fs, "readdir" | "readFile" | "stat">;
export const shortHash = (text: string) => createHash("sha1").update(text).digest("hex").slice(0, 16);
/** `mela_holds-the-pouch` reads better as a title without its joints. */
const titleOf = (stem: string) => stem.replace(/[_]+|(?<=\p{L})-(?=\p{L})/gu, " ").replace(/\s+/g, " ").trim() || stem;

/** Pairs `<name>.mp4` with `<name>.huf` in one folder. Nothing outside the folder is read, and nothing is written. */
export function createClipReader(disk: ClipFiles = fs) {
  const parsed = new Map<string, {stamp: string; clip?: HufClip; problem?: string}>();

  async function read(path: string) {
    const {size, mtimeMs} = await disk.stat(path);
    const stamp = `${size} ${mtimeMs}`;
    const before = parsed.get(path);
    if (before?.stamp === stamp) return before;
    let result: {stamp: string; clip?: HufClip; problem?: string};
    try {
      if (size > MAX_HUF) throw new Error("The .huf file is too large.");
      const clip = parseHuf(decodeText(await disk.readFile(path) as Buffer).text);
      result = clip.lines.length ? {stamp, clip} : {stamp, clip, problem: "The .huf file has no lines with speech."};
    } catch (error) {
      result = {stamp, problem: error instanceof Error ? error.message : "The .huf file could not be read."};
    }
    parsed.set(path, result);
    return result;
  }

  async function scan(folder: string): Promise<{clips: Clip[]; unpaired: string[]}> {
    const names = (await disk.readdir(folder, {withFileTypes: true})).filter(entry => entry.isFile()).map(entry => entry.name)
      .filter(name => !name.startsWith("."));
    const pairs = new Map<string, {stem: string; huf?: string; video?: string}>();
    for (const name of names) {
      const dot = name.lastIndexOf(".");
      const extension = name.slice(dot).toLowerCase();
      if (dot < 1 || (extension !== ".huf" && !VIDEO.includes(extension))) continue;
      const stem = name.slice(0, dot);
      const pair = pairs.get(stem.toLowerCase()) ?? {stem};
      if (extension === ".huf") pair.huf = name;
      else if (!pair.video || VIDEO.indexOf(extension) < VIDEO.indexOf(pair.video.slice(pair.video.lastIndexOf(".")).toLowerCase())) pair.video = name;
      pairs.set(stem.toLowerCase(), pair);
    }
    const sorted = [...pairs.values()].sort((a, b) => a.stem.localeCompare(b.stem, undefined, {numeric: true, sensitivity: "base"}));
    const clips: Clip[] = [];
    const keys = new Set<string>();
    for (const {stem, huf, video} of sorted.filter(pair => pair.huf && pair.video).slice(0, MAX_CLIPS)) {
      const {clip, problem} = await read(join(folder, huf!));
      // Drafts follow the clip's own id. Otherwise they follow the folder's name and the file's, wherever that folder moves.
      const own = shortHash(`${basename(folder)}/${stem}`.toLowerCase());
      let key = clip?.id ? shortHash(`id ${clip.id}`) : own;
      if (keys.has(key)) key = own;
      keys.add(key);
      clips.push({
        people: [], lines: [], ...clip, key, title: clip?.title || titleOf(stem), video: join(folder, video!), ...(problem ? {problem} : {}),
      });
    }
    return {clips, unpaired: sorted.filter(pair => !pair.huf || !pair.video).map(pair => (pair.huf ?? pair.video)!)};
  }
  return {scan};
}
