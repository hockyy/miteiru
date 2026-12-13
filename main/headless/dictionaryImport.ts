import {randomUUID} from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {isDeepStrictEqual} from "node:util";
import {createUserDictionary, USER_DICTIONARY_ENABLED_KEY, USER_DICTIONARY_KEY, validateUserDictionaryEntry} from "../helpers/userDictionary";
import {runningApps} from "./profile";

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Stage against a private copy. The app's dictionary owns validation, capacity, revision and suppression rules. */
export async function planDictionaryImport(original: unknown, input: unknown, enable = false) {
  if (!object(original) || (original.enabled !== undefined && typeof original.enabled !== "boolean")) {
    throw new Error("Unreadable dictionary preferences.");
  }
  if (!Array.isArray(input) || !input.length || input.length > 2000) throw new Error("Supply 1 to 2000 entries.");
  const enabled = original.enabled === true;
  if (!enabled && !enable) throw new Error("Your dictionary is off. Use --enable to turn it on with the import.");
  let data = original.data;
  const store = {
    get: (key: string) => key === USER_DICTIONARY_ENABLED_KEY ? true : key === USER_DICTIONARY_KEY ? data : undefined,
    set: (key: string, next: unknown) => {
      if (key !== USER_DICTIONARY_KEY) throw new Error("Unexpected dictionary setting.");
      data = next;
    }
  };
  const dictionary = createUserDictionary({getStore: async () => store});
  const before = await dictionary.list();
  // An import must never silently discard malformed, duplicate or newer data that the normal reader skips.
  if (data !== undefined && (!object(data) || data.revision !== before.revision ||
      !isDeepStrictEqual(data.entries, before.entries) || Object.keys(data).some(k => !["entries", "revision", "suppressions"].includes(k)))) {
    throw new Error("The existing dictionary needs review. No changes made.");
  }
  const keyOf = ({language, surface}: {language: string; surface: string}) => language + "\0" + surface;
  const occupied = new Set(before.entries.map(keyOf));
  const additions = [];
  for (const item of input) {
    if (!object(item)) throw new Error("Each dictionary entry must be an object.");
    const entry = validateUserDictionaryEntry({...item, source: "ai"});
    const key = keyOf(entry);
    if (occupied.has(key)) continue;
    occupied.add(key);
    additions.push(entry);
  }
  for (let start = 0; start < additions.length; start += 100) await dictionary.upsert(additions.slice(start, start + 100));
  const after = await dictionary.list();
  const added = after.entries.length - before.entries.length;
  if (added && object(original.data) && object(data) &&
      !isDeepStrictEqual(original.data.suppressions ?? [], data.suppressions)) {
    throw new Error("The existing removed terms need review. No changes made.");
  }
  return {
    dictionary: added ? {...original, enabled: true, data} : original,
    report: {added, skipped: input.length - added, revision: after.revision, enabled: enabled || added > 0}
  };
}

/** One-shot offline import. Never write from the long-lived headless settings reader or over a running window. */
export async function importDictionary(folder: string, input: unknown, options: {write?: boolean; enable?: boolean} = {}) {
  const file = path.join(folder, "config.json");
  const idle = () => {
    if (runningApps([folder]).length) throw new Error("Close Miteiru before importing into this profile.");
  };
  if (options.write) idle();
  // Only an initialized profile is a valid destination. A mistyped path must not silently make a second profile.
  const raw = fs.readFileSync(file, "utf8");
  let profile: unknown;
  try { profile = JSON.parse(raw); } catch { throw new Error("Cannot read the profile settings."); }
  if (!object(profile)) throw new Error("Invalid profile settings.");
  const {dictionary, report} = await planDictionaryImport(profile.userDictionary === undefined ? {} : profile.userDictionary, input, options.enable);
  if (!options.write || !report.added) return {...report, written: false};
  const lock = file + ".dictionary-import.lock";
  const handle = fs.openSync(lock, "wx", 0o600);
  const tmp = file + "." + randomUUID() + ".tmp";
  try {
    fs.writeFileSync(tmp, JSON.stringify({...profile, userDictionary: dictionary}, null, "\t") + "\n",
      {flag: "wx", mode: 0o600, flush: true});
    idle();
    if (fs.readFileSync(file, "utf8") !== raw) throw new Error("Profile changed during import. Try again.");
    fs.renameSync(tmp, file);
  } finally {
    fs.closeSync(handle);
    fs.rmSync(lock, {force: true});
    fs.rmSync(tmp, {force: true});
  }
  return {...report, written: true};
}
