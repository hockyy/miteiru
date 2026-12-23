import {spawn, type ChildProcessWithoutNullStreams, type SpawnOptionsWithoutStdio} from "node:child_process";
import {readFile, stat} from "node:fs/promises";
import {homedir, platform} from "node:os";
import {isAbsolute, join} from "node:path";
import {convertOpencc} from "#miteiru/opencc";
import {ipcMain} from "../../../renderer/platform/backend/shims/desktop";
import {sys} from "../../../renderer/platform/backend/sys";
import {translationPackId, TRANSLATION_PACK_ID, type LanguagePack} from "../../../renderer/utils/languagePacks";
import publishedJapanese from "../../../scripts/nmt/translation-pack.json";

type Worker = ChildProcessWithoutNullStreams;
type InstalledPack = Pick<LanguagePack, "id" | "dir" | "state" | "installedSha256" | "sha256" | "weightVersion">;
interface Options {
  language?: "ja" | "yue" | "zh-CN" | "zh-TW";
  spawnProcess?: (program: string, args: string[], options: SpawnOptionsWithoutStdio) => Worker;
  fileExists?: (path: string) => Promise<boolean>;
  getPacks?: () => Promise<InstalledPack[]>;
  idleMs?: number;
  timeoutMs?: number;
}

export function createOfflineTranslator({
  language = "ja",
  spawnProcess = spawn,
  fileExists = path => stat(path).then(info => info.isFile(), () => false),
  getPacks = async () => (await sys("langpack_status")).packs,
  idleMs = 45_000,
  timeoutMs = 15_000
}: Options = {}) {
  const windows = platform() === "win32";
  const target = language === "zh-TW" ? "zh-CN" : language;
  const pair = target === "ja" ? "en-ja" : target === "yue" ? "en-yue" : "en-zh";
  const name = target === "ja" ? "Japanese" : target === "yue" ? "Cantonese" : "Mandarin";
  const executable = windows ? "miteiru-translate.exe" : "miteiru-translate";
  const modelFiles = ["model.bin", "config.json", "source.spm", "shared_vocabulary.json"];
  if (target !== "ja") modelFiles.push("target.spm", "weights.json");
  async function installation() {
    // Rust owns the catalog, validates the pinned executable and selects the install directory.
    // A missing managed pack must stay removed even if an old development build is in the home folder.
    const catalog = await getPacks();
    const pack = catalog.find(item => item.id === translationPackId(target));
    if (!pack && catalog.some(item => item.id === TRANSLATION_PACK_ID)) return;
    if (pack && (pack.state !== "installed" || !pack.dir || !isAbsolute(pack.dir)
      || !pack.sha256 || pack.installedSha256 !== pack.sha256)) return;
    const root = pack?.dir ? join(pack.dir, "language-assets", "translation", pair)
      : join(homedir(), ".miteiru", "translation", pair);
    if (!isAbsolute(root)) return;
    const program = join(root, executable);
    const files = [program, ...modelFiles.map(file => join(root, "model", file))];
    if ((await Promise.all(files.map(fileExists))).every(Boolean)) return {root, program, pack};
  }
  const ready = async () => Boolean(await installation());
  async function info() {
    const runtime = await installation();
    if (!runtime) return null;
    // The published v1 archive predates weights.json. Match its exact archive digest.
    if (target === "ja" && runtime.pack?.sha256 === publishedJapanese.sha256) {
      const {version, modelSha256} = publishedJapanese;
      return {version, modelSha256};
    }
    try {
      const data = JSON.parse(await readFile(join(runtime.root, "model", "weights.json"), "utf8"));
      if (data.schemaVersion === 1 && data.source === "en" && data.target === target
        && typeof data.version === "string" && /^[a-z0-9.-]{1,48}$/.test(data.version)
        && typeof data.modelSha256 === "string" && /^[a-f0-9]{64}$/.test(data.modelSha256)) {
        return {version: data.version, modelSha256: data.modelSha256};
      }
    } catch { /* Older manual installs have no metadata. */ }
    return null;
  }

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

  function start({root, program, pack}: {root: string; program: string; pack?: InstalledPack}) {
    // Mandarin repair rounds train only cmn_Hans. Decode with that token for
    // both scripts so switching to Traditional cannot change the meaning.
    const decoder = language === "zh-TW" && /^r\d+-e\d+-/.test(pack?.weightVersion ?? "") ? "zh-CN" : language;
    const child = spawnProcess(program, decoder === "ja" ? [] : ["--" + decoder], {cwd: root, windowsHide: true, stdio: "pipe"});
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
      if (!location) throw new Error(`The offline English to ${name} translator is not installed.`);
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
    const text = await enqueue(input.trim());
    // The Mandarin model can mix scripts even with its per-script language token.
    if (target === "zh-CN") return (await convertOpencc(language === "zh-TW" ? "s2tw" : "t2s", [text]))[0];
    return text;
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
  return {ready, info, translate, warm: () => enqueue(), shutdown};
}

export function registerOfflineTranslationHandlers(
  translator = createOfflineTranslator(),
  cantonese = createOfflineTranslator({language: "yue"}),
  simplified = createOfflineTranslator({language: "zh-CN"}),
  traditional = createOfflineTranslator({language: "zh-TW"}),
) {
  // Only select from known workers. No IPC argument is ever part of a path.
  const select = (lang: unknown) => lang === "yue" ? cantonese :
    lang === "zh-CN" ? simplified : lang === "zh-TW" ? traditional :
    lang === undefined || lang === "ja" ? translator : undefined;
  ipcMain.handle("translation:offline-ready", (_event, lang) => select(lang)?.ready() ?? false);
  ipcMain.handle("translation:offline-info", (_event, lang) => select(lang)?.info() ?? null);
  ipcMain.handle("translation:offline-warm", (_event, lang) => select(lang)?.warm());
  ipcMain.handle("translation:offline-stop", (_event, lang) => select(lang)?.shutdown());
  ipcMain.handle("translation:offline", (_event, text, lang) => {
    const worker = select(lang);
    if (!worker) throw new Error("Offline translation is unavailable for this language.");
    return worker.translate(text);
  });
}
