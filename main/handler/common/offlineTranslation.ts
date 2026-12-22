import {spawn, type ChildProcessWithoutNullStreams, type SpawnOptionsWithoutStdio} from "node:child_process";
import {stat} from "node:fs/promises";
import {homedir, platform} from "node:os";
import {isAbsolute, join} from "node:path";
import {ipcMain} from "../../../renderer/platform/backend/shims/desktop";
import {sys} from "../../../renderer/platform/backend/sys";
import {TRANSLATION_PACK_ID, type LanguagePack} from "../../../renderer/utils/languagePacks";

type Worker = ChildProcessWithoutNullStreams;
type InstalledPack = Pick<LanguagePack, "id" | "dir" | "state" | "installedSha256" | "sha256">;
interface Options {
  spawnProcess?: (program: string, args: string[], options: SpawnOptionsWithoutStdio) => Worker;
  fileExists?: (path: string) => Promise<boolean>;
  getPacks?: () => Promise<InstalledPack[]>;
  idleMs?: number;
  timeoutMs?: number;
}

export function createOfflineTranslator({
  spawnProcess = spawn,
  fileExists = path => stat(path).then(info => info.isFile(), () => false),
  getPacks = async () => (await sys("langpack_status")).packs,
  idleMs = 45_000,
  timeoutMs = 15_000
}: Options = {}) {
  const windows = platform() === "win32";
  const modelFiles = ["model.bin", "config.json", "source.spm", "shared_vocabulary.json"];
  async function installation() {
    // Rust owns the catalog, validates the pinned executable and selects the install directory.
    // A missing managed pack must stay removed even if an old development build is in the home folder.
    const pack = (await getPacks()).find(item => item.id === TRANSLATION_PACK_ID);
    if (pack && (pack.state !== "installed" || !pack.dir || !isAbsolute(pack.dir)
      || !pack.sha256 || pack.installedSha256 !== pack.sha256)) return;
    const root = pack?.dir ? join(pack.dir, "language-assets", "translation", "en-ja")
      : join(homedir(), ".miteiru", "translation", "en-ja");
    const program = join(root, windows ? "miteiru-translate.exe" : "miteiru-translate");
    const files = [program, ...modelFiles.map(file => join(root, "model", file))];
    if (isAbsolute(root) && (await Promise.all(files.map(fileExists))).every(Boolean)) return {root, program};
  }
  const ready = async () => Boolean(await installation());

  let worker: Worker | undefined;
  let timer: ReturnType<typeof setTimeout>;
  let pending: {resolve: (value: string) => void; reject: (error: Error) => void} | undefined;

  function release(child: Worker, error?: Error) {
    if (child !== worker) return false; // A late exit must not cancel the replacement.
    clearTimeout(timer);
    worker = undefined;
    pending?.reject(error ?? new Error("The offline translator stopped."));
    pending = undefined;
    return true;
  }

  function stop(child: Worker, error?: Error) {
    if (!release(child, error)) return;
    // Closing stdin allows an idle worker to exit cleanly.
    child.stdin.end();
    if (error) {
      child.kill();
    } else {
      const fallback = setTimeout(() => child.kill(), 1_000);
      child.once("close", () => clearTimeout(fallback));
    }
  }

  function start({root, program}: {root: string; program: string}) {
    const child = spawnProcess(program, [], {cwd: root, windowsHide: true, stdio: "pipe"});
    worker = child;
    const fail = (error: Error) => stop(child, error);
    child.on("error", fail);
    child.stdin.on("error", fail);
    child.stdout.on("error", fail);
    child.stderr.resume();
    child.once("close", () => release(child, new Error("The offline translator exited. Check your installation.")));

    let buffer = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      if (child !== worker) return;
      buffer += chunk;
      const invalid = () => fail(new Error("Invalid response from the offline translator."));
      if (!pending || buffer.length > 32_768) return invalid();
      const end = buffer.indexOf("\n");
      if (end < 0) return;
      if (end !== buffer.length - 1) return invalid();
      let reply: {translation?: unknown; error?: unknown};
      try {
        reply = JSON.parse(buffer);
      } catch {
        return invalid();
      }
      buffer = "";
      if (typeof reply?.error === "string" && reply.error) pending.reject(new Error(reply.error));
      else if (typeof reply?.translation === "string" && reply.translation.trim()) pending.resolve(reply.translation.trim());
      else return invalid();
      pending = undefined;
      clearTimeout(timer);
      timer = setTimeout(() => stop(child), idleMs);
    });
    return child;
  }

  async function run(text?: string) {
    if (!worker) {
      const location = await installation();
      if (!location) throw new Error("The offline English to Japanese translator is not installed.");
      worker = start(location);
    }
    const child = worker;
    clearTimeout(timer);
    if (text === undefined) {
      timer = setTimeout(() => stop(child), idleMs);
      return "";
    }
    return new Promise<string>((resolve, reject) => {
      pending = {resolve, reject};
      timer = setTimeout(() => stop(child, new Error("Offline translation timed out.")), timeoutMs);
      try {
        child.stdin.write(JSON.stringify({text}) + "\n", error => {
          if (error) stop(child, error);
        });
      } catch (error) {
        stop(child, error as Error);
      }
    });
  }

  // The worker returns one JSON line per input, without request IDs. Keep one request in flight.
  let queue = Promise.resolve();
  function enqueue(text?: string) {
    const result = queue.then(() => run(text));
    queue = result.then(() => undefined, () => undefined);
    return result;
  }
  async function translate(input: unknown) {
    if (typeof input !== "string" || !input.trim() || input.length > 500 || input.includes("\0")) {
      throw new Error("Enter an English sentence of up to 500 characters.");
    }
    return enqueue(input.trim());
  }
  function shutdown() {
    queue = queue.then(async () => {
      const child = worker;
      if (!child) return;
      // Windows holds a lock on the executable until the process has exited.
      await new Promise<void>(resolve => {
        const timeout = setTimeout(resolve, 2000);
        child.once("close", () => { clearTimeout(timeout); resolve(); });
        stop(child);
      });
    });
    return queue;
  }
  return {ready, translate, warm: () => enqueue(), shutdown};
}

export function registerOfflineTranslationHandlers(translator = createOfflineTranslator()) {
  ipcMain.handle("translation:offline-ready", translator.ready);
  ipcMain.handle("translation:offline-warm", () => translator.warm());
  ipcMain.handle("translation:offline-stop", () => translator.shutdown());
  ipcMain.handle("translation:offline", (_event, text) => translator.translate(text));
}
