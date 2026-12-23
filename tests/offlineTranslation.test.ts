import assert from "node:assert/strict";
import type {ChildProcessWithoutNullStreams} from "node:child_process";
import {EventEmitter} from "node:events";
import {homedir, platform} from "node:os";
import {join} from "node:path";
import {PassThrough} from "node:stream";
import {test} from "node:test";
import {setTimeout as delay} from "node:timers/promises";
import {createOfflineTranslator, registerOfflineTranslationHandlers} from "../main/handler/common/offlineTranslation";
import {dispatchInvoke, ipcMain} from "../renderer/platform/backend/shims/desktop";
import {translationPackId, TRANSLATION_PACK_ID} from "../renderer/utils/languagePacks";
import publishedJapanese from "../scripts/nmt/translation-pack.json";

const root = join(homedir(), ".miteiru", "translation", "en-ja");
const binary = join(root, platform() === "win32" ? "miteiru-translate.exe" : "miteiru-translate");

class FakeWorker extends EventEmitter {
  stdin = new PassThrough();
  stdout = new PassThrough();
  stderr = new PassThrough();
  killed = false;
  kill() { this.killed = true; }
  reply(value: unknown) { this.stdout.write(JSON.stringify(value) + "\r\n"); }
}

function setup(options: Parameters<typeof createOfflineTranslator>[0] = {}) {
  const workers: FakeWorker[] = [];
  const writes: string[] = [];
  const translator = createOfflineTranslator({
    getPacks: async () => [],
    fileExists: async () => true,
    spawnProcess: (program, args, opts) => {
      assert.equal(program, binary);
      assert.deepEqual(args, []);
      assert.deepEqual(opts, {cwd: root, windowsHide: true, stdio: "pipe"});
      const worker = new FakeWorker();
      worker.stdin.on("data", bytes => writes.push(bytes.toString()));
      workers.push(worker);
      return worker as unknown as ChildProcessWithoutNullStreams;
    },
    ...options
  });
  return {...translator, workers, writes};
}

test("offline IPC probes the fixed local files without starting a worker and rejects invalid input", async t => {
  const checked: string[] = [];
  const service = setup({fileExists: async path => {
    checked.push(path);
    return path !== join(root, "model", "source.spm");
  }});
  registerOfflineTranslationHandlers(service);
  t.after(() => {
    ipcMain.removeHandler("translation:offline-ready");
    ipcMain.removeHandler("translation:offline-info");
    ipcMain.removeHandler("translation:offline-warm");
    ipcMain.removeHandler("translation:offline-stop");
    ipcMain.removeHandler("translation:offline");
  });
  assert.equal(await dispatchInvoke("translation:offline-ready", []), false);
  assert.deepEqual(checked, [binary,
    ...["model.bin", "config.json", "source.spm", "shared_vocabulary.json"].map(file => join(root, "model", file))]);
  const probes = checked.length;
  for (const input of [null, "", "  ", 1, {text: "hello"}, "a".repeat(501), "x\0y"]) {
    await assert.rejects(dispatchInvoke("translation:offline", [input]), /500 characters/);
  }
  assert.equal(checked.length, probes);
  await assert.rejects(dispatchInvoke("translation:offline", ["Hello"]), /not installed/);
  assert.equal(service.workers.length, 0);
});

test("the managed pack takes precedence over a manual copy and must have the pinned digest", async () => {
  const dir = join(homedir(), "language-packs", "verified-pack");
  const pack = {id: TRANSLATION_PACK_ID, dir, state: "installed" as const, sha256: publishedJapanese.sha256, installedSha256: publishedJapanese.sha256};
  for (const bad of [{dir: null}, {dir: "relative"}, {installedSha256: "changed"},
    {state: "outdated" as const}, {state: "missing" as const}]) {
    const service = setup({getPacks: async () => [{...pack, ...bad}]});
    assert.equal(await service.ready(), false);
    await assert.rejects(service.warm(), /not installed/);
    assert.equal(service.workers.length, 0);
  }
  const worker = new FakeWorker();
  const service = setup({
    getPacks: async () => [pack],
    spawnProcess(program, args, opts) {
      const cwd = join(dir, "language-assets", "translation", "en-ja");
      assert.equal(opts.cwd, cwd);
      assert.equal(program, join(cwd, platform() === "win32" ? "miteiru-translate.exe" : "miteiru-translate"));
      assert.deepEqual(args, []);
      return worker as unknown as ChildProcessWithoutNullStreams;
    }
  });
  assert.deepEqual(await service.info(), {version: "v1", modelSha256: publishedJapanese.modelSha256});
  await service.warm();
  const stopped = service.shutdown();
  await delay(0);
  assert.equal(worker.stdin.writableEnded, true);
  worker.emit("close", 0);
  await stopped;
});

test("the Cantonese pack requires both tokenizers and never falls back to Japanese", async t => {
  const dir = join(homedir(), "preview");
  const cantoneseRoot = join(dir, "language-assets", "translation", "en-yue");
  const getPacks = async () => [{id: translationPackId("yue"), dir, state: "installed" as const, sha256: "pin", installedSha256: "pin"}];
  const incomplete = setup({language: "yue", getPacks, fileExists: async file => !file.endsWith("target.spm")});
  assert.equal(await incomplete.ready(), false);
  await assert.rejects(incomplete.translate("Hello"), /Cantonese.*not installed/);
  const ja = setup();
  const worker = new FakeWorker();
  const yue = setup({language: "yue", getPacks,
    spawnProcess(program, args, opts) {
      assert.equal(program, join(cantoneseRoot, platform() === "win32" ? "miteiru-translate.exe" : "miteiru-translate"));
      assert.equal(opts.cwd, cantoneseRoot);
      assert.deepEqual(args, ["--yue"]);
      return worker as unknown as ChildProcessWithoutNullStreams;
    },
  });
  registerOfflineTranslationHandlers(ja, yue);
  t.after(() => {
    worker.emit("close", 0);
    for (const suffix of ["-ready", "-info", "-warm", "-stop", ""]) ipcMain.removeHandler("translation:offline" + suffix);
  });
  assert.equal(await dispatchInvoke("translation:offline-ready", ["yue"]), true);
  assert.equal(await dispatchInvoke("translation:offline-ready", ["other"]), false);
  assert.equal(await dispatchInvoke("translation:offline-info", ["other"]), null);
  await assert.rejects(dispatchInvoke("translation:offline", ["Hello", "other"]), /unavailable/);
  await dispatchInvoke("translation:offline-warm", ["yue"]);
  const result = dispatchInvoke("translation:offline", ["Have you eaten?", "yue"]);
  await delay(0);
  worker.reply({translation: "食咗飯未呀？"});
  assert.equal(await result, "食咗飯未呀？");
  assert.equal(ja.workers.length, 0);
});

test("both Mandarin scripts share one pack but keep workers, script normalization and IPC isolated", async t => {
  const dir = join(homedir(), "language-packs", "mandarin");
  const getPacks = async () => [{id: translationPackId("zh-CN"), dir, state: "installed" as const, sha256: "pin", installedSha256: "pin"}];
  const fake = new Map<string, FakeWorker>();
  const create = (language: "zh-CN" | "zh-TW") => setup({language, getPacks,
    spawnProcess(_program, args, opts) {
      assert.equal(opts.cwd, join(dir, "language-assets", "translation", "en-zh"));
      assert.deepEqual(args, ["--" + language]);
      const worker = new FakeWorker();
      fake.set(language, worker);
      return worker as unknown as ChildProcessWithoutNullStreams;
    },
  });
  registerOfflineTranslationHandlers(setup(), setup({language: "yue"}), create("zh-CN"), create("zh-TW"));
  t.after(() => {
    for (const worker of fake.values()) worker.emit("close", 0);
    for (const suffix of ["-ready", "-info", "-warm", "-stop", ""]) ipcMain.removeHandler("translation:offline" + suffix);
  });
  for (const unknown of ["zh", "__proto__", "..", ["zh-CN"], "en-zh"]) {
    assert.equal(await dispatchInvoke("translation:offline-ready", [unknown]), false);
    await assert.rejects(dispatchInvoke("translation:offline", ["Hello", unknown]), /unavailable/);
  }
  const jobs = ["zh-CN", "zh-TW"].map(lang => dispatchInvoke("translation:offline", ["Where is my umbrella?", lang]));
  await delay(0);
  assert.equal(fake.size, 2);
  for (const worker of fake.values()) worker.reply({translation: "我的雨傘在哪里？"});
  assert.deepEqual(await Promise.all(jobs), ["我的雨伞在哪里？", "我的雨傘在哪裡？"]);
  const missing = setup({language: "zh-TW", getPacks: async () => [{...(await getPacks())[0], id: TRANSLATION_PACK_ID}]});
  assert.equal(await missing.ready(), false);
  await assert.rejects(missing.warm(), /Mandarin.*not installed/);
});

test("Traditional Mandarin keeps the trained Simplified decoder for correction rounds", async t => {
  const worker = new FakeWorker();
  const service = setup({
    language: "zh-TW",
    getPacks: async () => [{id: translationPackId("zh-CN"), dir: join(homedir(), "mandarin"),
      state: "installed", sha256: "pin", installedSha256: "pin", weightVersion: "r1-e4-10b53fc1"}],
    spawnProcess(_program, args) {
      assert.deepEqual(args, ["--zh-CN"]);
      return worker as unknown as ChildProcessWithoutNullStreams;
    },
  });
  t.after(() => { worker.emit("close", 0); });
  const result = service.translate("Global warming matters because penguins can die.");
  await delay(0);
  worker.reply({translation: "全球变暖是一个非常重要的问题，因为企鹅会死。"});
  assert.equal(await result, "全球變暖是一個非常重要的問題，因為企鵝會死。");
});

test("focus loads a single worker without sending text and the first request reuses it", async () => {
  const {warm, translate, workers, writes} = setup({idleMs: 20});
  await Promise.all([warm(), warm()]);
  assert.equal(workers.length, 1);
  assert.deepEqual(writes, []);
  const answer = translate("Hello");
  await delay(0);
  workers[0].reply({translation: "こんにちは"});
  assert.equal(await answer, "こんにちは");
  assert.equal(workers.length, 1);
  await delay(50);
  assert.equal(workers[0].stdin.writableEnded, true);
  workers[0].emit("close", 0);
});

test("one worker receives serialized JSON on stdin, decodes split UTF-8 and exits when idle", async () => {
  const {ready, translate, workers, writes} = setup({idleMs: 20});
  assert.equal(await ready(), true);
  assert.equal(workers.length, 0);
  const sentence = 'Hello "Sam"\n& echo %PATH%';
  const first = translate(sentence);
  const next = translate("x".repeat(500));
  await delay(0);
  assert.deepEqual(writes, [JSON.stringify({text: sentence}) + "\n"]);
  const worker = workers[0];
  const line = Buffer.from('{"translation":"こんにちは"}\r\n');
  worker.stdout.write(line.subarray(0, 18));
  worker.stdout.write(line.subarray(18));
  assert.equal(await first, "こんにちは");
  await delay(0);
  assert.equal(writes.length, 2);
  assert.equal(workers.length, 1);
  worker.reply({translation: "次です。"});
  assert.equal(await next, "次です。");
  assert.equal(worker.killed, false);
  await delay(50);
  assert.equal(worker.stdin.writableEnded, true);
  worker.emit("close", 0);
  assert.equal(worker.killed, false);
});

test("a timeout allows the next request to start fresh and ignores late process events", async () => {
  const {translate, workers} = setup({timeoutMs: 35});
  const first = translate("First");
  const second = translate("Second");
  await assert.rejects(first, /timed out/);
  await delay(0);
  assert.equal(workers[0].stdin.writableEnded, true);
  assert.equal(workers[0].killed, true);
  workers[0].reply({translation: "一"});
  workers[0].emit("close", 1);
  workers[1].reply({translation: "二"});
  assert.equal(await second, "二");
  workers[1].emit("close", 0);
});

test("a reported error can be retried, and malformed output, pipe failures and exits release the queue", async () => {
  const {translate, workers} = setup();
  const invalid = translate("Hello");
  await delay(0);
  workers[0].reply({error: "Model unavailable"});
  await assert.rejects(invalid, /Model unavailable/);
  const retry = translate("Hello");
  await delay(0);
  workers[0].stdout.write("bad JSON\n");
  await assert.rejects(retry, /Invalid response/);
  assert.equal(workers[0].killed, true);
  const broken = translate("Hello");
  await delay(0);
  workers[1].stdin.emit("error", new Error("EPIPE"));
  await assert.rejects(broken, /EPIPE/);
  const exit = translate("Hello");
  await delay(0);
  workers[2].emit("close", 1);
  await assert.rejects(exit, /exited/);
  assert.equal(workers[2].killed, false);
});
