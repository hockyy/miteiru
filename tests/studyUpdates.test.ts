import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {stageStudyUpdates} from "../scripts/data/stageStudyUpdates";
import {writeTable} from "../scripts/data/writeTable";

test("the desktop registers and grants the language pack commands used by the webview", () => {
  const read = (file: string) => fs.readFileSync(path.join(__dirname, "../src-tauri", file), "utf8");
  const handlers = Array.from(read("src/lib.rs").matchAll(/::(langpack_\w+)\s*,/g), match => match[1]);
  assert.ok(handlers.includes("langpack_note"));
  const commands = read("build.rs");
  const grants = read("permissions/app-commands.toml");
  for (const handler of handlers) {
    assert.ok(commands.includes(`"${handler}"`), `Missing Tauri manifest command ${handler}`);
    const permission = "allow-" + handler.replaceAll("_", "-");
    assert.ok(grants.includes(`"${permission}"`), `Missing app-commands grant ${permission}`);
  }
});

test("staging validates bytes and revisions, then emits just the updated pack with a versioned name", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "miteiru-stage-"));
  try {
    const previous = path.join(dir, "language-packs.json");
    const current = path.join(dir, "study-packs.json");
    const output = path.join(dir, "ready");
    const packs = ["spoken", "notes-ja", "notes-yue", "notes-zh"].map(id => {
      const revision = id === "notes-yue" ? 3 : 1;
      const file = `Miteiru-language-${id}.mtrpack`;
      const target = path.join(dir, file);
      const {schema} = writeTable(target, {
        dataset: "language-pack/" + id, codec: id === "spoken" ? "file" : "text",
        source: {name: "test", url: "", license: ""}, version: `v1-r${revision}`
      }, [["test", Buffer.from("fixture")]]);
      assert.deepEqual(schema, {schemaCategory: id === "spoken" ? "spoken" : "study-notes", schemaVersion: 1});
      const bytes = fs.readFileSync(target);
      return {id, revision, file, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"), terms: 1};
    });
    const save = (file: string, list: unknown[]) => fs.writeFileSync(file, JSON.stringify({format: 1, packs: list}));
    const change = (patch: object) => packs.map(pack => pack.id === "notes-yue" ? {...pack, ...patch} : pack);
    const stage = () => stageStudyUpdates(previous, current, output);
    save(current, packs);
    save(previous, packs);
    assert.deepEqual(await stage(), []);
    save(previous, change({sha256: "0".repeat(64)}));
    await assert.rejects(stage(), /revision bump/);
    save(previous, change({revision: 4}));
    await assert.rejects(stage(), /backwards/);
    save(previous, [{id: "japanese"}, ...change({revision: 2, sha256: "a".repeat(64)})]);
    save(current, packs.slice(1));
    await assert.rejects(stage(), /four study packs/);
    save(current, change({sha256: "b".repeat(64)}));
    await assert.rejects(stage(), /Checksum/);
    save(current, change({revision: 5}));
    await assert.rejects(stage(), /header/);
    save(current, change({file: "../wrong.mtrpack"}));
    await assert.rejects(stage(), /Invalid/);
    save(current, change({schemaCategory: "spoken"}));
    await assert.rejects(stage(), /Unsupported schema/);
    save(current, change({schemaVersion: 2}));
    await assert.rejects(stage(), /Unsupported schema/);
    save(current, packs);
    const name = "Miteiru-language-notes-yue-v1-r3.mtrpack";
    assert.deepEqual(await stage(), [name]);
    assert.deepEqual(fs.readdirSync(output), [name]);
    assert.deepEqual(fs.readFileSync(path.join(output, name)), fs.readFileSync(path.join(dir, packs[2].file)));
    await assert.rejects(stage(), /empty staging/);
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});
