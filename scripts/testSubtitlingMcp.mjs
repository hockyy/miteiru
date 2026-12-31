// Subtitling practice in the real app: a hidden window, real mpv and generated clips, driven only through its MCP controls.
//   node scripts/testSubtitlingMcp.mjs                                 the checkout's debug build
//   node scripts/testSubtitlingMcp.mjs --release <pack directory>      the checkout's release build
//   node scripts/testSubtitlingMcp.mjs --installed <pack directory>    the installed Windows build (docs/LOCAL_API.md)
//   Append --pairs <first.huf> <second.huf> to test two Kairos exports on copies in the isolated profile.
//   Or use --finish <first.huf> <second.huf> to translate every supplied Japanese line into both languages.
import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {once} from 'node:events';
import {copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {setTimeout as delay} from 'node:timers/promises';

const installed = process.argv[2] === '--installed';
const release = process.argv[2] === '--release';
const finish = process.argv[4] === '--finish';
const pairs = finish || process.argv[4] === '--pairs' ? process.argv.slice(5) : null;
assert.ok(!process.argv[4] || pairs?.length === 2, 'Use --pairs or --finish with two HUFs after the pack directory');
assert.ok(!process.argv[2] || ((installed || release) && process.platform === 'win32' && process.argv[3]),
  'Usage: node scripts/testSubtitlingMcp.mjs [--installed|--release <verified pack directory>]');
const exe = installed ? join(process.env.LOCALAPPDATA, 'Miteiru', 'miteiru.exe')
  : resolve('src-tauri/target', release ? 'release' : 'debug', 'miteiru' + (process.platform === 'win32' ? '.exe' : ''));
const profile = mkdtempSync(join(tmpdir(), 'miteiru-mcp-test-'));
const env = {...process.env, MITEIRU_USER_DATA_DIR: profile, MITEIRU_MCP_TEST: '1', MITEIRU_MUTED: '1'};
delete env.MITEIRU_SMOKE_TEST;
let app, bridge, replies, snapshot;
let seq = 0;

// ---- Clips -----------------------------------------------------------------------------------

const folder = join(profile, 'Subtitling');
const word = (content, hiragana = content, startAtMs) => ({content, rubyMap: {hiragana}, ...(startAtMs === undefined ? {} : {startAtMs})});
const lines = [
  {id: 'wait', startMs: 500, endMs: 1500, words: [word('ちょっと', undefined, 0), word('待って', 'まって', 500)], translations: {en: 'Hold on a moment.', id: 'Tunggu sebentar.'}},
  {id: 'hat', startMs: 2000, endMs: 3000, words: [word('帽子', 'ぼうし'), word('が'), word('飛んだ', 'とんだ')], translations: {en: 'My hat took off.', id: 'Topiku terbang.'}},
  // Shorter than any delay a player could hide behind.
  {id: 'blink', startMs: 3500, endMs: 3560, words: [word('あ')]},
  // Written a little past the last frame, as a cut file can be.
  {id: 'last', startMs: 5200, endMs: 6400, words: [word('お', 'お'), word('わり', 'わり')], translations: {en: 'The end.'}},
];
/** What must never reach an assistant: the clip's lines, its translations and what the learner wrote. */
const secrets = ['ちょっと', '待って', '帽子', 'ぼうし', '飛んだ', 'Hold on a moment', 'Tunggu', 'My hat', 'Topiku', 'The end', 'boushi', 'Wait a second', 'fixture.mp4', 'fixture.huf'];

function writeClips() {
  mkdirSync(folder);
  const video = (name, seconds, size) => execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', `testsrc2=s=${size}:r=30:d=${seconds}`, '-f', 'lavfi', '-i', `sine=f=300:d=${seconds}`,
    '-c:v', 'mpeg4', '-c:a', 'aac', '-shortest', join(folder, name)], {windowsHide: true});
  const huf = (name, sentences, extra = {}) => writeFileSync(join(folder, name), JSON.stringify({format: 'holokara-unified-format', version: '0.1.0', syncMs: 0, sentences, ...extra}));
  video('fixture.mp4', 6, '180x320');
  huf('fixture.huf', lines, {id: 'test:fixture', title: 'Hat trick', singer: 'Tester', practice: 'dictation'});
  video('plain.mp4', 3, '320x180');
  huf('plain.huf', [{startMs: 200, endMs: 1200, words: [{content: 'お腹すいた'}]}], {practice: 'dictation'});
  copyFileSync(join(folder, 'fixture.mp4'), join(folder, 'source.mp4'));
  huf('source.huf', [lines[0], {...lines[1], translations: undefined}]);
  video('broken.mp4', 1, '64x64');
  writeFileSync(join(folder, 'broken.huf'), '{');
  huf('alone.huf', lines);
}

/** A build that installs language packs starts without any. Borrow the ones on this PC, by copy. */
function copyPacks() {
  if (!existsSync(join(dirname(exe), 'language-packs.json'))) return;
  const root = join(process.env.LOCALAPPDATA ?? '', 'id.hocky.miteiru', 'language-packs');
  for (const id of ['japanese-', 'hanzi-']) {
    const name = existsSync(root) && readdirSync(root).filter(entry => entry.startsWith(id)).sort().at(-1);
    assert.ok(name, 'This debug build expects language packs. Install Japanese in Miteiru once, or remove the stale language-packs.json beside the debug executable.');
    cpSync(join(root, name), join(profile, 'language-packs', name), {recursive: true});
  }
}

// ---- App and bridge --------------------------------------------------------------------------

async function start() {
  app = spawn(exe, [], {env, windowsHide: true, stdio: ['ignore', 'ignore', 'inherit']});
  await once(app, 'spawn');
  for (let i = 0; i < 300; i++) {
    assert.equal(app.exitCode, null, 'The test window exited');
    try { if (JSON.parse(readFileSync(join(profile, 'analyzer-server.json'), 'utf8')).pid === app.pid) return; } catch { /* not ready */ }
    await delay(100);
  }
  throw new Error('The isolated app did not register.');
}
async function stop(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  const closed = once(child, 'exit');
  child.kill();
  await closed;
}
async function rpc(method, params = {}) {
  bridge.stdin.write(JSON.stringify({jsonrpc: '2.0', id: ++seq, method, params}) + '\n');
  const line = await replies.next();
  assert.ok(!line.done, 'Bridge disconnected during ' + method);
  const reply = JSON.parse(line.value);
  assert.ok(!reply.error, reply.error?.message);
  return reply.result;
}
async function connect() {
  bridge = spawn(exe, ['--mcp'], {env, windowsHide: true, stdio: ['pipe', 'pipe', 'inherit']});
  await once(bridge, 'spawn');
  replies = createInterface({input: bridge.stdout})[Symbol.asyncIterator]();
  await rpc('initialize', {protocolVersion: '2025-06-18'});
  bridge.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
}
async function tool(name, args = {}) {
  const result = await rpc('tools/call', {name, arguments: args});
  if (result.isError) throw new Error(name + ': ' + result.content[0].text);
  return result.structuredContent;
}
const state = () => snapshot.state.subtitling;
const control = id => snapshot.controls.find(item => item.id === id);
function redacted() {
  const seen = JSON.stringify(snapshot);
  for (const secret of [...secrets, folder, folder.replace(/\\/g, '\\\\')]) assert.ok(!seen.includes(secret), 'An assistant could read ' + secret);
}
async function waitFor(ready, what, tries = 150) {
  for (let i = 0; i < tries; i++) {
    snapshot = await tool('inspect_app');
    if (ready()) return redacted();
    await delay(60);
  }
  throw new Error('Timed out waiting for ' + what + ': ' + JSON.stringify(state() ?? snapshot.view));
}
async function act(id, inputs = {}) {
  await waitFor(() => control(id), id);
  assert.ok(!control(id).requiresDecision, 'The test must leave decisions to the learner: ' + id);
  snapshot = await tool('app_action', {instance: snapshot.instance, id, inputs});
  redacted();
}
const go = (name, inputs) => act('subtitling.' + name, inputs);
const near = (actual, expected, room, what) => assert.ok(Math.abs(actual - expected) <= room, `${what}: ${actual} is not within ${room} of ${expected}`);
async function stopsAt(seconds, what) {
  await waitFor(() => !state().player.playing, what);
  near(state().player.seconds, seconds, 0.12, what);
}
async function openShelf(count = 4) {
  await waitFor(() => snapshot.state.home, 'Home');
  await act('home.selectLanguage', {language: 'ja'});
  assert.ok(snapshot.state.home.selected.available, 'Japanese is not available to the isolated app');
  await act('home.subtitle');
  await waitFor(() => state()?.view === 'clips' && state().ready && state().clips.length === count, 'the list of clips');
}
const clip = title => state().clips.find(item => item.title === title).id;

// ---- The practice ----------------------------------------------------------------------------

async function checkShelf() {
  assert.deepEqual([state().folder, state().folderMissing, state().unpaired], ['Subtitling', false, 1]);
  assert.deepEqual(state().clips.map(item => [item.title, item.lines, item.playable]), [['broken', 0, false], ['Hat trick', 4, true], ['plain', 1, true], ['source', 2, true]]);
  assert.ok(control('subtitling.folder').requiresDecision, 'Only the learner chooses a folder');
  for (const {id, inputs} of snapshot.controls) assert.ok(!Object.keys(inputs).some(key => /path|file|folder/i.test(key)), id + ' takes a path');
  await assert.rejects(tool('app_action', {instance: snapshot.instance, id: 'subtitling.open', inputs: {clip: 'C:/Windows'}}), /must be one of/);
}

function checkSource() {
  const {translationOnly, track, japanese, clip} = state();
  assert.deepEqual([translationOnly, japanese.provided, japanese.open, japanese.ending, japanese.tries, japanese.checked, clip.done.ja],
    [true, true, false, null, 0, false, 0], 'Supplied Japanese is ready without a dictation score');
  assert.ok(['en', 'id'].includes(track));
  for (const action of ['line', 'track']) assert.deepEqual(control('subtitling.' + action).inputs.track.enum, ['en', 'id']);
  for (const action of ['check', 'hint', 'hear', 'reveal', 'accept', 'redo']) assert.ok(!control('subtitling.' + action), action);
}

async function checkSuppliedJapanese() {
  const card = state().clips.find(item => item.title === 'source');
  assert.deepEqual([card.translationOnly, card.track, card.complete, card.remaining], [true, 'en', 0, 2]);
  await go('open', {clip: card.id});
  await waitFor(() => state().player?.ready, 'the clip with supplied Japanese');
  checkSource();
  assert.ok(!state().hasText && !control('subtitling.compare') && !control('subtitling.ask'));
  for (const [action, inputs] of [['track', {track: 'ja'}], ['line', {number: 2, track: 'ja'}]]) {
    await assert.rejects(tool('app_action', {instance: snapshot.instance, id: 'subtitling.' + action, inputs}), /must be one of/);
  }
  // A learner can ask about their translation before uncovering the clip's version.
  await go('write', {text: 'Wait a second'});
  await go('ask');
  const id = state().translation.waiting;
  const {requests} = await tool('list_practice_requests', {id});
  assert.deepEqual([requests[0].sentence, requests[0].attempt, requests[0].clipTranslation], ['ちょっと待って', 'Wait a second', undefined]);
  await tool('answer_practice_request', {id, response: JSON.stringify({correct: true, explanation: 'Same meaning.', changes: []})});
  await waitFor(() => state().translation.reviews === 1, 'the review with supplied Japanese');
  assert.equal(state().translation.compared, false);
  await go('compare');
  await go('next');
  checkSource();
  assert.deepEqual([state().line.number, state().track, state().translation.offered, state().hasText], [2, 'en', false, false]);
  await go('write', {text: 'My hat flew off!'});
  await go('compare');
  assert.equal(state().clip.remaining, 0, 'A translation without a reference can be finished');
  await go('clips');
  const {clips} = JSON.parse(readFileSync(join(profile, 'subtitling.json'), 'utf8'));
  assert.ok(Object.values(clips[card.id].lines).every(row => !row.ja), 'No Japanese drafts were created');
}

async function checkPlayback() {
  await waitFor(() => state().player.seconds > 0.5, 'the first line playing by itself');
  await stopsAt(1.5, 'line 1 stops at its end');
  // Jump forward and back, so positions from the old place arrive during the new seek.
  await go('line', {number: 2});
  await go('line', {number: 1});
  await waitFor(() => state().player.playing && state().player.seconds < 1.5, 'line 1 again');
  await stopsAt(1.5, 'line 1 after jumping');
  await go('line', {number: 3});
  await delay(700);
  snapshot = await tool('inspect_app');
  assert.equal(state().player.playing, false, 'A 60 ms line must not run into the next one');
  near(state().player.seconds, 3.56, 0.12, 'the shortest line');
  await go('play');
  await stopsAt(3.56, 'replaying the 60 ms line');
  await go('loop', {on: true});
  await go('line', {number: 4});
  await delay(2600);
  snapshot = await tool('inspect_app');
  assert.ok(state().player.playing && state().player.seconds >= 5.1, 'The last line repeats past the end of the file');
  await go('loop', {on: false});
  await stopsAt(6, 'the last line stops with the file');
  await go('play');
  await waitFor(() => state().player.playing && state().player.seconds < 5.9, 'the last line plays again from the end of the file');
}

async function checkJapanese() {
  await go('line', {number: 1});
  assert.ok(!control('subtitling.hear'));
  await go('write', {text: 'choto matte'});
  await go('check');
  assert.deepEqual(state().japanese.listenFor, ['stop']);
  await go('loop', {on: true});
  await go('hear', {issue: 1});
  await stopsAt(1.12, 'a slow correction ends just after the missed word');
  await delay(320);
  snapshot = await tool('inspect_app');
  assert.deepEqual([state().player.playing, state().player.loop, state().japanese.open, state().japanese.tries], [false, true, true, 1]);
  await go('loop', {on: false});
  await go('write', {text: 'chotto mate'});
  await go('check');
  assert.deepEqual([state().japanese.open, state().japanese.caught, state().japanese.total, state().japanese.listenFor, state().japanese.blanks], [true, 1, 2, ['stop'], [2]]);
  assert.ok(!control('subtitling.ask') && !control('subtitling.compare'));
  await go('hint', {word: 2});
  await go('write', {text: 'chotto matte janai'});
  await go('check');
  assert.deepEqual([state().japanese.open, state().japanese.listenFor], [true, ['extra']], 'An added “not” is never right');
  await go('write', {text: 'ちょっと、まって！'});
  await go('check');
  assert.deepEqual([state().japanese.open, state().japanese.ending, state().japanese.tries], [false, 'caught', 4]);
  assert.ok(!control('subtitling.hear'));
  await go('again');
  assert.deepEqual([state().japanese.open, state().japanese.ending, state().hasText], [true, 'caught', false]);
  await go('reveal');
  await go('line', {number: 2});
  await go('check');
  assert.deepEqual([state().japanese.tries, state().japanese.blanks], [0, [1, 2, 3]]);
  await go('reveal');
  assert.equal(state().japanese.ending, 'shown');
}

async function checkTranslation() {
  await go('line', {number: 1, track: 'en'});
  await go('write', {text: 'Wait a second'});
  assert.deepEqual(state().translation, {offered: true, compared: false, verdict: null, waiting: null, reviews: 0});
  await go('compare');
  await go('judge', {verdict: 'works'});
  await go('ask');
  const id = state().translation.waiting;
  const {requests, total} = await tool('list_practice_requests', {id});
  assert.equal(total, 1);
  assert.deepEqual([requests[0].sentence, requests[0].attempt, requests[0].target, requests[0].clipTranslation], ['ちょっと待って', 'Wait a second', 'English', 'Hold on a moment.']);
  await assert.rejects(tool('answer_practice_request', {id, response: '{}'}), /Return JSON/);
  await assert.rejects(tool('answer_practice_request', {id, response: JSON.stringify({correct: false, translation: 'Wait a second', explanation: 'Try this.'})}), /Retry this review/);
  await tool('answer_practice_request', {id, response: JSON.stringify({correct: true, translation: '', explanation: 'Same meaning, same hurry.', changes: []})});
  await waitFor(() => state().translation.reviews === 1 && !state().translation.waiting, 'the review on its line');
  await assert.rejects(tool('answer_practice_request', {id, response: '{}'}), /no longer pending/);
  await go('track', {track: 'id'});
  await go('write', {text: 'Tunggu dong'});
  await go('compare');
  await go('ask');
  const pending = state().translation.waiting;
  await go('again');
  assert.equal(state().translation.waiting, pending);
  await tool('answer_practice_request', {id: pending, response: JSON.stringify({correct: true, explanation: 'The casual appeal fits.', changes: []})});
  await waitFor(() => !state().translation.waiting, 'a late reply to the first attempt');
  assert.equal(state().translation.reviews, 0);
  await go('track', {track: 'en'});
  assert.equal(state().translation.reviews, 1);
  await go('again');
  assert.deepEqual([state().translation.reviews, state().hasText, state().translation.compared], [0, false, false]);
  await go('write', {text: 'Hang on!'});
  await go('compare');
  assert.equal(state().translation.reviews, 1);
  await go('judge', {verdict: 'works'});
  await go('track', {track: 'id'});
  assert.equal(state().translation.reviews, 0);
  await go('write', {text: 'Tunggu sebentar dong'});
  await go('compare');
  assert.equal(state().translation.reviews, 1);
  assert.deepEqual(state().clip.done, {ja: 2, en: 1, id: 1});
}

async function checkWatching() {
  await go('watch', {line: 4});
  await waitFor(() => state().view === 'watch' && state().player.seconds > 5.2, 'the clip with the learner’s subtitles');
  assert.deepEqual(state().subtitles, ['ja', 'id']);
  await go('subtitles', {track: 'ja', on: false});
  // Replay pauses mpv while seeking. Observe both plays so that this brief
  // pause cannot pass for the end of the clip or an earlier play for the new one.
  await stopsAt(6, 'first viewing ends with the clip');
  await go('watch', {line: 4});
  await waitFor(() => state().player.playing && state().player.seconds >= 5.2 && state().player.seconds < 5.9,
    'watching the last line again');
  assert.deepEqual(state().subtitles, ['id']);
  await stopsAt(6, 'watching ends with the clip');
  await go('lines');
  assert.ok(control('subtitling.save').requiresDecision, 'Only the learner saves a file');
}

async function checkMissedLines() {
  assert.equal(state().missed, 1);
  await go('redo');
  assert.deepEqual([state().line.number, state().japanese.open, state().japanese.ending, state().hasText, state().missedLeft], [2, true, 'shown', false, 0]);
  await go('write', {text: 'boushi ga tonda'});
  await go('check');
  assert.deepEqual([state().japanese.ending, state().missed], ['caught', 0]);
  await go('next');
  assert.deepEqual([state().line.number, state().missedLeft], [3, null]);
  // A Japanese line that's already caught only needs its translation. Resume the language in progress.
  await go('line', {number: 2, track: 'id'});
  await go('write', {text: 'Topi'});
  await go('clips');
  const card = state().clips.find(item => item.title === 'Hat trick');
  assert.deepEqual([card.next, card.track, card.remaining], [2, 'id', 3]);
  await go('open', {clip: card.id});
  await waitFor(() => state().player?.ready, 'the unfinished translation');
  assert.deepEqual([state().line.number, state().track, state().hasText], [2, 'id', true]);
  await go('line', {number: 4, track: 'ja'});
  await go('next');
  assert.deepEqual([state().line.number, state().track, state().hasText], [2, 'id', true]);
}

async function closeTestWindow() {
  await act('app.home');
  if (process.platform !== 'win32') return stop(app);
  await act('app.quit');
  for (let i = 0; i < 100 && app.exitCode === null; i++) await delay(100);
  assert.equal(app.exitCode, 0, 'Miteiru closes normally with subtitles saved');
}

async function checkResume() {
  // Leave on the last line, visit another clip, then close Miteiru.
  await go('line', {number: 4, track: 'ja'});
  await go('write', {text: 'owar'});
  await go('clips');
  await go('open', {clip: clip('plain')});
  await waitFor(() => state().player?.ready, 'the second clip');
  assert.equal(state().line.number, 1);
  await waitFor(() => state().player.seconds > 0.2, 'automatic playback after switching clips');
  await stopsAt(1.2, 'the second clip stops at its first line');
  await go('line', {number: 1, track: 'ja'});
  await waitFor(() => state().player.playing && state().player.seconds < 1.2, 'replay with an explicit matching track');
  await go('write', {text: 'onaka suita'});
  await go('check');
  assert.equal(state().japanese.ending, 'caught', 'A plain file is read by Miteiru’s own analysis');
  await go('clips');
  const saved = readFileSync(join(profile, 'subtitling.json'), 'utf8');
  await closeTestWindow();
  await start();
  await openShelf();
  const card = state().clips.find(item => item.title === 'Hat trick');
  assert.deepEqual([card.done, card.complete, card.missed, card.next], [{ja: 2, en: 1, id: 1}, 1, 0, 4]);
  await go('open', {clip: card.id});
  await waitFor(() => state().player?.ready && state().player.playing, 'the clip where the learner left it');
  assert.deepEqual([state().line.number, state().track, state().hasText], [4, 'ja', true]);
  await go('line', {number: 1, track: 'en'});
  assert.deepEqual([state().translation.reviews, state().translation.verdict], [1, 'works']);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(profile, 'subtitling.json'), 'utf8')).clips), Object.keys(JSON.parse(saved).clips));
  for (const name of readdirSync(folder)) assert.ok(['fixture', 'plain', 'source', 'broken', 'alone'].includes(name.split('.')[0]), 'Miteiru wrote into the clips folder: ' + name);
}

/** Translate each Japanese line twice in a fresh profile, check playback and reopen the saved work. */
async function finishPairs(clips) {
  const sample = (index, number, track) => `isolated-practice-${index}-${number}-${track}`;
  secrets.push('isolated-practice-');
  for (const [index, pair] of clips.entries()) {
    const {title, sentences} = pair.data;
    pair.key = clip(title);
    await go('open', {clip: pair.key});
    await waitFor(() => state().player?.ready, 'the practice video');
    checkSource();
    const [first, second] = index === 0 ? ['en', 'id'] : ['id', 'en'];
    const count = sentences.length;
    assert.deepEqual([state().line.number, state().clip.remaining], [1, count]);
    if (state().track !== first) await go('track', {track: first});
    const translate = async (track, number) => {
      checkSource();
      assert.deepEqual([state().track, state().line.number], [track, number]);
      assert.ok(state().translation.offered && !state().translation.compared && !state().hasText);
      if (number === 2 && track === first) {
        await go('write', {text: 'isolated-practice-first-try'});
        await go('compare');
        await go('judge', {verdict: 'again'});
        await go('again');
        checkSource();
        assert.deepEqual([state().track, state().line.number, state().clip.remaining], [track, number, count - 1]);
        assert.ok(!state().hasText && !state().translation.compared && !control('subtitling.judge'));
      }
      await go('write', {text: sample(index, number, track)});
      await go('compare');
      await go('judge', {verdict: 'works'});
    };
    for (const [i, line] of sentences.entries()) {
      const number = i + 1;
      assert.deepEqual([state().line.startSeconds, state().line.endSeconds], [line.startMs / 1000, line.endMs / 1000]);
      await translate(first, number);
      assert.deepEqual(state().clip.done, {ja: 0, [first]: number, [second]: 0});
      assert.equal(state().clip.remaining, count - number);
      if (number < count) await go('next');
    }
    assert.equal(state().clip.remaining, 0, 'One language completes the clip');
    assert.deepEqual(state().optional, {track: second, remaining: count, next: 1});
    assert.ok(!control('subtitling.next'), 'The other translation is opt-in');
    await go('line', {number: state().optional.next, track: state().optional.track});
    for (let number = 1; number <= count; number++) {
      await translate(second, number);
      assert.deepEqual(state().clip.done, {ja: 0, [first]: count, [second]: number});
      if (number < count) {
        assert.deepEqual(state().optional, {track: second, remaining: count - number, next: number + 1});
        await go('next');
      }
    }
    assert.ok(!state().optional && !control('subtitling.next'));
    await go('watch', {line: sentences.length});
    assert.deepEqual(state().subtitles, ['ja', second]);
    for (const track of ['en', 'id']) await go('subtitles', {track, on: true});
    assert.deepEqual(state().subtitles, ['ja', 'en', 'id']);
    await go('lines');
    assert.ok(control('subtitling.save').requiresDecision);
    assert.deepEqual(control('subtitling.save').inputs.track.enum, ['ja', 'en', 'id']);
    await go('clips');
    console.log(`Translated ${count} supplied Japanese lines into ${first} and ${second} in clip ${index + 1}.`);
  }
  await closeTestWindow();
  await start();
  await openShelf(2);
  const {clips: saved} = JSON.parse(readFileSync(join(profile, 'subtitling.json'), 'utf8'));
  for (const [index, {data, key}] of clips.entries()) {
    const card = state().clips.find(item => item.id === key);
    const count = data.sentences.length;
    const lastTrack = index === 0 ? 'id' : 'en';
    assert.deepEqual([card.translationOnly, card.complete, card.done, card.missed], [true, count, {ja: 0, en: count, id: count}, 0]);
    await go('open', {clip: key});
    await waitFor(() => state().player?.ready, 'the completed clip');
    checkSource();
    assert.deepEqual([state().line.number, state().track, state().translation.compared, state().clip.remaining], [count, lastTrack, true, 0]);
    await go('clips');
    for (const [i, line] of data.sentences.entries()) {
      const row = saved[key].lines[line.id];
      assert.equal(row.ja, undefined, 'The clip’s Japanese must not become a saved learner attempt');
      for (const track of ['en', 'id']) {
        const own = row.translations[track];
        assert.deepEqual([own.text, own.compared, own.verdict], [sample(index, i + 1, track), true, 'works']);
      }
    }
  }
  console.log('Both clips reopened with supplied Japanese and both sets of translations after restart.');
}

/** Real Kairos files use the same sentence numbers in different clips. Never touch the source folder or the learner's drafts. */
async function checkPairs(paths) {
  mkdirSync(folder);
  const clips = paths.map((path, i) => {
    assert.match(path, /\.huf$/i);
    for (const ext of ['.mp4', '.huf']) copyFileSync(path.slice(0, -4) + ext, join(folder, `pair-${i}${ext}`));
    const data = JSON.parse(readFileSync(join(folder, `pair-${i}.huf`), 'utf8'));
    assert.ok(data.id && data.title && data.sentences.length >= 3 && !data.syncMs, 'Use timed, titled Kairos exports');
    const track = i === 0 ? 'id' : 'en';
    const text = `isolated-draft-${i}`;
    secrets.push(text);
    return {data, track, text};
  });
  assert.notEqual(clips[0].data.id, clips[1].data.id);
  assert.notEqual(clips[0].data.title, clips[1].data.title);
  const shared = clips[0].data.sentences.find(line => line.id && clips[1].data.sentences.some(other => other.id === line.id));
  assert.ok(shared, 'Expected at least one sentence ID in common');
  await start();
  await connect();
  await openShelf(2);
  await go('refresh');
  assert.ok(state().clips.every(item => item.translationOnly && item.track !== 'ja' && item.complete === 0));
  if (finish) return finishPairs(clips);
  for (const pair of clips) {
    const {data, track, text} = pair;
    const id = clip(data.title);
    pair.key = id;
    await go('open', {clip: id});
    await waitFor(() => state().player?.ready, 'pair ready');
    checkSource();
    const lines = data.sentences;
    assert.equal(state().clip.lines, lines.length);
    const shortest = lines.reduce((a, b) => a.endMs - a.startMs < b.endMs - b.startMs ? a : b);
    for (const line of new Set([lines.at(-1), shortest, lines[Math.floor(lines.length / 2)], lines[0]])) {
      const number = lines.indexOf(line) + 1;
      await go('line', {number});
      checkSource();
      const {startSeconds, endSeconds} = state().line;
      assert.deepEqual([startSeconds, endSeconds], [line.startMs / 1000, line.endMs / 1000]);
      await waitFor(() => state().player.playing && state().player.seconds >= startSeconds - 0.08 && state().player.seconds < endSeconds, 'the requested part');
      await stopsAt(endSeconds, 'the requested part ends');
    }
    pair.number = lines.findIndex(line => line.id === shared.id) + 1;
    await go('line', {number: pair.number, track});
    assert.equal(state().hasText, false);
    await go('write', {text});
    await go('clips');
  }
  await closeTestWindow();
  // Changing the names and their order must not move any progress.
  for (const i of [0, 1]) for (const ext of ['.mp4', '.huf']) {
    renameSync(join(folder, `pair-${i}${ext}`), join(folder, `reopened-${1 - i}${ext}`));
  }
  await start();
  await openShelf(2);
  for (const {data, key, track, number, text} of clips.reverse()) {
    assert.equal(clip(data.title), key);
    await go('open', {clip: key});
    await waitFor(() => state().player?.ready, 'renamed pair ready');
    checkSource();
    assert.deepEqual([state().line.number, state().track, state().hasText], [number, track, true]);
    await go('track', {track: track === 'id' ? 'en' : 'id'});
    assert.equal(state().hasText, false, 'The other clip’s subtitle appeared here');
    await go('clips');
    const {clips: saved} = JSON.parse(readFileSync(join(profile, 'subtitling.json'), 'utf8'));
    assert.equal(saved[key].lines[shared.id].ja, undefined);
    assert.equal(saved[key].lines[shared.id].translations[track].text, text);
  }
  console.log('Both Kairos pairs passed seeks, shelf refresh, restart, rename and isolated drafts.');
}

async function checkGeneratedClips() {
  writeClips();
  await start();
  await connect();
  await openShelf();
  for (const [name, step] of Object.entries({checkShelf, checkSuppliedJapanese, open: async () => { await go('open', {clip: clip('Hat trick')}); await waitFor(() => state().player?.ready, 'the player'); },
    checkPlayback, checkJapanese, checkTranslation, checkWatching, checkMissedLines, checkResume})) {
    const from = Date.now();
    await step();
    console.log(`${name} ✓ ${((Date.now() - from) / 1000).toFixed(1)} s`);
  }
}

try {
  if (installed || release) {
    const {prepareTestPacks} = await import('./testAppMcpPacks.mjs');
    await prepareTestPacks(profile, exe, resolve(process.argv[3]));
  } else copyPacks();
  if (pairs) await checkPairs(pairs);
  else await checkGeneratedClips();
  console.log('Subtitling practice works in the ' + (installed ? 'installed' : release ? 'release' : 'debug') + ' app.');
} finally {
  await stop(bridge);
  await stop(app);
  for (let i = 0; i < 20; i++) {
    try { rmSync(profile, {recursive: true, force: true}); break; } catch { await delay(250); }
  }
}
