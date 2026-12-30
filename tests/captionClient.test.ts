import assert from 'node:assert/strict';
import {test} from 'node:test';
import {captionOrigin, readCaptions, watch} from '../scripts/captionClient.mjs';

const address = 'http://127.0.0.1:47823/viewer';
const line = (text: string, revision = 1, utteranceId = '1', updatedAtMs = 1000) =>
  ({utteranceId, text, revision, updatedAtMs, startedAtMs: 0, final: false});
const snapshot = {
  features: {analysis: false, translationTarget: null}, live: true, lang: 'ja',
  lines: [], analysis: [], translations: [],
};
const frame = (seq: number, type: string, fields: object = {}) => {
  const data = {v: 1, sessionId: 'test', atMs: 1000, seq, type, ...fields};
  return 'event: ' + type + '\nid: test:' + seq + '\ndata: ' + JSON.stringify(data) + '\n\n';
};
const start = frame(1, 'snapshot', snapshot);
const encode = (s: string) => new TextEncoder().encode(s);
const token = 'x'.repeat(43);
function paired() {
  const body = JSON.stringify({token});
  return new Response(body, {headers: {'Content-Type': 'application/json', 'Content-Length': String(body.length)}});
}

test('accept only the plain numeric viewer addresses produced by the desktop app', () => {
  for (const host of ['127.0.0.1', '100.64.0.1', '100.127.255.254']) {
    const origin = 'http://' + host + ':51999';
    assert.equal(captionOrigin(origin + '/viewer'), origin);
  }
  for (const url of [
    address + '?code=000000', address + '#fragment', address.replace('/viewer', '/obs'),
    address.replace('127.0.0.1', 'user@127.0.0.1'), address.replace(':47823', ':65536'),
    ...['localhost', '0x7f000001', '127.1', '100.63.0.1', '100.128.0.1', '100.64.1.300',
      '192.168.1.2', '127.0.0.1.example.invalid'].map(host => 'http://' + host + ':47823/viewer'),
  ]) assert.equal(captionOrigin(url), undefined);
});

test('native exchange uses the POST body and one bearer header, with no redirects or optional subscriptions', async () => {
  const requests: {url: string; init: RequestInit}[] = [];
  const fake = async (url: string, init: RequestInit) => {
    requests.push({url, init});
    if (requests.length === 1) return paired();
    return new Response(start + frame(4, 'appear', {line: line('空')}), {headers: {'Content-Type': 'text/event-stream; charset=utf-8'}});
  };
  const display: string[] = [];
  await watch(address, '012345', (text: string) => display.push(text), new AbortController().signal, fake as typeof fetch);
  assert.deepEqual(requests.map(r => r.url), ['http://127.0.0.1:47823/captions/v1/pair', 'http://127.0.0.1:47823/captions/v1/events']);
  const [pair, stream] = requests.map(r => r.init);
  assert.equal(pair.method, 'POST');
  assert.deepEqual(JSON.parse(String(pair.body)), {code: '012345', mode: 'token'});
  assert.deepEqual(pair.headers, {'Content-Type': 'application/json'});
  assert.deepEqual(stream.headers, {Accept: 'text/event-stream', Authorization: 'Bearer ' + token});
  assert.ok(requests.every(({init}) => init.redirect === 'error' && init.credentials === 'omit' && init.cache === 'no-store'));
  assert.deepEqual(display, ['', '空', '']);
});

test('cancelling a live subscription aborts the stream, clears the terminal and never retries', async () => {
  const stop = new AbortController();
  const display: string[] = [];
  let calls = 0;
  const fake = async (_url: string, init: RequestInit) => {
    if (++calls === 1) return paired();
    const stream = new ReadableStream({
      start(controller) {
        const timeout = setTimeout(() => controller.error(new Error('Stream still open')), 1000);
        init.signal?.addEventListener('abort', () => {
          clearTimeout(timeout);
          controller.error(new DOMException('Cancelled', 'AbortError'));
        }, {once: true});
        controller.enqueue(encode(start + frame(2, 'appear', {line: line('visible')})));
      },
    });
    return new Response(stream, {headers: {'Content-Type': 'text/event-stream'}});
  };
  await assert.rejects(watch(address, '123456', (text: string) => {
    display.push(text);
    if (text) stop.abort();
  }, stop.signal, fake as typeof fetch), {name: 'AbortError'});
  assert.equal(calls, 2);
  assert.deepEqual(display, ['', 'visible', '']);
});

test('a refused pairing stops after one request and never prints a response body', async () => {
  let calls = 0;
  const fake = async () => {
    calls++;
    return new Response('private synthetic failure details', {status: 401});
  };
  await assert.rejects(watch(address, '123456', assert.fail, new AbortController().signal, fake), {message: 'Invalid caption stream.'});
  assert.equal(calls, 1);
});

test('split CRLF, UTF-8 and coalesced events preserve the latest visible text and clear at EOF', async () => {
  async function* chunks() {
    const first = frame(1, 'snapshot', {...snapshot, lines: [line('朝'), line('𠮷野', 1, '2')]});
    for (const byte of encode((': example\n\n' + first).replaceAll('\n', '\r\n'))) yield Uint8Array.of(byte);
    yield encode(frame(3, 'revise', {line: line('吉野', 2, '2')}) +
      frame(4, 'final', {line: {...line('吉野', 2, '2'), final: true}}) +
      frame(5, 'remove', {utteranceId: '2'}) + frame(8, 'reset') +
      frame(9, 'final', {line: {...line('夜', 1, '3'), final: true}}));
    yield encode('event: revise\nid: test:10\ndata: {"type":"revise"');
  }
  const display: string[] = [];
  await readCaptions(chunks(), (text: string) => display.push(text));
  assert.deepEqual(display, ['𠮷野', '吉野', '吉野', '朝', '', '夜', '']);
});

test('old revisions, duplicate events, late enrichment and terminal controls cannot take over the display', async () => {
  const unsafe = '\x1b]52;c;YWJj\x07北\r\n京\u009b2J\u202e\u2066\u2028';
  const data = start + frame(3, 'final', {line: {...line(unsafe, 2), final: true}}) +
    frame(3, 'reset') + frame(2, 'remove', {utteranceId: '1'}) +
    frame(4, 'revise', {line: line('stale')}) + frame(5, 'translation', {text: 'ignore'}) +
    frame(6, 'status', {live: false, lang: 'ja'}) + frame(7, 'appear', {line: line('stopped')});
  const display: string[] = [];
  await readCaptions([encode(data)], (text: string) => display.push(text));
  assert.match(display[1], /北 +京/);
  assert.equal(display[1], display[2]);
  assert.doesNotMatch(display.join(''), /[\p{C}\p{Zl}\p{Zp}]|stale|ignore|stopped/u);
  assert.ok(display.slice(3).every(text => text === ''));
});

test('a stale snapshot consumes only the remaining lifetime and needs no idle polling', async () => {
  let now = 50;
  let alarm: (() => void) | undefined;
  const clock = {
    now: () => now,
    setTimeout(fn: () => void, delay: number) {
      assert.equal(delay, 1000);
      assert.equal(alarm, undefined);
      alarm = fn;
      return 1;
    },
    clearTimeout() { alarm = undefined; },
  };
  const display: string[] = [];
  async function* chunks() {
    yield encode(frame(4, 'snapshot', {...snapshot, atMs: 12000, lines: [line('expired', 1, '1', 0), line('active', 1, '2')]}));
    assert.deepEqual(display, ['active']);
    assert.ok(alarm);
    now += 1000;
    alarm();
    assert.deepEqual(display, ['active', '']);
    assert.equal(alarm, undefined);
  }
  await readCaptions(chunks(), (text: string) => display.push(text), clock as unknown as Parameters<typeof readCaptions>[2]);
});

test('wrong version, session, envelope, invalid JSON, missing snapshot or oversized frames fail closed', async () => {
  const raw = frame(5, 'appear', {line: line('example')});
  for (const text of [
    raw, start.replace('"v":1', '"v":2'), start.replace('id: test:1', 'id: test:99'),
    start + raw.replaceAll('test', 'other'), start + raw.replace('event: appear', 'event: reset'),
    start + 'data: {private\n\n', start + 'x'.repeat(131073), start.replace('"analysis":false', '"analysis":true'),
  ]) {
    const display: string[] = [];
    await assert.rejects(readCaptions([encode(text)], (value: string) => display.push(value)), {message: 'Invalid caption stream.'});
    assert.ok(display.length && display.every(value => !value));
  }
});
