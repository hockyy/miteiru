import assert from 'node:assert/strict';
import {test} from 'node:test';
import {AppControls} from '../renderer/utils/appControls';
import {captionShareScope} from '../renderer/hooks/useCaptionShareControls';
import type {CaptionSharing} from '../renderer/hooks/useCaptionSharing';

function fixture(active = false, remote = false, discovery: CaptionSharing['status']['discovery'] = 'off') {
  const calls: unknown[] = [];
  const state = {
    ready: true, open: true, busy: null,
    code: {value: '039846', expiresAtMs: 1},
    addresses: ['100.88.1.8'], canTranslate: true,
    error: 'private-error-detail',
    options: {analysis: true, translationTarget: 'en', tailscaleIp: '100.88.1.8'},
    status: {
      active, sessionId: 'private-session', audience: 1, analysis: false,
      localUrl: null, phoneUrl: remote ? 'http://100.88.1.8:51234/viewer' : null, obsUrl: null, translationTarget: null,
      tailscaleIp: remote ? '100.88.1.8' : null, discovery,
      subscribers: {transcript: 0, analysis: 0, translations: {}}, reason: null,
    },
    startPrompt: (value: unknown) => JSON.stringify(value),
    start: async (args: unknown) => { calls.push(args); return true; },
    stop: async () => { calls.push('stop'); return true; },
    pair: async () => { throw new Error('Pairing stays in Miteiru'); },
    revoke: async () => { calls.push('revoke'); return true; },
    discovery: async (enabled, id) => { calls.push([enabled, id]); return true; },
    setOpen: (open: boolean) => calls.push(open),
    setOptions: () => {}, refresh: async () => {},
  } satisfies CaptionSharing;
  const app = new AppControls();
  app.register(Symbol(), {scope: 'app', state: {view: 'learn'}, idleForQuit: true,
    actions: {quit: {label: 'Quit', idleOnly: true, run: () => { throw new Error('unexpected close'); }}}});
  const modal = Symbol();
  const install = (open: boolean) => app.register(modal,
    captionShareScope({...state, open}, async () => {calls.push('test');}));
  install(true);
  const {instance} = app.inspect();
  const run = (id: string, inputs = {}, approve = false) => app.handle({
    ticket: 10, expires: Date.now() + 10000, action: {instance, id: 'captionShare.' + id, inputs},
  }, () => approve, async () => {});
  return {app, calls, run, install};
}

test('caption sharing inspection withholds credentials, system errors and sessions, and never supports remote pairing', async () => {
  const {app, run, calls} = fixture();
  const view = app.inspect();
  assert.equal(view.modal, 'captionShare');
  assert.doesNotMatch(JSON.stringify(view), /039846|private-session|private-error-detail/);
  assert.ok(!view.controls.some(action => action.id === 'app.quit'));
  await assert.rejects(run('pair', {}, true), /unavailable/);
  await run('test');
  assert.deepEqual(calls, ['test']);
});

test('start needs a decision, defaults to no extras regardless of UI choices and limits accepted addresses', async () => {
  const {app, run, calls} = fixture();
  assert.ok(app.inspect().controls.find(c => c.id === 'captionShare.start')?.requiresDecision);
  for (const address of ['0.0.0.0', '192.168.1.2', '100.88.1.9']) {
    await assert.rejects(run('start', {address}, true), /must be one of/);
  }
  await assert.rejects(run('start', {address:'loopback', accept:true}, true));
  const full = {address:'100.88.1.8', translate:'en', analysis:true};
  await assert.rejects(run('start', full), /did not approve/);
  assert.deepEqual(calls, []);
  await run('start', {address:'loopback'}, true);
  await run('start', full, true);
  assert.deepEqual(calls, [
    {tailscaleIp:null, translationTarget:null, analysis:false},
    {tailscaleIp:full.address, translationTarget:'en', analysis:true},
  ]);
});

test('only Tailscale shares can ask to advertise, the learner must confirm and hiding keeps viewers', async () => {
  await assert.rejects(fixture(true).run('discover', {}, true), /unavailable/);
  const {app, calls, run, install} = fixture(true, true);
  assert.equal(app.inspect().controls.find(c => c.id === 'captionShare.discover')?.requiresDecision, true);
  await assert.rejects(run('discover'), /did not approve/);
  assert.deepEqual(calls, []);
  await run('discover', {}, true);
  assert.deepEqual(calls, [[true, 'private-session']]);
  install(false);
  await assert.rejects(run('discover', {}, true), /unavailable/);
  const visible = fixture(true, true, 'visible');
  await visible.run('hide');
  assert.deepEqual(visible.calls, [[false, 'private-session']]);
  assert.doesNotMatch(JSON.stringify(visible.app.inspect()), /private-session|039846/);
});

test('revoke and stop keep learner control, active sharing prevents an idle app quit even outside settings', async () => {
  const {app, run, calls, install} = fixture(true);
  install(false);
  assert.ok(!app.inspect().controls.some(c => c.id === 'app.quit'));
  for (const id of ['revoke', 'stop']) {
    await assert.rejects(run(id), /did not approve/);
    await run(id, {}, true);
  }
  assert.deepEqual(calls, ['revoke', 'stop']);
});
