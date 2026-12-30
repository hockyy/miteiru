import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {StudyWorkspace} from '../renderer/components/Learn/StudyWorkspace';
import {LearnLiveCaptionControl} from '../renderer/components/Learn/LearnLiveCaptionControl';
import {DEFAULT_FLOATING_FONT} from '../renderer/utils/fonts';
import {HookHost, loadHooks} from './helpers/reactHookHost';

test('Study adapts to multiple lines and keeps explicit panel choices when resizing', t => {
  const host = new HookHost();
  const {useStudyPanels} = loadHooks<typeof import('../renderer/components/Learn/StudyWorkspace')>(
    'renderer/components/Learn/StudyWorkspace.tsx', host,
  );
  const globals = globalThis as Record<string, any>;
  const original = globals.window;
  const viewport = Object.assign(new EventTarget(), {innerWidth: 1400});
  globals.window = viewport;
  t.after(() => {
    host.dispose();
    if (original === undefined) delete globals.window;
    else globals.window = original;
  });
  const read = (multiple = true) => host.render(() => useStudyPanels(multiple));
  const visible = () => {
    const {tools, document, lines} = read();
    return [tools, document, lines];
  };
  assert.equal(read(false).lines, false);
  assert.deepEqual(visible(), [true, true, true]);
  read().show('sentences', false);
  assert.deepEqual(visible(), [true, true, false]);
  viewport.innerWidth = 480;
  viewport.dispatchEvent(new Event('resize'));
  assert.deepEqual(visible(), [false, true, false]);
  read().show('tools');
  assert.deepEqual(visible(), [true, false, false]);
  read().show('sentences');
  assert.deepEqual(visible(), [false, false, true]);
  read().focusDocument();
  assert.deepEqual(visible(), [false, true, false]);
  viewport.innerWidth = 1200;
  viewport.dispatchEvent(new Event('resize'));
  assert.deepEqual(visible(), [true, true, false]);
});

test('Practice has its own navigation even with the reference panel closed', () => {
  const noop = () => {};
  const props: React.ComponentProps<typeof StudyWorkspace> = {
    panels: {compact: false, width: 1024, tools: false, document: true, lines: false, show: noop, focusDocument: noop},
    language: 'Japanese', view: 'practice', liveStatus: 'stopped', onView: noop, saving: false, inboxCount: 3, lineCount: 0,
    onHome: noop, onSettings: noop, onVideo: noop, tool: 'translate', onTool: noop, canExplore: true, japanese: true,
    reference: 'A translator draft', children: 'My exercise', sentences: null, details: null,
  };
  const html = renderToStaticMarkup(React.createElement(StudyWorkspace, props));
  assert.match(html, /<nav aria-label="Study".*Read.*Live captions.*aria-pressed="true".*Practice.*Inbox.*>3<.*<\/nav>/);
  assert.match(html, /<aside aria-label="Study tools" hidden="".*A translator draft.*<\/aside>.*My exercise/);
  const other = renderToStaticMarkup(React.createElement(StudyWorkspace, {
    ...props, language: 'Vietnamese', canExplore: false, japanese: false, liveStatus: 'unsupported',
  }));
  assert.doesNotMatch(other, />Grammar<|>Characters<|Live captions/);
  assert.match(other, />Practice<.*>Inbox</);
  const active = renderToStaticMarkup(React.createElement(StudyWorkspace, {...props, liveStatus: 'running'}));
  assert.match(active, /title="Live captions · On"/);
});

test('Live opens history without starting capture, keeps it after Stop and closes its subscription in Read', t => {
  const host = new HookHost();
  t.after(() => host.dispose());
  const panel = loadHooks<typeof import('../renderer/components/Learn/LearnLiveCaptionControl')>(
    'renderer/components/Learn/LearnLiveCaptionControl.tsx', host,
  );
  const changes: boolean[] = [];
  const props: React.ComponentProps<typeof LearnLiveCaptionControl> = {
    liveCaptions: {
      supported: true, source: undefined, sharing: undefined, floating: undefined, state: 'stopped', running: false, starting: false, error: '', caption: '',
      floatingFont: {value: DEFAULT_FLOATING_FONT, async choose() {}, async preset() {}, failed: false, error: ''},
      debugMessages: [], refreshIntervalMs: 250, setRefreshIntervalMs() {}, async toggle() {assert.fail('started on mount');},
      history: {
        available: true, open: false, setOpen: value => changes.push(Boolean(value)), async clear() {}, error: '',
        entries: [{id: 1, time: 1234, text: 'おはよう。'}],
      },
    },
    liveOverlay: 'Current words', onCopyCaption() {},
  };
  const read = () => {
    // Exercise the subscription in isolation. React owns each mounted child's hook state.
    host.render(() => panel.LearnLiveCaptionControl(props));
    return renderToStaticMarkup(React.createElement(LearnLiveCaptionControl, props));
  };
  const stopped = read();
  assert.match(stopped, /Start captions.*Caption history.*おはよう。.*Add to Read/);
  assert.match(stopped, /role="combobox" aria-label="Floating caption font".*value="Fredoka"/);
  assert.doesNotMatch(stopped, /Close caption history|Current words/);
  assert.deepEqual(changes, [true]);
  const live = props.liveCaptions;
  Object.assign(live, {state: 'starting', running: true, starting: true});
  assert.match(read(), /disabled="".*Starting…/);
  Object.assign(live, {state: 'running', starting: false, caption: '今'});
  assert.match(read(), /Live captions on/);
  assert.match(read(), /Stop[\s\S]*Current words.*Add to Read.*Caption history/);
  live.floating = {open: false, busy: false, error: '', toggle() {}, clickThrough: false, setClickThrough() {}};
  assert.match(read(), /aria-label="Float captions"/);
  live.floating.open = true;
  assert.match(read(), /aria-label="Close floating captions".*Click-through/);
  live.floating = undefined;
  Object.assign(live, {state: 'stopped', running: false, caption: ''});
  assert.match(read(), /Start captions.*おはよう。/);
  assert.deepEqual(changes, [true]);
  props.onOpenHistory = () => {};
  assert.doesNotMatch(read(), /Caption history|おはよう。|Floating caption font/);
  assert.deepEqual(changes, [true, false]);
});
