import {createHash} from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {get, tableHeader} from "../helpers/dataTable";
import {checkTableSchema} from "../helpers/tableSchema.mjs";
import {readSpokenPack, type SpokenPack} from "../dictionary/studyPacks";

const readPack = async (file: string) => {
  const header = await tableHeader(file);
  const data = await get(file, "spoken/data.json");
  if (!data || header.dataset !== "language-pack/spoken" || header.codec !== "file" || header.entries !== 1) {
    throw new Error("Invalid spoken dictionary pack");
  }
  const pack = readSpokenPack(JSON.parse(data.toString("utf8")));
  if (header.version !== `v1-r${pack.revision}`) throw new Error("Invalid spoken revision");
  return pack;
};

/** Mirror the desktop's active revision, including its offline fallback after a failed update. */
export const headlessSpokenPack = async (root: string, overrides: string[], seed: SpokenPack): Promise<SpokenPack> => {
  for (const dir of overrides) {
    const file = path.join(dir, "spoken", "data.mtrpack");
    if (fs.existsSync(file)) return readPack(file);
  }
  let current = seed;
  if (!fs.existsSync(root)) return current;
  for (const entry of fs.readdirSync(root, {withFileTypes: true})) {
    if (!entry.isDirectory() || !entry.name.startsWith("spoken-")) continue;
    const folder = path.join(root, entry.name);
    try {
      const info = JSON.parse(fs.readFileSync(path.join(folder, "pack.json"), "utf8"));
      checkTableSchema("language-pack/spoken", info);
      const file = path.join(folder, "language-assets", "spoken", "data.mtrpack");
      if (info.id !== "spoken" || info.bytes > 10_000_000 || info.bytes !== fs.statSync(file).size ||
          createHash("sha256").update(fs.readFileSync(file)).digest("hex") !== info.sha256) continue;
      const pack = await readPack(file);
      if (info.version === `v1-r${pack.revision}` && pack.revision > current.revision) current = pack;
    } catch {
      // A concurrent removal, partial copy or corrupt revision cannot block other dictionaries.
    }
  }
  return current;
};
