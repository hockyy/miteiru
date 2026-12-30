import {join} from 'node:path';

/** A disk in memory for the subtitling service: one folder of clips and one profile. */
export function memoryDisk(files: Record<string, string> = {}) {
  const contents = new Map(Object.entries(files).map(([path, text]) => [path, Buffer.from(text)]));
  let writes = 0;
  const state = {full: false};
  const normal = (path: string) => path.replace(/\\/g, '/');
  const missing = (path: string) => Object.assign(new Error(`ENOENT: ${path}`), {code: 'ENOENT'});
  const get = (path: string) => { const found = contents.get(normal(path)); if (!found) throw missing(path); return found; };
  const disk = {
    readFile: async (path: string) => get(path),
    writeFile: async (path: string, text: string) => { if (state.full) throw new Error('ENOSPC'); writes++; contents.set(normal(path), Buffer.from(text)); },
    rename: async (from: string, to: string) => { contents.set(normal(to), get(from)); contents.delete(normal(from)); },
    rm: async (path: string) => { contents.delete(normal(path)); },
    readdir: async (path: string) => {
      const prefix = `${normal(path)}/`;
      return [...contents.keys()].filter(key => key.startsWith(prefix) && !key.slice(prefix.length).includes('/')).map(key => ({name: key.slice(prefix.length), isFile: () => true}));
    },
    stat: async (path: string) => {
      const key = normal(path);
      if (contents.has(key)) return {size: contents.get(key)!.length, mtimeMs: contents.get(key)!.length, isDirectory: () => false};
      if ([...contents.keys()].some(name => name.startsWith(`${key}/`))) return {size: 0, mtimeMs: 0, isDirectory: () => true};
      throw missing(path);
    },
  };
  return {disk: disk as any, contents, state, put: (path: string, text: string) => contents.set(path, Buffer.from(text)), text: (path: string) => contents.get(path)?.toString() ?? '', get writes() { return writes; }, join};
}
