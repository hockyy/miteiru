import assert from 'node:assert/strict';
import {test} from 'node:test';
import {LinePlayback} from '../renderer/utils/linePlayback';
import {PlaybackClock} from '../renderer/utils/playbackClock';

/** mpv as the page sees it: commands take effect later, and old positions can still arrive after a seek. */
function fakePlayer(duration = 10_000) {
  const listeners = new Map<string, Set<() => void>>();
  const clock = new PlaybackClock(() => 0);
  const log: string[] = [];
  const state = {paused: true, ms: 0, target: null as number | null, rate: 1, ended: false};
  const emit = (name: string) => listeners.get(name)?.forEach(run => run());
  const player = {
    on: (name: string, run: () => void) => { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name)!.add(run); },
    off: (name: string, run: () => void) => { listeners.get(name)?.delete(run); },
    play: async () => { log.push('play'); state.paused = false; },
    pause: () => { if (!state.paused) log.push('pause'); state.paused = true; },
    paused: () => state.paused,
    currentTime: (seconds?: number) => { if (seconds !== undefined) { state.target = Math.round(seconds * 1000); state.ended = false; log.push(`seek ${state.target}`); } return state.ms / 1000; },
    playbackRate: (rate?: number) => state.rate = rate ?? state.rate,
  };
  return {
    player: player as unknown as ConstructorParameters<typeof LinePlayback>[0], clock, log, state, listeners,
    /** The seek finishes. */
    land: () => { state.ms = state.target ?? state.ms; state.target = null; clock.set(state.ms / 1000); emit('seeked'); },
    /** A position reported before the seek took effect. */
    stale: (ms: number) => clock.set(ms / 1000),
    /** Time passes in the player's own steps. */
    run: (ms: number, step = 30) => {
      for (let left = ms; left > 0 && !state.paused && !state.ended; left -= step) {
        state.ms = Math.min(duration, state.ms + Math.min(left, step) * state.rate);
        clock.set(state.ms / 1000);
        if (state.ms >= duration && !state.ended && !state.paused) { state.ended = true; emit('ended'); }
      }
    },
  };
}
const start = (mpv: ReturnType<typeof fakePlayer>) => new LinePlayback(mpv.player, mpv.clock);

test('a line starts only once the seek is done and stops at its own end', () => {
  const mpv = fakePlayer();
  const lines = start(mpv);
  lines.playRange({startMs: 2000, endMs: 3000}, {rate: 1});
  assert.deepEqual(mpv.log, ['seek 2000']);
  assert.equal(mpv.clock.get(), 2);
  mpv.land();
  mpv.run(5000);
  assert.deepEqual(mpv.log, ['seek 2000', 'play', 'pause']);
  assert.ok(mpv.state.ms >= 3000 && mpv.state.ms <= 3030, `stopped at ${mpv.state.ms}`);
  assert.equal(lines.inRange, false);
});

test('cues shorter than any delay still stop, so nothing after them is heard', () => {
  for (const length of [1, 20, 60, 90, 119, 121]) {
    const mpv = fakePlayer();
    const lines = start(mpv);
    lines.playRange({startMs: 4000, endMs: 4000 + length}, {rate: 1});
    mpv.land();
    mpv.run(5000);
    assert.equal(mpv.state.paused, true, `${length} ms`);
    assert.ok(mpv.state.ms < 4000 + length + 31, `${length} ms cue ran to ${mpv.state.ms}`);
  }
  // The first frame after the seek can already be past a cue that falls between two frames.
  const mpv = fakePlayer();
  start(mpv).playRange({startMs: 4000, endMs: 4010}, {rate: 1});
  mpv.state.target = 4033;
  mpv.land();
  mpv.run(1000);
  assert.ok(mpv.state.paused && mpv.state.ms < 4070);
});

test('positions from before a seek neither end the line early nor let it run on', () => {
  const mpv = fakePlayer();
  const lines = start(mpv);
  lines.playRange({startMs: 7000, endMs: 8000}, {rate: 1});
  mpv.land();
  mpv.run(500);
  lines.playRange({startMs: 1000, endMs: 1500}, {rate: 1});
  assert.equal(mpv.state.paused, true, 'nothing sounds while the player looks for the line');
  mpv.stale(7530);
  mpv.stale(7560);
  assert.equal(lines.inRange, true);
  mpv.land();
  mpv.run(3000);
  assert.ok(mpv.state.ms >= 1500 && mpv.state.ms <= 1530);
});

test('a repeated line goes round, the last one also at the end of the file', () => {
  const mpv = fakePlayer(5000);
  const lines = start(mpv);
  let ended = 0;
  lines.onEnded = () => { ended++; };
  lines.loop = true;
  // The written end is past the last frame, as with a file cut a little short.
  lines.playRange({startMs: 4200, endMs: 5200}, {rate: 1});
  for (let round = 0; round < 3; round++) { mpv.land(); mpv.run(2000); }
  assert.deepEqual(mpv.log, ['seek 4200', 'play', 'pause', 'seek 4200', 'play', 'pause', 'seek 4200', 'play', 'pause', 'seek 4200']);
  assert.equal(ended, 0, 'a line that repeats hasn’t finished the clip');
  lines.loop = false;
  mpv.land();
  mpv.run(2000);
  assert.deepEqual([mpv.state.paused, lines.inRange, ended], [true, false, 0]);
  // From the very end, the line can be heard again.
  lines.playRange({startMs: 4200, endMs: 5200}, {rate: 1});
  mpv.land();
  assert.equal(mpv.state.paused, false);
});

test('a misheard part plays once and slowly, even while lines repeat', () => {
  const mpv = fakePlayer();
  const lines = start(mpv);
  lines.loop = true;
  lines.playRange({startMs: 2000, endMs: 2400}, {rate: .75, once: true});
  mpv.land();
  mpv.run(3000);
  assert.deepEqual([mpv.state.rate, mpv.state.paused, mpv.log.filter(entry => entry.startsWith('seek')).length], [.75, true, 1]);
});

test('watching runs to the end, a pause keeps the line’s end, and disposing leaves nothing behind', () => {
  const mpv = fakePlayer(3000);
  const lines = start(mpv);
  let ended = 0;
  lines.onEnded = () => { ended++; };
  lines.playFrom(0, 1);
  mpv.land();
  mpv.run(5000);
  assert.deepEqual([ended, mpv.state.paused], [1, true]);
  lines.playRange({startMs: 1000, endMs: 2000}, {rate: 1});
  mpv.land();
  mpv.run(400);
  lines.pause();
  mpv.run(4000);
  assert.ok(mpv.state.ms < 1500);
  lines.resume();
  mpv.run(4000);
  assert.ok(mpv.state.ms >= 2000 && mpv.state.ms <= 2030);
  // Pausing while the player still looks for the line means: don't start.
  lines.playRange({startMs: 1000, endMs: 2000}, {rate: 1});
  lines.pause();
  mpv.land();
  assert.equal(mpv.state.paused, true);
  lines.dispose();
  assert.deepEqual([...mpv.listeners.values()].map(set => set.size), [0, 0]);
  mpv.clock.set(9);
});

test('a player that never confirms a seek still plays', async () => {
  const mpv = fakePlayer();
  const lines = start(mpv);
  lines.playRange({startMs: 0, endMs: 500}, {rate: 1});
  await new Promise(resolve => setTimeout(resolve, 1600));
  assert.equal(mpv.state.paused, false);
  lines.dispose();
});
