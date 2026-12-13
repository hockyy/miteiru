import {sys} from './sys';

// A language may ask for dozens of paths at once (pack, compressed and legacy
// names). Share one IPC request per turn, without caching across installations.
export const createAssetProbe = () => {
  let batch: {paths: Map<string, number>; result: Promise<boolean[]>} | undefined;
  return async (path: string): Promise<boolean> => {
    if (!batch) {
      const paths = new Map<string, number>();
      const result = Promise.resolve().then(() => {
        batch = undefined;
        return sys('langpack_probe', {paths: [...paths.keys()]});
      });
      batch = {paths, result};
    }
    const {paths, result} = batch;
    const index = paths.get(path) ?? paths.size;
    paths.set(path, index);
    return (await result)[index];
  };
};
