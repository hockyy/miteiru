import assert from "node:assert/strict";
import {mkdtempSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {parseAssScript} from "../main/helpers/assSubtitles";
import {assText} from "../renderer/components/Subtitle/AssSubtitle";
import {englishCaption} from "../renderer/components/Subtitle/EnglishSubtitle";
import {addEnglishNotes, writeEnglishPack} from "../scripts/data/buildEnglishPack";
import {addWebster, wordNet, type Lexeme} from "../scripts/data/englishSources";
import {get, tableHeader} from "../main/helpers/dataTable";
import {
  englishDefinition, englishKey, englishWords, hasEnglishTranslation, resolveEnglish, type EnglishSelection
} from "../renderer/utils/englishDefinitions";

function buttons(node: React.ReactNode): React.ReactElement<any>[] {
  if (Array.isArray(node)) return node.flatMap(buttons);
  if (!React.isValidElement<any>(node)) return [];
  const {children} = node.props as {children?: React.ReactNode};
  return node.type === "button" ? [node] : buttons(children);
}

test("a translation uses its own language tag, including on a player configured for Japanese", () => {
  for (const name of ["film.en.ass", "en.ass", "clip.EN-us.srt", "clip_english.sdh.vtt", "film.eng.ssa"]) {
    assert.ok(hasEnglishTranslation(name, [{text: "Welcome!"}]), name);
  }
  for (const name of ["clip.id.ass", "id.ass", "clip_vi.srt", "clip-en.zh-Hans.ass"]) {
    assert.equal(hasEnglishTranslation(name, [{text: "The credits"}]), false, name);
  }
  assert.ok(hasEnglishTranslation("miteiru_subtitle_123.srt", [{text: "What a lovely day!"}]));
  assert.equal(hasEnglishTranslation("sample.srt", [{text: "これは日本語です。"}]), false);
});

test("clicks preserve repeated words, accents, contractions, dice, and compounds", () => {
  const text = "♪ Café’s mist‑shrouded sea… Roll 2d8, d6s or 3d6s. Roll!";
  const words = englishWords(text);
  assert.deepEqual(words.map(word => englishKey(word.surface)), ["café's", "mist-shrouded", "sea", "roll", "2d8", "d6s", "or", "3d6s", "roll"]);
  for (const word of words) assert.equal(text.slice(word.start, word.end), word.surface);
  assert.equal(words.at(-1).start, text.lastIndexOf("Roll"));
});

test("plain subtitle lookup retains formatting, decoded entities and safe text across inline tags", () => {
  let clicked: EnglishSelection;
  const nodes = englishCaption('<i onclick="no()">Cha</i>sm &amp; <b>it’s</b><br>deep!<script>hidden</script>', word => { clicked = word; });
  const html = renderToStaticMarkup(React.createElement("div", {}, nodes));
  assert.doesNotMatch(html, /onclick|hidden|script/i);
  assert.match(html, /<i><button/);
  assert.match(html, /&amp; <b>/);
  assert.match(html, /<br\/>/);
  const hit = buttons(nodes);
  hit[1].props.onClick();
  assert.deepEqual(clicked, {text: "Chasm & it’s\ndeep!", start: 0, end: 5});
  hit.at(-1).props.onClick();
  assert.equal(clicked.text.slice(clicked.start, clicked.end), "deep");
  let prevented = false;
  hit[0].props.onMouseDown({preventDefault() { prevented = true; }});
  assert.equal(prevented, true, "Space should remain a player shortcut after mouse lookup");
});

test("one English ASS word spanning styles opens one lookup with its original context", () => {
  const event = parseAssScript("Dialogue: 0,0:00:00.00,0:00:05.00,Default,,0,0,0,,{\\i1}Ten{\\b1}uous\\Npeace.").events[0];
  let clicked: EnglishSelection;
  const {children} = assText(event, 360, "ja", event.text, {
    onEnglishWord: selection => { clicked = selection; },
    setMeaning() { assert.fail("must not open the Japanese dictionary"); }
  });
  const hit = buttons(children);
  assert.equal(hit.length, 2);
  assert.equal(hit[0].props.children.length, 2);
  hit[0].props.onClick();
  assert.deepEqual(clicked, {text: "Tenuous\npeace.", start: 0, end: 7});
  assert.equal(renderToStaticMarkup(React.createElement("div", {}, children)).replace(/<[^>]+>/g, ""), event.text);
});

test("the English pack includes general meanings, lessons, relationships and source credits", async t => {
  const entries = new Map<string, Lexeme>();
  assert.ok(addEnglishNotes(entries) >= 2500);
  for (const [word, entry] of entries) {
    assert.equal(englishKey(word), word);
    assert.ok(entry.note?.definition.trim() && entry.note.note.trim() && entry.note.definition !== entry.note.note, word);
  }
  assert.match(entries.get("tenuous")!.note!.note, /peace/);
  assert.match(entries.get("shattered")!.note!.note, /news/);
  const wordnet = wordNet();
  assert.ok(wordnet.entries.size > 82_000);
  assert.ok(wordnet.relations.get("happy")?.has("happiness"));
  const rows = new Map<string, Lexeme>([["happy", wordnet.entries.get("happy")!], ["tenuous", entries.get("tenuous")!]]);
  addWebster(rows, JSON.stringify({edition: "0.7", licence: "CC0-1.0", pages: [
    ["happy", "Happy", [["a.", [[null, "Older sense."]]]]],
    ["tumpline", "Tumpline", [["n.", [[null, "A carrying strap."]]]]],
  ]}));
  assert.equal(rows.get("happy")!.source, "WordNet");
  assert.equal(rows.get("tumpline")!.source, "Webster");
  const dir = mkdtempSync(join(tmpdir(), "miteiru-english-"));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const pack = writeEnglishPack(rows, dir);
  const file = join(dir, pack.file);
  assert.equal(pack.id, "notes-en");
  assert.equal(pack.schemaCategory, "english-dictionary");
  assert.equal(pack.schemaVersion, 1);
  assert.deepEqual(pack.languages, []);
  assert.equal((await tableHeader(file)).dataset, "language-pack/notes-en");
  const notice = (await get(file, "notes-en/NOTICE.txt"))!.toString();
  for (const name of ["WordNet 3.1 Copyright", "Webster", "Brad Jascob", "Kevin Atkinson"]) assert.ok(notice.includes(name));
  const inner = join(dir, "dictionary.mtrpack");
  writeFileSync(inner, (await get(file, "notes-en/dictionary.mtrpack"))!);
  assert.equal((await tableHeader(inner)).schemaCategory, "english-definitions");
  assert.equal((await tableHeader(inner)).schemaVersion, 1);
  for (const [key, original] of rows) assert.deepEqual(JSON.parse((await get(inner, key))!.toString()), original);
});

test("lookup follows a form to the right part of speech and keeps alternative paths", async () => {
  const rows = new Map<string, Lexeme>([
    ["does", {senses: [], related: [{word: "doe", label: "plural of"}, {word: "do", label: "third-person singular of"}]}],
    ["doe", {senses: [["noun", "a female deer"]]}],
    ["do", {senses: [["verb", "perform", "do a task"]], related: [{word: "does", label: "third-person singular"}, {word: "did", label: "past tense"}]}],
    ["bargain", {senses: [["verb", "negotiate"]]}],
    ["child", {senses: [["noun", "a young person"]]}],
  ]);
  const read = async (keys: string[]) => keys.map(key => rows.get(key) ?? null);
  const entry = await resolveEnglish("does", read);
  assert.equal(entry.headword, "do");
  assert.match(entry.note!.note, /do a task/);
  assert.deepEqual(entry.related!.map(item => item.word).sort(), ["did", "do", "doe"]);
  assert.equal((await resolveEnglish("bargained", read)).headword, "bargain");
  assert.equal((await resolveEnglish("child's", read)).headword, "child");
  assert.deepEqual(await resolveEnglish("constructorxyz", read), {senses: []});
});

test("lookup uses only installed data, closes handles on failure and notices reinstall without a restart", async t => {
  const globals = globalThis as unknown as {window?: unknown};
  const previous = globals.window;
  t.after(() => { if (previous === undefined) delete globals.window; else globals.window = previous; });
  let dir = "";
  let opened = 0, closed = 0;
  globals.window = {__TAURI_INTERNALS__: {invoke: async (cmd: string, args: any) => {
    if (cmd === "langpack_status") return {packs: [{id: "notes-en", state: dir ? "installed" : "missing", dir}]};
    if (cmd === "table_open") {
      assert.equal(args.path, dir + "\\language-assets\\notes-en\\dictionary.mtrpack");
      return ++opened;
    }
    if (cmd === "table_close") { closed++; return; }
    if (cmd === "table_get_many") {
      if (opened === 1) throw new Error("Read failed");
      return args.keys.map((key: string) => key === "gracious" ? JSON.stringify({senses: [["adj", "kind and courteous"]]}) : null);
    }
    throw new Error(cmd);
  }}};
  assert.match((await englishDefinition("2d8")).note!.definition, /two dice with 8 sides/);
  assert.match((await englishDefinition("21st")).note!.definition, /twenty-first/);
  assert.match((await englishDefinition("20th")).note!.definition, /twentieth/);
  assert.equal((await englishDefinition("gracious")).packMissing, true);
  assert.equal(opened, 0);
  dir = "C:\\data\\pack";
  assert.equal((await englishDefinition("gracious")).unavailable, true);
  dir = "C:\\data\\new-pack";
  assert.equal((await englishDefinition("GRACIOUS")).note!.definition, "kind and courteous");
  assert.equal(opened, 2);
  assert.equal(closed, 2);
  dir = "";
  assert.equal((await englishDefinition("gracious")).packMissing, true);
});
