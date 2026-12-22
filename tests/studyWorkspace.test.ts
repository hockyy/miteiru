import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {StudyWorkspace} from '../renderer/components/Learn/StudyWorkspace';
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
    language: 'Japanese', view: 'practice', onView: noop, saving: false, inboxCount: 3, lineCount: 0,
    onHome: noop, onSettings: noop, onVideo: noop, tool: 'translate', onTool: noop, canExplore: true, japanese: true,
    reference: 'A translator draft', children: 'My exercise', sentences: null, details: null,
  };
  const html = renderToStaticMarkup(React.createElement(StudyWorkspace, props));
  assert.match(html, /<nav aria-label="Study".*Read.*aria-pressed="true".*Practice.*Inbox.*>3<.*<\/nav>/);
  assert.match(html, /<aside aria-label="Study tools" hidden="".*A translator draft.*<\/aside>.*My exercise/);
  const other = renderToStaticMarkup(React.createElement(StudyWorkspace, {
    ...props, language: 'Vietnamese', canExplore: false, japanese: false,
  }));
  assert.doesNotMatch(other, />Grammar<|>Characters</);
  assert.match(other, />Practice<.*>Inbox</);
});
