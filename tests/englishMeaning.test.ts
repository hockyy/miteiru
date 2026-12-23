import assert from "node:assert/strict";
import {test, type TestContext} from "node:test";
import React from "react";
import {EnglishEntryView} from "../renderer/components/Meaning/EnglishEntryView";
import {englishKey, resolveEnglish, type EnglishEntry} from "../renderer/utils/englishDefinitions";
import type {LanguagePackProgress} from "../renderer/utils/languagePacks";
import {deferred, flushPromises, HookHost, loadHooks} from "./helpers/reactHookHost";

type Element = React.ReactElement<any>;

// Follows stateless components. The copy button and the note keep hooks of their own, so they stay closed.
const opaque = new Set(["CopyButton", "EnglishPersonalNote"]);
function parts(node: React.ReactNode): (string | Element)[] {
  if (typeof node === "string" || typeof node === "number") return [String(node)];
  if (Array.isArray(node)) return node.flatMap(parts);
  if (!React.isValidElement<any>(node)) return [];
  const {type, props} = node as Element;
  if (typeof type !== "function") return [node, ...parts(props.children)];
  return [node, ...opaque.has(type.name) ? [] : parts((type as (props: object) => React.ReactNode)(props))];
}
const elements = (node: React.ReactNode) => parts(node).filter((part): part is Element => typeof part !== "string");
const text = (node: React.ReactNode) => parts(node).filter(part => typeof part === "string").join("");
const component = (node: React.ReactNode, name: string) =>
  elements(node).find(({type}) => typeof type === "function" && type.name === name);
function press(node: React.ReactNode, name: RegExp) {
  const button = elements(node).find(({type, props}) => type === "button" && name.test(props["aria-label"] ?? text(props.children)));
  assert.ok(button && !button.props.disabled, "Expected an enabled button " + name + " in " + text(node));
  return button.props.onClick({detail: 1});
}

const WORDNET = "WordNet 3.1 · Princeton University";
const WEBSTER = "Webster’s 1913 · historical dictionary";

function view(entry: EnglishEntry, expanded = false, word = "act") {
  const visited: string[] = [];
  const node = React.createElement(EnglishEntryView, {
    word, term: englishKey(word), entry, expanded, onExpand() {}, onRetry() {}, onVisit: next => { visited.push(next); },
  });
  return {node, visited, text: text(node)};
}

test("an editor’s note leads, and credits the dictionary only once its meanings show", () => {
  const entry: EnglishEntry = {
    note: {definition: "Do something.", note: "“Act on advice” means follow it."}, source: "WordNet",
    senses: [["noun", "something that people do"], ["verb", "perform an action", "think before you act"]],
  };
  assert.match(view(entry).text, /^Do something\.“Act on advice” means follow it\.2 dictionary meanings$/);
  assert.match(view(entry, true).text, /Noun.*something that people do.*Verb.*“think before you act”.*Fewer meanings.*WordNet 3\.1/);
});

test("a note taken from the dictionary never repeats its meaning, example or forms", () => {
  const senses: EnglishEntry["senses"] = [["noun", "a legal document", "the act was passed"], ["noun", "a subdivision of a play"]];
  const count = (value: string, part: string) => value.split(part).length - 1;
  const example = view({senses, source: "WordNet", note: {definition: "a legal document", note: "“the act was passed”"}}).text;
  assert.equal(count(example, "a legal document"), 1);
  assert.equal(count(example, "the act was passed"), 1);
  assert.ok(example.endsWith(WORDNET));
  // “In this sense” means the first one, so the hint belongs before the second.
  const hint = view({senses, note: {definition: "a legal document", note: "Similar in this sense to “enactment”."}}).text;
  assert.match(hint, /a legal document.*Similar in this sense.*a subdivision of a play/);
  const form = view({senses, related: [{word: "acts", label: "plural"}], note: {definition: "a legal document", note: "The plural is “acts”."}}).text;
  assert.doesNotMatch(form, /The plural is/);
  assert.match(form, /Forms.*plural acts/);
});

test("credits name the entry’s own source, and a missing source is not guessed", () => {
  const senses: EnglishEntry["senses"] = [["interj.", "An exclamation of surprise."]];
  assert.match(view({senses, source: "Webster"}).text, new RegExp("Interjection.*" + WEBSTER + "$"));
  assert.doesNotMatch(view({senses, source: "Webster"}).text, /WordNet/);
  assert.doesNotMatch(view({senses}).text, /WordNet|Webster/);
});

test("a long entry starts with a meaning for every part of speech", () => {
  const senses = ["noun", "verb", "adj", "adv"].flatMap(part => [1, 2, 3].map(i => [part, part + i] as [string, string]));
  const brief = view({senses, source: "WordNet"}).text;
  assert.match(brief, /noun1.*verb1.*adj1.*adv1.*8 more meanings/);
  assert.doesNotMatch(brief, /noun2/);
  assert.match(view({senses}, true).text, /noun3.*adv3.*Fewer meanings/);
});

test("related words are labelled, grouped and open by name", () => {
  const ui = view({senses: [["verb", "go fast"]], headword: "run", related: [
    {word: "run", label: "past tense of"}, {word: "running", label: "present participle"},
    {word: "rerun", label: "prefix re-"}, {word: "runner", label: "suffix -er"},
  ]}, false, "ran");
  assert.match(ui.text, /^past tense of run.*Forms.*present participle running.*Word family.*prefix re- rerun.*suffix -er runner$/);
  for (const name of [/of run$/, /running$/, /rerun$/]) press(ui.node, name);
  assert.deepEqual(ui.visited, ["run", "running", "rerun"]);
});

test("the past participle of run is visible from ran without a second link to run", async () => {
  const rows = new Map([
    ["run", {senses: [["verb", "move fast"] as [string, string]], unchangedTenses: "past participle"}],
    ["ran", {senses: [], related: [{word: "run", label: "past tense of"}]}],
  ]);
  const entry = await resolveEnglish("ran", async keys => keys.map(key => rows.get(key) ?? null));
  const ui = view(entry, false, "ran");
  assert.match(ui.text, /past tense of run.*Forms.*run is also the past participle/);
  assert.equal(elements(ui.node).filter(node => node.type === "button").length, 1);
});

const rows: Record<string, EnglishEntry> = {
  bargain: {
    source: "WordNet", senses: [["noun", "an advantageous purchase"], ["verb", "negotiate the terms of an exchange"]],
    related: [{word: "bargained", label: "past tense"}, {word: "bargaining", label: "present participle"}],
  },
  bargained: {senses: [], related: [{word: "bargain", label: "past tense of"}]},
  bargaining: {senses: [], related: [{word: "bargain", label: "present participle of"}]},
  peace: {source: "WordNet", senses: [["noun", "the absence of war"]]},
};

/** The real card, lookup and pack hook. Only the native side is stood in for. */
async function card(t: TestContext, word: string, state = "installed") {
  const host = new HookHost();
  const installs: string[] = [];
  const copied: string[] = [];
  const listeners = new Set<(event: object) => void>();
  let job: ReturnType<typeof deferred<void>>;
  let report: (progress: LanguagePackProgress) => void;
  const pack = () => ({id: "notes-en", title: "English dictionary and notes", bytes: 12 * 1024 * 1024, state, dir: state === "missing" ? null : "/packs"});
  const core = {
    Channel: class {},
    async invoke(command: string, args: {id: string; keys: string[]; onProgress: {onmessage: typeof report}}) {
      if (command === "langpack_status") return {manifestFound: true, running: [], packs: [pack()]};
      if (command === "table_get_many") return args.keys.map(key => rows[key] ? JSON.stringify(rows[key]) : null);
      if (command === "table_open" || command === "table_close") return 1;
      if (command === "langpack_cancel") return job.reject(new Error("ECANCELED"));
      assert.equal(command, "langpack_install");
      installs.push(args.id);
      report = args.onProgress.onmessage;
      job = deferred<void>();
      await job.promise;
      state = "installed";
      return pack();
    },
  };
  t.after(() => host.dispose()); // First, while the window it listens to is still there.
  const globals = {
    window: {addEventListener: (_: string, listener: () => void) => listeners.add(listener), removeEventListener: (_: string, listener: () => void) => listeners.delete(listener)},
    navigator: {clipboard: {writeText: async (value: string) => { copied.push(value); }}},
    HTMLElement: class {},
  };
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, {configurable: true, writable: true, value});
    t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : Reflect.deleteProperty(globalThis, name));
  }
  const {EnglishMeaning} = loadHooks<typeof import("../renderer/components/Meaning/EnglishMeaning")>("renderer/components/Meaning/EnglishMeaning.tsx", host, core);
  const line = "They bargained for peace, Zorvella.";
  const selection = {text: line, start: line.indexOf(word), end: line.indexOf(word) + word.length};
  let closed = 0;
  const read = () => host.render(() => EnglishMeaning({selection, onClose: () => { closed++; }}));
  const settle = async () => { for (let i = 0; i < 4; i++) { read(); await flushPromises(); } };
  await settle();
  return {
    read, settle, installs, copied, closed: () => closed,
    text: () => text(read()),
    status: () => text(elements(read()).find(({props}) => props.role === "status" && props.className === "sr-only")),
    word: () => text(elements(read()).find(({type}) => type === "h2")),
    pressed: () => elements(read()).filter(({props}) => props["aria-pressed"]).map(node => text(node)),
    press: async (name: RegExp) => { void press(read(), name); await settle(); },
    key: (code: string) => listeners.forEach(listener => listener({code, preventDefault() {}})),
    backspace: async (target: object = {}) => {
      let kept = true;
      elements(read()).find(({props}) => props.role === "dialog")!.props.onKeyDown({key: "Backspace", target, preventDefault() {}, stopPropagation() { kept = false; }});
      await settle();
      return kept ? "left to the page" : "handled";
    },
    progress: (phase: LanguagePackProgress["phase"]) => report({id: "notes-en", phase, done: 1, total: 2}),
    finish: async () => { job.resolve(); await settle(); },
    fail: async (message: string) => { job.reject(new Error(message)); await settle(); },
  };
}

test("the heading, copy and note follow related words, and the clicked word is always one step away", async t => {
  const ui = await card(t, "bargained");
  assert.deepEqual(ui.pressed(), ["bargained"]);
  await ui.press(/of bargain$/);
  await ui.press(/bargaining$/);
  assert.equal(ui.word(), "bargaining");
  assert.equal(component(ui.read(), "CopyButton")!.props.text, "bargaining");
  assert.equal(component(ui.read(), "EnglishPersonalNote")!.props.term, "bargaining");
  ui.key("KeyW");
  assert.deepEqual(ui.copied, ["bargaining"]);
  assert.deepEqual(ui.pressed(), [], "no word of the line is on screen");

  assert.equal(await ui.backspace(), "handled");
  assert.equal(ui.word(), "bargain");
  await ui.press(/^past tense bargained$/);
  assert.equal(ui.word(), "bargained", "a loop leads back instead of growing the trail");
  assert.equal(await ui.backspace(), "left to the page", "nothing to step back to, so the page closes the card");

  await ui.press(/of bargain$/);
  await ui.press(/^Back to bargained$/);
  assert.equal(ui.word(), "bargained");
  await ui.press(/of bargain$/);
  await ui.press(/^bargained$/);
  assert.equal(ui.word(), "bargained", "the highlighted word of the line is a way back too");
  await ui.press(/^peace$/);
  assert.match(ui.text(), /the absence of war/);
  assert.deepEqual(ui.pressed(), ["peace"]);
});

test("a missing pack waits for a press, reports progress, cancels, retries, then looks the word up", async t => {
  const ui = await card(t, "peace", "missing");
  assert.match(ui.text(), /Add the English dictionary.*Download · 12 MB/);
  assert.equal(component(ui.read(), "EnglishPersonalNote")!.props.term, "peace", "notes need no pack");
  void press(ui.read(), /^bargained$/);
  assert.equal(ui.status(), "", "a lookup without the pack opens nothing");
  await ui.settle();
  assert.deepEqual(ui.installs, [], "nothing downloads by itself");

  await ui.press(/^Download/);
  assert.deepEqual(ui.installs, ["notes-en"]);
  ui.progress("download");
  await ui.press(/^peace$/);
  assert.match(ui.text(), /Downloading the English dictionary….*6\.0 of 12 MB/, "progress stays while other words are clicked");
  await ui.press(/^Cancel$/);
  assert.match(ui.text(), /Download · 12 MB/);

  await ui.press(/^Download/);
  await ui.fail("ENETWORK: offline");
  assert.match(ui.text(), /Couldn't reach GitHub.*Try again.*Install from a file/);
  await ui.press(/^Try again$/);
  ui.progress("install");
  assert.equal(ui.status(), "Installing the English dictionary");
  await ui.finish();
  assert.match(ui.text(), /the absence of war.*WordNet 3\.1/);
  assert.doesNotMatch(ui.text(), /Add the English dictionary|Installing/);
});

test("a name without an entry still offers a note", async t => {
  const ui = await card(t, "Zorvella");
  assert.match(ui.text(), /No entry for “Zorvella”/);
  assert.equal(component(ui.read(), "EnglishPersonalNote")!.props.term, "zorvella");
});

test("a personal note is saved, deleted and restored under its own word, and never loses typed text", async t => {
  const host = new HookHost();
  t.after(() => host.dispose());
  const {EnglishPersonalNote} = loadHooks<typeof import("../renderer/components/Meaning/EnglishPersonalNote")>("renderer/components/Meaning/EnglishPersonalNote.tsx", host);
  const notes: Record<string, any> = {};
  let broken = false;
  const store = (change: () => void) => async () => { if (broken) throw new Error("disk full"); change(); };
  Object.assign(host.react, {useContext: () => ({
    getUserNote: (key: string) => notes[key] ?? null, isLoading: false, readFailed: false,
    setUserNote: (key: string, note: object) => store(() => { notes[key] = note; })(),
    deleteUserNote: (key: string) => store(() => { delete notes[key]; })(),
  })});
  let editing = false;
  const read = () => host.render(() => EnglishPersonalNote({word: "Zorvella", term: "zorvella", editing, onEdit: value => { editing = value; }}));
  const type = (value: string) => elements(read()).find(node => node.type === "textarea")!.props.onChange({target: {value}});
  const key = "localized:en:zorvella";

  press(read(), /Add a note/);
  type("a friend from school");
  broken = true;
  await press(read(), /^Save note$/);
  assert.match(text(read()), /Your text is still here/);
  editing = false; // Esc
  assert.match(text(read()), /Unsaved note.*a friend from school/);
  broken = false;
  press(read(), /Continue/);
  await press(read(), /^Save note$/);
  assert.equal(notes[key].usageNote, "a friend from school");
  assert.equal(editing, false);

  press(read(), /Edit/);
  type("changed my mind");
  press(read(), /^Cancel$/);
  assert.match(text(read()), /My note.*a friend from school/);
  press(read(), /Edit/);
  await press(read(), /^Delete note$/);
  assert.deepEqual(notes, {});
  await press(read(), /^Undo$/);
  assert.equal(notes[key].usageNote, "a friend from school");
});
