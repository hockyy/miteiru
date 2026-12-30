/*
 * Miteiru's caption viewer: the phone page (/viewer) and the OBS overlay (/obs).
 *
 * The app serves this file as it is. There is nothing to build, and nothing is loaded from elsewhere.
 *
 * - Captions are private speech. They only ever become text nodes, stay in memory, and go as soon as the PC
 *   removes them, the connection ends or the page is hidden.
 * - The pairing code is sent once and forgotten. The session cookie is HttpOnly, so this script never sees it.
 *   Storage holds how captions look on this device, and nothing else.
 * - The overlay is on air: it shows captions or nothing at all.
 */

const EVENTS = "/captions/v1/events";
const PAIR = "/captions/v1/pair";
const LOOK = "miteiru.captions.look";

const MAX_LINES = 3;
/** The PC removes a line after 12 quiet seconds. This does the same when it no longer can. */
const LINE_MS = 12_000;
/** As long as the `settle` animation in viewer.css. */
const NEW_MS = 900;

const CONNECT_MS = 10_000;
const MAX_WAIT_MS = 15_000;
/** About two minutes. After that, someone has to ask: a tap, a new pairing, or the page being shown again. */
const MAX_RETRIES = 12;

const SIZES = ["s", "m", "l", "xl"];
const TARGETS = ["en", "ja", "zh-Hans", "zh-Hant", "yue", "vi"];

// ---------- What is being said ----------

/** Particles that close a phrase, so that nothing said later can change the words before them. */
const CLOSING = /^[はがをにでとものへ]$/u;

/**
 * What a revised line keeps until its new readings arrive. Without this, furigana would blink several times a second.
 *
 * New text can turn the words beside it into others: 人 (ひと) becomes 人気 (にんき), 今 | 日本 becomes 今日 | 本当, and
 * 聞 | こ | え becomes 聞こえる. A reading on the wrong word is worse than none, so it only stays two whole words away from
 * the change, and in Japanese only if a particle or punctuation has closed its phrase in between. The other words stay
 * listed without a reading, for the next revision to count.
 */
function carry(line, text, at, lang) {
  const old = line.text;
  const room = Math.min(old.length, text.length);
  let head = 0;
  let tail = 0;
  while (head < room && old[head] === text[head]) head++;
  while (tail < room - head && old[old.length - 1 - tail] === text[text.length - 1 - tail]) tail++;
  const rest = old.length - tail;
  const shift = text.length - old.length;

  // The last phrase end before the change and the first one after it. Chinese shows no sign of them.
  const chinese = /^(?:zh|yue)/.test(lang);
  const ends = [...line.tokens.filter(token => CLOSING.test(token.text)).map(token => token.start),
    ...Array.from(old.matchAll(/[\p{P}\s]/gu), match => match.index)];
  const before = chinese ? head : Math.max(-1, ...ends.filter(end => end < head - 1));
  const after = chinese ? rest : Math.min(old.length, ...ends.filter(end => end >= rest));
  return {
    born: [...line.born.slice(0, head), ...Array(text.length - head - tail).fill(at), ...line.born.slice(rest)],
    tokens: line.tokens.flatMap((token, i, all) => {
      const {start, end, reading} = token;
      if (end <= head) return {...token, reading: all[i + 2]?.end < head && end <= before ? reading : undefined};
      if (start < rest) return [];
      return {...token, start: start + shift, end: end + shift, reading: all[i - 2]?.start > rest && start > after ? reading : undefined};
    })
  };
}

/** The captions on screen now. Late, repeated or foreign events change nothing, and there is no history. */
export function createFeed({now, setTimeout, clearTimeout}, onExpire) {
  // `known` once the PC has said whether captions are on. The first viewer to join gets there a moment before it.
  const feed = {lines: [], lang: "", live: false, known: false, apply, clear, expire};
  let session;
  let seq = 0;
  let timer;

  function clear() {
    clearTimeout(timer);
    feed.lines = [];
    session = undefined;
  }

  /**
   * Drops the lines that are too old, and sets one timer for the next. A timer can be late, after sleep or in a
   * throttled page, so this also runs before anything is drawn.
   */
  function expire() {
    clearTimeout(timer);
    feed.lines = feed.lines.filter(line => line.until > now());
    if (!feed.lines.length) return;
    timer = setTimeout(() => {
      expire();
      onExpire();
    }, Math.min(...feed.lines.map(line => line.until)) - now());
  }

  function put({utteranceId: id, revision, text, final, updatedAtMs}, sentAtMs) {
    // Both times are the PC's, so its clock doesn't have to agree with this one.
    const at = now() - Math.max(0, sentAtMs - updatedAtMs);
    let line = feed.lines.find(item => item.id === id);
    if (line && (revision < line.revision || (line.final && !final))) return;
    if (!line) {
      if (at + LINE_MS <= now()) return;
      line = {id, text: "", born: [], tokens: [], translation: ""};
      feed.lines = [...feed.lines, line].slice(-MAX_LINES);
    }
    if (text !== line.text) Object.assign(line, carry(line, text, at, feed.lang), {translation: ""});
    Object.assign(line, {revision, text, final, until: at + LINE_MS});
  }

  const current = ({utteranceId, revision}) =>
    feed.lines.find(line => line.id === utteranceId && line.revision === revision);

  function analyze(event) {
    const line = current(event);
    if (!line) return;
    let end = 0;
    line.tokens = event.tokens.filter(token =>
      token.start >= end && line.text.slice(token.start, token.end) === token.text && (end = token.end));
  }

  function translate(event) {
    const line = current(event);
    if (line) line.translation = event.text;
  }

  function apply(event) {
    if (event.type === "snapshot") {
      clear();
      session = event.sessionId;
    } else if (event.sessionId !== session || event.seq <= seq) return;
    seq = event.seq;
    switch (event.type) {
      case "snapshot":
        ({lang: feed.lang, live: feed.live} = event);
        feed.known = feed.live || !!feed.lang;
        for (const line of event.lines) put(line, event.atMs);
        event.analysis.forEach(analyze);
        event.translations.forEach(translate);
        break;
      case "status":
        ({lang: feed.lang, live: feed.live} = event);
        feed.known = true;
        break;
      case "appear":
      case "revise":
      case "final": put(event.line, event.atMs); break;
      case "remove": feed.lines = feed.lines.filter(line => line.id !== event.utteranceId); break;
      case "reset": feed.lines = []; break;
      case "analysis": analyze(event); break;
      case "translation": translate(event); break;
    }
    expire();
  }

  return feed;
}

// ---------- Where lines wrap, and what goes above the words ----------

const HAN = /\p{sc=Han}/u;
const CJK = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}ー]/u;
/** Particles and endings, which belong to the word before them. */
const ENDING = /^(?:[はがをにでとのもへやかねよなわばてただしん]|です|でし|ます|まし|ませ|ない|たい|けど|から|まで|より|だけ|ので|のに|って|てい|いる|たら|なら|とか|など|さん|たち|にし|よう)$/u;
/** Japanese never starts a line with these, but a <wbr> would allow it. */
const SMALL = /^[ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶー々ゝゞ]/u;
const PAUSE = /[、。，！？；：…]$/u;
const segmenters = new Map();

function wordsIn(text, lang) {
  if (!segmenters.has(lang)) {
    let segmenter;
    for (const locale of [lang || undefined, undefined]) {
      try { segmenter ??= new Intl.Segmenter(locale, {granularity: "word"}); } catch { /* Not a language it knows. */ }
    }
    segmenters.set(lang, segmenter);
  }
  return segmenters.get(lang)?.segment(text) ?? [];
}

/**
 * Where a line may wrap. Japanese has no spaces and a phone is about ten characters wide, so a browser alone starts
 * five rows in six inside a word or with a stray particle. Phrases mostly start with kanji or katakana, or after a
 * pause. Breaking there, and in kana only once the phrase is long, makes it one in seven. Measured on the Japanese
 * lines in tests/fixtures/tokenizer-eval.
 */
export function wraps(text, lang) {
  const found = [];
  let last = 0;
  for (const {segment, index, isWordLike} of wordsIn(text, lang)) {
    const before = text.slice(Math.max(0, index - 2), index);
    if (!index || !isWordLike || /[\p{Ps}\p{Pi}]$/u.test(before) || SMALL.test(segment)) continue;
    if (!/\s$/u.test(before)) {
      const wide = CJK.test(segment);
      const paused = PAUSE.test(before);
      if (!wide && !paused && !CJK.test(before.slice(-1))) continue;
      // 3時 and お茶 are one word.
      if (wide && /[\p{N}おご]$/u.test(before)) continue;
      const long = index + segment.length - last > 8 && !ENDING.test(segment);
      if (/^\p{sc=Hiragana}/u.test(segment) && !paused && !long) continue;
    }
    found.push(last = index);
  }
  return found;
}

const hiragana = text => text.replace(/[ァ-ヶ]/g, letter => String.fromCharCode(letter.charCodeAt(0) - 0x60));

/** A word in parts, with a reading over the kanji only: 食べる read たべる is 食(た) and べる. */
export function ruby({text, reading}) {
  const syllables = reading.split(/\s+/);
  const characters = [...text];
  // Pinyin and jyutping have one syllable for each character.
  if (syllables.length > 1 && syllables.length === characters.length) {
    return characters.map((character, i) => ({text: character, reading: syllables[i]}));
  }
  const word = hiragana(text);
  const sound = hiragana(reading);
  const room = Math.min(word.length, sound.length) - 1;
  let head = 0;
  let tail = 0;
  while (head < room && !HAN.test(word[head]) && word[head] === sound[head]) head++;
  while (tail < room - head && !HAN.test(word.at(-1 - tail)) && word.at(-1 - tail) === sound.at(-1 - tail)) tail++;
  return [
    {text: text.slice(0, head)},
    {text: text.slice(head, text.length - tail), reading: reading.slice(head, reading.length - tail)},
    {text: text.slice(text.length - tail)}
  ].filter(part => part.text);
}

/** A line as the pieces that may not wrap, each with its parts and the age of its newest character. */
export function pieces({text, tokens, born}, lang, readings) {
  const read = readings ? tokens.filter(token => token.reading && HAN.test(token.text)) : [];
  const ends = wraps(text, lang).filter(at => !read.some(token => token.start < at && at < token.end));
  let start = 0;
  return [...ends, text.length].filter(end => end > start).map(end => {
    const parts = [];
    let at = start;
    for (const token of read) {
      if (token.start < start || token.end > end) continue;
      if (token.start > at) parts.push({text: text.slice(at, token.start)});
      parts.push(...ruby(token));
      at = token.end;
    }
    if (at < end) parts.push({text: text.slice(at, end)});
    const piece = {parts, born: Math.max(...born.slice(start, end)), key: JSON.stringify(parts)};
    start = end;
    return piece;
  });
}

// ---------- Drawing ----------

/** Draws the feed into `root`. Words that didn't change are left alone, and so is a selection in them. */
function createStage(window, root) {
  const {document} = window;
  const rows = new Map();
  let glide;

  function element(name, className, parent) {
    const created = document.createElement(name);
    if (className) created.className = className;
    parent?.append(created);
    return created;
  }

  function draw({parts, born}) {
    const word = element("span");
    for (const {text, reading} of parts) {
      if (!reading) {
        word.append(text);
        continue;
      }
      const base = element("ruby", "", word);
      base.append(text);
      element("rt", "", base).textContent = reading;
    }
    const age = window.performance.now() - born;
    if (age < NEW_MS) {
      word.className = "new";
      word.style.animationDelay = `${-age}ms`;
    }
    element("wbr", "", word);
    return word;
  }

  function add(id) {
    const line = element("p", "line", root);
    const words = element("span", "words", line);
    const layers = (root.classList.contains("overlay") ? ["edge", "ink"] : ["ink"])
      .map(name => ({box: element("span", name, words), keys: []}));
    if (layers.length > 1) layers[0].box.setAttribute("aria-hidden", "true");
    const row = {line, layers, translation: element("span", "translation", line), drawn: []};
    rows.set(id, row);
    return row;
  }

  return function render({lines, lang}, {readings, translate}) {
    // Everything moves up when the newest words need another row. Slide it there. On air it goes at once, as it
    // does on television, because the overlay also drops a row at the top.
    const mark = root.classList.contains("overlay") ? null : root.lastElementChild;
    const before = mark?.getBoundingClientRect().top;

    if (root.lang !== lang) root.lang = lang;
    root.classList.toggle("readings", readings);
    root.classList.toggle("translating", !!translate);
    for (const [id, {line}] of rows) {
      if (lines.some(item => item.id === id)) continue;
      line.remove();
      rows.delete(id);
    }
    for (const item of lines) {
      const row = rows.get(item.id) ?? add(item.id);
      const wanted = [item.text, item.tokens, lang, readings];
      if (wanted.some((part, i) => part !== row.drawn[i])) {
        const next = pieces(item, lang, readings);
        for (const layer of row.layers) {
          let same = 0;
          while (same < next.length && layer.keys[same] === next[same].key) same++;
          while (layer.box.childNodes.length > same) layer.box.lastChild.remove();
          layer.box.append(...next.slice(same).map(draw));
          layer.keys = next.map(piece => piece.key);
        }
        row.drawn = wanted;
      }
      const translated = translate ? item.translation : "";
      if (row.translation.textContent !== translated) row.translation.textContent = translated;
      if (translated) row.translation.lang = translate;
    }

    if (!mark?.isConnected) return;
    glide?.cancel();
    const moved = before - mark.getBoundingClientRect().top;
    if (Math.abs(moved) < 1 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    glide = root.animate([{transform: `translateY(${moved}px)`}, {transform: "none"}],
      {duration: 180, easing: "cubic-bezier(.2, .7, .2, 1)"});
  };
}

// ---------- The connection ----------

/** The JSON of each server-sent event, in the batches they arrive in. */
export async function* readEvents(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) return;
      const frames = (rest + decoder.decode(value, {stream: true})).split("\n\n");
      rest = frames.pop();
      const events = frames.flatMap(frame => frame.split("\n"))
        .filter(line => line.startsWith("data: ")).map(line => JSON.parse(line.slice(6)));
      if (events.length) yield events;
    }
  } finally {
    reader.cancel().catch(() => {});
  }
}

/**
 * One stream at a time, and a fresh snapshot each time it opens. EventSource would hide why a request was
 * refused, and never stops trying. This tells a missing pairing from a lost network, and gives up.
 */
export function createClient({fetch, now, setTimeout, clearTimeout}, {path, onEvents, onState, onRefused}) {
  let stream;
  let timer;
  let retries = 0;

  function close() {
    clearTimeout(timer);
    stream?.abort();
    stream = undefined;
  }

  async function connect() {
    close();
    const mine = stream = new AbortController();
    timer = setTimeout(() => mine.abort(), CONNECT_MS);
    onState(retries ? "retrying" : "connecting");
    let status = 0;
    let opened;
    try {
      const response = await fetch(path(), {headers: {Accept: "text/event-stream"}, cache: "no-store", signal: mine.signal});
      status = response.status;
      if (response.ok) for await (const events of readEvents(response.body)) {
        if (stream !== mine) return;
        clearTimeout(timer);
        opened ??= now();
        onEvents(events);
      }
    } catch { /* A lost network, the time limit above or a damaged event. A new snapshot mends each of them. */ }
    if (stream !== mine) return;
    close();
    if (status === 401) return onState("unpaired");
    if (status === 403) return onRefused() ? connect() : onState("refused");
    // A stream that keeps opening and dropping counts as failing.
    if (now() - opened > MAX_WAIT_MS) retries = 0;
    if (retries === MAX_RETRIES) return onState(status === 503 ? "busy" : "offline");
    timer = setTimeout(connect, Math.min(500 * 2 ** retries++, MAX_WAIT_MS));
    onState("retrying");
  }

  return {
    close,
    open() {
      retries = 0;
      return connect();
    }
  };
}

// ---------- The demo ----------

/** Words separated by spaces, with their readings after a slash. `wrong>right` is misheard first. */
const SAMPLES = [
  ["これ は サンプル の 字幕/じまく です 。", "These are sample captions."],
  ["音声/おんせい は 使って/つかって い ませ ん 。", "No sound is being used."],
  ["長い/ながい 文/ぶん でも 、 小さい/ちいさい 画面/がめん で 読み/よみ やすい よう に 、 言葉/ことば の 切れ目/きれめ で 改行/かいぎょう し ます 。",
    "Even long sentences break between words, so they stay easy to read on a small screen."],
  ["菊間違い>聞き間違い/ききまちがい は 、 すぐ に 直り/なおり ます 。", "Misheard words are put right straight away."]
];

/** Sample captions as the PC would send them, each with the time to wait before it. */
export function* demoEvents() {
  let seq = 0;
  let id = 0;
  const event = (type, fields) => ({type, sessionId: "demo", seq: ++seq, atMs: 0, ...fields});
  yield [0, event("snapshot", {lang: "ja", live: true, lines: [], analysis: [], translations: []})];
  for (;;) for (const [sample, english] of SAMPLES) {
    const utteranceId = String(++id);
    const line = (text, revision, final) => ({line: {utteranceId, revision, text, startedAtMs: 0, updatedAtMs: 0, final}});
    const tokens = [];
    let text = "";
    let revision = 0;
    yield [id > 1 ? 1800 : 300, event("remove", {utteranceId: String(id - 2)})];
    for (const word of sample.split(" ")) {
      const [wrong, right] = word.includes(">") ? word.split(">") : ["", word];
      const [surface, reading] = right.split("/");
      if (wrong) yield [300, event(revision ? "revise" : "appear", line(text + wrong, ++revision, false))];
      tokens.push({id: `t${tokens.length}`, text: surface, start: text.length, end: text.length + surface.length, reading});
      text += surface;
      yield [wrong ? 700 : 130 + 45 * surface.length, event(revision ? "revise" : "appear", line(text, ++revision, false))];
      yield [40, event("analysis", {utteranceId, revision, baseRevision: null, tokens: [...tokens], insert: [], update: [], remove: []})];
    }
    yield [250, event("final", line(text, revision, true))];
    yield [450, event("translation", {utteranceId, revision, target: "en", text: english})];
  }
}

/** Plays the samples on this page. No network, no sound and nothing from the PC. */
function createDemo({setTimeout, clearTimeout}, onEvent) {
  let timer;
  const stop = () => clearTimeout(timer);
  return {
    stop,
    start() {
      stop();
      const script = demoEvents();
      (function next() {
        const [wait, event] = script.next().value;
        timer = setTimeout(() => {
          onEvent(event);
          next();
        }, wait);
      })();
    }
  };
}

// ---------- The pages ----------

/** Read again by /obs whenever it changes, so an overlay follows the /viewer that was paired in the same OBS. */
function readLook(window) {
  let saved;
  try { saved = JSON.parse(window.localStorage.getItem(LOOK)); } catch { /* Storage is off, or holds something else. */ }
  return {
    size: SIZES.includes(saved?.size) ? saved.size : "m",
    readings: saved?.readings === true,
    translate: TARGETS.includes(saved?.translate) ? saved.translate : ""
  };
}

export function mount(window) {
  const {document} = window;
  const find = id => document.getElementById(id);
  const clock = {
    now: () => window.performance.now(),
    setTimeout: (callback, wait) => window.setTimeout(callback, wait),
    clearTimeout: timer => window.clearTimeout(timer)
  };
  const root = find("lines");
  const plain = {readings: false, translate: ""};

  let look = readLook(window);
  let state = "connecting";
  let demoing = !find("stage") && window.location.search === "?preview=1";
  // What the PC agreed to send. A session shares readings and one translation only if its owner allowed them.
  let granted = plain;
  let notice = "";
  let awake = false;
  let shownInObs = true;

  const draw = createStage(window, root);
  const feed = createFeed(clock, show);
  const demo = createDemo(clock, event => {
    feed.apply(event);
    show();
  });
  const client = createClient({...clock, fetch: (...request) => window.fetch(...request)}, {
    path() {
      const query = [look.translate && `translate=${look.translate}`, look.readings && "analysis=1"].filter(Boolean).join("&");
      return query ? `${EVENTS}?${query}` : EVENTS;
    },
    onEvents(events) {
      for (const event of events) {
        if (event.type === "snapshot") {
          granted = {readings: event.features.analysis, translate: event.features.translationTarget ?? ""};
        }
        feed.apply(event);
      }
      state = "live";
      show();
    },
    onState(next) {
      state = next;
      feed.clear();
      show();
    },
    onRefused() {
      const same = other => look.readings === other.readings && look.translate === other.translate;
      if (same(plain)) return false;
      look = {...look, ...(same(granted) ? plain : granted)};
      notice = "This PC isn’t sharing that. It’s chosen in Miteiru’s Share captions window, before sharing starts.";
      return true;
    }
  });
  const page = find("stage") && createControls();

  function show() {
    feed.expire();
    if (root.dataset.size !== look.size) root.dataset.size = look.size;
    draw(feed, look);
    page?.update();
  }

  function wake() {
    if (demoing) demo.start();
    else client.open();
  }

  /** Nothing stays connected, or readable, in a page nobody can see. */
  function rest() {
    demo.stop();
    client.close();
    feed.clear();
    if (state === "live") state = "connecting";
    show();
  }

  function sync(visible = document.visibilityState !== "hidden" && shownInObs) {
    if (visible === awake) return;
    awake = visible;
    if (visible) wake();
    else rest();
  }

  /** Something changed that could bring captions back. */
  function nudge() {
    if (awake && !demoing && state !== "live") client.open();
  }

  document.addEventListener("visibilitychange", () => sync());
  window.addEventListener("pagehide", () => sync(false));
  window.addEventListener("pageshow", () => sync());
  // Not every version of OBS also hides the page of a hidden source.
  window.addEventListener("obsSourceVisibleChanged", ({detail}) => {
    shownInObs = detail?.visible !== false;
    sync();
  });
  window.addEventListener("online", nudge);
  // Pairing happens in /viewer. An /obs waiting next to it hears about it here, without asking the PC over and over.
  const paired = window.BroadcastChannel && new window.BroadcastChannel("miteiru-captions");
  if (paired) paired.onmessage = nudge;
  window.addEventListener("storage", ({key}) => {
    if (key !== LOOK || demoing) return;
    const {readings, translate} = look;
    look = readLook(window);
    if (awake && (look.readings !== readings || look.translate !== translate)) client.open();
    else show();
  });

  /** Everything around the captions on /viewer. The overlay has none of it. */
  function createControls() {
    const {body} = document;
    const local = window.location.hostname === "127.0.0.1";
    const [stage, options, readings, translate, input, connect] =
      ["stage", "options", "readings", "translate", "code", "connect"].map(find);
    const sizes = [...document.querySelectorAll("input[name=size]")];
    let pairing = false;
    let joined = false;
    /** The readings and translation to go back to after the demo, which shows both. */
    let kept = plain;

    const troubles = {
      offline: local ? "Can’t reach Miteiru. Sharing may be off."
        : "Can’t reach Miteiru. Sharing may be off, or Tailscale may be disconnected on your PC or here.",
      busy: "Too many viewers are connected. Close one, then try again.",
      refused: "Open this page from the address shown in Miteiru."
    };
    const labels = {connecting: "Connecting…", retrying: "Reconnecting…", unpaired: "Not paired", demo: "Demo", waiting: "Captions off", live: "Live"};

    function listening() {
      let name;
      try { name = new Intl.DisplayNames(["en"], {type: "language"}).of(feed.lang); } catch { /* Not known yet. */ }
      return name ? `Listening for ${name}…` : "Listening…";
    }

    function update() {
      const shown = demoing ? "demo" : state !== "live" ? state : !feed.known ? "connecting" : feed.live ? "live" : "waiting";
      const busy = feed.lines.length > 0;
      if (state === "live") joined = true;
      if (state === "unpaired" && !pairing) complain(joined ? "This device was disconnected. Pair it again to keep watching." : "");
      // Stay on the form while it tries, instead of going back and forth.
      if (state !== "connecting" && state !== "retrying") pairing = state === "unpaired";
      const asking = pairing && !demoing;
      body.dataset.state = shown;
      body.toggleAttribute("data-busy", busy);
      say("status", labels[shown] ?? "Not connected");
      const messages = {
        ...troubles, retrying: troubles.offline, live: listening(),
        waiting: "Captions are off on your PC. Start them in Miteiru and they’ll show up here."
      };
      say("message", messages[shown] ?? "");
      find("retry").hidden = !troubles[shown];
      find("obs-next").hidden = !window.obsstudio || demoing || state !== "live";
      find("stop-demo").hidden = !demoing;
      find("demo").hidden = demoing;
      find("overlay-demo").hidden = demoing || !local;
      find("sleep-tip").hidden = local;
      find("pair").hidden = !asking;
      stage.hidden = asking;
      for (const size of sizes) size.checked = size.value === look.size;
      readings.checked = look.readings;
      // Not while nothing changed: a phone may have the list open.
      if (translate.value !== look.translate) translate.value = look.translate;
      say("notice", notice);
      find("notice").hidden = !notice;
      // Screen readers get each finished line once, not every change on the way there.
      say("spoken", [...feed.lines].reverse().find(line => line.final)?.text ?? "");
    }

    /** Only when it changed, or a screen reader would say it again. */
    function say(id, text) {
      const box = find(id);
      if (box.textContent !== text) box.textContent = text;
    }

    function complain(text) {
      say("pair-error", text);
      input.setAttribute("aria-invalid", String(!!text));
    }

    function choose(change) {
      look = {...look, ...change};
      notice = "";
      try { window.localStorage.setItem(LOOK, JSON.stringify(demoing ? {...look, ...kept} : look)); } catch { /* It still applies until the page closes. */ }
      if (!demoing && !("size" in change)) client.open();
      else show();
    }

    function play(overlay) {
      kept = {readings: look.readings, translate: look.translate};
      look = {...look, readings: true, translate: "en"};
      demoing = true;
      options.open = false;
      client.close();
      feed.clear();
      show();
      root.classList.toggle("overlay", overlay);
      stage.classList.toggle("scene", overlay);
      demo.start();
    }

    function stop() {
      demo.stop();
      look = {...look, ...kept};
      demoing = false;
      feed.clear();
      show();
      root.classList.remove("overlay");
      stage.classList.remove("scene");
      client.open();
    }

    const digits = text => text.normalize("NFKC").replace(/\D/g, "").slice(0, 6);

    async function pair() {
      if (connect.disabled) return;
      const code = digits(input.value);
      if (code.length < 6) return complain("Type all 6 digits.");
      input.value = "";
      complain("");
      connect.disabled = true;
      const limit = new AbortController();
      const timer = clock.setTimeout(() => limit.abort(), CONNECT_MS);
      let status = 0;
      try {
        ({status} = await window.fetch(PAIR, {
          method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({code}), cache: "no-store", signal: limit.signal
        }));
      } catch { /* Not reachable. */ }
      clock.clearTimeout(timer);
      connect.disabled = false;
      if (status === 204) {
        paired?.postMessage("paired");
        if (awake && !demoing) client.open();
      } else {
        complain(status === 401 ? "That code didn’t work. Check it in Miteiru, or ask for a new one." : status ? troubles.refused : troubles.offline);
      }
    }

    find("pair-form").addEventListener("submit", event => {
      event.preventDefault();
      pair();
    });
    input.addEventListener("input", ({isComposing}) => {
      if (isComposing) return;
      const code = digits(input.value);
      if (input.value !== code) input.value = code;
      if (code.length === 6) pair();
    });
    find("retry").addEventListener("click", () => client.open());
    find("demo").addEventListener("click", () => play(false));
    find("first-demo").addEventListener("click", () => play(false));
    find("overlay-demo").addEventListener("click", () => play(true));
    find("stop-demo").addEventListener("click", stop);
    for (const size of sizes) size.addEventListener("change", () => choose({size: size.value}));
    readings.addEventListener("change", () => choose({readings: readings.checked}));
    translate.addEventListener("change", () => choose({translate: translate.value}));
    document.addEventListener("pointerdown", ({target}) => { if (!options.contains(target)) options.open = false; });
    document.addEventListener("keydown", ({key}) => {
      if (key !== "Escape" || !options.open) return;
      options.open = false;
      options.firstElementChild.focus();
    });
    return {update};
  }

  show();
  sync();
}

// The tests import this file without a page.
if (globalThis.document?.getElementById?.("lines")) mount(window);
