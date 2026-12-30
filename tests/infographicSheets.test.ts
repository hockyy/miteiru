import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import type {Draft} from '../main/infographic/store';
import {SharedSheets, StudySheets} from '../renderer/components/Learn/InfographicSheets';
import type {InfographicStudio} from '../renderer/types/infographic';
import {HookHost, loadHooks} from './helpers/reactHookHost';

const folder = 'C:\\Profile\\infographic-imports';
const file = {path: 'C:\\Profile\\Exports\\Infographic-0f.avif', width: 1080, height: 2028, bytes: 41234};

const sheet = (n: number, shared = false): Draft => ({
  id: `draft-${n}`, revision: 3, createdAt: n, updatedAt: n, shared, source: `秘密の文${n}。`, kind: 'sentence',
  candidate: {kind: 'sentence', source: `秘密の文${n}。`, meaning: `Secret ${n}`}, issues: [],
});

function find(node: unknown, match: (props: any) => boolean): any {
  if (!React.isValidElement(node)) return undefined;
  const props = node.props as {children?: React.ReactNode};
  if (match(props)) return props;
  for (const child of React.Children.toArray(props.children)) {
    const found = find(child, match);
    if (found) return found;
  }
}

/** Read's list and the editor's controls over one stand-in studio, in the registry assistants use. */
function study(t: TestContext, drafts: Draft[]) {
  const calls: string[] = [];
  const prompts: string[] = [];
  const studio = {
    open: false, drafts, draft: null, loading: false, busy: null, error: '', canGenerate: false, canvas: null, previewError: '',
    rendering: false, file: null, dirty: false,
    select: async (id: string) => {
      calls.push('open ' + id);
      return !id.endsWith('gone');
    },
    begin: async (source?: string) => { calls.push('new ' + source); return true; },
    preview: async () => true, close: () => {},
    exportAvif: async () => { calls.push('export'); return true; },
  } as unknown as InfographicStudio;
  const view = {visible: true, line: ''};
  const hosts = [new HookHost(), new HookHost(), new HookHost()];
  t.after(() => hosts.forEach(host => host.dispose()));
  // One bundle, so every part registers its controls in the same place. Each part keeps its own hook state.
  const current = {host: hosts[0]};
  const react = Object.fromEntries(['useState', 'useRef', 'useMemo', 'useCallback', 'useEffect', 'useLayoutEffect', 'useContext']
    .map(name => [name, (...args: unknown[]) => (current.host.react as any)[name](...args)]));
  const ui = loadHooks<typeof import('./helpers/infographicControlsFixture')>('tests/helpers/infographicControlsFixture.ts',
    {react: {...React, ...react}} as unknown as HookHost, {invoke: async () => folder});
  const part = <T,>(index: number, run: () => T) => { current.host = hosts[index]; return hosts[index].render(run); };
  ui.appControls.register(Symbol(), {scope: 'app', state: {view: 'learn'}, actions: {}});
  const draw = () => {
    part(1, () => ui.useInfographicControls(studio, true, view.line, async source => { calls.push('shared ' + source); return true; }));
    return part(0, () => ui.StudySheets({studio, visible: view.visible}));
  };
  draw();
  const inspect = () => { draw(); return ui.appControls.inspect(); };
  const {instance} = inspect();
  return {
    studio, view, calls, prompts, draw, inspect,
    sheets: () => inspect().state.sheets as {token: string; first: number; last: number; more: boolean; expanded: boolean} | undefined,
    control: (id: string) => inspect().controls.find(item => item.id === id),
    preview: (draft: Draft) => part(2, () => ui.InfographicPreview({studio, draft})),
    /** Shows a saved draft in the editor, as the studio does once its picture is drawn. */
    edit: (draft: Draft) => Object.assign(studio, {open: true, draft, canvas: {width: 1080, height: 2028, remove() {}}}),
    act: (id: string, inputs = {}, approve = false) => {
      draw();
      return ui.appControls.handle({ticket: 1, action: {instance, id, inputs}, expires: Date.now() + 5000},
        message => { prompts.push(message); return approve; }, async () => { draw(); });
    },
  };
}

const six = () => [1, 2, 3, 4, 5, 6].map(n => sheet(n, n === 2));

test('assistants see only which numbers are on screen', t => {
  const app = study(t, six());
  assert.deepEqual(app.sheets(), {token: app.sheets().token, first: 1, last: 4, more: true, expanded: false});
  const seen = JSON.stringify(app.inspect());
  for (const {id, source} of app.studio.drafts.filter(draft => !draft.shared)) assert.ok(!seen.includes(id) && !seen.includes(source));
  assert.deepEqual(app.control('sheets.open').inputs.number, {type: 'integer', minimum: 1, maximum: 4});
  app.view.visible = false;
  assert.ok(!app.sheets() && !app.control('sheets.open'), 'Read is behind another view');
  app.view.visible = true;
  app.edit(app.studio.drafts[0]);
  assert.ok(!app.sheets() && !app.control('sheets.open'), 'the editor covers Read');

  const none = study(t, []);
  assert.deepEqual(none.sheets(), {token: none.sheets().token, first: null, last: null, more: false, expanded: false});
  assert.ok(!['open', 'expand', 'collapse'].some(name => none.control('sheets.' + name)));
});

test('a number opens the sheet beside it, and a stale token or a hidden row opens nothing', async t => {
  const app = study(t, six());
  const {token} = app.sheets();
  await app.act('sheets.open', {token, number: 3});
  assert.deepEqual([app.calls, app.prompts], [['open draft-3'], []]);
  for (const inputs of [{token, number: 5}, {token, number: 0}, {number: 1}, {token: 'old', number: 1}, {token, number: 1, id: 'draft-1'}]) {
    await assert.rejects(app.act('sheets.open', inputs));
  }
  // A saved edit moves its sheet to the top, so the old numbers mean other sheets.
  app.studio.drafts = [app.studio.drafts[3], ...app.studio.drafts.filter((_, i) => i !== 3)];
  await assert.rejects(app.act('sheets.open', {token, number: 1}));
  assert.deepEqual(app.calls, ['open draft-3']);
  await app.act('sheets.open', {token: app.sheets().token, number: 1});
  assert.equal(app.calls.at(-1), 'open draft-4');

  app.studio.drafts = [{...sheet(7), id: 'gone'}];
  await assert.rejects(app.act('sheets.open', {token: app.sheets().token, number: 1}), /did not open/);
  Object.assign(app.studio, {busy: 'save'});
  assert.ok(!app.control('sheets.open'));
});

test('the token follows exactly the rows on screen', async t => {
  const app = study(t, six());
  const tokens = [app.sheets().token];
  const next = (why: string) => {
    const {token} = app.sheets();
    assert.ok(!tokens.includes(token), why);
    assert.equal(app.sheets().token, token, 'and stays while nothing changes');
    tokens.push(token);
  };
  await app.act('sheets.expand');
  next('expand');
  assert.deepEqual([app.sheets().last, app.sheets().more, app.sheets().expanded], [6, false, true]);
  await app.act('sheets.open', {token: app.sheets().token, number: 6});
  assert.equal(app.calls.at(-1), 'open draft-6');
  assert.ok(!app.control('sheets.expand'));
  await app.act('sheets.collapse');
  next('collapse');
  assert.ok(app.control('sheets.expand') && !app.control('sheets.collapse'));
  app.studio.drafts = [sheet(9), ...app.studio.drafts];
  next('add');
  app.studio.drafts = app.studio.drafts.slice(1);
  next('remove');
  app.studio.drafts = [...app.studio.drafts].reverse();
  next('reorder');
  app.view.visible = false;
  assert.equal(app.sheets(), undefined);
  app.view.visible = true;
  next('return to Read');
  app.studio.drafts = app.studio.drafts.slice(0, 3);
  next('a shorter list');
  assert.ok(!app.control('sheets.expand') && !app.control('sheets.collapse'));
  assert.deepEqual([app.sheets().last, app.sheets().more], [3, false]);
});

test('rows in Read are numbered as assistants count them, and the shared list is not', t => {
  const {studio} = study(t, six());
  const markup = renderToStaticMarkup(React.createElement(StudySheets, {studio}));
  assert.deepEqual([...markup.matchAll(/tabular-nums text-blue-900">(\d+)<\/span>/g)].map(match => match[1]), ['1', '2', '3', '4']);
  assert.deepEqual([...markup.matchAll(/aria-label="Open sheet number (\d+), 秘密の文(\d+)/g)].map(match => match[1] + match[2]), ['11', '22', '33', '44']);
  const inbox = renderToStaticMarkup(React.createElement(SharedSheets, {studio}));
  assert.match(inbox, /aria-label="Open the study sheet for 秘密の文2。"/);
  assert.doesNotMatch(inbox, /number \d|tabular-nums/);
});

test('omitted readings are visible in the editor but only shared sheets expose their paths to MCP', t => {
  const app = study(t, six());
  const [privateSheet, sharedSheet] = app.studio.drafts;
  app.edit(privateSheet);
  app.studio.omitted = ['/comparisons/0/entries/1/reading'];
  assert.ok(find(app.preview(privateSheet), props =>
    React.Children.toArray(props.children).join('') === 'Unverified items left off the picture (1)'));
  assert.ok(!('omitted' in (app.inspect().state.infographic as object)));
  app.edit(sharedSheet);
  assert.deepEqual((app.inspect().state.infographic as any).omitted, app.studio.omitted);
});

test('an assistant exports a private sheet only after the learner says yes', async t => {
  const app = study(t, six());
  app.edit(app.studio.drafts[0]);
  const guard = {id: 'draft-1', revision: 3};
  const control = app.control('infographic.export');
  assert.equal(control.requiresDecision, true);
  await assert.rejects(app.act('infographic.export', guard), /did not approve/);
  assert.deepEqual(app.calls, [], 'declining saves nothing');
  assert.match(app.prompts[0], /private study sheet.*Other programs on this PC can open it/);
  for (const text of ['秘密', 'Secret', 'draft-1']) assert.ok(!app.prompts[0].includes(text));
  await assert.rejects(app.act('infographic.export', {...guard, confirmed: true}, true), /Unknown argument/);
  await assert.rejects(app.act('infographic.export', {...guard, revision: 2}, true));
  assert.deepEqual([app.calls, app.prompts.length], [[], 1]);
  await app.act('infographic.export', guard, true);
  assert.deepEqual([app.calls, app.prompts.length], [['export'], 2]);

  Object.assign(app.studio, {file});
  const {state} = app.inspect();
  assert.deepEqual((state.infographic as any).file, {width: 1080, height: 2028});
  const seen = JSON.stringify(state);
  for (const value of [file.path, String(file.bytes), folder, '秘密', 'Secret']) assert.ok(!seen.includes(value), value);
});

test('shared sheets and the learner’s own button never ask', async t => {
  const app = study(t, six());
  const [privateSheet, sharedSheet] = app.studio.drafts;
  app.edit(sharedSheet);
  assert.ok(!app.control('infographic.export').requiresDecision);
  await app.act('infographic.export', {id: 'draft-2', revision: 3});
  Object.assign(app.studio, {file});
  assert.deepEqual((app.inspect().state.infographic as any).file, file);

  app.edit(privateSheet);
  Object.assign(app.studio, {file: null});
  const save = find(app.preview(privateSheet), props => React.Children.toArray(props.children).some(child => String(child).includes('Save AVIF')));
  assert.equal(save.disabled, false);
  save.onPress();
  assert.deepEqual([app.calls, app.prompts], [['export', 'export'], []]);
});

test('shared ids and explicit new sheets work as before', async t => {
  const app = study(t, six());
  assert.deepEqual(app.control('infographic.open').inputs.id, {type: 'string', enum: ['draft-2']});
  await assert.rejects(app.act('infographic.open', {id: 'draft-1'}));
  await app.act('infographic.open', {id: 'draft-2'});
  app.view.line = '秘密の文1。';
  await app.act('infographic.fromRead');
  await app.act('infographic.create', {source: '猫が寝る。'});
  assert.deepEqual([app.calls, app.prompts], [['open draft-2', 'new 秘密の文1。', 'shared 猫が寝る。'], []]);
});
