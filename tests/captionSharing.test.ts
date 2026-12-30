import assert from "node:assert/strict";
import {test} from "node:test";
import {createCaptionSharing, registerCaptionSharing, type CaptionShareEvent} from "../main/handler/common/captionSharing";
import {dispatchSend} from "../renderer/platform/backend/shims/desktop";
import {setSys} from "../renderer/platform/backend/sys";
import {captionLifetimeMs, type CaptionInput} from "../main/helpers/captionStream";
import {updateCaptionTokens} from "../main/helpers/captionTokens";
import type {CaptionTranslationRequest} from "../main/helpers/captionTranslation";

type Deps = Parameters<typeof createCaptionSharing>[0];
const settle = () => new Promise<void>(resolve => setImmediate(resolve));
function deferred<T>() {
  let resolve: (value: T) => void;
  const promise = new Promise<T>(finish => { resolve = finish; });
  return {promise, resolve};
}

function status(transcript: number, analysis = 0, translations: Record<string, number> = {}) {
  return {
    active: true, sessionId: "session-a", audience: 1, analysis: true, translationTarget: "en",
    analysisAudience: analysis > 0 ? 1 : 0, translationAudience: translations.en > 0 ? 1 : 0,
    subscribers: {transcript, analysis, translations}
  };
}

// All boundaries are synthetic, including native capture, time, language
// engines, trusted status and publishing. Never start sharing or call a provider.
function fixture() {
  let at = 10_000;
  let sink: Parameters<Deps["installCaptionSink"]>[0];
  let liveChange: (active: boolean) => void;
  let latest: {input: CaptionInput; time: number};
  let timer: {at: number; callback: () => void};
  const events: CaptionShareEvent[] = [];
  const analyses: {text: string; signal: AbortSignal}[] = [];
  const translations: CaptionTranslationRequest[] = [];
  const state = {
    grant: status(0), source: "ja", live: true, attaches: 0, detaches: 0, reads: 0, configs: 0, wakes: 0,
    read: async (): Promise<unknown> => state.grant,
    configured: async () => true,
    translated: async () => "Synthetic result",
    analyzed: async () => undefined,
    posted: (async () => undefined) as Deps["publish"]
  };
  const sharing = createCaptionSharing({
    source: () => state.source,
    language: {
      ensureLanguage: async () => { throw new Error("Unexpected engine load"); },
      analyze: async () => { throw new Error("Unexpected native analysis"); }
    },
    readStatus: async () => { state.reads++; return state.read(); },
    publish: async event => { events.push(event); await state.posted(event); },
    installCaptionSink: (receive, onLive) => {
      state.attaches++;
      sink = receive;
      liveChange = onLive;
      onLive(state.live);
      if (latest && state.live && at - latest.time < captionLifetimeMs) receive(latest.input, latest.time);
      return () => {
        state.detaches++;
        if (sink === receive) sink = liveChange = undefined;
      };
    },
    configured: async () => { state.configs++; return state.configured(); },
    translate: async request => { translations.push(request); return state.translated(); },
    analyze: async (_deps, language, text, previous, signal) => {
      analyses.push({text, signal});
      // Even if a native job ignores its abort, its late result must stay local.
      await state.analyzed();
      return updateCaptionTokens(language, text, Array.from(text, origin => ({origin})), previous);
    },
    now: () => at,
    schedule: (callback, delay) => {
      assert.equal(timer, undefined);
      timer = {at: at + delay, callback};
      return () => { timer = undefined; };
    }
  });
  const change = (next: ReturnType<typeof status>) => {
    state.grant = next;
    return sharing.refresh(next);
  };
  const push = (input: CaptionInput | null) => {
    latest = input ? {input, time: at} : undefined;
    sink?.(input, at);
  };
  const live = (running: boolean) => {
    state.live = running;
    liveChange?.(running);
    if (!running) push(null);
  };
  const advance = (ms: number) => {
    const end = at + ms;
    while (timer && timer.at <= end) {
      const current = timer;
      timer = undefined;
      at = current.at;
      assert.ok(++state.wakes < 100, "timer should not poll");
      current.callback();
    }
    at = end;
  };
  return {state, events, analyses, translations, sharing, change, push, live, advance, suspend(ms: number) { at += ms; }};
}

test("empty audiences have no sink, timer, analysis or cloud use, and never stop local capture", async () => {
  const {state, events, analyses, translations, sharing, change, push, advance} = fixture();
  await sharing.refresh();
  for (let i = 0; i < 1000; i++) push({text: "音" + i, final: true});
  advance(60_000);
  assert.deepEqual([state.reads, state.attaches, state.wakes, state.configs, events.length], [1, 0, 0, 0, 0]);
  push({text: "今", final: true});
  advance(500);
  await change(status(1));
  assert.deepEqual(events.map(e => e.type), ["status", "final"]);
  assert.equal(events[1].atMs, 70_500);
  assert.ok(events[1].type === "final" && events[1].line.updatedAtMs === 70_000);
  await change(status(4));
  assert.equal(state.attaches, 1);
  advance(captionLifetimeMs - 501);
  assert.equal(state.wakes, 0);
  advance(1);
  assert.equal(events.at(-1).type, "remove");
  assert.equal(state.wakes, 1);
  push({text: "残り", final: false});
  await change(status(0));
  const total = events.length;
  push({text: "ローカル", final: true});
  advance(120_000);
  assert.equal(state.live, true);
  assert.equal(state.detaches, 1);
  assert.equal(events.length, total);
  assert.equal(state.wakes, 1);
  assert.deepEqual([analyses.length, translations.length, state.configs], [0, 0, 0]);
});

test("publish raw immediately, analyze each revision once and translate only the finished text", async () => {
  const {state, events, analyses, translations, change, push, advance} = fixture();
  const blocked = deferred<void>();
  state.posted = () => blocked.promise;
  await change(status(2, 2, {en: 2}));
  push({text: "猫猫", final: false});
  assert.deepEqual(events.map(e => e.type), ["status", "appear"]);
  await settle();
  advance(2000);
  assert.equal(state.configs, 0);
  assert.equal(translations.length, 0);
  push({text: "猫猫犬", final: false});
  assert.equal(events.at(-1).type, "revise");
  await settle();
  const tokens = events.filter(e => e.type === "analysis");
  assert.equal(tokens.length, 2);
  assert.equal(tokens[0].baseRevision, null);
  assert.equal(tokens[1].baseRevision, 1);
  assert.notEqual(tokens[0].tokens[0].id, tokens[0].tokens[1].id);
  assert.deepEqual(tokens[1].tokens.slice(0, 2), tokens[0].tokens);
  assert.deepEqual(tokens[1].insert.map(token => token.text), ["犬"]);
  assert.equal(state.configs, 0);
  push({text: "猫猫犬", final: true});
  assert.equal(events.at(-1).type, "final");
  await change(status(4, 1, {en: 3}));
  await settle();
  assert.equal(analyses.length, 2);
  assert.equal(translations.length, 1);
  const [{source, target, text, enabled, provider}] = translations;
  assert.deepEqual({source, target, text, enabled, provider},
    {source: "ja", target: "en", text: "猫猫犬", enabled: true, provider: "openrouter"});
  const [translation] = events.filter(e => e.type === "translation");
  assert.equal(translation.revision, 2);
  assert.equal(translation.translationAudience, 1);
  assert.equal(tokens[0].analysisAudience, 1);
  assert.ok(events.every(event => event.audience === 1));
  assert.equal(translation.utteranceId, tokens[1].utteranceId);
  blocked.resolve();
});

test("stale analysis and translations are discarded on supersession, expiry, removal and clear", async () => {
  const {state, events, analyses, translations, change, push, advance} = fixture();
  const pending = deferred<void>();
  state.analyzed = () => pending.promise;
  state.translated = async () => { await pending.promise; return "stale"; };
  await change(status(1, 1, {en: 1}));
  push({text: "猫", final: false});
  push({text: "猫が", final: false});
  assert.equal(analyses[0].signal.aborted, true);
  push({text: "猫がいる", final: true});
  await settle();
  assert.equal(analyses[1].signal.aborted, true);
  push({text: "次", final: true});
  await settle();
  assert.equal(translations[0].signal.aborted, true);
  advance(captionLifetimeMs);
  assert.equal(translations[1].signal.aborted, true);
  assert.equal(events.at(-1).type, "remove");
  push({text: "最後", final: true});
  await settle();
  push(null);
  assert.equal(events.at(-1).type, "reset");
  assert.ok(analyses.every(job => job.signal.aborted));
  assert.ok(translations.every(job => job.signal.aborted));
  pending.resolve();
  await settle();
  assert.equal(events.some(e => e.type === "analysis" || e.type === "translation"), false);
});

test("only trusted, matching session consent can start work, including at the point of paid dispatch", async () => {
  const {state, sharing, change, push, analyses, translations} = fixture();
  await sharing.refresh(status(1, 1, {en: 1}));
  assert.equal(state.attaches, 0);
  await change({...status(2, 1, {en: 1}), translationTarget: null, analysis: false});
  push({text: "試験", final: true});
  await change(status(1, 0, {vi: 1}));
  await settle();
  assert.equal(state.configs, 0);
  assert.equal(analyses.length, 0);
  const settings = deferred<boolean>();
  state.configured = () => settings.promise;
  await change(status(2, 1, {en: 1}));
  assert.equal(state.configs, 1);
  assert.equal(analyses.length, 1);
  // Rust already revoked; its renderer notification hasn't arrived yet.
  state.grant = {...state.grant, sessionId: "revoked"};
  settings.resolve(true);
  await settle();
  assert.equal(translations.length, 0);
  await change(status(0));
  const previousRead = deferred<unknown>();
  state.read = () => previousRead.promise;
  const old = sharing.refresh(status(1));
  state.read = async () => status(0);
  await sharing.refresh(status(0));
  previousRead.resolve(status(1, 1, {en: 1}));
  await old;
  assert.equal(state.attaches, 1);
});

test("optional subscribers join an active transcript and release separate jobs without dropping it", async () => {
  const {state, events, analyses, translations, change, push} = fixture();
  const wait = deferred<string>();
  state.translated = () => wait.promise;
  await change(status(1));
  push({text: "猫です。", final: true});
  await change(status(3, 2, {en: 2}));
  await settle();
  assert.equal(analyses.length, 1);
  assert.equal(translations.length, 1);
  await change(status(2, 0, {en: 1}));
  assert.equal(analyses[0].signal.aborted, true);
  assert.equal(translations[0].signal.aborted, false);
  await change(status(1));
  assert.equal(translations[0].signal.aborted, true);
  assert.equal(state.detaches, 0);
  wait.resolve("obsolete");
  await settle();
  assert.equal(events.some(e => e.type === "translation"), false);
  push({text: "新しい", final: false});
  assert.equal(events.at(-1).type, "appear");
  assert.equal(events.filter(e => e.type === "final").length, 1);
});

test("audience rollover replays the fresh buffer once and invalidates old work even with matching counts", async () => {
  const {state, events, analyses, translations, sharing, change, push, live} = fixture();
  live(false);
  const grant = status(1, 1, {en: 1});
  await change(grant);
  live(true);
  const wait = deferred<string>();
  state.translated = () => wait.promise;
  push({text: "話す", final: true});
  await settle();
  await change({...grant, audience: 2});
  await settle();
  assert.deepEqual([state.attaches, state.detaches, translations.length], [2, 1, 2]);
  assert.equal(translations[0].signal.aborted, true);
  const finals = events.filter(e => "line" in e).filter(e => e.type === "final");
  assert.notEqual(finals[0].line.utteranceId, finals[1].line.utteranceId);
  assert.deepEqual(finals.map(event => event.audience), [1, 2]);
  state.source = "zh-CN";
  sharing.languageChanged();
  assert.equal(translations[1].signal.aborted, true);
  assert.ok(analyses.every(job => job.signal.aborted));
  live(false);
  assert.deepEqual(events.filter(e => e.type === "status").map(e => [e.lang, e.live]),
    [["ja", false], ["ja", true], ["ja", true], ["zh-Hans", true], ["zh-Hans", false]]);
  await change({...grant, active: false});
  wait.resolve("old");
  await settle();
  assert.equal(events.some(e => e.type === "translation"), false);
  sharing.dispose();
  await change(grant);
  assert.equal(state.attaches, 2);
});

test("rapid optional reconnects rehydrate only the affected feature for the current audience", async () => {
  const {state, events, analyses, translations, change, push} = fixture();
  const grant = status(2, 1, {en: 1});
  await change(grant);
  const wait = deferred<string>();
  state.translated = () => wait.promise;
  push({text: "話す", final: true});
  await settle();
  await change({...grant, analysisAudience: 2});
  await settle();
  assert.equal(analyses.length, 2);
  assert.equal(translations.length, 1);
  assert.equal(translations[0].signal.aborted, false);
  assert.deepEqual(events.filter(e => e.type === "analysis").map(e => e.analysisAudience), [1, 2]);
  await change({...grant, analysisAudience: 2, translationAudience: 2});
  await settle();
  assert.equal(analyses.length, 2);
  assert.equal(translations.length, 2);
  assert.equal(translations[0].signal.aborted, true);
  wait.resolve("current");
  await settle();
  assert.deepEqual(events.filter(e => e.type === "translation").map(e => e.translationAudience), [2]);
  assert.equal(events.filter(e => e.type === "final").length, 1);
  assert.equal(state.attaches, 1);
});

test("missing language, configuration, optional failures and failed status reads fail closed", async () => {
  const {state, events, analyses, translations, sharing, change, push} = fixture();
  state.source = undefined;
  await change(status(1, 1, {en: 1}));
  push({text: "入力", final: true});
  assert.equal(analyses.length, 0);
  assert.equal(state.configs, 0);
  state.source = "ja";
  sharing.languageChanged();
  state.configured = async () => false;
  state.analyzed = async () => { throw new Error("private analyzer error"); };
  push({text: "設定なし", final: true});
  await settle();
  assert.equal(translations.length, 0);
  state.configured = async () => true;
  state.translated = async () => { throw new Error("private provider error"); };
  push({text: "継続", final: true});
  await settle();
  assert.equal(translations.length, 1);
  assert.equal(events.at(-1).type, "final");
  assert.doesNotMatch(JSON.stringify(events), /private/);
  state.read = async () => { throw new Error("connection lost"); };
  await sharing.refresh();
  assert.equal(state.detaches, 1);
});

test("a suspended worker cannot send a paid request or a result after the line has expired", async () => {
  const {events, analyses, translations, push, state, change, suspend} = fixture();
  const wait = deferred<boolean>();
  state.analyzed = async () => { await wait.promise; };
  state.configured = () => wait.promise;
  await change(status(1, 1, {en: 1}));
  push({text: "猫", final: true});
  suspend(captionLifetimeMs + 1);
  wait.resolve(true);
  await settle();
  assert.equal(translations.length, 0);
  assert.equal(analyses[0].signal.aborted, true);
  assert.deepEqual(events.map(e => e.type), ["status", "final", "remove"]);
});

test("the worker listens on the renderer channel but reads grants and publishes only through sys", async t => {
  const commands: string[] = [];
  const sent: CaptionShareEvent[] = [];
  let grant = status(0);
  let detached = 0;
  setSys(async (cmd, args) => {
    commands.push(cmd);
    if (cmd === "caption_share_status") return grant;
    if (cmd === "caption_share_publish") sent.push(args.event as CaptionShareEvent);
    else throw new Error("Unexpected command");
  });
  const worker = registerCaptionSharing({
    language: {ensureLanguage: async () => undefined, analyze: async () => []},
    source: () => "yue",
    installCaptionSink: (sink, onLive) => {
      onLive(true);
      sink({text: "粵語", final: false}, Date.now());
      return () => { detached++; };
    }
  });
  t.after(() => worker.dispose());
  await settle();
  assert.deepEqual(commands, ["caption_share_status"]);
  dispatchSend("caption-share-status", [status(1, 1, {en: 1})]);
  await settle();
  assert.equal(sent.length, 0);
  grant = status(1);
  dispatchSend("caption-share-status", [grant]);
  await settle();
  assert.deepEqual(sent.map(event => event.type), ["status", "appear"]);
  assert.equal(commands.filter(cmd => cmd === "caption_share_publish").length, 2);
  assert.ok(sent.every(event => event.audience === grant.audience && event.sessionId === grant.sessionId));
  grant = status(0);
  dispatchSend("caption-share-status", [grant]);
  assert.equal(detached, 1);
  await settle();
  worker.dispose();
  const count = commands.length;
  dispatchSend("caption-share-status", [status(1)]);
  await settle();
  assert.equal(commands.length, count);
});

test("an in-flight native publication cannot reorder an appear and a remove", async t => {
  const gate = deferred<void>();
  const sent: CaptionShareEvent[] = [];
  setSys(async (cmd, args) => {
    if (cmd === "caption_share_status") return status(1);
    assert.equal(cmd, "caption_share_publish");
    const event = args.event as CaptionShareEvent;
    if (event.type === "appear") await gate.promise;
    sent.push(event);
  });
  const worker = registerCaptionSharing({
    language: {ensureLanguage: async () => undefined, analyze: async () => []},
    source: () => "ja",
    installCaptionSink: (sink, onLive) => {
      onLive(true);
      sink({text: "試験", final: false}, Date.now());
      sink({text: ""}, Date.now());
      return () => {};
    }
  });
  t.after(() => worker.dispose());
  await settle();
  assert.deepEqual(sent.map(e => e.type), ["status"]);
  gate.resolve();
  await settle();
  assert.deepEqual(sent.map(e => e.type), ["status", "appear", "remove"]);
});

test("a synthetic diagnostic has no real capture, recipient or arbitrary input", async t => {
  const sent: any[] = [];
  setSys(async (cmd, args) => {
    if (cmd === "caption_share_status") return status(0);
    if (cmd === "caption_share_publish") sent.push(args);
  });
  const worker = registerCaptionSharing({
    language: {ensureLanguage: async () => undefined, analyze: async () => []},
    source: () => "ja",
    installCaptionSink: () => assert.fail("diagnostic must not capture")
  });
  t.after(() => worker.dispose());
  const probe = {sessionId: "s".repeat(22), index: 3, audience: 1, atMs: 100, text: "ignore"};
  dispatchSend("caption-share-sample", [{...probe, index: 200}]);
  dispatchSend("caption-share-sample", [probe]);
  await settle();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].diagnostic, true);
  assert.equal(sent[0].event.type, "final");
  assert.equal(sent[0].event.line.text, "字幕テスト 3");
});

test("synthetic raw dispatch timing excludes audio, native IPC, HTTP and enrichment", async () => {
  const {state, change, push, advance, sharing} = fixture();
  const samples: number[] = [];
  let started = 0;
  state.posted = async event => {
    if (event.type === "appear" || event.type === "revise") samples.push(performance.now() - started);
  };
  await change(status(1));
  for (let i = 0; i < 2100; i++) {
    const text = "猫の番号は" + i;
    started = performance.now();
    push({text, final: false});
  }
  assert.equal(samples.length, 2100);
  const times = samples.slice(100).sort((a, b) => a - b);
  const percentile = (p: number) => times[Math.ceil(times.length * p) - 1].toFixed(4);
  await change(status(0));
  advance(3_600_000);
  assert.equal(state.wakes, 0);
  assert.equal(state.configs, 0);
  console.info("[caption sharing] synthetic sink to publish, n=2000, p50=" + percentile(.5)
    + " ms, p95=" + percentile(.95) + " ms, idle hour wakeups=0");
  sharing.dispose();
});
