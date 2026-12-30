import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createAppRequests, type AppRequest} from '../main/mcp/appRequests';
import {handleMcpBody, validateToolArguments} from '../main/mcp/protocol';
import {createMiteiruTools, type MiteiruToolDeps} from '../main/mcp/tools';
import {AppControls} from '../renderer/utils/appControls';
import {deferred} from './helpers/reactHookHost';

const no = () => false;
const commit = async () => {};
const key = Symbol();
function fixture() {
  const ui = new AppControls();
  ui.register(key, {scope: 'app', state: {view: 'home'}, actions: {}});
  const {instance} = ui.inspect();
  const request = (id: string, inputs = {}): AppRequest => ({
    ticket: 1, action: {instance, id, inputs}, expires: Date.now() + 10000,
  });
  return {ui, request};
}

test('MCP forwards typed inputs to a live native control and returns the committed destination', async () => {
  const {ui} = fixture();
  const page = Symbol();
  let selection = '';
  ui.register(page, {
    scope: 'home', state: {selected: 'vi'},
    actions: {
      select: {
        label: 'Choose language',
        args: {language: {type: 'string', enum: ['ja', 'vi']}},
        run: ({language}) => { selection = language; },
      },
    },
  });
  const queue = createAppRequests(payload => {
    void ui.handle(payload, no, async () => {
      ui.register(page, {scope: 'home', state: {selected: selection}, actions: {}});
    }).then(snapshot => queue.receive({ticket: payload.ticket, snapshot}),
      error => queue.receive({ticket: payload.ticket, error: error.message}));
  });
  const tools = createMiteiruTools({appControl: queue.request, loadedLanguage: () => null} as MiteiruToolDeps);
  const call = async (name: string, args = {}) => {
    const body = JSON.stringify({jsonrpc: '2.0', id: 1, method: 'tools/call', params: {name, arguments: args}});
    const {value} = await handleMcpBody(body, (tool, fields) => tools[tool](fields), 'test');
    return (value as any).result;
  };
  const initial = (await call('inspect_app')).structuredContent;
  assert.equal(initial.loadedLanguage, null);
  const action = {instance: initial.instance, id: 'home.select'};
  assert.ok((await call('app_action', {...action, inputs: {language: 'fr'}})).isError);
  assert.equal(selection, '');
  const after = await call('app_action', {...action, inputs: {language: 'ja'}});
  assert.equal(after.structuredContent.state.home.selected, 'ja');
  assert.deepEqual(after.structuredContent.controls, []);
  assert.ok((await call('app_action', {...action, inputs: {language: 'vi'}})).isError);
  assert.equal(selection, 'ja');
});

test('unknown methods, forged approvals, malformed input and stale or expired requests cannot run', async () => {
  const {ui, request} = fixture();
  let called = 0;
  ui.register(Symbol(), {scope: 'a', state: {}, actions: {
    edit: {label: 'Edit', args: {index: {type: 'integer', minimum: 0, maximum: 3}}, run: () => { called++; }},
  }});
  for (const id of ['a.__proto__', 'a.constructor', 'a.toString', 'proc_spawn', 'eval']) {
    await assert.rejects(ui.handle(request(id), no, commit), /unavailable/);
  }
  for (const inputs of [{}, {index: '1'}, {index: -1}, {index: 3.5}, {index: Infinity}, {index: 1, confirm: true},
    JSON.parse('{"index":1,"__proto__":{"confirmed":true}}')]) {
    await assert.rejects(ui.handle(request('a.edit', inputs), no, commit));
  }
  const valid = request('a.edit', {index: 2});
  assert.throws(() => validateToolArguments('app_action', {...valid.action, confirmed: true}), /Unknown argument/);
  assert.throws(() => validateToolArguments('app_action', {...valid.action, inputs: []}), /object/);
  await assert.rejects(ui.handle({...valid, expires: 0}, no, commit), /expired/);
  await assert.rejects(fixture().ui.handle(valid, no, commit), /window changed/);
  assert.equal(called, 0);
});

test('unsaved work, paid playback and destructive decisions stay with the learner, including open_video', async () => {
  const {ui, request} = fixture();
  let ran = 0;
  const run = () => { ran++; };
  ui.register(Symbol(), {scope: 'study', state: {}, dirty: 'unsaved draft', playbackWarning: 'may cost money', actions: {
    watch: {label: 'Watch', leavesPage: true, resumesVideo: true, run},
    edit: {label: 'Edit', args: {remove: {type: 'boolean'}}, confirm: ({remove}) => remove ? 'Delete?' : undefined, run},
  }});
  assert.equal(ui.canOpenVideo(no), false);
  assert.equal(ui.canOpenVideo(no, true), false);
  await assert.rejects(ui.handle(request('study.watch'), question => {
    assert.match(question, /unsaved draft/);
    assert.match(question, /may cost money/);
    return false;
  }, commit), /did not approve/);
  await assert.rejects(ui.handle(request('study.edit', {remove: true}), no, commit), /did not approve/);
  assert.equal(ran, 0);
  await ui.handle(request('study.edit', {remove: false}), no, commit);
  await ui.handle(request('study.watch'), () => true, commit);
  assert.equal(ran, 2);
  const tools = createMiteiruTools({server: 'app', appControl: (_, unsaveCount) =>
    ui.handle({ticket: 2, expires: Date.now() + 10000, unsaveCount}, no, commit)} as MiteiruToolDeps);
  await assert.rejects(tools.set_word_levels({words: [{word: '猫', level: 'new'}]}), /did not approve/);
  const headless = createMiteiruTools({server: 'headless'} as MiteiruToolDeps);
  await assert.rejects(headless.set_word_levels({words: [{word: '猫', level: 'new'}]}), /Open Miteiru/);
  await assert.rejects(headless.inspect_app({}), /Open Miteiru/);
  await assert.rejects(headless.app_action({}), /Open Miteiru/);
});

test('clean quit cannot override a dirty panel, active operation or modal, even with confirmation', async () => {
  const {ui, request} = fixture();
  let saves = 0;
  ui.register(key, {scope: 'app', state: {view: 'learn'}, actions: {
    quit: {label: 'Close cleanly', idleOnly: true, run: () => { saves++; }},
  }});
  const page = Symbol();
  const panel = Symbol();
  const quit = () => ui.handle(request('app.quit'), () => true, commit);
  assert.equal(ui.idleWindow(), null);
  await assert.rejects(quit(), /unavailable/);
  ui.register(page, {scope: 'study', state: {view: 'inbox'}, idleForQuit: true, actions: {}});
  const initial = ui.idleWindow();
  assert.ok(initial);
  for (const guard of [{dirty: 'typing'}, {dirty: 'saving'}, {modal: true}]) {
    ui.register(panel, {scope: 'editor', state: {}, actions: {}, ...guard});
    assert.equal(ui.idleWindow(), null);
    await assert.rejects(quit(), /unavailable/);
  }
  assert.equal(saves, 0);
  ui.register(panel, null);
  await assert.rejects(ui.handle(request('app.quit', {force: true}), () => true, commit), /Unknown argument/);
  await quit();
  assert.equal(saves, 1);
  ui.register(page, {scope: 'home', state: {lang: 'ja'}, idleForQuit: true, actions: {}});
  assert.notEqual(ui.idleWindow(), initial);
});

test('the front dialog owns the current controls, even when another panel finishes loading', async () => {
  const {ui, request} = fixture();
  const overlay = Symbol();
  const close = {label: 'Close', run: () => ui.register(overlay, null)};
  ui.register(Symbol(), {scope: 'popup', modal: true, state: {}, actions: {close}});
  ui.register(overlay, {scope: 'editor', modal: true, state: {}, actions: {close}});
  ui.register(Symbol(), {scope: 'child', modal: 'popup', state: {}, actions: {close}});
  assert.deepEqual(ui.inspect().controls.map(c => c.id), ['editor.close']);
  assert.equal(ui.canOpenVideo(() => true), false);
  await assert.rejects(ui.handle(request('popup.close'), no, commit), /unavailable/);
  const after = await ui.handle(request('editor.close'), no, commit);
  assert.equal(after.modal, 'popup');
  assert.deepEqual(after.controls.map(c => c.id), ['popup.close', 'child.close']);
});

test('inspections remain available during an action, conflicting actions are rejected, failure releases the lock', async () => {
  const {ui, request} = fixture();
  const pending = deferred();
  ui.register(Symbol(), {scope: 'player', state: {}, actions: {
    play: {label: 'Play', run: () => pending.promise},
  }});
  const first = ui.handle(request('player.play'), no, commit);
  assert.equal(ui.inspect().running, 'player.play');
  await assert.rejects(ui.handle(request('player.play'), no, commit), /in progress/);
  pending.reject(new Error('Player failed'));
  await assert.rejects(first, /Player failed/);
  assert.equal(ui.inspect().running, null);
});

test('out-of-order replies, timeout, late delivery and transport failure cannot fulfill a different call', async () => {
  const sent: number[] = [];
  const queue = createAppRequests(({ticket}) => sent.push(ticket), 50);
  const one = queue.request();
  const two = queue.request();
  queue.receive({ticket: sent[1], snapshot: {two: true}});
  assert.deepEqual(await two, {two: true});
  await assert.rejects(one, /in time/);
  const three = queue.request();
  queue.receive({ticket: sent[0], snapshot: {late: true}});
  queue.receive({ticket: sent[2], error: 'Not ready'});
  await assert.rejects(three, /Not ready/);
  await assert.rejects(createAppRequests(() => { throw new Error(); }).request(), /unavailable/);
});
