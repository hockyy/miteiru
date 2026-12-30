// Exercise the real Tauri window, worker, loopback API and stdio bridge in a disposable profile.
// Run against the checkout's debug build, or explicitly choose the installed build (docs/LOCAL_API.md).
import assert from 'node:assert/strict';
import {spawn, execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {setTimeout as delay} from 'node:timers/promises';
import {seedLegacyWord, seedPrivateHistory} from './testPrivatePracticeMcp.mjs';

const installed = process.argv[2] === '--installed';
assert.ok(!process.argv[2] || (installed && process.platform === 'win32' && process.argv[3]),
  'Usage: node scripts/testAppMcp.mjs [--installed <verified pack directory>]');
const exe = installed ? join(process.env.LOCALAPPDATA, 'Miteiru', 'miteiru.exe')
  : resolve('src-tauri/target/debug/miteiru' + (process.platform === 'win32' ? '.exe' : ''));
const profile = mkdtempSync(join(tmpdir(), 'miteiru-mcp-test-'));
const env = {...process.env, MITEIRU_USER_DATA_DIR: profile, MITEIRU_MCP_TEST: '1', MITEIRU_MUTED: '1'};
delete env.MITEIRU_SMOKE_TEST;
const registration = () => JSON.parse(readFileSync(join(profile, 'analyzer-server.json'), 'utf8'));
const savedInbox = () => JSON.parse(readFileSync(join(profile, 'config.json'), 'utf8')).practice.inbox;
let app, bridge, lines, snapshot;
let seq = 0;

async function stop(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  const closed = once(child, 'exit');
  child.kill();
  await closed;
}

async function start() {
  app = spawn(exe, [], {env, windowsHide: true, stdio: ['ignore', 'ignore', 'inherit']});
  await once(app, 'spawn');
  for (let i = 0; i < 300; i++) {
    assert.equal(app.exitCode, null, 'The test window exited');
    let reg;
    try { reg = registration(); } catch { /* not ready */ }
    if (reg?.pid === app.pid) {
      assert.equal(reg.host, '127.0.0.1');
      return reg;
    }
    await delay(100);
  }
  throw new Error('The isolated app did not register.');
}

async function rpc(method, params = {}) {
  const id = ++seq;
  bridge.stdin.write(JSON.stringify({jsonrpc: '2.0', id, method, params}) + '\n');
  const timer = setTimeout(() => bridge.kill(), 110000);
  try {
    const line = await lines.next();
    assert.ok(!line.done, 'Bridge disconnected during ' + method);
    const reply = JSON.parse(line.value);
    assert.equal(reply.id, id);
    assert.ok(!reply.error, reply.error?.message);
    return reply.result;
  } finally { clearTimeout(timer); }
}

async function connect() {
  bridge = spawn(exe, ['--mcp'], {env, windowsHide: true, stdio: ['pipe', 'pipe', 'inherit']});
  await once(bridge, 'spawn');
  lines = createInterface({input: bridge.stdout})[Symbol.asyncIterator]();
  assert.equal((await rpc('initialize', {protocolVersion: '2025-06-18'})).serverInfo.name, 'miteiru');
  bridge.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  const {tools} = await rpc('tools/list');
  const names = tools.map(tool => tool.name);
  assert.ok(names.length >= 18 && names.includes('inspect_app') && names.includes('app_action'));
  assert.match(tools.find(t => t.name === 'inspect_app').description, /history\.filter.*retry/);
  if (process.platform === 'win32') {
    const {description} = tools.find(t => t.name === 'app_action');
    assert.match(description, /review\.listen/);
    assert.match(description, /review\.saveWord/);
  }
  assert.equal(tools.find(t => t.name === 'list_practice_requests').inputSchema.properties.id.type, 'string');
}

async function tool(name, args = {}) {
  const result = await rpc('tools/call', {name, arguments: args});
  if (result.isError) throw new Error(name + ': ' + result.content[0].text);
  return result.structuredContent;
}

const control = id => snapshot.controls.find(c => c.id === id);
async function waitFor(predicate, description) {
  for (let i = 0; i < 160; i++) {
    snapshot = await tool('inspect_app');
    if (predicate(snapshot)) return;
    await delay(100);
  }
  throw new Error('Timed out waiting for ' + description);
}

async function act(id, inputs = {}) {
  if (!control(id)) await waitFor(() => control(id), id);
  assert.ok(!control(id).requiresDecision, 'The test must leave decisions to the learner: ' + id);
  snapshot = await tool('app_action', {instance: snapshot.instance, id, inputs});
  console.log(id, '→', snapshot.view, snapshot.modal ?? snapshot.state.study?.view ?? '');
}

async function checkCaptionFont(expected, next) {
  await waitFor(() => control('study.view')?.inputs.view.enum.includes('live'), 'Live captions tab');
  await act('study.view', {view: 'live'});
  await waitFor(() => control('captions.font'), 'floating caption font');
  const choices = control('captions.font').inputs.font.enum;
  assert.ok(choices.includes('Fredoka') && choices.includes('Nunito'));
  assert.equal(snapshot.state.captions.status, 'stopped');
  assert.equal(snapshot.state.captions.font, expected);
  await assert.rejects(tool('app_action', {
    instance: snapshot.instance, id: 'captions.font', inputs: {font: 'Unknown test font'}
  }), /must be one of/);
  snapshot = await tool('inspect_app');
  assert.equal(snapshot.state.captions.font, expected);
  await act('captions.font', {font: next});
  assert.equal(snapshot.state.captions.font, next);
  assert.equal(snapshot.state.captions.status, 'stopped');
  if (expected === 'Fredoka') await checkCaptionShare();
  await act('study.view', {view: 'read'});
  assert.equal(snapshot.state.study.view, 'read');
}

async function checkCaptionShare() {
  await waitFor(() => control('captions.share') && snapshot.state.captionShare.ready, 'caption sharing settings');
  const privateState = () => {
    const state = snapshot.state.captionShare;
    assert.equal(state.active, false);
    assert.equal(state.localUrl, null);
    assert.equal(state.phoneUrl, null);
    assert.equal(state.discovery, 'off');
    assert.ok(!control('captionShare.discover') && !control('captionShare.hide'));
    assert.equal(state.obsUrl, null);
    assert.equal(state.subscribers.transcript, 0);
    assert.equal(snapshot.state.captions.status, 'stopped');
    for (const field of ['code', 'token', 'error', 'sessionId', 'text']) assert.ok(!(field in state));
  };
  privateState();
  await act('captions.share');
  assert.equal(snapshot.modal, 'captionShare');
  await act('captionShare.refresh');
  const {addresses} = snapshot.state.captionShare;
  assert.deepEqual(control('captionShare.start').inputs.address.enum, ['loopback', ...addresses]);
  for (const ip of addresses) assert.match(ip, /^100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.\d+\.\d+$/);
  assert.ok(control('captionShare.start').requiresDecision);
  assert.ok(!control('captionShare.pair') && !control('app.quit'));
  await assert.rejects(tool('app_action', {
    instance: snapshot.instance, id: 'captionShare.start', inputs: {address: '0.0.0.0'},
  }), /must be one of/);
  await act('captionShare.test');
  const {ok, reconnect, revoked, lines, p50Us, p95Us, discoveryRecord} = snapshot.state.captionShare.test;
  assert.equal(discoveryRecord, true);
  assert.ok(ok && reconnect && revoked && lines === 100 && p50Us >= 0 && p95Us >= p50Us);
  console.log('Synthetic caption loopback', {lines, p50Us, p95Us, tailscaleAddresses: addresses.length});
  privateState();
  await act('captionShare.close');
  assert.equal(snapshot.modal, null);
  privateState();
}

let japaneseVoice = false;
async function checkSpeech() {
  if (process.platform !== 'win32') return;
  // There is no text, voice path, playback or approval input on this diagnostic.
  assert.deepEqual(Object.keys(control('app.testSpeech').inputs), ['lang']);
  for (const lang of ['ja', 'zh-CN', 'zh-TW', 'yue', 'vi']) {
    await act('app.testSpeech', {lang});
    const measured = snapshot.state.app.speechTest;
    assert.equal(measured.lang, lang);
    if (measured.error) {
      assert.equal(measured.error, 'no-voice');
      console.log('No installed speech voice', lang);
      continue;
    }
    assert.ok(measured.normal >= 0.1 && measured.slow > measured.normal * 1.15);
    if (lang === 'ja') japaneseVoice = true;
    console.log('Silent speech decode', lang, measured.normal, measured.slow);
  }
}

async function checkSpeaker(scope, id, fields, requests) {
  const idle = () => {
    assert.deepEqual(snapshot.state[scope].speech, {
      available: japaneseVoice, speaking: null, failed: !japaneseVoice, error: japaneseVoice ? null : 'no-voice',
    });
    assert.ok(!control(scope + '.stop'));
  };
  await waitFor(s => s.state[scope]?.speech?.available || s.state[scope]?.speech?.failed, id + ' voice discovery');
  idle();
  if (!japaneseVoice) {
    assert.ok(!control(id));
    const check = control(scope + '.checkVoices');
    assert.ok(check && !check.requiresDecision && !check.mayRequireDecision);
    assert.deepEqual(check.inputs, {});
    await act(check.id);
    await waitFor(s => s.state[scope]?.speech?.error === 'no-voice', id + ' missing voice after recheck');
    assert.ok(!control(id));
    idle();
    return;
  }

  // Only the hidden test window gets these requests. It declines every speaker prompt.
  const request = inputs => tool('app_action', {instance: snapshot.instance, id, inputs});
  assert.deepEqual(control(id)?.inputs, fields);
  assert.equal(control(id).requiresDecision, true);
  await assert.rejects(request({confirmed: true}), /Unknown argument: confirmed/);
  await assert.rejects(request({text: 'injected fixture'}), /Unknown argument: text/);
  for (const inputs of requests) {
    assert.equal(control(id)?.requiresDecision, true);
    await assert.rejects(request(inputs), error => {
      assert.match(error.message, /did not approve/);
      assert.doesNotMatch(error.message, /猫|ねこ|本を買いました/);
      return true;
    });
    snapshot = await tool('inspect_app');
    idle();
  }
}

async function checkLookupSpeech() {
  if (process.platform !== 'win32') return;
  await waitFor(s => s.state.lookup?.word === '猫', 'Japanese word in the popup');
  await checkSpeaker('lookup', 'lookup.speak', {}, [{}]);
  assert.equal(snapshot.state.lookup.speaking, false);
  assert.ok(!control('lookup.voice'));
  if (snapshot.state.flash) {
    assert.equal(snapshot.state.flash.answerShown, false);
    assert.ok(!('headwords' in snapshot.state.lookup) && !('definitions' in snapshot.state.lookup));
  }
}

async function checkReadSpeech() {
  if (process.platform !== 'win32') return;
  await checkSpeaker('read', 'read.listen', {slow: {type: 'boolean', optional: true}}, [{}, {slow: true}]);
  assert.equal(snapshot.state.study.selectedIndex, 1);
  const read = snapshot.state.read;
  assert.deepEqual(Object.keys(read).sort(), control('read.voice') ? ['speech', 'voice'] : ['speech']);
  if (read.voice != null) assert.ok(control('read.voice').inputs.name.enum.includes(read.voice));
  assert.doesNotMatch(JSON.stringify(read), /猫です|本を買いました/);
}

async function checkPractice() {
  const sentence = 'I saw a cat.';
  const attempt = '昨日、catを見ました。';
  await act('study.view', {view: 'practice'});
  await act('practice.draft', {sentence, attempt});
  assert.ok(!control('app.quit'));
  await assert.rejects(tool('app_action', {instance: snapshot.instance, id: 'app.quit'}), /unavailable/);
  assert.ok(snapshot.state.practice.hasAttempt && snapshot.state.practice.provider === 'assistant');
  assert.ok(!JSON.stringify(snapshot).includes(attempt));
  assert.ok(control('app.home').requiresDecision);
  assert.equal((await tool('list_practice_requests')).total, 0);
  await act('practice.submit', {type: 'check'});
  assert.equal(snapshot.state.study.view, 'inbox');
  const {requests, total} = await tool('list_practice_requests');
  assert.equal(total, 1);
  const [item] = requests;
  assert.equal(snapshot.state.inbox.queuedId, item.id);
  assert.equal(item.sentence, sentence);
  assert.equal(item.attempt, attempt);
  assert.ok(snapshot.state.inbox.items.some(row => row.id === item.id && !row.ready));

  const before = snapshot.instance;
  await stop(bridge);
  await connect();
  snapshot = await tool('inspect_app');
  assert.equal(snapshot.instance, before);
  assert.equal(snapshot.state.study.view, 'inbox');
  const response = JSON.stringify({
    correct: false, translation: '猫を見ました。', explanation: 'Use 猫 for cat and leave out yesterday.',
    changes: [{source: 'cat', original: '昨日、cat', replacement: '猫', reading: 'ねこ', explanation: 'The source gives no date.'}],
    words: [{source: 'cat', replacement: '猫', gloss: 'cat', reading: 'ねこ'}],
  });
  const answer = {id: item.id, response};
  assert.ok((await tool('answer_practice_request', answer)).answered);
  await assert.rejects(tool('answer_practice_request', answer), /no longer pending/);
  assert.equal((await tool('list_practice_requests')).total, 0);
  await waitFor(s => s.state.inbox.items.some(row => row.id === item.id && row.ready), 'feedback in Inbox');
  await act('inbox.open', {id: item.id});
  assert.equal(snapshot.state.practice.inboxId, item.id);
  assert.equal(snapshot.state.practice.feedback.correct, false);
  assert.ok(snapshot.state.practice.feedback.changes && snapshot.state.practice.feedback.words);
  if (process.platform === 'win32') {
    await waitFor(s => s.state.review?.speech?.available || s.state.review?.speech?.failed,
      'local voice or an explicit unavailable state');
    assert.equal(snapshot.state.review.speech.speaking, null);
    assert.equal(snapshot.state.review.speech.available, japaneseVoice);
    if (snapshot.state.review.speech.available) {
      assert.ok(control('review.listen').requiresDecision);
      assert.ok(!control('review.stop'));
      if (control('review.voice')) {
        const name = control('review.voice').inputs.name.enum.find(item => item !== snapshot.state.review.voice);
        assert.ok(name);
        await act('review.voice', {name});
        assert.equal(snapshot.state.review.voice, name);
        assert.equal(snapshot.state.review.speech.speaking, null);
      }
    } else {
      assert.ok(!control('review.listen'));
      await act('review.checkVoices');
      await waitFor(s => s.state.review.speech.error === 'no-voice', 'no Japanese voice after checking again');
    }
  }
  await waitFor(() => control('review.saveWord'), 'offline vocabulary from the suggestion');
  const {token, items} = snapshot.state.review.words;
  assert.deepEqual(items, [{number: 1, status: 'new'}]);
  assert.ok(token && control('review.saveWord').requiresDecision);
  assert.doesNotMatch(JSON.stringify(snapshot.state.review), /猫|ねこ/);
  const requestWord = inputs => tool('app_action', {instance: snapshot.instance, id: 'review.saveWord', inputs});
  await assert.rejects(requestWord({token, number: 1, confirmed: true}), /Unknown argument/);
  await assert.rejects(requestWord({token: 'another-review', number: 1}), /must be one of/);
  assert.equal((await tool('known_words', {language: 'ja'})).words.length, 0);
  await act('review.explain', {index: 0});
  assert.equal(snapshot.modal, 'explanation');
  assert.ok(!control('review.saveWord'));
  await assert.rejects(tool('set_word_levels', {language: 'ja', words: [{word: '猫', level: 'new'}]}), /did not approve/);
  await assert.rejects(tool('app_action', {instance: before, id: 'app.home'}), /unavailable/);
  await act('explanation.close');
  // Independently save through the existing vocabulary API. Never answer a native prompt here.
  assert.equal((await saveLevel('猫', 'learning')).updated, 1);
  await waitFor(s => s.state.review.words?.items[0].status === 'learning', 'external save reflected on review');
  assert.ok(!control('review.saveWord'));
  assert.equal((await readJapaneseCard('猫')).level, 'learning');
  await act('review.tab', {tab: 'Word by word'});
  assert.equal(snapshot.state.review.tab, 'Word by word');
  await act('study.view', {view: 'read'});
}

// The assistant receives a dictated answer as text. No audio capture, credentials or provider calls.
async function resumeWaitingCheck(request) {
  const previous = snapshot.instance;
  await act('study.view', {view: 'inbox'});
  const history = savedInbox();
  const item = history.find(row => row.requestId === request);
  assert.ok(item && !item.feedback && item.earlier.length === 2);
  assert.ok(control('app.quit') && !snapshot.unsaved.length);
  await act('app.quit');
  assert.equal(snapshot.closeRequested, true);
  for (let i = 0; i < 100 && app.exitCode === null; i++) await delay(100);
  assert.equal(app.exitCode, 0);
  assert.deepEqual(savedInbox(), history);
  await start();
  await waitFor(s => s.instance !== previous && s.state.home?.selected?.code === 'ja', 'reopened waiting profile');
  await act('home.study');
  await waitFor(s => s.state.study?.loaded && s.state.study.inboxCount === history.length, 'restored pending check');
  await act('study.view', {view: 'inbox'});
  const controlIds = control('inbox.open').inputs.id.enum;
  assert.ok(controlIds.includes(item.id));
  assert.ok(history.filter(row => row.type === 'generate' && !row.generated).every(row => !controlIds.includes(row.id)));
  await act('inbox.open', {id: item.id});
  const resumed = snapshot.state.practice;
  assert.equal(resumed.phase, 'waiting');
  assert.equal(resumed.inboxId, item.id);
  assert.equal(resumed.requestId, request);
  assert.equal(resumed.tries, 3);
  assert.ok(!resumed.feedback);
  await act('practice.showTry', {number: 1});
  assert.equal(snapshot.state.practice.shownTry, 1);
  assert.equal(snapshot.state.practice.feedback.words, 1);
  assert.equal(snapshot.state.practice.feedback.correct, false);
  assert.ok(control('practice.infographic'));
  await act('review.tab', {tab: 'Word by word'});
  assert.equal(snapshot.state.review.tab, 'Word by word');
  assert.equal(snapshot.state.practice.waiting, true);
  assert.deepEqual(savedInbox(), history);
}

async function checkSpokenPractice() {
  await act('home.study');
  await waitFor(s => s.state.study?.loaded && s.state.study.inboxCount === 1, 'first completed review');
  // Put the relevant request beyond the default page. None of these should be answered by mistake.
  const otherIds = new Set();
  for (let index = 0; index < 5; index++) {
    await act('study.view', {view: 'practice'});
    await act('practice.submit', {type: 'generate'});
    const {queuedId, items} = snapshot.state.inbox;
    assert.ok(queuedId && items.some(row => row.id === queuedId && !row.ready));
    otherIds.add(queuedId);
  }
  assert.equal(otherIds.size, 5);
  await act('study.view', {view: 'practice'});
  const sentence = 'I used to exercise every day.';
  const attempts = ['以前は毎日運動しています。', '以前は毎日運動しました。', '以前は毎日運動していました。'];
  const reasons = ['“Used to” places the habit in the past.', 'Use the past habitual form.', 'The frequency and tense both work.'];
  const redacted = () => {
    for (const text of [sentence, ...attempts, ...reasons]) assert.ok(!JSON.stringify(snapshot).includes(text));
  };
  await act('practice.draft', {sentence});
  assert.equal(snapshot.state.practice.phase, 'edit');
  const ids = new Set();
  for (const [index, attempt] of attempts.entries()) {
    if (index) {
      await act('practice.again');
      assert.equal(snapshot.state.practice.phase, 'again');
      assert.equal(snapshot.state.practice.peeking, false);
      assert.ok(!snapshot.controls.some(c => c.id.startsWith('review.')));
      await act('practice.peek');
      assert.equal(snapshot.state.practice.peeking, true);
      await act('practice.peek');
      assert.equal(snapshot.state.practice.peeking, false);
    }
    const {card} = snapshot.state.practice;
    assert.ok(card);
    const inputs = {card, attempt, spoken: true};
    await act('practice.try', inputs);
    assert.equal(snapshot.state.study.view, 'practice');
    assert.equal(snapshot.state.practice.phase, 'waiting');
    assert.notEqual(snapshot.state.practice.card, card);
    const id = snapshot.state.practice.requestId;
    assert.ok(id && !ids.has(id) && !otherIds.has(id));
    ids.add(id);
    redacted();
    // A replacement needs the learner. Forging an approval must fail before a prompt.
    const replace = control('practice.try');
    assert.ok(replace?.requiresDecision || replace?.mayRequireDecision);
    await assert.rejects(tool('app_action', {instance: snapshot.instance, id: 'practice.try',
      inputs: {...inputs, card: snapshot.state.practice.card, confirm: true}}), /Unknown argument/);
    await assert.rejects(tool('app_action', {instance: snapshot.instance, id: 'practice.try', inputs}),
      /must be one of|unavailable|stale|changed/);
    if (!index) {
      const before = snapshot.instance;
      await stop(bridge);
      await connect();
      snapshot = await tool('inspect_app');
      assert.equal(snapshot.instance, before);
      assert.equal(snapshot.state.practice.requestId, id);
      assert.equal(snapshot.state.practice.phase, 'waiting');
      redacted();
    }
    const page = await tool('list_practice_requests');
    assert.equal(page.total, 6);
    assert.ok(page.requests.every(row => otherIds.has(row.id)));
    const {requests, total} = await tool('list_practice_requests', {id});
    assert.equal(total, 1);
    assert.equal(requests.length, 1);
    const [pending] = requests;
    assert.equal(pending.id, id);
    assert.equal(pending.sentence, sentence);
    assert.equal(pending.attempt, attempt);
    assert.equal(pending.spoken, true);
    assert.match(pending.instructions, /spoken|speech|transcri/i);
    const correct = index === attempts.length - 1;
    const resumed = correct && process.platform === 'win32';
    if (resumed) {
      await resumeWaitingCheck(id);
      redacted();
    }
    const response = JSON.stringify({
      correct, translation: attempts.at(-1), explanation: reasons[index],
      changes: correct ? [] : [{source: 'used to', original: index ? 'しました' : 'しています', replacement: 'していました',
        explanation: index ? 'Show a repeated past habit.' : '以前は sets a past time frame. End the verb with ていました.'}],
      words: [{source: 'exercise', replacement: '運動', gloss: 'exercise', reading: 'うんどう'}],
    });
    assert.ok((await tool('answer_practice_request', {id, response})).answered);
    await waitFor(s => s.state.practice?.phase === 'review' && s.state.practice.tries === index + 1,
      'feedback on the same Practice card');
    if (resumed) {
      assert.equal(snapshot.state.practice.shownTry, 1, 'A late reply must leave the earlier try visible');
      assert.equal(snapshot.state.practice.feedback.correct, false);
      assert.equal(snapshot.state.practice.reviewReady, true);
      assert.equal(snapshot.state.review.tab, 'Word by word');
      await act('practice.showTry', {number: 3});
      assert.equal(snapshot.state.practice.reviewReady, false);
      assert.equal(snapshot.state.review.tab, 'Word by word');
    }
    assert.equal(snapshot.state.practice.feedback.correct, correct);
    assert.equal(snapshot.state.practice.spoken, true);
    redacted();
    assert.deepEqual(await tool('list_practice_requests', {id}), {total: 0, requests: []});
    await assert.rejects(tool('answer_practice_request', {id, response}), /no longer pending/);
  }
  await act('study.view', {view: 'inbox'});
  const {items} = snapshot.state.inbox;
  assert.equal(items.length, 7);
  const row = items.find(item => item.tries === 3);
  assert.ok(row?.ready);
  assert.equal((await tool('list_practice_requests')).total, 5);
  const saved = savedInbox().find(item => item.id === row.id);
  assert.equal(saved.sentence, sentence);
  const history = [...saved.earlier, saved];
  assert.deepEqual(history.map(item => item.attempt), attempts);
  assert.deepEqual(history.map(item => item.feedback.explanation), reasons);
  for (const [index, item] of history.entries()) {
    assert.equal(item.feedback.sentence, sentence);
    assert.equal(item.feedback.attempt, attempts[index]);
    assert.equal(item.feedback.translation, attempts.at(-1));
    assert.equal(item.feedback.words[0].reading, 'うんどう');
    assert.equal(item.feedback.changes.length, index < 2 ? 1 : 0);
  }
  redacted();
  return row.id;
}

async function checkReviewSheet(rowId) {
  const initial = savedInbox();
  const first = initial.find(row => row.id === rowId).earlier[0];
  const {card, shownTry} = snapshot.state.practice;
  assert.equal(shownTry, 1);
  await assert.rejects(tool('app_action', {instance: snapshot.instance, id: 'practice.infographic',
    inputs: {card, number: 2}}));
  await act('practice.infographic', {card, number: 1});
  assert.equal(snapshot.modal, 'infographic');
  const {id, revision, shared} = snapshot.state.infographic;
  assert.equal(shared, false);
  assert.ok(!control('infographic.patch') && !control('app.quit'));
  assert.ok(control('infographic.request').requiresDecision);
  await assert.rejects(tool('get_infographic', {id}));
  assert.ok(!(await tool('list_infographics')).drafts.some(row => row.id === id));
  const {candidate} = JSON.parse(readFileSync(join(profile, 'config.json'), 'utf8')).infographic.drafts.find(row => row.id === id);
  assert.equal(candidate.source, first.feedback.translation);
  assert.equal(candidate.meaning, first.feedback.sentence);
  assert.equal(candidate.review.attempt, first.attempt);
  assert.equal(candidate.review.summary, first.feedback.explanation);
  assert.deepEqual(candidate.review.edits, [{
    before: 'しています', after: 'していました', explanation: first.feedback.changes[0].explanation,
  }]);
  await waitFor(() => control('infographic.export'), 'private study sheet preview');
  assert.ok(control('infographic.export').requiresDecision);
  const exports = () => readdirSync(join(profile, 'Exports')).sort();
  const before = exports();
  const request = inputs => tool('app_action', {instance: snapshot.instance, id: 'infographic.export', inputs});
  await assert.rejects(request({id, revision, confirmed: true}), /Unknown argument/);
  // This hidden test profile declines prompts. Never approve a private export on the learner's behalf.
  await assert.rejects(request({id, revision}), /did not approve/);
  snapshot = await tool('inspect_app');
  assert.equal(snapshot.state.infographic.file, null);
  assert.deepEqual(exports(), before);
  for (const text of [candidate.source, candidate.meaning, first.attempt, first.feedback.explanation]) {
    assert.ok(!JSON.stringify(snapshot).includes(text));
  }
  await act('infographic.close');
  assert.equal(snapshot.state.practice.shownTry, 1);
  assert.deepEqual(savedInbox(), initial);
  return id;
}

async function checkSheetNumbers(reviewId) {
  const drafts = () => JSON.parse(readFileSync(join(profile, 'config.json'), 'utf8')).infographic.drafts;
  const before = drafts();
  assert.ok(before.length > 4 && before[1].id === reviewId);
  const range = async expanded => {
    await waitFor(s => s.state.sheets?.expanded === expanded && control('sheets.open'), 'visible numbered sheets');
    const {token, ...rest} = snapshot.state.sheets;
    assert.ok(typeof token === 'string' && token.length > 0);
    assert.deepEqual(rest, {first: 1, last: expanded ? before.length : 4, more: !expanded, expanded});
    assert.ok(control(expanded ? 'sheets.collapse' : 'sheets.expand'));
    assert.ok(!control(expanded ? 'sheets.expand' : 'sheets.collapse'));
    return token;
  };
  const open = (token, number) => tool('app_action', {instance: snapshot.instance, id: 'sheets.open', inputs: {token, number}});
  const first = await range(false);
  await assert.rejects(open(first, 5));
  await assert.rejects(tool('app_action', {instance: snapshot.instance, id: 'infographic.open', inputs: {id: reviewId}}));
  await act('sheets.expand');
  const expanded = await range(true);
  assert.notEqual(expanded, first);
  await assert.rejects(open(first, 2), /must be one of/);
  await act('sheets.collapse');
  const token = await range(false);
  assert.notEqual(token, first);
  await assert.rejects(open(expanded, 2), /must be one of/);
  await act('sheets.open', {token, number: 2});
  assert.equal(snapshot.state.infographic.id, reviewId);
  assert.equal(snapshot.state.infographic.shared, false);
  assert.ok(!snapshot.state.sheets && !control('sheets.open'));
  await act('infographic.close');
  const again = await range(false);
  assert.notEqual(again, token);
  await act('sheets.open', {token: again, number: 1});
  assert.equal(snapshot.state.infographic.id, before[0].id, 'opening a sheet kept its position');
  await act('infographic.close');
  assert.deepEqual(drafts(), before);
}

const readJapaneseCard = async word => {
  const result = await tool('known_words', {language: 'ja'});
  assert.ok(result.words.every(entry => entry.word === '猫' || entry.word === '犬'),
    'The grade journal must not appear as a saved word');
  const card = result.words.find(entry => entry.word === word);
  assert.ok(card, 'Missing saved flashcard');
  return card;
};
const saveLevel = (word, level) => tool('set_word_levels', {language: 'ja', words: [{word, level}]});

async function checkLearning() {
  await act('study.tool', {tool: 'grammar'});
  await act('grammar.level', {level: 'N5'});
  await waitFor(s => s.state.grammar?.count > 0, 'Japanese grammar catalog');
  assert.ok(!('results' in snapshot.state.grammar));
  await act('grammar.select', {index: 0});
  assert.equal(snapshot.state.grammar.selectedIndex, 0);
  assert.ok(!('selected' in snapshot.state.grammar));
  await act('grammarLines.add');
  assert.equal(snapshot.modal, 'grammarLine');
  await act('grammarLine.cancel');
  await act('grammar.back');
  await act('study.tool', {tool: 'characters'});
  await act('characters.explore', {glyph: '猫'});
  assert.equal(snapshot.state.characters.glyph, '猫');
  await act('characters.close');
  await act('settings.open');
  await act('reading.showRomaji', {value: true});
  assert.equal(snapshot.state.reading.showRomaji, true);
  await act('settings.close');
  await act('words.open');
  await act('words.filter', {query: '猫'});
  await waitFor(s => s.state.words.items?.some(row => row.word === '猫' && row.level === 1), 'saved word');
  await act('words.close');
  await act('study.lookup', {word: '猫'});
  await waitFor(s => s.state.lookup?.definitions?.length, 'dictionary lookup');
  await checkLookupSpeech();
  await act('lookup.close');
  await act('app.home');
  const original = await readJapaneseCard('猫');
  assert.equal(original.level, 'learning');
  assert.equal((await saveLevel('犬', 'known')).updated, 1);
  await act('home.flash');
  await waitFor(s => s.state.flash?.loaded && s.state.flash.dueAll === 2, 'all due cards');
  assert.equal(snapshot.state.flash.deck, 'all');
  assert.equal(snapshot.state.flash.dueLearning, 1);
  await act('flash.deck', {deck: 'learning'});
  await waitFor(s => s.state.flash.deckSize === 1 && s.state.flash.deck === 'learning', 'Learning cards only');
  await checkLookupSpeech();
  await act('flash.reveal');
  assert.ok(snapshot.state.flash.answerShown && snapshot.state.flash.word === '猫');
  if (process.platform === 'win32') {
    assert.equal(snapshot.state.lookup.speaking, false);
    assert.equal(snapshot.state.lookup.speech.speaking, null);
    assert.ok(!control('lookup.stop'));
  }
  assert.ok(control('flash.banish').requiresDecision);
  const before = Date.now();
  await act('flash.grade', {difficulty: 'good'});
  assert.equal(snapshot.state.flash.reviewedCount, 1);
  assert.ok(snapshot.state.flash.finished && control('flash.undo'));
  const graded = await readJapaneseCard('猫');
  assert.ok(graded.updated_ms >= before + 3 * 86400000);
  assert.equal(snapshot.state.flash.lastGrade.due, graded.updated);
  assert.equal((await saveLevel('猫', 'learning')).updated, 0);
  assert.deepEqual(await readJapaneseCard('猫'), graded);
  await act('app.home');
  return {original, graded};
}

async function checkFlashReopened({original, graded}) {
  await act('home.flash');
  await waitFor(s => s.state.flash?.loaded && control('flash.undo'), 'undo persisted through restart');
  assert.equal(snapshot.state.flash.deck, 'learning');
  assert.equal(snapshot.state.flash.lastGrade.word, '猫');
  assert.deepEqual(await readJapaneseCard('猫'), graded);
  await act('flash.undo');
  assert.ok(snapshot.state.flash.answerShown && snapshot.state.flash.word === '猫');
  assert.ok(!control('flash.undo'));
  assert.deepEqual(await readJapaneseCard('猫'), original);
  await act('flash.grade', {difficulty: 'easy'});
  assert.ok((await readJapaneseCard('猫')).updated_ms > graded.updated_ms);
  assert.equal((await saveLevel('猫', 'known')).updated, 1);
  await waitFor(s => s.state.flash.dueLearning === 0 && s.state.flash.dueAll === 2 && !control('flash.undo'),
    'a level edit replaces the future date and invalidates undo');
  const changed = await readJapaneseCard('猫');
  assert.equal(changed.level, 'known');
  assert.ok(changed.updated_ms < graded.updated_ms);
  await act('flash.deck', {deck: 'all'});
  await waitFor(s => s.state.flash.deckSize === 2 && s.state.flash.deck === 'all', 'updated deck');
  await act('app.home');
  console.log('Verified persisted Flashcards deck, undo and saved-word dates.');
}

async function checkVideo() {
  await act('home.watch');
  await act('video.shortcuts');
  assert.equal(snapshot.modal, 'shortcuts');
  await act('shortcuts.close');
  await act('video.commands');
  await act('commands.search', {query: 'hide'});
  assert.equal(snapshot.state.commands.queryLength, 4);
  await act('commands.close');
  await act('video.dictionary');
  await act('dictionary.search', {query: 'fixture'});
  assert.equal(snapshot.state.dictionary.searchLength, 7);
  await act('dictionary.close');
  await act('settings.open');
  await act('settings.tab', {tab: 'playback'});
  await act('settings.autoPause', {value: false});
  assert.equal(snapshot.state.settings.autoPause, false);
  await act('settings.tab', {tab: 'look'});
  await act('look.size', {value: 32});
  assert.equal(snapshot.state.look.size, 32);
  await act('settings.close');
  await act('video.continue');
  await waitFor(s => s.state.video.ready && s.state.video.primary.count === 1, 'video and subtitle loaded');
  await act('video.pause');
  if (process.platform === 'win32') {
    await act('video.captionSettings');
    await waitFor(() => control('captions.font'), 'player caption font');
    assert.equal(snapshot.state.captions.font, 'Nunito');
    assert.equal(snapshot.state.captions.status, 'stopped');
    await act('captionPanel.close');
  }
  await act('video.seek', {seconds: 8});
  assert.ok(Math.abs(snapshot.state.video.seconds - 8) < 1);
  assert.ok(Math.abs(snapshot.state.video.playerSeconds - 8) < 0.25);
  assert.equal(snapshot.state.video.primary.active[0].text, '猫です。');
  await act('video.shift', {slot: 'primary', milliseconds: 123});
  assert.equal(snapshot.state.video.primary.shiftMs, 123);
  await act('video.showSubtitle', {slot: 'primary', show: false});
  assert.equal(snapshot.state.video.primary.enabled, false);
  await act('video.subtitles');
  assert.ok(control('subtitles.removePrimary').requiresDecision);
  await act('subtitles.close');
  await act('speed.set', {rate: 1.5});
  assert.equal(snapshot.state.speed.rate, 1.5);
  await act('volume.set', {level: 0});
  assert.equal(snapshot.state.volume.level, 0);
  await act('video.play');
  await waitFor(s => s.state.video.playing && s.state.video.playerSeconds > 8.3, 'advancing player clock');
  await act('video.pause');
  assert.equal(snapshot.state.video.playing, false);
  await act('app.home');
}

try {
  if (installed) {
    const {prepareTestPacks} = await import('./testAppMcpPacks.mjs');
    await prepareTestPacks(profile, exe, resolve(process.argv[3]));
  }
  const path = join(profile, 'fixture.mp4');
  const primary = join(profile, 'fixture.ja.srt');
  execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=320x180:r=10:d=45', '-an', '-c:v', 'mpeg4', path], {windowsHide: true});
  writeFileSync(primary, '1\n00:00:00,000 --> 00:00:40,000\n猫です。\n\n');
  writeFileSync(join(profile, 'config.json'), JSON.stringify({
    app: {lastLanguageMode: 4},
    video: {last: {path, title: 'fixture', position: 0, subtitles: {primary}, savedAt: Date.now()}},
  }));

  const checkPrivateHistory = seedPrivateHistory(profile);
  // Refuse a build without the new tools before launching its window.
  await connect();
  await assert.rejects(tool('inspect_app'), /isn't open/);
  const reg = await start();
  const endpoint = 'http://127.0.0.1:' + reg.port + '/mcp';
  const call = {method: 'POST', body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}', redirect: 'error'};
  assert.equal((await fetch(endpoint, call)).status, 401);
  const headers = {'X-Miteiru-Analyzer-Token': reg.token};
  assert.equal((await fetch(endpoint, {...call, headers: {...headers, Origin: 'https://example.invalid'}})).status, 403);
  const list = await (await fetch(endpoint, {...call, headers})).json();
  assert.ok(list.result.tools.some(item => item.name === 'app_action'));
  assert.equal((await tool('get_status')).server, 'app');
  await waitFor(s => s.state.home?.selected?.code === 'vi', 'initial non-Japanese selection');
  await checkSpeech();
  await act('system.open');
  assert.ok(!control('system.clearCache'));
  await act('system.troubleshooting');
  assert.ok(control('system.clearCache').requiresDecision);
  await act('appearance.toggle');
  assert.ok(!control('appearance.font'));
  await act('appearance.toggle');
  await act('appearance.font', {font: 'System font'});
  assert.equal(snapshot.state.appearance.font, 'System font');
  await act('system.close');
  await act('downloads.open');
  assert.equal(snapshot.modal, 'downloads');
  assert.ok(!control('app.quit'));
  assert.ok(!control('home.study'));
  await act('downloads.close');
  await assert.rejects(tool('app_action', {instance: snapshot.instance, id: 'home.study', inputs: {confirmed: true}}), /Unknown argument/);
  await assert.rejects(tool('app_action', {instance: snapshot.instance, id: 'home.selectLanguage', inputs: {language: 'xx'}}), /must be one of/);
  for (const language of ['vi', 'yue', 'zh-CN', 'ja']) {
    await act('home.selectLanguage', {language});
    assert.equal(snapshot.state.home.selected.code, language);
    await act('home.loadLanguage');
    assert.equal(snapshot.loadedLanguage, language);
    assert.equal(snapshot.state.home.selected.code, language);
  }
  assert.equal(snapshot.state.home.selected.name, 'Japanese');
  assert.equal((await tool('get_status')).language.code, 'ja');
  const analysis = await tool('analyze_text', {text: '猫です。', detail: 'full'});
  assert.ok(analysis.tokens.some(token => token.s === '猫'));
  await act('home.study');
  await waitFor(s => s.view === 'learn' && s.state.study.loaded && s.state.study.lang === 'ja', 'Study a text in Japanese');
  if (process.platform === 'win32') await checkCaptionFont('Fredoka', 'Nunito');
  await checkPractice();
  const flash = await checkLearning();
  await checkVideo();
  const spokenRow = await checkSpokenPractice();
  const sheets = process.platform === 'win32' && await import('./testInfographicMcp.mjs');
  const helpers = {act, tool, waitFor, control, profile, getSnapshot: () => snapshot};
  await checkPrivateHistory(helpers);
  const examples = sheets && await sheets.checkInfographics(helpers);

  // A long-lived bridge must rediscover a new port/token. Never restart anything outside this test.
  const oldInstance = snapshot.instance;
  const allReviews = savedInbox();
  if (process.platform === 'win32') {
    assert.ok(control('app.quit') && !snapshot.unsaved.length);
    await assert.rejects(tool('app_action', {instance: snapshot.instance, id: 'app.quit', inputs: {force: true}}),
      /Unknown argument/);
    await act('app.quit');
    assert.equal(snapshot.closeRequested, true);
    for (let i = 0; i < 100 && app.exitCode === null; i++) await delay(100);
    assert.equal(app.exitCode, 0, 'Miteiru should close normally after saving the inbox');
  } else await stop(app);
  assert.deepEqual(savedInbox(), allReviews);
  await assert.rejects(tool('inspect_app'), /isn't open/);
  // Only seed the disposable profile while its window is closed. Current controls never write level 3.
  await seedLegacyWord(profile);
  const next = await start();
  assert.ok(next.token !== reg.token);
  await waitFor(s => s.state.home?.selected?.code === 'ja', 'restored selection after reconnect');
  assert.notEqual(snapshot.instance, oldInstance);
  await assert.rejects(tool('app_action', {instance: oldInstance, id: 'home.watch'}), /window changed/);
  await checkFlashReopened(flash);
  await act('home.study');
  await waitFor(s => s.state.study?.loaded && s.state.study.inboxCount === 7, 'persisted reviews');
  if (process.platform === 'win32') await checkCaptionFont('Nunito', 'Fredoka');
  await act('study.view', {view: 'inbox'});
  assert.deepEqual(savedInbox(), allReviews);
  assert.ok(snapshot.state.inbox.items.some(row => row.id === spokenRow && row.tries === 3 && row.ready));
  await checkPrivateHistory(helpers, {legacyWord: true});
  if (sheets) await sheets.checkReopenedInfographics(helpers, examples);
  await act('inbox.open', {id: spokenRow});
  assert.equal(snapshot.state.practice.tries, 3);
  assert.equal(snapshot.state.practice.feedback.correct, true);
  let reviewId;
  for (const number of [1, 2, 3]) {
    await act('practice.showTry', {number});
    assert.equal(snapshot.state.practice.shownTry, number);
    assert.equal(snapshot.state.practice.feedback.correct, number === 3);
    assert.equal(snapshot.state.practice.feedback.changes, number === 3 ? 0 : 1);
    if (sheets && number === 1) reviewId = await checkReviewSheet(spokenRow);
  }
  await act('practice.again');
  const reopen = control('practice.try');
  assert.ok(reopen?.requiresDecision || reopen?.mayRequireDecision);
  await act('study.view', {view: 'read'});
  await act('study.read', {text: '猫です。\n本を買いました。'});
  await waitFor(s => s.state.study.lines === 2 && s.state.study.tokens > 0, 'tokenized passage');
  await act('study.panel', {panel: 'sentences', open: true});
  await act('study.line', {index: 1});
  assert.equal(snapshot.state.study.selectedIndex, 1);
  await checkReadSpeech();
  if (sheets) {
    await waitFor(() => control('infographic.fromRead'), 'selected line available for a private sheet');
    await act('infographic.fromRead');
    const {id, shared} = snapshot.state.infographic;
    assert.equal(shared, false);
    const saved = JSON.parse(readFileSync(join(profile, 'config.json'), 'utf8')).infographic.drafts;
    assert.equal(saved.find(item => item.id === id).source, '本を買いました。');
    await act('infographic.close');
    await checkSheetNumbers(reviewId);
    assert.equal(snapshot.state.study.selectedIndex, 1);
  }
  assert.ok(control('app.home').requiresDecision && control('study.read').requiresDecision);
  assert.ok(!control('app.quit'));
  console.log('Passed native MCP app workflow and both reconnections.');
} catch (error) {
  if (snapshot) console.error('Last test state:', JSON.stringify(snapshot.state).slice(0, 4000), snapshot.controls.map(c => c.id));
  throw error;
} finally {
  await stop(bridge);
  await stop(app);
  rmSync(profile, {recursive: true, force: true, maxRetries: 10, retryDelay: 300});
}
