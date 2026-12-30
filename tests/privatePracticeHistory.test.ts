import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import * as fs from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {
  createPracticeHistory, registerPracticeHistory, type PrivatePracticeInput, type PrivatePracticeRecord
} from "../main/practice/history";
import {dispatchInvoke, ipcMain, setEventSink} from "../renderer/platform/backend/shims/desktop";
import * as workerFiles from "../renderer/platform/backend/shims/fsImpl";
import {setSys} from "../renderer/platform/backend/sys";
import {initRuntime, runtime} from "../renderer/platform/backend/shims/runtime";
import {parsePracticeFeedback, parseWordMap} from "../renderer/utils/translationPractice";

const lang = "ja";
const generated: PrivatePracticeInput = {
  lang, toEnglish: false, level: "Beginner", type: "generate", sentence: "Two foxes ran."
};
const words = [{source: "foxes", replacement: "狐", gloss: "fox", reading: "きつね"}];
const map: PrivatePracticeInput = {
  ...generated, type: "map",
  feedback: parseWordMap(JSON.stringify({translation: "狐が二匹走った。", words}), generated.sentence)
};
function wordMap(gloss: string): PrivatePracticeInput {
  return {...map, feedback: {...map.feedback, words: map.feedback.words.map(w => ({...w, gloss}))}};
}
function review(attempt: string, explanation = "Use the past tense."): PrivatePracticeInput {
  return {...generated, type: "check", feedback: parsePracticeFeedback(JSON.stringify({
    correct: false, translation: "狐が二匹走った。", explanation, words,
    changes: [{source: "ran", original: attempt, replacement: "走った", kind: "grammar", explanation}]
  }), generated.sentence, attempt)};
}

async function profile(run: (directory: string, file: string) => Promise<void>) {
  const directory = await fs.mkdtemp(join(tmpdir(), "miteiru-history-"));
  try { await run(directory, join(directory, "practice-history.json")); }
  finally {
    for (const name of await fs.readdir(directory)) await fs.unlink(join(directory, name));
    await fs.rmdir(directory);
  }
}
const open = (directory: string) => createPracticeHistory(directory, () => {});
const corrupt = {message: "Cannot read private practice history."};

test("private Practice IPC is lazy, broadcasts no content and reopens every saved result without touching settings", () =>
  profile(async (directory, file) => {
    const settings = join(directory, "config.json");
    await fs.writeFile(settings, '{"practice":{"inbox":[{"id":"unchanged"}]}}');
    const saved = {...runtime};
    const events: unknown[] = [];
    const invoke = (action: string, ...args: unknown[]) => dispatchInvoke("practice-history:" + action, args);
    initRuntime({...saved, userData: directory});
    setEventSink((name, args) => events.push([name, args]));
    try {
      const writer = registerPracticeHistory();
      await writer.drain();
      assert.equal(await invoke("check"), true);
      assert.deepEqual(await invoke("list", lang), []);
      assert.deepEqual(await fs.readdir(directory), ["config.json"]);
      const original = await invoke("save", generated) as PrivatePracticeRecord;
      assert.equal(original.generated, true);
      assert.deepEqual(original.tries, []);
      assert.deepEqual(await open(directory).list(lang), [original]);
      const withMap = await invoke("save", {...map, id: original.id}) as PrivatePracticeRecord;
      const answer = review("走る");
      const latest = await invoke("save", {...answer, id: original.id}) as PrivatePracticeRecord;
      assert.deepEqual(await invoke("list", "yue"), []);
      assert.equal(latest.id, original.id);
      assert.deepEqual(latest.tries[0].feedback, answer.feedback);
      assert.deepEqual(latest.map, map.feedback);
      await assert.rejects(invoke("remove", original.id, withMap.updatedAt), /changed/);
      await writer.drain();
      assert.deepEqual(await open(directory).list(lang), [latest]);
      if (process.platform !== "win32") assert.equal((await fs.stat(file)).mode & 0o777, 0o600);
      assert.equal(await invoke("remove", original.id, latest.updatedAt), true);
      assert.deepEqual(await open(directory).list(lang), []);
      assert.deepEqual(events, Array(4).fill(["practice-history:changed", []]));
      assert.equal(await fs.readFile(settings, "utf8"), '{"practice":{"inbox":[{"id":"unchanged"}]}}');
    } finally {
      for (const channel of ["list", "check", "save", "remove", "recover"]) ipcMain.removeHandler("practice-history:" + channel);
      setEventSink(() => {});
      initRuntime(saved);
    }
  }));

test("concurrent requests, lost acknowledgements and identical cache hits do not duplicate a row or try", () =>
  profile(async directory => {
    let notices = 0;
    const history = createPracticeHistory(directory, () => { notices++; });
    const [a, b, c] = await Promise.all([history.save(review("一")), history.save(review("二")), history.save(review("一"))]);
    assert.equal(a.id, b.id);
    assert.deepEqual(c, b);
    assert.deepEqual(b.tries.map(t => t.attempt), ["一", "二"]);
    const reordered = review("一");
    reordered.feedback = {...reordered.feedback, words: reordered.feedback.words.map(w =>
      ({gloss: w.gloss, reading: w.reading, replacement: w.replacement, source: w.source}))};
    assert.deepEqual(await open(directory).save(reordered), b);
    const mapped = await history.save(map);
    assert.deepEqual(await history.save(map), mapped);
    assert.equal(notices, 3);
    const updated = await history.save(review("二", "A different review."));
    assert.equal(updated.tries.length, 3);
    updated.tries.length = 0;
    assert.equal((await history.list(lang))[0].tries.length, 3);
    const other = await history.save({...generated, toEnglish: true});
    const second = await history.save({...generated, lang: "vi"});
    assert.notEqual(other.id, b.id);
    assert.deepEqual((await history.list(lang)).map(row => row.id), [other.id, b.id]);
    assert.deepEqual(await history.list("vi"), [second]);
    await assert.rejects(history.save({...generated, id: other.id}), /changed/);
  }));

test("a v1 single map reopens unchanged, preserves every subsequent map and deduplicates earlier replays", () =>
  profile(async (directory, file) => {
    const legacy: PrivatePracticeRecord = {
      id: randomUUID(), lang, toEnglish: false, level: "Beginner", sentence: generated.sentence,
      createdAt: 1, updatedAt: 1, generated: false, tries: [], map: map.feedback
    };
    const original = JSON.stringify({version: 1, records: [legacy]});
    await fs.writeFile(file, original);
    let changes = 0;
    const history = createPracticeHistory(directory, () => { changes++; });
    assert.deepEqual(await history.list(lang), [legacy]);
    assert.deepEqual(await history.save(map), legacy);
    assert.equal(await fs.readFile(file, "utf8"), original);
    const inputs = Array.from({length: 12}, (_, i) => wordMap("gloss " + i));
    const results = await Promise.all(inputs.map(input => history.save({...input, id: legacy.id})));
    const current = results.at(-1);
    assert.equal(current.id, legacy.id);
    assert.deepEqual(current.earlierMaps, [legacy.map, ...inputs.slice(0, -1).map(input => input.feedback)]);
    assert.deepEqual(current.map, inputs.at(-1).feedback);
    assert.deepEqual(current.tries, []);
    const before = await fs.readFile(file);
    const replay = wordMap("gloss 4");
    replay.feedback.words = replay.feedback.words.map(({gloss, reading, source, replacement}) =>
      ({reading, replacement, source, gloss}));
    for (const input of [map, replay, inputs.at(-1)]) assert.deepEqual(await history.save(input), current);
    assert.equal(changes, 12);
    assert.deepEqual(await fs.readFile(file), before);
    assert.deepEqual(await open(directory).list(lang), [current]);
    current.earlierMaps[0].words[0].gloss = "edited in renderer";
    assert.equal((await history.list(lang))[0].earlierMaps[0].words[0].gloss, "fox");
  }));

test("generating a previously studied sentence reuses its record without losing maps or attempts", () =>
  profile(async directory => {
    const history = open(directory);
    const first = await history.save(map);
    assert.equal(Object.hasOwn(first, "earlierMaps"), false);
    await history.save(wordMap("foxes"));
    const checked = await history.save(review("一"));
    const result = await history.save({...generated, level: "Advanced"});
    assert.deepEqual(result, {...checked, generated: true, updatedAt: result.updatedAt});
    assert.equal(result.id, first.id);
    assert.equal(result.updatedAt > checked.updatedAt, true);
    assert.deepEqual(await history.save(generated), result);
    assert.deepEqual(await open(directory).list(lang), [result]);
  }));

test("a damaged historical map blocks the whole file instead of dropping private data", () =>
  profile(async (directory, file) => {
    const initial = await open(directory).save(map);
    for (const row of [
      {...initial, earlierMaps: [review("一").feedback]},
      {...initial, earlierMaps: [{...map.feedback, sentence: "Another."}]},
      {...initial, earlierMaps: [map.feedback], map: undefined},
      {...initial, earlierMaps: "invalid"}
    ]) {
      const raw = JSON.stringify({version: 1, records: [row]});
      await fs.writeFile(file, raw);
      const history = open(directory);
      await assert.rejects(history.list(lang), corrupt);
      await assert.rejects(history.save(wordMap("foxes")), corrupt);
      assert.equal(await fs.readFile(file, "utf8"), raw);
    }
  }));

test("ten attempts stay intact, including through exact replay and map work", () =>
  profile(async directory => {
    const history = open(directory);
    const rows = await Promise.all(Array.from({length: 10}, (_, i) => history.save(review(String(i)))));
    const latest = rows[9];
    assert.equal(latest.tries.length, 10);
    await assert.rejects(history.check(latest.id), /10 reviews/);
    const key = {lang, toEnglish: false, sentence: latest.sentence};
    await assert.rejects(history.check(undefined, "check", key), /10 reviews/);
    assert.equal(await history.check(undefined, "check", {...key, toEnglish: true}), true);
    assert.equal(await history.check(undefined, "map", key), true);
    await assert.rejects(history.check(latest.id, "check", {...key, sentence: "Changed."}), /changed/);
    await assert.rejects(history.save(review("11")), /10 reviews/);
    assert.deepEqual(await history.save(review("0")), latest);
    assert.equal(await history.check(latest.id, "map"), true);
    const mapped = await history.save({...map, id: latest.id});
    assert.equal(mapped.tries.length, 10);
    assert.deepEqual((await history.save(wordMap("foxes"))).tries, mapped.tries);
  }));

test("a deleted ID never restores old work or attaches a late save to a replacement row", () =>
  profile(async directory => {
    const history = open(directory);
    await history.save(map);
    await history.save(wordMap("foxes"));
    const deleted = await history.save(review("一"));
    await history.remove(deleted.id, deleted.updatedAt);
    const key = {lang, toEnglish: false, sentence: deleted.sentence};
    await assert.rejects(history.check(deleted.id, "map", key), /removed/);
    await assert.rejects(history.save({...map, id: deleted.id}), /removed/);
    assert.deepEqual(await open(directory).list(lang), []);
    const late = await history.save(review("二"));
    assert.notEqual(late.id, deleted.id);
    assert.equal(late.tries.length, 1);
    assert.equal(late.map, undefined);
    assert.equal(late.earlierMaps, undefined);
    await assert.rejects(history.check(deleted.id, "check", key), /removed/);
    await assert.rejects(history.save({...review("三"), id: deleted.id}), /removed/);
    await assert.rejects(history.save({...review("二"), id: deleted.id}, true), /removed/);
    await assert.rejects(history.save({...review("三"), id: deleted.id}, true), /removed/);
    await assert.rejects(history.remove(deleted.id, deleted.updatedAt), /removed/);
    assert.deepEqual(await open(directory).list(lang), [late]);
  }));

test("an in-flight result after removal creates a new row and only its own exact replay can reuse it", () =>
  profile(async directory => {
    const history = open(directory);
    await history.save(map);
    await history.save(wordMap("foxes"));
    const old = await history.save(review("一"));
    const fresh = {...wordMap("two foxes"), id: old.id};
    await assert.rejects(history.save(fresh, true), /removed/);
    await assert.rejects(history.save(map, true), /removed/);
    await history.remove(old.id, old.updatedAt);
    await assert.rejects(history.save({...fresh, id: randomUUID()}, true), /removed/);
    await assert.rejects(open(directory).save(fresh, true), /removed/);
    const successor = await history.save(fresh, true);
    assert.notEqual(successor.id, old.id);
    assert.deepEqual(successor.map, fresh.feedback);
    assert.equal(successor.earlierMaps, undefined);
    assert.deepEqual(successor.tries, []);
    assert.deepEqual(await history.save(fresh, true), successor);
    await assert.rejects(history.save({...map, id: old.id}, true), /removed/);
    await assert.rejects(history.save(fresh), /removed/);
    const added = wordMap("another map");
    await history.save(added);
    const extended = await history.save(review("二"));
    assert.deepEqual(await history.save(fresh, true), extended);
    await assert.rejects(history.save({...added, id: old.id}, true), /removed/);
    await assert.rejects(history.save({...review("二"), id: old.id}, true), /removed/);
    await history.remove(extended.id, extended.updatedAt);
    await assert.rejects(history.save(fresh, true), /removed/);
    assert.deepEqual(await open(directory).list(lang), []);
  }));

test("invalid fields and broken or mismatched links are rejected before writing", () =>
  profile(async directory => {
    const history = open(directory);
    const good = review("狐");
    const broken = {...good.feedback, words: [{...good.feedback.words[0], source: [{start: -1, end: 5}]}]};
    for (const bad of [{...generated, lang: "unknown"}, {...good, sentence: "Other."}, {...good, feedback: broken},
      {...generated, sentence: " "}, {...good, feedback: undefined}, {...good, type: "map"}, {...map, type: "check"},
      {...map, feedback: {...map.feedback, words: []}}, {...good, feedback: {...good.feedback, secret: "unused"}}]) {
      await assert.rejects(history.save(bad as PrivatePracticeInput), /Invalid private practice result/);
    }
    assert.deepEqual(await fs.readdir(directory), []);
  }));


test("corruption fails closed with no content in errors and recovery sets aside the exact original bytes", () =>
  profile(async (directory, file) => {
    const history = open(directory);
    for (const data of [Buffer.from('{"version":1,"records":[{"secret":"DO NOT PRINT"}]}'),
      Buffer.from('{"invalid":"DO NOT PRINT"'), Buffer.from([0xc0, 0xaf]), Buffer.alloc(0)]) {
      await fs.writeFile(file, data);
      await assert.rejects(history.check(), corrupt);
      await assert.rejects(history.list(lang), corrupt);
      await assert.rejects(history.save(generated), corrupt);
      assert.deepEqual(await fs.readFile(file), data);
      assert.equal(await history.recover(), true);
      assert.deepEqual(await history.list(lang), []);
      const backups = await fs.readdir(directory);
      assert.ok(backups.every(path => path.startsWith("practice-history.json.corrupt-")));
      assert.ok((await Promise.all(backups.map(path => fs.readFile(join(directory, path))))).some(bytes => data.equals(bytes)));
    }
    assert.equal((await fs.readdir(directory)).length, 4);
    const fresh = await history.save(generated);
    await assert.rejects(history.recover(), /Cannot set aside/);
    assert.deepEqual(await open(directory).list(lang), [fresh]);
  }));

test("a stale recovery prompt cannot set aside a repaired file", () =>
  profile(async (directory, file) => {
    const history = open(directory);
    await fs.writeFile(file, "bad");
    await assert.rejects(history.list(lang), corrupt);
    await fs.writeFile(file, '{"version":1,"records":[]}');
    await assert.rejects(history.recover(), /Cannot set aside/);
    assert.deepEqual(await fs.readdir(directory), ["practice-history.json"]);
    assert.deepEqual(await history.list(lang), []);
  }));

test("an atomic replacement failure leaves disk and memory unchanged and a free retry saves once", () =>
  profile(async (directory, file) => {
    const original = await open(directory).save(generated);
    const before = await fs.readFile(file);
    let fail = true;
    let notices = 0;
    const history = createPracticeHistory(directory, () => { notices++; throw new Error("closed"); }, {
      ...fs,
      rename: async (from, to) => {
        if (fail) throw new Error("DO NOT PRINT");
        await fs.rename(from, to);
      }
    });
    const paid = {...review("一"), id: original.id};
    await assert.rejects(history.save(paid), {message: "Cannot save private practice history. Check available storage and try again."});
    assert.deepEqual(await history.list(lang), [original]);
    assert.deepEqual(await fs.readFile(file), before);
    assert.deepEqual(await fs.readdir(directory), ["practice-history.json"]);
    assert.equal(notices, 0);
    fail = false;
    const saved = await history.save(paid);
    assert.deepEqual(await history.save(paid), saved);
    assert.equal(notices, 1);
    assert.deepEqual(await open(directory).list(lang), [saved]);
  }));

test("quit drain includes work queued while an atomic save is pending", () =>
  profile(async directory => {
    let release: () => void;
    let entered: () => void;
    const paused = new Promise<void>(resolve => { release = resolve; });
    const ready = new Promise<void>(resolve => { entered = resolve; });
    const history = createPracticeHistory(directory, () => {}, {
      ...fs, rename: async (from, to) => { entered(); await paused; await fs.rename(from, to); }
    });
    const first = history.save(generated);
    await ready;
    let finished = false;
    const drained = history.drain().then(() => { finished = true; });
    const second = history.save(review("二"));
    await Promise.resolve();
    assert.equal(finished, false);
    release();
    await drained;
    const loaded = await open(directory).list(lang);
    assert.deepEqual(loaded, [await second]);
    assert.equal((await first).id, loaded[0].id);
  }));

test("capacity is measured in UTF-8 bytes and the reserve only admits updates to existing records", () =>
  profile(async (directory, file) => {
    const row = await open(directory).save(generated);
    const doc = await fs.readFile(file);
    const pad = async (mib: number) => {
      await fs.writeFile(file, doc);
      await fs.appendFile(file, Buffer.alloc(mib * 1024 * 1024 - doc.length, 32));
    };
    await pad(32);
    const history = open(directory);
    await assert.rejects(history.check(), /full/);
    await assert.rejects(history.check(randomUUID()), /removed/);
    await assert.rejects(history.save({...generated, sentence: "Another."}), /full/);
    assert.equal(await history.check(row.id), true);
    assert.equal(await history.check(undefined, "check", {lang, toEnglish: false, sentence: row.sentence}), true);
    assert.equal((await history.save({...review("三"), id: row.id})).tries.length, 1);
    await pad(40);
    await assert.rejects(history.check(row.id), /full/);
    await assert.rejects(history.save({...review("四"), id: row.id}), /full/);
    assert.deepEqual(await history.save(generated), row);
    assert.equal(await history.remove(row.id, row.updatedAt), true);
    assert.deepEqual(await history.list(lang), []);
  }));

test("Tauri worker writes a private temporary file and rejects symlinks or access failures without moving them", async () => {
  const files = new Map<string, Uint8Array>();
  const names: string[] = [];
  const file = join("synthetic", "practice-history.json");
  let link = false;
  let deny = false;
  setSys(async (command, args) => {
    names.push(command);
    const path = args.path as string;
    const bytes = files.get(path);
    switch (command) {
      case "fs_stat":
        if (deny) throw "EACCES: private details";
        return bytes ? {isFile: true, isSymbolicLink: link, size: bytes.byteLength, mtimeMs: 1} : null;
      case "fs_write_text":
        assert.notEqual(path, file);
        assert.ok(path.startsWith(file + ".") && path.endsWith(".tmp"));
        assert.equal(args.mode, 0o600);
        assert.equal(args.append, false);
        files.set(path, new TextEncoder().encode(args.text as string));
        break;
      case "fs_rename":
        files.set(args.to as string, files.get(args.from as string));
        files.delete(args.from as string);
        break;
      case "fs_read_bytes": return bytes.buffer;
      default: throw new Error("Unexpected backend call");
    }
  });
  const start = () => createPracticeHistory("synthetic", () => {},
    workerFiles as unknown as Parameters<typeof createPracticeHistory>[2]);
  const row = await start().save(review("走っています"));
  assert.deepEqual([...files.keys()], [file]);
  assert.deepEqual(await start().list(lang), [row]);
  assert.equal(names.filter(name => name === "fs_rename").length, 1);
  for (const mode of ["link", "denied"]) {
    const history = start();
    link = mode === "link";
    deny = mode === "denied";
    await assert.rejects(history.check(), {message: "Cannot open private practice history. Check file access and try again."});
    await assert.rejects(history.recover(), /Cannot set aside/);
  }
  assert.equal(names.filter(name => name === "fs_rename").length, 1);
});
