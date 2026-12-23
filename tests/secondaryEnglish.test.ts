import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync, readFileSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {parseAssScript} from "../main/helpers/assSubtitles";
import {assText} from "../renderer/components/Subtitle/AssSubtitle";
import {englishCaption} from "../renderer/components/Subtitle/EnglishSubtitle";
import {
  englishDefinition, englishKey, englishWords, hasEnglishTranslation, parseEnglishNotes, type EnglishSelection
} from "../renderer/utils/englishDefinitions";

function buttons(node: React.ReactNode): React.ReactElement<any>[] {
  if (Array.isArray(node)) return node.flatMap(buttons);
  if (!React.isValidElement<any>(node)) return [];
  const {children} = node.props as {children?: React.ReactNode};
  return node.type === "button" ? [node] : buttons(children);
}

test("a translation uses its own language tag, including on a player configured for Japanese", () => {
  for (const name of ["film.en.ass", "en.ass", "clip.EN-us.srt", "clip_english.sdh.vtt", "film.eng.ssa"]) {
    assert.ok(hasEnglishTranslation(name, [{text: "Ubradar!"}]), name);
  }
  for (const name of ["clip.id.ass", "id.ass", "clip_vi.srt", "clip-en.zh-Hans.ass"]) {
    assert.equal(hasEnglishTranslation(name, [{text: "The credits"}]), false, name);
  }
  assert.ok(hasEnglishTranslation("miteiru_subtitle_123.srt", [{text: "What a lovely day!"}]));
  assert.equal(hasEnglishTranslation("sample.srt", [{text: "これは日本語です。"}]), false);
});

test("clicks preserve repeated words, accents, contractions, dice, and compounds", () => {
  const text = "♪ Liopé’s mist‑shrouded sea… Roll 2d8, d6s or 3d6s. Roll!";
  const words = englishWords(text);
  assert.deepEqual(words.map(word => englishKey(word.surface)), ["liopé's", "mist-shrouded", "sea", "roll", "2d8", "d6s", "or", "3d6s", "roll"]);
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

test("all four English note files contain unique, complete entries with normalized keys", () => {
  const keys = new Set<string>();
  for (const group of ["a-e", "f-m", "n-s", "t-z"]) {
    const source = readFileSync("renderer/public/english-notes/" + group + ".txt", "utf8");
    const notes = parseEnglishNotes(source);
    assert.equal(notes.size, source.trim().split(/\r?\n/).length);
    for (const [word, {definition, note}] of notes) {
      assert.equal(englishKey(word), word);
      assert.ok(word[0] >= group[0] && word[0] <= group[2], word);
      assert.ok(definition.trim() && note.trim() && definition !== note, word);
      assert.ok(!keys.has(word), word);
      keys.add(word);
    }
  }
  assert.ok(keys.size >= 2669);
});

test("offline glossary, number notes and WordNet senses load by letter and recover after failures", async t => {
  const directory = mkdtempSync(join(tmpdir(), "miteiru-wordnet-"));
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; rmSync(directory, {recursive: true, force: true}); });
  execFileSync(process.execPath, ["scripts/data/buildEnglishDefinitions.mjs", directory]);
  const requests: string[] = [];
  globalThis.fetch = (async (url: string) => {
    requests.push(url);
    if (url === "/wordnet/t.json" && requests.filter(path => path === url).length === 1) return new Response(null, {status: 404});
    const path = url.startsWith("/wordnet/") ? join(directory, url.slice(9)) : "renderer/public" + url;
    return new Response(readFileSync(path));
  }) as typeof fetch;
  assert.match((await englishDefinition("2d8")).note.definition, /two dice with 8 sides/);
  assert.match((await englishDefinition("21st")).note.definition, /twenty-first/);
  assert.match((await englishDefinition("20th")).note.definition, /twentieth/);
  assert.match((await englishDefinition("15th")).note.definition, /fifteenth/);
  assert.equal(requests.length, 0);
  assert.match((await englishDefinition("tenuous")).note.note, /peace/);
  const [first, second] = await Promise.all([englishDefinition("TENUOUS"), englishDefinition("tutelage")]);
  assert.equal(first.senses[0][0], "adj");
  assert.match(second.note.definition, /guidance/);
  assert.equal(requests.filter(path => path === "/wordnet/t.json").length, 2);
  assert.equal(requests.filter(path => path === "/english-notes/t-z.txt").length, 1);
  assert.equal((await englishDefinition("bargained")).headword, "bargain");
  assert.match((await englishDefinition("inscrutable")).senses[0][1], /obscure/);
  assert.match((await englishDefinition("Yawnings")).note.definition, /Undermaw/);
  assert.match((await englishDefinition("Liopé’s")).note.definition, /Liopé|goddess/i);
  assert.deepEqual((await englishDefinition("constructorxyz")).senses, []);
  assert.ok(requests.every(path => /^\/(wordnet\/[a-z]\.json|english-notes\/[a-z]-[a-z]\.txt)$/.test(path)));
  assert.match(JSON.parse(readFileSync(join(directory, "t.json"), "utf8")).license, /WordNet 3.1 Copyright/);
});
