/**
 * A self-check for CI on each OS. With MITEIRU_SMOKE_TEST=<results.json> the app checks the backend
 * worker, the store, the analyzer API, libmpv drawing under the page, a YouTube embed, reading the
 * subtitles inside an MKV and every language (installing the language packs first when the build ships
 * them), writes the results there and exits (code 1 if a step failed). It also checks, in this OS's
 * webview, how the My words panel holds its scroll position and how AI answers stream.
 * Also set MITEIRU_SMOKE_TRANSLATION=1 to run only the offline Study panel benchmark.
 * .github/workflows/release.yml runs it on the packaged apps, and desktop-check.yml on debug builds.
 */
import {mountYoutubeEmbed} from '../utils/youtubePlayer';
import {Channel, invoke} from '@tauri-apps/api/core';
import {emitTo} from '@tauri-apps/api/event';
import {getCurrentWebviewWindow} from '@tauri-apps/api/webviewWindow';
import {holdScrollPosition, topWithin, VOCAB_EDGE_MARGIN} from '../components/VideoPlayer/vocabScroll';
import {streamOpenRouterCompletion} from '../utils/openRouterClient';
import {isCaptionPack, isTranslationPack, translationPackId} from '../utils/languagePacks';
import {DEFAULT_FLOATING_FONT, fontStackFor} from '../utils/fonts';

interface StepResult {
  ok: boolean;
  ms: number;
  value?: unknown;
  error?: string;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T> => Promise.race([
  promise,
  new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms))
]);

// Exercise the packaged child page and its restricted permissions without opening an audio input.
async function checkFloatingCaptions() {
  const fonts = await document.fonts.load('700 32px Fredoka', 'Live');
  if (!fonts.length) throw new Error('Floating caption font missing');
  const main = getCurrentWebviewWindow();
  const waitFor = async (name: string, action: () => Promise<void>) => {
    let receive: (payload: unknown) => void;
    const reply = new Promise(resolve => { receive = resolve; });
    const unlisten = await main.listen(name, event => receive(event.payload));
    try {
      await action();
      return await withTimeout(reply, 6000);
    } finally {
      unlisten();
    }
  };
  try {
    await waitFor('caption-window-ready', () => invoke('set_caption_window', {open: true}));
    for (const clickThrough of [true, false]) {
      const result = await waitFor('caption-window-through', () => emitTo('captions', 'caption-line',
        {text: clickThrough ? '今日は雨' : '今日は晴れ', lang: 'ja', mic: false, clickThrough,
          fontFamily: clickThrough ? DEFAULT_FLOATING_FONT : fontStackFor('Noto Sans JP Variable')}));
      if (result !== clickThrough) throw new Error('Could not change click-through');
    }
  } finally {
    await waitFor('caption-window-closed', () => invoke('set_caption_window', {open: false}));
  }
  return 'Opened, received revisions, toggled click-through, closed';
}

const decodeBase64 = (text: string) => new TextDecoder().decode(Uint8Array.from(atob(text), (c) => c.charCodeAt(0)));

/** mpv reports a property after it is first read; read twice with a pause. */
const playerProperty = async (name: string) => {
  await invoke('player_get', {name});
  await sleep(300);
  return invoke<string | null>('player_get', {name});
};

/**
 * mpv's test pattern (lavfi) needs libavdevice, which media-kit's macOS libmpv lacks; elsewhere the
 * player reads raw RGB noise from /dev/urandom instead.
 */
const checkPlayer = async (platform: string) => {
  await invoke('player_open', {options: {'sub-visibility': 'no', mute: 'yes'}});
  // A see-through page, so a screenshot shows mpv's picture under the webview.
  document.documentElement.classList.add('miteiru-native-video');
  document.getElementById('__next')?.style.setProperty('visibility', 'hidden');
  const viewport = {x: 0, y: 0, width: innerWidth, height: innerHeight};
  await invoke('player_set_rect', {rect: viewport, viewport});
  if (platform === 'win32') {
    await invoke('player_command', {args: ['loadfile', 'av://lavfi:testsrc2=size=1280x720:rate=30']});
  } else {
    const raw = {
      'demuxer': 'rawvideo',
      'demuxer-rawvideo-w': '640',
      'demuxer-rawvideo-h': '360',
      'demuxer-rawvideo-mp-format': 'rgb24',
      'demuxer-rawvideo-fps': '30'
    };
    for (const [name, value] of Object.entries(raw)) await invoke('player_set', {name, value});
    await invoke('player_command', {args: ['loadfile', '/dev/urandom']});
  }
  await sleep(5000);
  const timePos = Number(await playerProperty('time-pos'));
  const result = {
    timePos,
    width: await playerProperty('width'),
    vo: await playerProperty('current-vo'),
    hwdec: await playerProperty('hwdec-current')
  };
  if (!(timePos > 1)) throw new Error(`playback did not advance: ${JSON.stringify(result)}`);
  return result;
};

/** Exercise the production fallback in this platform's webview, including its referrer and cleanup. */
const checkYouTube = async (videoId: string) => {
  const mount = document.createElement('div');
  Object.assign(mount.style, {position: 'fixed', right: '16px', bottom: '16px', zIndex: '50', width: '360px', height: '210px'});
  document.body.appendChild(mount);
  let dispose: (() => void) | undefined;
  let timeout: ReturnType<typeof setTimeout>;
  try {
    return await new Promise<string>((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error('No YouTube playback after 40 s')), 40_000);
      dispose = mountYoutubeEmbed(mount, {
        source: `https://www.youtube.com/watch?v=${videoId}`, muted: true, start: 0,
        clock: {set: () => undefined},
        onReady: (player) => {
          player.on('playing', () => resolve('playing'));
          player.play();
        },
        onError: reject
      });
    });
  } finally {
    clearTimeout(timeout);
    dispose?.();
    mount.remove();
  }
};

/**
 * Loads every language from the assets as this build ships them (zstd-compressed or in tables
 * when packaged): their tokenizers and dictionaries (src-tauri/src/sys/table.rs,
 * vnedict.txt.zst), a real lookup in each, then one stroke-order SVG from each stroke pack. A build
 * that bundles the language assets must load all four. A build that ships language packs instead
 * (src-tauri/src/sys/langpack.rs) installs them first, from MITEIRU_SMOKE_LANGUAGE_PACKS (Vietnamese
 * through a real download when MITEIRU_LANGUAGE_PACK_URL points at a local server), then loads all
 * four. A build with neither (the desktop check's) skips it.
 * Packaged 8.0 builds once failed Chinese this way, unseen, because nothing here loaded a language.
 */
const SMOKE_LANGUAGES = [
  {plugin: 'japanese', channel: 'loadKuromoji', query: 'queryJapanese', word: '日本'},
  {plugin: 'cantonese', channel: 'loadCantonese', query: 'queryChinese', word: '中國'},
  {plugin: 'mandarin', channel: 'loadChinese', query: 'queryChinese', word: '中国'},
  {plugin: 'vietnamese', channel: 'loadVietnamese', query: 'queryVietnamese', word: 'nước'}
];

interface PackStatus {
  manifestFound: boolean;
  baseUrl: string;
  packs: Array<{ id: string; file: string; state: string }>;
}

/** Installs every missing pack and returns the ms each took; null when there is nothing to install from. */
const installLanguagePacks = async (dir: string | null | undefined) => {
  const before = await invoke<PackStatus>('langpack_status');
  const optional = ({id}: {id: string}) => isTranslationPack(id) || isCaptionPack(id);
  if (!dir || !before.manifestFound || before.packs.every(optional)) return null;
  const separator = dir.includes('\\') ? '\\' : '/';
  // The page cannot read the environment: CI's local server shows as the base URL (a release's is on github.com).
  const localServer = /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(before.baseUrl);
  const installMs: Record<string, number> = {};
  const via: Record<string, string> = {};
  // Optional engines have their own installation tests.
  const skipped = new Set(before.packs.filter(optional).map(pack => pack.id));
  const notes: Record<string, number> = {};
  const characterWords: Record<string, string[]> = {};
  for (const pack of before.packs) {
    if (skipped.has(pack.id) || pack.state !== 'missing') continue;
    // Core-only distribution checks supply five files. The release job serves all packs.
    if (pack.id.startsWith('notes-') && !localServer &&
        !await invoke('fs_stat', {path: [dir, pack.file].join(separator)})) {
      skipped.add(pack.id);
      continue;
    }
    const onProgress = new Channel<unknown>();
    const t0 = Date.now();
    if (['vietnamese', 'notes-zh', 'notes-en'].includes(pack.id) && localServer) {
      await invoke('langpack_install', {id: pack.id, onProgress});
      via[pack.id] = 'download';
    } else {
      await invoke('langpack_install_file', {path: [dir, pack.file].join(separator), onProgress});
      via[pack.id] = 'file';
    }
    installMs[pack.id] = Date.now() - t0;
  }
  const after = await invoke<PackStatus>('langpack_status');
  const notInstalled = after.packs.filter((pack) => !skipped.has(pack.id) && pack.state !== 'installed' && pack.state !== 'bundled');
  if (notInstalled.length > 0) throw new Error(`not installed: ${notInstalled.map((pack) => `${pack.id} (${pack.state})`).join(', ')}`);
  const {langpackCharacterWords, langpackNote} = await import('./languagePacks');
  for (const [id, lang, term, region, glyph] of [
    ['notes-ja', 'ja', '食べる', 'ja', '読'],
    ['notes-yue', 'yue', '食飯', 'yue', '睇'],
    ['notes-zh', 'zh-CN', '学习', 'zh', '学'],
    ['notes-zh', 'zh-Hant', '學習', 'zhHant', '學'],
  ] as const) {
    if (skipped.has(id) || !after.packs.some(pack => pack.id === id)) continue;
    const note = await langpackNote(lang, term);
    if (!note?.grammar || note.examples.length < 2) throw new Error(`Missing ${lang} study examples for ${term}`);
    notes[id] = note.examples.length;
    const words = await langpackCharacterWords(region, glyph);
    if (!words.length || words.some(row => !row.term.includes(glyph) || !row.sentence.includes(row.term) || !row.meaning)) {
      throw new Error(`Invalid ${region} character examples for ${glyph}`);
    }
    characterWords[region] = words.map(row => row.term);
  }
  if (await invoke('langpack_note', {lang: 'vi', term: '食飯'})) throw new Error('Study notes leaked across languages');
  return {installMs, via, notes, characterWords};
};

/** Exercise the exported catalog, lesson chunk and the real tokenizer together. */
async function checkJapaneseGrammar() {
  const [{fetchJpGrammarCatalog, searchGrammarEntries}, {matchGrammarInTokens}, {examplePractice}] =
    await Promise.all([import('../utils/jpGrammarCatalog'), import('../utils/jpGrammarMatcher'), import('../utils/jpGrammarPractice')]);
  const {entries} = await fetchJpGrammarCatalog();
  const [entry] = searchGrammarEntries(entries, 'ta koto ga aru');
  if (entry?.id !== 'N5-62') throw new Error('Offline grammar search failed');
  const [item] = examplePractice([entry]);
  if (!item?.line.meaning) throw new Error('Missing Japanese practice example');
  const {sentence, start, end} = item.line;
  const tokens = await window.backend.invoke('analyzeText', sentence, 'num');
  if (!Array.isArray(tokens) || !matchGrammarInTokens(tokens, entries, '行く').some(match =>
    match.entry.id === entry.id && match.start === start && match.end === end)) {
    throw new Error('The tokenizer and grammar practice disagree on the highlighted phrase');
  }
  return {entries: entries.length, match: entry.id, phrase: sentence.slice(start, end)};
}

const checkLanguages = async () => {
  const {resources, smokeLanguagePacks} = await invoke<{ resources: string; smokeLanguagePacks?: string | null }>('sys_info');
  // Windows reports a verbatim path (\\?\C:\...), where "/" is not a separator.
  const separator = resources.includes('\\') ? '\\' : '/';
  let installed: Awaited<ReturnType<typeof installLanguagePacks>> = null;
  // fs_stat answers null for a missing file (it does not reject), so only a stat counts as bundled.
  const bundled = await Promise.all(SMOKE_LANGUAGES.map(({plugin}) => invoke('fs_stat', {
    path: [resources, 'language-assets', plugin, 'asset-manifest.json'].join(separator)
  }).then((stat) => stat != null, () => false)));
  if (!bundled.every(Boolean)) {
    installed = await installLanguagePacks(smokeLanguagePacks);
    if (!installed) return 'skipped: no language packs to install';
  }
  const loaded: Record<string, number> = {};
  const lookups: Record<string, number> = {};
  const spoken: Record<string, string[]> = {};
  let grammar: Awaited<ReturnType<typeof checkJapaneseGrammar>> | undefined;
  for (const {plugin, channel, query, word} of SMOKE_LANGUAGES) {
    const t0 = Date.now();
    const result = await window.backend.invoke(channel) as { ok?: number; message?: string } | undefined;
    if (result?.ok !== 1) throw new Error(`${channel}: ${result?.message ?? 'no answer'}`);
    loaded[plugin] = Date.now() - t0;
    // A real lookup through the backend, right after this language loads: Mandarin and Cantonese
    // share one Chinese dictionary slot, so a later load would answer for an earlier one.
    const entries = await window.backend.invoke(query, word, 5);
    if (!Array.isArray(entries) || entries.length === 0) throw new Error(`${query}(${word}) returned no entries`);
    lookups[plugin] = entries.length;
    // Exercise both the packaged Rust tokenizer and the spoken dictionary
    // loaded from the bundled or installed data file.
    if (plugin === 'mandarin') {
      const matches = await window.backend.invoke(query, '取件碼', 5);
      const tokens = await window.backend.invoke('analyzeText', '取件码发给你了。', 'num');
      if (!Array.isArray(matches) || matches[0]?.id !== 'miteiru:zh:取件碼' || !Array.isArray(tokens)
          || tokens[0]?.origin !== '取件码' || tokens[0]?.pinyin !== 'qu3 jian4 ma3') {
        throw new Error('Mandarin supplement lookup or reading failed');
      }
      spoken[plugin] = ['取件碼', tokens[0].origin];
    }
    if (plugin === 'japanese' || plugin === 'cantonese') {
      const ja = plugin === 'japanese';
      const slang = ja ? 'メロい' : '世一';
      const matches = await window.backend.invoke(query, slang, 5);
      if (!Array.isArray(matches) || matches[0]?.id !== (ja ? 'miteiru:ja:' : 'miteiru:yue:') + slang) {
        throw new Error(`Missing spoken entry for ${slang}`);
      }
      const text = ja ? '勝てない' : '你好叻';
      const tokens = await window.backend.invoke('analyzeText', text, 'num');
      if (!Array.isArray(tokens) || tokens.map(t => t.origin).join('') !== text) {
        throw new Error(`Failed to reconstruct ${text}`);
      }
      const words = tokens.map(t => ja ? t.basicForm : t.origin);
      if (words.join('/') !== (ja ? '勝つ' : '你/好/叻')) throw new Error(`Unexpected analysis of ${text}: ${words}`);
      spoken[plugin] = [slang, ...words];
      if (ja) grammar = await checkJapaneseGrammar();
    }
  }
  // Stroke data lives in data tables when packaged (docs/DATA_FORMAT.md): read 日 from both sets.
  const strokes: Record<string, number> = {};
  for (const [set, channel, file] of [['kanji', 'readKanjiSVG', '065e5.svg'], ['hanzi', 'readHanziSVG', '26085.svg']]) {
    const svg = await window.backend.invoke(channel, file);
    if (typeof svg !== 'string' || !svg.includes('<svg')) throw new Error(`stroke data: ${channel}(${file}) returned no SVG`);
    strokes[set] = svg.length;
  }
  const {loadRadicals, description, historyRow} = await import('../utils/radicals/data');
  const tree = await loadRadicals('清', true);
  const structure = description(tree, '清', 'zh');
  if (structure !== '⿰氵青' || !historyRow(tree, '清') || !tree.rare?.index.characters['𠀀']) {
    throw new Error('Incomplete character diagrams, rare data or historical references');
  }
  // Exercise the installed fonts and webview, not just the IDS record.
  // The pointer map is also the mask used to color each component.
  const {characterTree} = await import('../utils/radicals/tree');
  const {paintCharacter} = await import('../components/Radicals/CharacterInk');
  const {outsideInk} = await import('../utils/radicals/silhouette');
  const heart: Record<string, number | string> = {};
  // Interior points on the 256px canvas in the bundled SC, TC and JP
  // typefaces. Probe each component, including its easy-to-miss marks.
  const samples: [string, [number, number, number][]][] = [
    ['情', [[35, 94, 0], [61, 128, 0], [81, 76, 0], [156, 43, 1], [156, 161, 1]]],
    ['利', [[81, 100, 0], [156, 61, 1], [206, 212, 1]]],
    ['林', [[78, 114, 0], [175, 121, 1]]],
    ['芯', [[87, 58, 0], [168, 57, 0], [135, 120, 1], [39, 194, 1], [167, 213, 1], [207, 166, 1]]],
    ['喜', [[127, 45, 0], [90, 152, 0], [188, 216, 1]]],
    ['杉', [[75, 108, 0], [196, 38, 1], [204, 98, 1], [211, 164, 1]]],
    ['空', [[128, 48, 0], [100, 96, 0], [153, 95, 0], [127, 215, 1]]],
    ['亘', [[45, 45, 0], [179, 126, 1], [38, 211, 1]]],
    ['國', [[45, 207, 0], [178, 63, 1], [138, 81, 1], [77, 109, 1]]],
  ];
  const colored: Record<string, string> = {};
  for (const region of ['zh', 'zhHant', 'yue', 'ja'] as const) {
    colored[region] = '';
    for (const [glyph, probes] of samples) {
      const shape = characterTree(tree, glyph, region);
      if (glyph === '情' && shape.children.map(child => child.target).join('') !== '心青') {
        throw new Error('Missing 情 components');
      }
      const layers = await paintCharacter(shape, region);
      if (glyph === '情') heart[region] = layers?.weight ?? 'monochrome';
      if (!layers) continue;
      colored[region] += glyph;
      if (layers.owner[0] !== outsideInk) throw new Error('Active empty corner for ' + glyph);
      const size = Math.sqrt(layers.owner.length);
      for (const [x, y, expected] of probes) {
        const at = Math.floor(y * size / 256) * size + Math.floor(x * size / 256);
        if (layers.owner[at] !== expected) {
          throw new Error('Incorrect ' + glyph + ' stroke target in ' + region + ' at ' + x + ',' + y);
        }
      }
    }
  }
  return {...(installed ? {packs: installed} : {}), msPerLanguage: loaded, lookups, spoken, grammar, strokes, structure, heart, colored};
};

/** YouTube refusing the video itself, not the embedder, as it does for CI's datacenter addresses. */
const YOUTUBE_REFUSALS = new Set([100, 101, 150]);

// ---- A tiny Matroska file, built here so the MKV check needs no media file (EBML: id, size, data). ----

const concatBytes = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};

/** A number as `width` big-endian bytes. */
const bigEndian = (value: number, width: number) => {
  const out = new Uint8Array(width);
  for (let i = width - 1, rest = value; i >= 0; i--, rest = Math.floor(rest / 256)) out[i] = rest % 256;
  return out;
};

/** An element: its id (which carries its own length marker), an 8-byte size, then the data. */
const ebml = (id: number, ...data: Uint8Array[]) => {
  const body = concatBytes(...data);
  const idBytes = bigEndian(id, id > 0xffffff ? 4 : id > 0xffff ? 3 : id > 0xff ? 2 : 1);
  return concatBytes(idBytes, Uint8Array.of(0x01), bigEndian(body.length, 7), body);
};

const ebmlUint = (id: number, value: number, width = 4) => ebml(id, bigEndian(value, width));
const ebmlText = (id: number, text: string) => ebml(id, new TextEncoder().encode(text));

// A font signature and a recognizable payload to verify the binary IPC round trip.
const fontAttachment = Uint8Array.of(0, 1, 0, 0, 255, 128, 0, 1, 2, 3, 4, 5);

/** One Japanese SRT cue from 1 s to 2.5 s and a synthetic TrueType attachment. */
const tinyMkv = (text: string) => concatBytes(
  ebml(0x1A45DFA3, ebmlText(0x4282, 'matroska'), ebmlUint(0x4287, 4, 1), ebmlUint(0x4285, 2, 1)),
  ebml(0x18538067,
    ebml(0x1549A966, ebmlUint(0x2AD7B1, 1_000_000)),
    ebml(0x1941A469, ebml(0x61A7, ebmlText(0x466E, 'smoke.ttf'), ebml(0x465C, fontAttachment))),
    ebml(0x1654AE6B, ebml(0xAE, ebmlUint(0xD7, 1, 1), ebmlUint(0x83, 0x11, 1), ebmlText(0x86, 'S_TEXT/UTF8'), ebmlText(0x22B59C, 'jpn'))),
    // A BlockGroup: Block (track 1, +1000 ms, no lacing, the text) and BlockDuration 1500 ms.
    ebml(0x1F43B675, ebmlUint(0xE7, 0), ebml(0xA0,
      ebml(0xA1, Uint8Array.of(0x81, 0x03, 0xE8, 0x00), new TextEncoder().encode(text)),
      ebmlUint(0x9B, 1500))))
);

/**
 * Subtitles inside MKV files are read in Rust (src-tauri/src/sys/mkv.rs), with no FFmpeg: write a tiny
 * MKV to the temp folder, list its tracks, extract its subtitle and check the cue.
 */
const checkMkv = async () => {
  const {temp} = await invoke<{ temp: string }>('sys_info');
  const separator = temp.includes('\\') ? '\\' : '/';
  const path = [temp, `miteiru-smoke-${Date.now()}.mkv`].join(separator);
  await invoke('fs_write_bytes', tinyMkv('こんにちは'), {headers: {'x-path': encodeURIComponent(path)}});
  let srt = '';
  try {
    const info = await invoke<{ subtitleTracks: Array<{ index: number; codec: string; language?: string }> } | null>('mkv_tracks', {path});
    const track = info?.subtitleTracks[0];
    if (!track || track.codec !== 'subrip' || track.language !== 'jpn') throw new Error(`mkv_tracks gave ${JSON.stringify(info)}`);
    srt = await invoke<string>('mkv_extract_subtitle', {path, index: track.index});
    const text = await invoke<string>('fs_read_text', {path: srt});
    if (!text.includes('00:00:01,000 --> 00:00:02,500') || !text.includes('こんにちは')) throw new Error(`extracted ${JSON.stringify(text)}`);
    const {unpackMkvFonts} = await import('../hooks/useAssFonts');
    const fonts = unpackMkvFonts(await invoke<ArrayBuffer>('mkv_extract_fonts', {path}));
    if (fonts.length !== 1 || fonts[0].length !== fontAttachment.length || !fontAttachment.every((byte, i) => byte === fonts[0][i])) {
      throw new Error('MKV font attachment changed during extraction');
    }
    return {codec: track.codec, language: track.language, cue: text.trim().split(/\r?\n/).slice(1).join(' | '), fontBytes: fonts[0].length};
  } finally {
    await invoke('fs_rm', {path, recursive: false, force: true}).catch(() => undefined);
    if (srt) await invoke('fs_rm', {path: srt, recursive: false, force: true}).catch(() => undefined);
  }
};

/**
 * Waits until this window draws. macOS gives a window nobody can see no frames, and then no observer reports
 * anything: one behind another, or on a build machine whose display sleeps (#215). Asking for the front helps.
 */
const waitForFrames = async () => {
  const started = Date.now();
  const page = getCurrentWebviewWindow();
  for (let asked = 0; asked < 6; asked++) {
    const frames = new Promise<boolean>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))));
    if (await Promise.race([frames, sleep(5000).then(() => false)])) return {ms: Date.now() - started, askedForFront: asked};
    await page.unminimize().catch(() => undefined);
    await page.setFocus().catch(() => undefined);
  }
  throw new Error(`the window drew no frame in ${Date.now() - started} ms (${document.visibilityState}, ${document.hasFocus() ? "focused" : "not focused"})`);
};

/**
 * The My words panel adds cards when a sentinel at either end comes within VOCAB_EDGE_MARGIN of its
 * visible area, and holds its view by hand when cards change above it (vocabScroll.ts), since the
 * macOS and Linux webviews have no CSS scroll anchoring. This checks both with the panel's own helper
 * and margin, and records whether this engine anchors by itself.
 */
const checkScrollWindow = async () => {
  const frames = await waitForFrames();
  const CARD_PX = 50;
  const VIEW_PX = 400;
  const container = document.createElement('div');
  // On screen, since an off-screen root can be throttled, but all but invisible and out of the way.
  container.style.cssText = `position:fixed;top:0;left:0;width:300px;height:${VIEW_PX}px;overflow-y:auto;opacity:0.01;pointer-events:none;z-index:2147483647`;
  const list = document.createElement('div');
  container.append(list);
  const card = (label: string) => {
    const element = document.createElement('div');
    element.style.height = `${CARD_PX}px`;
    element.textContent = label;
    return element;
  };
  const cards = Array.from({length: 200}, (_, index) => card(`card ${index}`));
  list.append(...cards);
  document.body.append(container);
  try {
    // A card 600 px below the visible area counts as near (inside the 800 px margin); one 2,000 px below doesn't.
    const nearCard = cards[(VIEW_PX + 600) / CARD_PX];
    const farCard = cards[(VIEW_PX + 2000) / CARD_PX];
    const seen = await new Promise<Record<string, boolean>>((resolve, reject) => {
      const found: Record<string, boolean> = {};
      const observer = new IntersectionObserver((entries) => {
        for (const entry of entries) found[entry.target === nearCard ? 'near' : 'far'] = entry.isIntersecting;
        if ('near' in found && 'far' in found) {
          observer.disconnect();
          resolve(found);
        }
      }, {root: container, rootMargin: VOCAB_EDGE_MARGIN});
      observer.observe(nearCard);
      observer.observe(farCard);
      setTimeout(() => {
        observer.disconnect();
        reject(new Error(`the edge observer reported only ${JSON.stringify(found)}`));
      }, 5000);
    });
    if (!seen.near || seen.far) throw new Error(`edge observer: near ${seen.near}, far ${seen.far}`);

    // For the record: does this engine keep the view in place by itself when cards are added above?
    const anchor = cards[100];
    container.scrollTop = 100 * CARD_PX - VIEW_PX / 2;
    const beforeNative = topWithin(container, anchor);
    list.prepend(...Array.from({length: 20}, (_, index) => card(`native ${index}`)));
    const nativeAnchoring = Math.abs(topWithin(container, anchor) - beforeNative) < 1;

    // The panel's way: the engine's anchoring off, then the view held by hand, with cards added above...
    container.style.overflowAnchor = 'none';
    const beforeAdding = topWithin(container, anchor);
    list.prepend(...Array.from({length: 120}, (_, index) => card(`added ${index}`)));
    const movedPx = Math.round(topWithin(container, anchor) - beforeAdding);
    holdScrollPosition(container, anchor, beforeAdding);
    const offAfterAdding = Math.abs(topWithin(container, anchor) - beforeAdding);
    // ...and with cards dropped above, as when the window's far end is trimmed.
    const beforeDropping = topWithin(container, anchor);
    for (let index = 0; index < 60; index++) list.firstElementChild?.remove();
    holdScrollPosition(container, anchor, beforeDropping);
    const offAfterDropping = Math.abs(topWithin(container, anchor) - beforeDropping);
    if (offAfterAdding >= 1 || offAfterDropping >= 1) {
      throw new Error(`the view moved ${offAfterAdding} px after cards were added and ${offAfterDropping} px after they were dropped`);
    }
    return {edgeObserver: 'near fires, far does not', frames, nativeAnchoring, movedWithoutHoldingPx: movedPx, heldWithinPx: Math.max(offAfterAdding, offAfterDropping)};
  } finally {
    container.remove();
  }
};

/**
 * AI answers stream through the AI SDK and OpenRouter's provider (utils/openRouterClient.ts). This runs
 * that code in this OS's webview against a stand-in for OpenRouter: fetch is replaced for
 * https://openrouter.ai/ only, and only during this step, so nothing leaves the machine. It checks the
 * partial text, the whole answer, cancelling mid-stream, the message for a refused key, that requests
 * ask for no thinking by default, and that a model that must think is asked again without that.
 */
const checkAiStream = async () => {
  const realFetch = window.fetch;
  const answer = '{"summary": "A polite greeting.", "translation": "Good morning."}';
  let mode: 'ok' | 'slow' | 'refused' | 'mustThink' = 'ok';
  const bodies: Array<Record<string, unknown>> = [];
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith('https://openrouter.ai/')) return realFetch(input, init);
    let sent: Record<string, unknown> = {};
    try {
      sent = JSON.parse(String(init?.body ?? '{}'));
    } catch {
      // Not JSON: recorded as empty.
    }
    bodies.push(sent);
    if (mode === 'mustThink' && 'reasoning' in sent) {
      return Promise.resolve(new Response(JSON.stringify({error: {message: 'Reasoning is mandatory for this endpoint and cannot be disabled.', code: 400}}), {
        status: 400,
        headers: {'Content-Type': 'application/json'}
      }));
    }
    if (mode === 'refused') {
      return Promise.resolve(new Response(JSON.stringify({error: {message: 'No auth credentials found', code: 401}}), {
        status: 401,
        headers: {'Content-Type': 'application/json'}
      }));
    }
    const encoder = new TextEncoder();
    const pieces = answer.match(/[^]{1,8}/g) ?? [];
    const signal = init?.signal;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        let index = 0;
        const send = (data: unknown) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
        const next = () => {
          if (signal?.aborted) return;
          if (index < pieces.length) {
            send({id: 'smoke', model: 'smoke', choices: [{index: 0, delta: {role: 'assistant', content: pieces[index++]}, finish_reason: null}]});
            timer = setTimeout(next, mode === 'slow' ? 200 : 20);
            return;
          }
          send({id: 'smoke', model: 'smoke', choices: [{index: 0, delta: {content: ''}, finish_reason: 'stop'}], usage: {prompt_tokens: 1, completion_tokens: 1, total_tokens: 2}});
          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          controller.close();
        };
        signal?.addEventListener('abort', () => {
          clearTimeout(timer);
          try {
            controller.error(new DOMException('The operation was aborted.', 'AbortError'));
          } catch {
            // Already closed.
          }
        });
        next();
      }
    });
    return Promise.resolve(new Response(body, {status: 200, headers: {'Content-Type': 'text/event-stream'}}));
  }) as typeof fetch;
  const messages = [{role: 'user' as const, content: 'smoke test'}];
  try {
    const partials: string[] = [];
    const text = await streamOpenRouterCompletion('sk-smoke-test', 'smoke/model', messages, {onText: (latest) => partials.push(latest)});
    if (text !== answer) throw new Error(`the answer came back as ${JSON.stringify(text)}`);
    if (partials.length < 2 || partials[partials.length - 1] !== answer) throw new Error(`partial updates: ${JSON.stringify(partials)}`);
    // The smoke profile has no thinking setting, so the request asks for none.
    const reasoning = JSON.stringify(bodies[0]?.reasoning);
    if (reasoning !== JSON.stringify({effort: 'none', exclude: true})) throw new Error(`the request's reasoning was ${reasoning}`);

    mode = 'slow';
    const cancel = new AbortController();
    setTimeout(() => cancel.abort(), 300);
    const cancelled = await streamOpenRouterCompletion('sk-smoke-test', 'smoke/model', messages, {signal: cancel.signal})
      .then(() => 'finished anyway', (error: Error) => error.name);
    if (cancelled !== 'AbortError') throw new Error(`a cancelled request ended with ${cancelled}`);

    mode = 'refused';
    const refused = await streamOpenRouterCompletion('sk-smoke-test', 'smoke/model', messages)
      .then(() => 'answered', (error: Error) => error.message);
    if (!/didn't accept your key/.test(refused)) throw new Error(`a refused key said ${JSON.stringify(refused)}`);

    mode = 'mustThink';
    const before = bodies.length;
    const thought = await streamOpenRouterCompletion('sk-smoke-test', 'smoke/must-think', messages);
    const retried = bodies.slice(before).map((body) => 'reasoning' in body);
    if (thought !== answer || JSON.stringify(retried) !== JSON.stringify([true, false])) {
      throw new Error(`a model that must think: answer ${JSON.stringify(thought)}, requests with reasoning ${JSON.stringify(retried)}`);
    }
    return {partialUpdates: partials.length, reasoning, cancelled, refused, mustThink: 'asked again without reasoning'};
  } finally {
    window.fetch = realFetch;
  }
};

export const runSmokeTest = async (outPath: string, userData: string, platform: string, translationOnly = false) => {
  const started = Date.now();
  const results: Record<string, StepResult> = {};
  // Written before and after every step, so a crash still shows how far the test got.
  const save = (running?: string) => invoke('fs_write_text', {
    path: outPath,
    text: `${JSON.stringify(running ? {...results, running} : results, null, 2)}\n`,
    append: false
  }).catch(() => undefined);
  const step = async (name: string, run: () => Promise<unknown>, timeoutMs: number) => {
    await save(name);
    const t0 = Date.now();
    try {
      results[name] = {ok: true, ms: Date.now() - t0, value: await withTimeout(run(), timeoutMs)};
      results[name].ms = Date.now() - t0;
    } catch (error) {
      results[name] = {ok: false, ms: Date.now() - t0, error: error instanceof Error ? error.message : String(error)};
    }
    console.log(`[smoke] ${name}`, JSON.stringify(results[name]));
    await save();
  };

  const finish = async () => {
    const failed = Object.values(results).some((result) => !result.ok);
    await save();
    await invoke('smoke_test_exit', {code: failed ? 1 : 0});
  };
  const backend = () => step('backend', () => window.backend.invoke('getAppVersion'), 60000);
  if (translationOnly) {
    await backend();
    if (results.backend.ok) {
      await step('translation', async () => (await import('./smokeTranslation')).benchmarkTranslation(), 180000);
      const {packs} = await invoke<PackStatus>('langpack_status');
      for (const [lang, name] of [
        ['yue', 'cantoneseTranslation'], ['zh-CN', 'mandarinTranslation'], ['zh-TW', 'traditionalMandarinTranslation'],
      ] as const) {
        if (packs.some(pack => pack.id === translationPackId(lang)) || await window.backend.invoke('translation:offline-ready', lang)) {
          await step(name, async () => (await import('./smokeTranslation')).benchmarkTranslation(lang), 180000);
        }
      }
    }
    return finish();
  }

  await step('page', async () => ({url: location.href, userAgent: navigator.userAgent}), 1000);
  // Tauri's zoom hotkeys invoke this command; core:default does not grant it.
  await step('zoom', async () => {
    await invoke('plugin:webview|set_webview_zoom', {value: 1});
    return 'allowed';
  }, 1000);
  await backend();
  await step('store', async () => {
    await window.miteiruStore.set('smokeTest.value', 42);
    const value = await window.miteiruStore.get('smokeTest.value', 0);
    if (value !== 42) throw new Error(`read back ${JSON.stringify(value)}`);
    return value;
  }, 10000);
  await step('analyzer', async () => {
    const registrationPath = `${userData}/analyzer-server.json`;
    let registration: { port: number; token: string } | undefined;
    for (let attempt = 0; attempt < 20 && !registration; attempt++) {
      registration = await invoke<string>('fs_read_text', {path: registrationPath}).then(JSON.parse, () => undefined);
      if (!registration) await sleep(500);
    }
    if (!registration) throw new Error('analyzer-server.json was not written');
    type HttpReply = { status: number; body_base64?: string; bodyBase64?: string };
    const bodyOf = (reply: HttpReply) => JSON.parse(decodeBase64(reply.bodyBase64 ?? reply.body_base64 ?? ''));
    const response = await invoke<HttpReply>('http_request', {
      request: {url: `http://127.0.0.1:${registration.port}/health`, timeoutMs: 10000}
    });
    const body = bodyOf(response);
    if (response.status !== 200 || !body.ok) throw new Error(`health answered ${response.status}`);
    // The MCP endpoint AI assistants reach through `miteiru --mcp` (main/mcp/protocol.ts).
    const mcp = await invoke<HttpReply>('http_request', {
      request: {
        url: `http://127.0.0.1:${registration.port}/mcp`,
        method: 'POST',
        headers: {'Content-Type': 'application/json', 'X-Miteiru-Analyzer-Token': registration.token},
        body: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'tools/list'}),
        timeoutMs: 10000
      }
    });
    const tools = bodyOf(mcp)?.result?.tools;
    if (mcp.status !== 200 || !Array.isArray(tools) || tools.length === 0) throw new Error(`MCP tools/list answered ${mcp.status}`);
    return {port: registration.port, plugins: body.supportedPlugins?.length, mcpTools: tools.length};
  }, 20000);
  if (platform === 'win32') await step('floatingCaptions', checkFloatingCaptions, 30000);
  await step('player', () => checkPlayer(platform), 30000);
  await step('youtube', () => checkYouTube('-yslFBRBM2c').catch((error: Error) => {
    const code = Number(/error (\d+)/.exec(error.message)?.[1]);
    if (YOUTUBE_REFUSALS.has(code)) return `embed accepted; YouTube refused the video here (error ${code})`;
    throw error;
  }), 45000);

  await step('mkv', () => checkMkv(), 15000);
  await step('scrollWindow', () => checkScrollWindow(), 45000);
  await step('aiStream', () => checkAiStream(), 20000);
  await step('languages', () => checkLanguages(), 180000);
  await step('englishSubtitles', async () => {
    const {packs} = await invoke<PackStatus>('langpack_status');
    const english = packs.find(pack => pack.id === 'notes-en');
    if (!english) return 'skipped: no English pack in this build';
    if (english.state !== 'installed') throw new Error('English pack was not installed');
    const {englishDefinition} = await import('../utils/englishDefinitions');
    const senses: Record<string, number> = {};
    for (const word of ['chasm', 'harvest', 'inscrutable', 'tenuous']) {
      const entry = await englishDefinition(word);
      if (!entry.note?.definition || !entry.note.note || !entry.senses.length) {
        throw new Error(`Incomplete offline English entry for ${word}`);
      }
      senses[word] = entry.senses.length;
    }
    for (const [word, target] of [['went', 'go'], ['happy', 'unhappy'], ['happiness', 'happy'], ['children', 'child']]) {
      const entry = await englishDefinition(word);
      if (!entry.related?.some(link => link.word === target)) throw new Error(`Missing link from ${word} to ${target}`);
    }
    return {senses, wordFamilies: true};
  }, 15000);
  // Leave the picture up long enough for the workflow's screenshot.
  await sleep(Math.max(0, 40000 - (Date.now() - started)));
  await finish();
};
