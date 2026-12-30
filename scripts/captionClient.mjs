// Transcript-only example for Node.js 22+. See docs/CAPTION_SHARING.md.
import {isIPv4} from 'node:net';
import {pathToFileURL} from 'node:url';

function check(ok) {
  if (!ok) throw new Error('Invalid caption stream.');
}

// Accept only the exact form of a setup address shown by Miteiru. No DNS, credentials or query.
export function captionOrigin(address) {
  const match = /^http:\/\/([0-9.]+):([1-9]\d{0,4})\/viewer$/.exec(address);
  if (!match || !isIPv4(match[1]) || Number(match[2]) > 65535) return;
  const [a, b] = match[1].split('.').map(Number);
  if (match[1] === '127.0.0.1' || (a === 100 && b >= 64 && b <= 127)) return address.slice(0, -7);
}

function parse(frame) {
  const fields = frame.split(/\r?\n/);
  const values = key => fields.filter(line => line.startsWith(key + ':')).map(line => line.slice(key.length + 1).trimStart());
  const data = values('data');
  if (!data.length) return; // SSE comment
  let event;
  try { event = JSON.parse(data.join('\n')); } catch { check(false); }
  check(event?.v === 1 && typeof event.type === 'string' && typeof event.sessionId === 'string' && event.sessionId &&
    Number.isSafeInteger(event.seq) && event.seq > 0 && Number.isSafeInteger(event.atMs) &&
    values('event').length === 1 && values('event')[0] === event.type &&
    values('id').length === 1 && values('id')[0] === event.sessionId + ':' + event.seq);
  return event;
}

// Retain only the visible lines. An older line can still be visible when the newest is removed.
export async function readCaptions(body, show, clock = {now: () => performance.now(), setTimeout, clearTimeout}) {
  const lines = new Map();
  const decoder = new TextDecoder('utf-8', {fatal: true});
  let session, timer, live;
  let seq = 0;
  let rest = '';

  function render() {
    clock.clearTimeout(timer);
    const now = clock.now();
    let next = Infinity;
    let latest = '';
    for (const [id, line] of lines) {
      if (line.until <= now) lines.delete(id);
      else {
        next = Math.min(next, line.until);
        latest = line.text;
      }
    }
    // Never let speech inject terminal escape sequences, line breaks or direction overrides.
    show(latest.replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu, ' '));
    if (lines.size) timer = clock.setTimeout(render, next - now);
  }

  function put(line, atMs) {
    const {utteranceId, revision, text, updatedAtMs, final} = line;
    check(typeof utteranceId === 'string' && utteranceId && Number.isSafeInteger(revision) &&
      revision > 0 && typeof text === 'string' && typeof final === 'boolean' && Number.isSafeInteger(updatedAtMs));
    const old = lines.get(utteranceId);
    if (!live || (old && (old.revision > revision || (old.final && !final)))) return;
    check(!old || old.revision !== revision || old.text === text);
    const age = Math.max(0, atMs - updatedAtMs); // Both times are from the host.
    lines.set(utteranceId, {revision, text, final, until: clock.now() + 12000 - age});
    check(lines.size <= 3);
  }

  function apply(event) {
    if (!event) return;
    if (session === undefined) {
      check(event.type === 'snapshot');
      session = event.sessionId;
    }
    check(event.sessionId === session);
    if (event.seq <= seq) return;
    seq = event.seq; // Gaps are normal.
    if (event.type === 'snapshot' || event.type === 'status') {
      check(typeof event.live === 'boolean');
      live = event.live;
      if (!live || event.type === 'snapshot') lines.clear();
      if (event.type === 'snapshot') {
        check(event.features?.analysis === false && event.features.translationTarget === null &&
          Array.isArray(event.lines) && event.lines.length <= 3);
        for (const line of event.lines) put(line, event.atMs);
      }
    } else if (['appear', 'revise', 'final'].includes(event.type)) put(event.line, event.atMs);
    else if (event.type === 'remove') lines.delete(event.utteranceId);
    else if (event.type === 'reset') lines.clear();
    else return;
    render();
  }

  try {
    for await (const bytes of body) {
      const frames = (rest + decoder.decode(bytes, {stream: true})).split(/\r?\n\r?\n/);
      rest = frames.pop();
      check(rest.length <= 131072);
      for (const frame of frames) {
        check(frame.length <= 131072);
        apply(parse(frame));
      }
    }
  } finally {
    clock.clearTimeout(timer);
    lines.clear();
    show('');
  }
}

// A single subscription. An error or disconnect ends the example, without persisting a credential.
export async function watch(address, code, show, signal, request = fetch) {
  const origin = captionOrigin(address);
  check(origin && /^\d{6}$/.test(code));
  const options = {redirect: 'error', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer'};
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), 10000);
  const connection = AbortSignal.any([signal, deadline.signal]);
  try {
    const pair = await request(origin + '/captions/v1/pair', {
      ...options, signal: connection, method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({code, mode: 'token'}),
    });
    const length = Number(pair.headers.get('content-length'));
    check(pair.status === 200 && length > 0 && length <= 256 && /^application\/json(?:;|$)/i.test(pair.headers.get('content-type')));
    const {token} = await pair.json();
    check(typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token));
    const result = await request(origin + '/captions/v1/events', {
      ...options, signal: connection, headers: {Accept: 'text/event-stream', Authorization: 'Bearer ' + token},
    });
    check(result.status === 200 && /^text\/event-stream(?:;|$)/i.test(result.headers.get('content-type')));
    await readCaptions(result.body, text => {
      clearTimeout(timer); // The first snapshot arrived. Silence is normal on an open stream.
      show(text);
    });
  } finally {
    clearTimeout(timer);
    deadline.abort();
  }
}

async function main() {
  const {stdin, stdout, argv, env, execArgv} = process;
  if (argv.length !== 3 || !captionOrigin(argv[2]) || !stdin.isTTY || !stdout.isTTY || process.env.TERM === 'dumb') {
    throw new Error('Use a terminal and the viewer address.');
  }
  // Node can opt in to an environment proxy. Pair directly with the chosen PC.
  if (env.NODE_USE_ENV_PROXY === '1' || execArgv.includes('--use-env-proxy') || env.NODE_OPTIONS?.includes('--use-env-proxy')) {
    console.error('Run the example without the Node environment proxy.');
    process.exitCode = 1;
    return;
  }
  const stop = new AbortController();
  const cancel = () => stop.abort();
  const wasRaw = stdin.isRaw;
  const erase = '\x1b[2J\x1b[H';
  const show = text => {
    // Fit even double-width characters. Keep the newest part on a small screen.
    const room = Math.floor((stdout.columns - 1) / 2) * (stdout.rows - 1);
    stdout.write(erase + (room > 0 ? [...text].slice(-room).join('') : ''));
  };
  const input = Promise.withResolvers();
  let digits = '';
  let reading = true;
  function key(bytes) {
    for (const byte of bytes) {
      if (byte === 3 || byte === 4) return cancel();
      if (!reading) continue;
      if (byte === 8 || byte === 127) digits = digits.slice(0, -1);
      else if (byte >= 48 && byte <= 57 && digits.length < 6) digits += String.fromCharCode(byte);
      else if (byte === 13 || byte === 10) {
        reading = false;
        input.resolve(digits);
        digits = '';
      }
    }
  }
  process.once('SIGINT', cancel);
  process.once('SIGTERM', cancel);
  stop.signal.addEventListener('abort', () => input.resolve(''), {once: true});
  try {
    stdin.setRawMode(true);
    stdin.on('data', key).once('end', cancel);
    stdout.write('\x1b[?1049h' + erase + 'Pairing code (hidden), then Enter. Ctrl+C to quit.');
    const code = await input.promise;
    if (stop.signal.aborted) return;
    show('Connecting…');
    await watch(argv[2], code, show, stop.signal);
  } catch {
    if (!stop.signal.aborted) throw new Error('Connection failed.');
  } finally {
    stdin.off('data', key).off('end', cancel).pause();
    stdin.setRawMode(wasRaw);
    process.off('SIGINT', cancel).off('SIGTERM', cancel);
    stdout.write(erase + '\x1b[?1049l');
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch(() => {
    // Never print response bodies, HTTP headers, command arguments or parser errors.
    console.error('Use an interactive terminal, the current /viewer address and a fresh code. Check sharing in Miteiru.');
    process.exitCode = 1;
  });
}
