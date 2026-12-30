import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {test} from "node:test";
import {createFeed, demoEvents, mount, pieces, readEvents, ruby, wraps} from "../src-tauri/caption-viewer/viewer.js";

const read = (name: string) => fs.readFileSync(path.join(__dirname, "../src-tauri/caption-viewer", name), "utf8");
const pages = {viewer: read("viewer.html"), obs: read("obs.html")};
const script = read("viewer.js");
const css = read("viewer.css");

// ---------- A small browser: what viewer.js uses of one, and the real pages in it ----------

class Box extends EventTarget {
  parent: Box | null = null;
  childNodes: (Box | string)[] = [];
  attributes = new Map<string, string>();
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  className = "";
  lang = "";
  value = "";
  hidden = false;
  open = false;
  checked = false;
  disabled = false;
  constructor(readonly name: string) { super(); }

  get classList() {
    const names = () => new Set(this.className.split(" ").filter(Boolean));
    const toggle = (name: string, on = !names().has(name)) => {
      const next = names();
      if (on) next.add(name);
      else next.delete(name);
      this.className = [...next].join(" ");
    };
    return {contains: (name: string) => names().has(name), toggle, remove: (name: string) => toggle(name, false)};
  }
  get lastChild() { return this.childNodes.at(-1) as Box; }
  get lastElementChild() { return this.boxes().at(-1); }
  get isConnected(): boolean { return this.name === "#document" || !!this.parent?.isConnected; }
  get textContent(): string { return this.childNodes.map(node => typeof node === "string" ? node : node.textContent).join(""); }
  set textContent(text: string) { this.childNodes = text ? [text] : []; }
  boxes() { return this.childNodes.filter((node): node is Box => typeof node !== "string"); }
  all(): Box[] { return this.boxes().flatMap(box => [box, ...box.all()]); }
  append(...nodes: (Box | string)[]) {
    for (const node of nodes) if (typeof node !== "string") node.parent = this;
    this.childNodes.push(...nodes);
  }
  remove() {
    this.parent!.childNodes = this.parent!.childNodes.filter(node => node !== this);
    this.parent = null;
  }
  contains(other: Box) { return other === this || this.all().includes(other); }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  toggleAttribute(name: string, on: boolean) {
    if (on) this.attributes.set(name, "");
    else this.attributes.delete(name);
  }
  getBoundingClientRect() { return {top: 0}; }
}

function parse(html: string) {
  const root = new Box("#document");
  let at = root;
  for (const [, closing, name, attributes, text] of
    html.matchAll(/<!--[^]*?-->|<!doctype[^>]*>|<(\/?)([a-z][\w-]*)((?:"[^"]*"|[^">])*)>|([^<]+)/gi)) {
    if (text) at.append(text.replace(/&amp;/g, "&"));
    else if (closing) {
      assert.equal(at.name, name, "tags are closed in order");
      at = at.parent!;
    } else if (name) {
      const box = new Box(name);
      for (const [, key, value = ""] of attributes.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) box.attributes.set(key, value);
      box.className = box.attributes.get("class") ?? "";
      box.value = box.attributes.get("value") ?? "";
      box.hidden = box.attributes.has("hidden");
      at.append(box);
      if (!/^(?:meta|link|input)$/.test(name) && !attributes.endsWith("/")) at = box;
    }
  }
  assert.equal(at, root, "every tag is closed");
  const document = Object.assign(root, {
    visibilityState: "visible",
    body: root.all().find(box => box.name === "body")!,
    createElement: (name: string) => new Box(name),
    getElementById: (id: string) => root.all().find(box => box.attributes.get("id") === id) ?? null,
    querySelectorAll(selector: string) {
      assert.equal(selector, "input[name=size]");
      return root.all().filter(box => box.attributes.get("name") === "size");
    }
  });
  return document;
}

/** What someone looking at the page can read, with readings in brackets. */
function visible(node: Box | string): string {
  if (typeof node === "string") return node;
  if (node.hidden || node.className === "unseen" || node.attributes.get("aria-hidden") === "true") return "";
  if (/^(?:head|script|noscript)$/.test(node.name)) return "";
  const shown = node.name === "details" && !node.open ? node.boxes().filter(box => box.name === "summary") : node.childNodes;
  const text = shown.map(visible).join("");
  return node.name === "rt" ? `(${text})` : /^(?:p|h1|button|div|label)$/.test(node.name) || /^(?:words|translation)$/.test(node.className) ? `${text}\n` : text;
}
const tidy = (text: string) => text.split("\n").map(line => line.trim()).filter(Boolean).join("\n");

/** Lets everything that is already under way finish. */
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(resolve => setImmediate(resolve)); };

/** Time that passes only when a test says so. */
function fakeClock() {
  const timers = new Map<number, {at: number; run: () => void}>();
  let now = 5000;
  let last = 0;
  return {
    timers,
    now: () => now,
    setTimeout(run: () => void, wait: number) {
      timers.set(++last, {at: now + wait, run});
      return last;
    },
    clearTimeout: (timer: number) => void timers.delete(timer),
    /** Time goes by, but the timers are late: the computer slept, or the page was throttled. */
    sleep(ms: number) { now += ms; },
    async pass(ms: number) {
      const end = now + ms;
      await settle();
      for (;;) {
        const [next] = [...timers].filter(([, {at}]) => at <= end).sort(([, a], [, b]) => a.at - b.at);
        if (!next) break;
        timers.delete(next[0]);
        now = Math.max(now, next[1].at);
        next[1].run();
        await settle();
      }
      now = end;
    }
  };
}

type Fields = Record<string, any>;
const line = (utteranceId: string, revision: number, text: string, final = false, updatedAtMs = 0): Fields =>
  ({utteranceId, revision, text, final, startedAtMs: 0, updatedAtMs});
const token = (text: string, start: number, reading?: string) => ({id: `t${start}`, text, start, end: start + text.length, ...(reading && {reading})});
const analysis = (utteranceId: string, revision: number, tokens: Fields[]) =>
  ({utteranceId, revision, baseRevision: null, tokens, insert: tokens, update: [], remove: []});
const snapshot = (fields: Fields = {}) => ({lang: "ja", live: true, lines: [], analysis: [], translations: [], ...fields});

/** A PC that shares captions, with the rules of src-tauri/src/caption_share/http.rs. */
function fakePC(clock: ReturnType<typeof fakeClock>) {
  const pc = {
    online: true, paired: true, busy: false, session: "s1", analysis: false, translate: "",
    /** What a new viewer is told first. */
    snapshot: snapshot() as Fields,
    requests: [] as {url: string; at: number}[],
    posts: [] as Fields[],
    streams: [] as {open: boolean; url: string; send: (type: string, fields?: Fields) => Promise<void>; raw: (text: string) => Promise<void>; end: () => Promise<void>}[],
    get live() { return pc.streams.filter(stream => stream.open); },
    async fetch(url: string, init: Fields) {
      if (!pc.online) throw new TypeError("Load failed");
      if (url === "/captions/v1/pair") {
        pc.posts.push({url, ...init});
        const right = init.body === '{"code":"123456"}';
        if (right) pc.paired = true;
        return new Response(null, {status: right ? 204 : 401});
      }
      pc.requests.push({url, at: clock.now()});
      assert.equal(init.headers.Accept, "text/event-stream", "the server compares the whole header");
      const [address, query = ""] = url.split("?");
      assert.equal(address, "/captions/v1/events");
      const asked = new URLSearchParams(query);
      assert.ok([...asked.keys()].every(key => key === "translate" || key === "analysis"), "nothing else may be in the address");
      if (!pc.paired) return new Response(null, {status: 401});
      const translate = asked.get("translate") ?? "";
      if ((asked.has("analysis") && !pc.analysis) || (translate && translate !== pc.translate)) return new Response(null, {status: 403});
      if (pc.busy) return new Response(null, {status: 503});
      let seq = 0;
      let controller: ReadableStreamDefaultController;
      const body = new ReadableStream({start(value) { controller = value; }});
      const stream = {
        open: true, url,
        async raw(text: string) {
          controller.enqueue(new TextEncoder().encode(text));
          await settle();
        },
        send: (type: string, fields: Fields = {}) => stream.raw(
          `event: ${type}\nid: ${pc.session}:${++seq}\ndata: ${JSON.stringify({v: 1, seq, type, sessionId: pc.session, atMs: 0, ...fields})}\n\n`),
        async end() {
          stream.open = false;
          controller.close();
          await settle();
        }
      };
      init.signal.addEventListener("abort", () => {
        if (!stream.open) return;
        stream.open = false;
        controller.error(new DOMException("Aborted", "AbortError"));
      });
      pc.streams.push(stream);
      void stream.send("snapshot", {features: {analysis: asked.has("analysis"), translationTarget: translate || null}, ...pc.snapshot});
      return new Response(body);
    }
  };
  return pc;
}

/** One browser profile. OBS sources share theirs, as do two tabs on a phone. */
function browser(clock = fakeClock(), pc = fakePC(clock)) {
  const storage = new Map<string, string>();
  const windows: EventTarget[] = [];
  const channels: Channel[] = [];
  class Channel {
    onmessage?: (event: {data: unknown}) => void;
    constructor() { channels.push(this); }
    postMessage(data: unknown) { for (const channel of channels) if (channel !== this) channel.onmessage?.({data}); }
  }
  async function open(address: string, extra: Fields = {}) {
    const url = new URL(address, "http://127.0.0.1:47823");
    const document = parse(url.pathname === "/obs" ? pages.obs : pages.viewer);
    const window = Object.assign(new EventTarget(), {
      document, location: {search: url.search, hostname: url.hostname},
      performance: {now: clock.now}, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
      matchMedia: () => ({matches: true}), BroadcastChannel: Channel,
      fetch: (...request: [string, Fields]) => pc.fetch(...request),
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem(key: string, value: string) {
          storage.set(key, value);
          for (const other of windows) if (other !== window) other.dispatchEvent(Object.assign(new Event("storage"), {key}));
        }
      },
      ...extra
    });
    windows.push(window);
    mount(window);
    await settle();
    const find = (id: string) => document.getElementById(id)!;
    return {
      document, window, find,
      text: () => tidy(visible(document.body)),
      captions: () => tidy(visible(find("lines"))),
      async see(state: "visible" | "hidden") {
        document.visibilityState = state;
        document.dispatchEvent(new Event("visibilitychange"));
        await settle();
      },
      async fire(target: EventTarget, type: string, fields: Fields = {}) {
        target.dispatchEvent(Object.assign(new Event(type, {cancelable: true}), fields));
        await settle();
      },
      async type(code: string) {
        find("code").value = code;
        find("code").dispatchEvent(new Event("input"));
      }
    };
  }
  return {clock, pc, storage, open};
}

// ---------- The files ----------

test("the pages work under the policy they are served with, and load nothing else", () => {
  for (const [name, html] of Object.entries(pages)) {
    assert.doesNotMatch(html, /\sstyle=|<style|\son[a-z]+=|javascript:|https?:/i, name);
    assert.deepEqual([...html.matchAll(/(?:src|href|action)="([^"]*)"/g)].map(match => match[1]), ["/viewer.css", "/viewer.js"]);
    assert.match(html, /<script type="module"/, "the script is a module");
  }
  assert.doesNotMatch(css, /url\(|@import|https?:/i);
  assert.doesNotMatch(script, /https?:|innerHTML|outerHTML|insertAdjacent|\beval\(|new Function|setAttribute\("style"|\bimport\b *[("{]/);
  assert.doesNotMatch(script, /console\.|\.cookie|sessionStorage|indexedDB|pushState|replaceState|sendBeacon|Audio|mediaDevices/);
  // Without a secure address there is no Sec-Fetch-Site, so the server knows these pages by their Referer alone.
  assert.doesNotMatch(pages.viewer + pages.obs + script, /referrer/i);
  // A form that is sent without the script would put a named field in the address.
  assert.doesNotMatch(pages.viewer.match(/<input id="code"[^>]*>/)![0], /\sname=/);
});

test("the overlay page has no words of its own, and never paints a background", () => {
  const {body} = parse(pages.obs);
  assert.equal(body.textContent.trim(), "");
  assert.deepEqual(body.all().map(box => [box.name, box.attributes.get("id")]), [["div", "lines"]]);
  assert.match(css, /\.on-air \{[^}]*background: transparent;/);
  // A dark color scheme makes an empty page opaque.
  assert.deepEqual([...css.matchAll(/([^\n]+) \{[^}]*color-scheme/g)].map(match => match[1]), [".viewer"]);
  assert.doesNotMatch(css, /(?:^|\n|, )(?:html|body|:root|\*) \{[^}]*background/);
});

test("captions and controls keep a strong contrast", () => {
  const colors = Object.fromEntries([...css.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map(match => [match[1], match[2]]));
  const light = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)
    .reduce((sum, c, i) => sum + c * [.2126, .7152, .0722][i], 0);
  const contrast = (a: string, b: string) => (Math.max(light(a), light(b)) + .05) / (Math.min(light(a), light(b)) + .05);
  const glow = css.match(/radial-gradient\(100% 50% at 50% 100%, (#[0-9a-f]{6})/)![1];
  for (const page of [colors.night, glow]) {
    for (const ink of ["ink", "ink-past", "ink-new", "translation"]) assert.ok(contrast(colors[ink], page) >= 7, `${ink} on ${page}`);
  }
  assert.equal(Number(script.match(/NEW_MS = (\d+)/)![1]), Number(css.match(/settle ([\d.]+)s/)![1]) * 1000);
  // On air the outline is the background.
  for (const ink of ["#ffffff", colors["ink-new"], colors.translation]) assert.ok(contrast(ink, colors["plum-dark"]) >= 7, ink);
  for (const [ink, page] of [["plum", "ink"], ["ink", "plum"], ["ink-past", "plum-dark"], ["warn", "plum-dark"]]) {
    assert.ok(contrast(colors[ink], colors[page]) >= 4.5, `${ink} on ${page}`);
  }
});

// ---------- What is being said ----------

function feedAt(clock = fakeClock()) {
  let seq = 0;
  let expired = 0;
  const feed = createFeed(clock, () => { expired++; });
  const send = (type: string, fields: Fields = {}) => feed.apply({type, seq: ++seq, sessionId: "s1", atMs: 0, ...fields});
  return {clock, feed, send, expired: () => expired, texts: () => feed.lines.map((item: Fields) => item.text)};
}

test("only current events change the captions, and only three lines are ever kept", () => {
  const {feed, send, texts} = feedAt();
  send("appear", {line: line("early", 1, "まだ")});
  assert.deepEqual(texts(), [], "nothing counts before the snapshot");
  send("snapshot", snapshot({lines: [line("1", 4, "今日は")]}));
  send("revise", {line: line("1", 3, "古い")});
  send("revise", {sessionId: "other", line: line("1", 9, "別の")});
  send("revise", {seq: 1, line: line("1", 9, "遅い")});
  assert.deepEqual(texts(), ["今日は"]);
  send("final", {line: line("1", 5, "今日は雨です。", true)});
  send("revise", {line: line("1", 6, "開き直す")});
  assert.deepEqual(texts(), ["今日は雨です。"], "a finished line stays finished");

  send("translation", {utteranceId: "1", revision: 4, target: "en", text: "stale"});
  send("translation", {utteranceId: "gone", revision: 5, target: "en", text: "gone"});
  send("analysis", analysis("1", 4, [token("今日", 0, "きょう")]));
  assert.equal(feed.lines[0].translation, "");
  assert.deepEqual(feed.lines[0].tokens, []);
  send("analysis", analysis("1", 5, [token("今日", 0, "きょう"), token("雪", 3, "ゆき"), token("雨", 3, "あめ")]));
  assert.deepEqual(feed.lines[0].tokens.map((item: Fields) => item.text), ["今日", "雨"], "a token has to match the words");
  send("translation", {utteranceId: "1", revision: 5, target: "en", text: "It's raining."});
  send("final", {line: line("1", 5, "今日は雨です。", true)});
  assert.equal(feed.lines[0].translation, "It's raining.");

  for (const id of ["2", "3", "4"]) send("appear", {line: line(id, 1, id)});
  assert.deepEqual(texts(), ["2", "3", "4"]);
  send("remove", {utteranceId: "3"});
  assert.deepEqual(texts(), ["2", "4"]);
  send("status", {lang: "yue", live: false});
  send("reset");
  assert.deepEqual([feed.lines, feed.lang, feed.live], [[], "yue", false]);
});

test("a line leaves by itself when the PC stops answering, on one timer and by the PC's own clock", async () => {
  const {clock, feed, send, expired, texts} = feedAt();
  // The phone's clock may be hours off. The snapshot says the first line is already 10 seconds old.
  send("snapshot", snapshot({atMs: 900_010_000, lines: [line("1", 1, "古い行", true, 900_000_000), line("2", 1, "新しい行", false, 900_010_000)]}));
  assert.equal(clock.timers.size, 1);
  await clock.pass(1900);
  assert.deepEqual(texts(), ["古い行", "新しい行"]);
  await clock.pass(200);
  assert.deepEqual(texts(), ["新しい行"]);
  send("revise", {line: line("2", 2, "新しい行です")});
  assert.equal(clock.timers.size, 1);
  await clock.pass(11_900);
  assert.deepEqual(texts(), ["新しい行です"], "an update keeps it");
  await clock.pass(200);
  assert.deepEqual([texts(), expired(), clock.timers.size], [[], 2, 0]);
  send("appear", {line: line("3", 1, "また")});
  feed.clear();
  assert.equal(clock.timers.size, 0);
  send("revise", {line: line("3", 2, "またね")});
  assert.deepEqual(texts(), [], "a cleared feed waits for a new snapshot");
});

test("a line that is 12 seconds old is gone at once, even when its timer is late", () => {
  const {clock, feed, send, texts} = feedAt();
  send("snapshot", snapshot({atMs: 50_000, lines: [
    line("1", 1, "ちょうど十二秒", true, 38_000), line("2", 1, "もっと前", false, 1000), line("3", 1, "まだ新しい", false, 38_001)
  ]}));
  assert.deepEqual(texts(), ["まだ新しい"]);
  send("final", {atMs: 60_000, line: line("4", 1, "遅れて届いた", true, 48_000)});
  assert.deepEqual(texts(), ["まだ新しい"], "an event can carry an old line, too");
  for (const id of ["6", "7"]) send("appear", {line: line(id, 1, id)});
  send("appear", {atMs: 60_000, line: line("8", 1, "古い四行目", false, 48_000)});
  assert.deepEqual(texts(), ["まだ新しい", "6", "7"], "and it doesn't push a current one out");
  clock.sleep(60_000);
  send("appear", {line: line("5", 1, "起きたあと")});
  assert.deepEqual(texts(), ["起きたあと"]);
  clock.sleep(60_000);
  feed.expire();
  assert.deepEqual([texts(), clock.timers.size], [[], 0]);
});

/** A caption of words written as "今日/きょう は 雨/あめ", and what is left of its readings after each revision. */
function revised(words: string, next: string[], lang = "ja") {
  const {feed, send} = feedAt();
  const tokens: Fields[] = [];
  let text = "";
  for (const word of words.split(" ")) {
    const [surface, reading] = word.split("/");
    tokens.push(token(surface, text.length, reading));
    text += surface;
  }
  send("snapshot", snapshot({lang}));
  send("appear", {line: line("1", 1, text)});
  send("analysis", analysis("1", 1, tokens));
  next.forEach((value, i) => send("revise", {line: line("1", i + 2, value)}));
  const [shown] = feed.lines;
  const read = shown.tokens.filter((item: Fields) => item.reading);
  assert.ok(read.every((item: Fields) => shown.text.slice(item.start, item.end) === item.text));
  return read.map((item: Fields) => `${item.start}${item.text}${item.reading}`).join(" ");
}

test("a reading stays through a revision only where the change can't have made it another word", () => {
  const long = "今日/きょう は 雨/あめ が 降る/ふる 日/ひ に 家/いえ で 本/ほん を 読む/よむ";
  for (const [words, next, left] of [
    // The word itself, or one that touches the change.
    ["人/ひと", ["人気"], ""], ["人/ひと が", ["人気が"], ""], ["生/なま", ["生まれる"], ""], ["大人/おとな", ["大人気"], ""],
    ["今日/きょう は 雨/あめ", ["今日は。"], ""],
    // 今 | 日本 can turn into 今日 | 本当, and 今 | 日本 | 人 into 今日 | 本 | 人口.
    ["今/いま 日本/にほん", ["今日本当"], ""], ["今/いま 日本/にほん 人/じん", ["今日本人口"], ""],
    // The same word twice: neither can lend its reading to the other.
    ["人/ひと が 人/じん を", ["人を"], ""], ["一日/ついたち 一日/いちにち", ["一日"], ""],
    // A verb still being said, and a compound with kana inside it.
    ["声/こえ が 聞/き こ え", ["声が聞こえる"], "0声こえ"], ["七/なな 転び/ころび 八/はち 起/おき", ["七転び八起き"], ""],
    // Everything further away is steady, however often the end changes.
    [long, ["今日は雨が降る日に家で本を読むよ"], "0今日きょう 3雨あめ 5降るふる 7日ひ 9家いえ"],
    [long, ["今日は雨が降る日に家で本を読んだ", "今日は雨が降る日に家で本を読んだよ", "今日は雨が降る日に家で本を読んだよね"], "0今日きょう 3雨あめ 5降るふる 7日ひ 9家いえ"],
    [long, ["今日は雪が降る日に家で本を読む"], "9家いえ 11本ほん 13読むよむ"],
    [long, ["あ、今日は雨が降る日に家で本を読む"], "7降るふる 9日ひ 11家いえ 13本ほん 15読むよむ"]
  ] as [string, string[], string][]) assert.equal(revised(words, next), left, `${words} → ${next.join(" → ")}`);
  assert.equal(revised("我/wo3 今天/jin1_tian1 去/qu4 银行/yin2_hang2", ["我今天去银行工"], "zh-Hans"), "0我wo3");
});

test("a correction keeps the age of the characters that stayed", async () => {
  const {clock, feed, send} = feedAt();
  send("snapshot", snapshot());
  send("appear", {line: line("1", 1, "今日は雨ですね")});
  const first = clock.now();
  await clock.pass(1000);
  send("revise", {line: line("1", 2, "今日は晴れですね")});
  assert.deepEqual(feed.lines[0].born.map((at: number) => at === first), [true, true, true, false, false, true, true, true]);
});

// ---------- Reading on a narrow screen ----------

const wrapped = (text: string, lang = "ja") => {
  const ends = [...wraps(text, lang), text.length];
  return ends.map((end, i) => text.slice(ends[i - 1] ?? 0, end));
};

test("Japanese wraps between phrases, and no line starts with a particle or a closing mark", () => {
  assert.deepEqual(wrapped("東京の地下鉄はとても便利だけど、朝はすごく混んでいるから、少し早めに家を出るようにしています。"),
    ["東京の", "地下鉄はとても", "便利だけど、", "朝はすごく", "混んでいるから、", "少し", "早めに", "家を", "出るようにしています。"]);
  assert.deepEqual(wrapped("お茶を飲んでちょっとゆっくりしてから帰っちゃった"), ["お茶を", "飲んでちょっと", "ゆっくりしてから", "帰っちゃった"]);
  assert.deepEqual(wrapped("傘を持っていけばよかった。"), ["傘を", "持っていけばよかった。"], "never before a small kana");
  assert.deepEqual(wrapped("「すごい！」って言われたんですけど、本当ですか？"), ["「すごい！」って", "言われたんですけど、", "本当ですか？"]);
  assert.deepEqual(wrapped("3時30分にNetflixで見た"), ["3時", "30分に", "Netflixで", "見た"]);
  assert.deepEqual(wrapped("你好，Miteiru！今天我们去看电影。", "zh-Hans"), ["你好，", "Miteiru！", "今天", "我们", "去", "看", "电影。"]);
  assert.deepEqual(wrapped("Hello, wide world. It's 3.5, don't-stop!", "en"), ["Hello, ", "wide ", "world. ", "It's ", "3.5, ", "don't-stop!"]);
  assert.deepEqual(wrapped("Tôi đang học tiếng Việt.", "vi"), ["Tôi ", "đang ", "học ", "tiếng ", "Việt."]);
  assert.deepEqual(wraps("今日は雨です。", "not a language!"), wraps("今日は雨です。", ""), "an unknown language still wraps");
});

test("Japanese rarely wraps inside a word or before a particle", () => {
  const rows = fs.readFileSync(path.join(__dirname, "fixtures/tokenizer-eval/ja.test.jsonl"), "utf8").trim().split("\n");
  let good = 0;
  const bad: string[] = [];
  for (const {text, gold} of rows.map(row => JSON.parse(row) as {text: string; gold: string[]})) {
    const words = new Map<number, string>();
    let end = 0;
    for (const word of gold) {
      words.set(end, word);
      end += word.length;
    }
    for (const at of wraps(text, "ja")) {
      const word = words.get(at);
      if (word && !/^(?:[はがをにでとのもへやかねよなわ]|です|から|まで|けど|って|だけ|[\p{P}])$/u.test(word)) good++;
      else bad.push(`${text.slice(Math.max(0, at - 5), at)}|${text.slice(at, at + 5)}`);
    }
  }
  assert.ok(good > 300 && bad.length < good / 10, `${bad.length} bad, ${good} good: ${bad.join("  ")}`);
});

test("readings go over the kanji only", () => {
  const spell = (text: string, reading: string) => ruby({text, reading}).map((part: Fields) => part.reading ? `${part.text}(${part.reading})` : part.text).join("");
  for (const [text, reading, expected] of [
    ["食べる", "たべる", "食(た)べる"], ["お茶", "おちゃ", "お茶(ちゃ)"], ["ガラス戸", "がらすど", "ガラス戸(ど)"],
    ["取り引き", "とりひき", "取り引(とりひ)き"], ["11月", "じゅういちがつ", "11月(じゅういちがつ)"], ["人々", "ひとびと", "人々(ひとびと)"],
    ["𠮷野家", "よしのや", "𠮷野家(よしのや)"], ["你好", "nǐ hǎo", "你(nǐ)好(hǎo)"], ["啊", "aa3", "啊(aa3)"]
  ]) assert.equal(spell(text, reading), expected);
});

test("a line is always whole, however its words and readings are cut", () => {
  const cases: [string, Fields[], string][] = [
    ["食べ物屋さんに行った", [token("食べ物屋", 0, "たべものや"), token("行った", 7, "いった")], "食べ物屋(たべものや)さんに行(い)った"],
    ["👩‍💻と𠮷野家で食べる", [token("𠮷野家", 6, "よしのや"), token("食べる", 11, "たべる")], "👩‍💻と𠮷野家(よしのや)で食(た)べる"],
    ["テレビを見る", [token("テレビ", 0, "てれび"), token("見る", 4, "みる")], "テレビを見(み)る"],
    ["", [], ""]
  ];
  for (const [text, tokens, expected] of cases) {
    const born = Array.from(text, () => 0).concat(Array(text.length).fill(0)).slice(0, text.length);
    for (const readings of [true, false]) {
      const parts = pieces({text, tokens, born}, "ja", readings).flatMap((piece: Fields) => piece.parts);
      assert.equal(parts.map((part: Fields) => part.text).join(""), text);
      assert.equal(parts.map((part: Fields) => part.reading ? `${part.text}(${part.reading})` : part.text).join(""), readings ? expected : text);
    }
  }
});

test("events survive being cut anywhere, even inside a character", async () => {
  const events = [{type: "appear", text: "字幕\n𠮷野家"}, {type: "revise", text: "data: 猫"}, {type: "final"}];
  const bytes = new TextEncoder().encode(events.map((event, i) => `event: ${event.type}\nid: s:${i}\ndata: ${JSON.stringify(event)}\n\n`).join(""));
  for (const size of [1, 2, 3, 7, 50, bytes.length]) {
    const body = new ReadableStream({
      start(controller) {
        for (let at = 0; at < bytes.length; at += size) controller.enqueue(bytes.slice(at, at + size));
        controller.close();
      }
    });
    const got: unknown[] = [];
    for await (const batch of readEvents(body)) got.push(...batch);
    assert.deepEqual(got, events, `${size} bytes at a time`);
  }
});

// ---------- On air ----------

/** An overlay with a caption on it. */
async function onAir(setup: (pc: ReturnType<typeof fakePC>) => void = () => {}) {
  const profile = browser();
  profile.pc.snapshot = snapshot({lines: [line("1", 1, "生放送の字幕です")]});
  setup(profile.pc);
  return {...profile, page: await profile.open("/obs")};
}

test("the overlay is blank whenever captions stop, and shows only captions when they come", async () => {
  type Case = Awaited<ReturnType<typeof onAir>>;
  const cases: Record<string, (air: Case) => Promise<void>> = {
    "sharing stopped": async ({pc}) => {
      pc.online = false;
      await pc.live[0].end();
    },
    "access revoked": async ({pc}) => {
      pc.paired = false;
      await pc.live[0].end();
    },
    "too many viewers": async ({pc}) => {
      pc.busy = true;
      await pc.live[0].end();
    },
    "a damaged event": async ({pc}) => {
      pc.online = false;
      await pc.live[0].raw("event: revise\ndata: {broken\n\n");
    },
    "captions cleared": ({pc}) => pc.live[0].send("reset"),
    "the PC gone quiet": ({clock}) => clock.pass(12_000),
    "the source hidden": ({page}) => page.see("hidden"),
    "the source hidden by OBS": ({page}) => page.fire(page.window, "obsSourceVisibleChanged", {detail: {visible: false}}),
    "the page left": ({page}) => page.fire(page.window, "pagehide")
  };
  for (const [name, happens] of Object.entries(cases)) {
    const air = await onAir();
    assert.equal(air.page.text(), "生放送の字幕です");
    await happens(air);
    assert.equal(air.page.text(), "", name);
    assert.equal(air.page.document.body.textContent.trim(), "", `${name}: nothing is left behind`);
  }
  for (const setup of [
    (pc: Fields) => { pc.paired = false; }, (pc: Fields) => { pc.online = false; }, (pc: Fields) => { pc.busy = true; },
    (pc: Fields) => { pc.fetch = async () => new Response("<h1>Error</h1>", {status: 500}); }
  ]) {
    const {page, clock} = await onAir(setup);
    await clock.pass(200_000);
    assert.equal(page.document.body.textContent.trim(), "");
  }
});

test("a lost connection is retried for a while, then left alone until something changes", async () => {
  const {pc, clock, page} = await onAir();
  const start = clock.now();
  pc.busy = true;
  await pc.live[0].end();
  await clock.pass(3_600_000);
  const waits = pc.requests.slice(1).map(({at}, i, all) => at - (all[i - 1]?.at ?? start));
  assert.deepEqual(waits, [500, 1000, 2000, 4000, 8000, ...Array(7).fill(15_000)]);
  assert.equal(clock.timers.size, 0, "an hour later nothing is scheduled");

  pc.busy = false;
  await page.fire(page.window, "online");
  assert.equal(page.text(), "生放送の字幕です");
  assert.equal(pc.live.length, 1);
  await page.fire(page.window, "online");
  assert.equal(pc.requests.length, 14, "a stream that works is not touched");

  // A stream that opens and drops at once must not be retried forever, either.
  const flapping = pc.requests.length;
  for (let i = 0; i < 40 && pc.live[0]; i++) {
    await pc.live[0].end();
    await clock.pass(15_000);
  }
  assert.equal(pc.requests.length, flapping + 12);
});

test("a request that never answers is dropped", async () => {
  let aborted = 0;
  const {clock, page} = await onAir(pc => {
    pc.fetch = (_, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => {
        aborted++;
        reject(new DOMException("Aborted", "AbortError"));
      });
    });
  });
  await clock.pass(10_000);
  assert.equal(aborted, 1);
  assert.equal(page.text(), "");
});

test("an old line is never drawn, not even until the next timer", async t => {
  const written: string[] = [];
  const {append} = Box.prototype;
  t.after(() => { Box.prototype.append = append; });
  Box.prototype.append = function (this: Box, ...nodes) {
    written.push(...nodes.filter((node): node is string => typeof node === "string"));
    append.apply(this, nodes);
  };
  for (const address of ["/obs", "/viewer"]) {
    const {pc, clock, open} = browser();
    pc.snapshot = snapshot({atMs: 20_000, lines: [line("1", 1, "古い", true, 8000), line("2", 1, "新しい", true, 9000)]});
    const page = await open(address);
    assert.equal(page.captions(), "新しい");
    assert.equal(page.find("spoken")?.textContent ?? "新しい", "新しい");

    // Whatever draws first after a sleep: another event, or a new text size.
    clock.sleep(12_000);
    await pc.live[0].send("status", {lang: "ja", live: true});
    assert.equal(page.captions(), "");
    await pc.live[0].send("appear", {line: line("3", 1, "次")});
    assert.equal(page.captions(), "次");
    clock.sleep(12_000);
    await page.fire(page.window, "storage", {key: "miteiru.captions.look"});
    assert.equal(page.captions(), "");
  }
  assert.ok(written.includes("新しい") && !written.includes("古い"));
});

test("a hidden page holds no connection, and gets a fresh snapshot when it is shown again", async () => {
  for (const address of ["/obs", "http://100.64.0.7:47823/viewer"]) {
    const {pc, clock, open} = browser();
    pc.snapshot = snapshot({lines: [line("1", 1, "前の行")]});
    const page = await open(address);
    assert.equal(page.captions(), "前の行");
    await page.see("hidden");
    assert.deepEqual([pc.live.length, page.captions(), clock.timers.size], [0, "", 0]);
    await clock.pass(600_000);
    assert.equal(pc.requests.length, 1, "nothing is asked for meanwhile");
    pc.snapshot = snapshot({lines: [line("9", 1, "今の行")]});
    await page.see("visible");
    await page.fire(page.window, "pageshow");
    assert.deepEqual([pc.requests.length, pc.live.length, page.captions()], [2, 1, "今の行"]);
    await page.fire(page.window, "pagehide");
    assert.equal(pc.live.length, 0);
    await page.fire(page.window, "pageshow");
    assert.equal(pc.live.length, 1);
  }
});

test("an unpaired overlay waits without asking, and starts when the setup page is paired", async () => {
  const {pc, clock, open} = browser();
  pc.paired = false;
  pc.snapshot = snapshot({lines: [line("1", 1, "つながりました")]});
  const overlay = await open("/obs");
  await clock.pass(3_600_000);
  assert.equal(pc.requests.length, 1);
  const setup = await open("/viewer", {obsstudio: {}});
  assert.match(setup.text(), /Show a pairing code/);
  await setup.type("123456");
  await settle();
  assert.equal(overlay.text(), "つながりました");
  assert.equal(pc.live.length, 2);
  await pc.live[1].send("reset");
  assert.match(setup.text(), /This source is paired/);
});

test("the sample overlay asks for nothing, shows only captions and rests while hidden", async () => {
  const {pc, clock, open} = browser();
  const page = await open("/obs?preview=1");
  await clock.pass(4000);
  assert.equal(page.text(), "これはサンプルの字幕です。", "the first line says what it is");
  await clock.pass(60_000);
  assert.ok(page.captions());
  assert.equal(page.text(), page.captions());
  await page.see("hidden");
  assert.deepEqual([page.text(), clock.timers.size], ["", 0]);
  await page.see("visible");
  await clock.pass(4000);
  assert.equal(page.text(), "これはサンプルの字幕です。");
  assert.deepEqual([pc.requests, pc.posts], [[], []]);
  const other = await open("/obs?preview=2");
  assert.equal(pc.requests.length, 1, "only the exact address is a demo");
  assert.equal(other.text(), "");
});

test("the overlay follows the look chosen on the setup page, and never asks twice for what it can't have", async () => {
  const {pc, storage, open} = browser();
  pc.analysis = true;
  pc.snapshot = snapshot({lines: [line("1", 1, "食べる")], analysis: [analysis("1", 1, [token("食べる", 0, "たべる")])]});
  const overlay = await open("/obs");
  const setup = await open("/viewer");
  setup.find("readings").checked = true;
  await setup.fire(setup.find("readings"), "change");
  assert.equal(overlay.text(), "食(た)べる");
  assert.ok(pc.live.every(stream => stream.url === "/captions/v1/events?analysis=1"));

  const [size] = setup.document.querySelectorAll("input[name=size]").filter(box => box.value === "xl");
  const before = pc.requests.length;
  await setup.fire(size, "change");
  assert.equal(overlay.find("lines").dataset.size, "xl");
  assert.equal(pc.requests.length, before, "a new size needs no new connection");

  pc.translate = "en";
  storage.set("miteiru.captions.look", '{"size":"huge","readings":"yes","translate":"vi","code":"123456"}');
  const third = await open("/obs");
  assert.deepEqual(pc.requests.slice(before).map(({url}) => url), ["/captions/v1/events?translate=vi", "/captions/v1/events"]);
  assert.equal(third.text(), "食べる");
  assert.equal(third.find("lines").dataset.size, "m");
});

test("the outline under the overlay always has the same words", async () => {
  const {pc, page} = await onAir();
  const [stream] = pc.live;
  await stream.send("revise", {line: line("1", 2, "生放送の字幕を見る")});
  await stream.send("appear", {line: line("2", 1, "次の行")});
  await stream.send("revise", {line: line("1", 3, "生の字幕を見る")});
  for (const row of page.find("lines").boxes()) {
    const [edge, ink] = row.boxes()[0].boxes();
    assert.deepEqual([edge.className, ink.className, edge.attributes.get("aria-hidden")], ["edge", "ink", "true"]);
    assert.equal(edge.textContent, ink.textContent);
  }
  assert.equal(page.text(), "生の字幕を見る\n次の行");
});

// ---------- On the phone ----------

const phone = "http://100.64.0.7:47823/viewer";

test("a phone pairs with a code that goes nowhere else and is forgotten at once", async () => {
  const {pc, storage, open} = browser();
  pc.paired = false;
  const page = await open(phone);
  assert.match(page.text(), /Not paired[^]*Captions from your PC/);
  await page.type("12345");
  assert.equal(pc.posts.length, 0);
  await page.fire(page.find("pair-form"), "submit");
  assert.match(page.text(), /Type all 6 digits/);

  await page.type("999999");
  assert.equal(page.find("code").value, "", "the field is empty before the answer arrives");
  await settle();
  assert.match(page.text(), /That code didn’t work/);
  assert.equal(page.find("code").attributes.get("aria-invalid"), "true");
  assert.deepEqual([pc.posts.length, pc.requests.length], [1, 1], "a wrong code is tried once");

  // A Japanese keyboard types full-width digits.
  await page.type("１２３ ４５６");
  await page.fire(page.find("pair-form"), "submit");
  assert.equal(pc.posts.length, 2);
  const {signal, ...post} = pc.posts[1];
  assert.deepEqual(post, {
    url: "/captions/v1/pair", method: "POST", headers: {"Content-Type": "application/json"}, body: '{"code":"123456"}', cache: "no-store"
  });
  assert.ok(signal instanceof AbortSignal, "it can't hang");
  assert.match(page.text(), /^Live[^]*Listening for Japanese…/);
  assert.doesNotMatch(page.text(), /pairing code/i);
  assert.equal(storage.size, 0);
  assert.ok(page.document.all().every(box => !`${box.value} ${box.textContent} ${JSON.stringify([...box.attributes])}`.includes("123456")));
  assert.ok(pc.requests.every(({url}) => url === "/captions/v1/events"));
});

test("pairing with a PC that doesn't answer gives up and can be tried again", async () => {
  const {pc, clock, open} = browser();
  pc.paired = false;
  const page = await open(phone);
  const answer = pc.fetch;
  pc.fetch = (_, {signal}) => new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
  });
  await page.type("123456");
  assert.equal(page.find("connect").disabled, true);
  await clock.pass(10_000);
  assert.equal(page.find("connect").disabled, false);
  assert.match(page.text(), /Can’t reach Miteiru/);
  pc.fetch = answer;
  await page.type("123456");
  await settle();
  assert.match(page.text(), /^Live/);
});

test("the phone explains each way captions can be missing, and gets back by itself", async () => {
  const {pc, clock, open} = browser();
  pc.snapshot = snapshot({lang: "", live: false});
  const page = await open(phone);
  assert.match(page.text(), /^Connecting…/, "the first viewer to join is told a moment later");
  await pc.live[0].send("status", {lang: "ja", live: false});
  assert.match(page.text(), /^Captions off[^]*Start them in Miteiru/);
  await pc.live[0].send("status", {lang: "ja", live: true});
  assert.match(page.text(), /^Live[^]*Listening for Japanese…/);

  pc.online = false;
  await pc.live[0].end();
  assert.match(page.text(), /^Reconnecting…/);
  assert.doesNotMatch(page.text(), /Try again/);
  await clock.pass(3_600_000);
  assert.match(page.text(), /^Not connected[^]*Sharing may be off, or Tailscale[^]*Try again/);
  pc.online = true;
  pc.paired = false;
  await page.fire(page.find("retry"), "click");
  assert.match(page.text(), /^Not paired/);

  pc.paired = true;
  await page.see("hidden");
  await page.see("visible");
  assert.match(page.text(), /^Connecting…/);
  await pc.live[0].send("status", {lang: "ja", live: true});
  pc.paired = false;
  await pc.live[0].end();
  await clock.pass(500);
  assert.match(page.text(), /This device was disconnected\. Pair it again/);

  pc.paired = pc.busy = true;
  await page.see("hidden");
  await page.see("visible");
  await clock.pass(3_600_000);
  assert.match(page.text(), /Too many viewers are connected/);
});

test("words show at once, and readings and translations join them without holding them up", async () => {
  const {pc, open} = browser();
  Object.assign(pc, {analysis: true, translate: "en"});
  const page = await open(phone);
  assert.equal(pc.live[0].url, "/captions/v1/events", "nothing extra unless it is asked for");
  page.find("readings").checked = true;
  await page.fire(page.find("readings"), "change");
  page.find("translate").value = "en";
  await page.fire(page.find("translate"), "change");
  assert.deepEqual(pc.live.map(stream => stream.url), ["/captions/v1/events?translate=en&analysis=1"]);

  const [stream] = pc.live;
  await stream.send("appear", {line: line("1", 1, "今日は雨が降る")});
  assert.equal(page.captions(), "今日は雨が降る");
  const words = [token("今日", 0, "きょう"), token("は", 2), token("雨", 3, "あめ"), token("が", 4), token("降る", 5, "ふる")];
  await stream.send("analysis", analysis("1", 1, words));
  assert.equal(page.captions(), "今日(きょう)は雨(あめ)が降(ふ)る");
  await stream.send("final", {line: line("1", 2, "今日は雨が降るそうです。", true)});
  assert.equal(page.captions(), "今日(きょう)は雨が降るそうです。", "words near the new ones wait for their readings");
  await stream.send("analysis", analysis("1", 2, [...words, token("そう", 7), token("です", 9)]));
  assert.equal(page.captions(), "今日(きょう)は雨(あめ)が降(ふ)るそうです。");
  await stream.send("translation", {utteranceId: "1", revision: 1, target: "en", text: "It rains."});
  assert.doesNotMatch(page.captions(), /rains/);
  await stream.send("translation", {utteranceId: "1", revision: 2, target: "en", text: "It looks like rain."});
  assert.equal(page.captions(), "今日(きょう)は雨(あめ)が降(ふ)るそうです。\nIt looks like rain.");
  assert.equal(page.find("spoken").textContent, "今日は雨が降るそうです。", "screen readers hear the finished line");
});

test("extras the PC doesn't share fall back to plain captions, with a reason", async () => {
  const {pc, storage, open} = browser();
  pc.analysis = true;
  pc.snapshot = snapshot({lines: [line("1", 1, "字幕")], analysis: [analysis("1", 1, [token("字幕", 0, "じまく")])]});
  const page = await open(phone);
  page.find("options").open = true;
  page.find("readings").checked = true;
  await page.fire(page.find("readings"), "change");
  assert.equal(page.captions(), "字幕(じまく)");
  page.find("translate").value = "vi";
  await page.fire(page.find("translate"), "change");
  assert.deepEqual([page.captions(), page.find("translate").value, page.find("readings").checked], ["字幕(じまく)", "", true], "what worked before still does");
  assert.match(page.text(), /This PC isn’t sharing that/);

  pc.analysis = false;
  await pc.live[0].end();
  await page.see("hidden");
  await page.see("visible");
  assert.deepEqual([page.captions(), page.find("readings").checked, pc.live[0].url], ["字幕", false, "/captions/v1/events"]);
  assert.deepEqual(Object.keys(JSON.parse(storage.get("miteiru.captions.look")!)).sort(), ["readings", "size", "translate"]);
});

test("the demo plays on the page alone and gives everything back", async () => {
  const {pc, clock, storage, open} = browser();
  // Everything the demo shows is on offer, so keeping any of it would ask the PC for a paid translation.
  Object.assign(pc, {analysis: true, translate: "en", snapshot: snapshot({lines: [line("1", 1, "本物の字幕")]})});
  const page = await open("/viewer");
  await page.fire(page.find("demo"), "click");
  assert.equal(pc.live.length, 0, "the real captions are disconnected first");
  assert.match(page.text(), /^Demo\nStop demo/);
  await clock.pass(7500);
  assert.equal(page.captions(), "これはサンプルの字幕(じまく)です。\nThese are sample captions.\n音声(おんせい)は使(つか)っていません。\nNo sound is being used.");
  page.find("readings").checked = false;
  await page.fire(page.find("readings"), "change");
  assert.doesNotMatch(page.captions(), /\(/);
  await page.see("hidden");
  assert.deepEqual([page.captions(), clock.timers.size], ["", 0]);
  await page.see("visible");
  assert.equal(pc.requests.length, 1);
  await page.fire(page.find("stop-demo"), "click");
  assert.equal(page.captions(), "本物の字幕");
  assert.deepEqual(pc.requests.map(({url}) => url), ["/captions/v1/events", "/captions/v1/events"]);
  assert.deepEqual(JSON.parse(storage.get("miteiru.captions.look")!), {size: "m", readings: false, translate: ""});

  await page.fire(page.find("overlay-demo"), "click");
  await clock.pass(4000);
  assert.ok(page.find("lines").classList.contains("overlay") && page.find("stage").classList.contains("scene"));
  assert.equal(page.find("lines").boxes()[0].boxes()[0].boxes()[0].className, "edge");
  await page.fire(page.find("stop-demo"), "click");
  assert.equal(page.find("lines").className, "lines");
  assert.equal(page.captions(), "本物の字幕");
});

test("the demo works before pairing, and OBS help stays off the phone", async () => {
  const {pc, clock, open} = browser();
  pc.paired = false;
  const page = await open(phone);
  await page.fire(page.find("first-demo"), "click");
  await clock.pass(3000);
  assert.ok(page.captions());
  assert.doesNotMatch(page.text(), /pairing code/i);
  page.find("options").open = true;
  assert.doesNotMatch(page.text(), /OBS/);
  assert.match(page.text(), /Auto-Lock/);
  await page.fire(page.find("stop-demo"), "click");
  assert.match(page.text(), /^Not paired[^]*Pairing code/);
  assert.deepEqual([pc.requests.length, pc.posts.length], [2, 0]);
});

test("the samples are events the PC could have sent", () => {
  const {feed} = feedAt();
  const shown = new Set<string>();
  const script = demoEvents();
  let time = 0;
  while (time < 60_000) {
    const [wait, event] = script.next().value as [number, Fields];
    time += wait;
    feed.apply(event);
    assert.ok(feed.lines.length <= 2);
    if (event.type === "analysis") {
      const {tokens} = feed.lines.at(-1);
      assert.equal(tokens.length, event.tokens.length);
      assert.equal(tokens.map((item: Fields) => item.text).join(""), feed.lines.at(-1).text);
    }
    for (const item of feed.lines) if (item.final) shown.add(item.text);
  }
  assert.equal(shown.size, 4);
  assert.ok([...shown].some(text => text.length > 30), "one of them is long");
});

test("words from the PC are never markup", async () => {
  const {pc, open} = browser();
  Object.assign(pc, {analysis: true, translate: "en"});
  const storm = '<img src=x onerror="alert(1)"><script>alert(2)</script>';
  for (const address of ["/obs", "/viewer"]) {
    const page = await open(address);
    await pc.live.at(-1)!.send("appear", {line: line("1", 1, storm)});
    const rows = page.find("lines");
    assert.ok(rows.all().every(box => /^(?:p|span|wbr|ruby|rt)$/.test(box.name)));
    assert.equal(page.captions(), storm);
  }
});

test("a word already on the page is left alone while its line grows", async () => {
  const {pc, open} = browser();
  const page = await open(phone);
  const [stream] = pc.live;
  await stream.send("appear", {line: line("1", 1, "駅の前で")});
  const [ink] = page.find("lines").boxes()[0].boxes()[0].boxes();
  const first = ink.boxes();
  await stream.send("revise", {line: line("1", 2, "駅の前で待っています")});
  assert.ok(first.every((word, i) => ink.boxes()[i] === word), "a selection in it survives");
  await stream.send("revise", {line: line("1", 3, "駅の中で待っています")});
  assert.equal(ink.boxes()[0], first[0]);
  assert.equal(page.captions(), "駅の中で待っています");
});
