import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {LiveCaptionHistory} from '../renderer/components/Subtitle/LiveCaptionHistory';
import {HookHost, loadHooks} from './helpers/reactHookHost';

const entries = [
  {id: 5, time: Date.UTC(2026, 3, 1, 9, 15, 0), text: 'おはよう。'},
  {id: 6, time: Date.UTC(2026, 3, 1, 9, 15, 3), text: '今日は'},
];

function descendants(node: React.ReactNode): React.ReactElement<any>[] {
  if (!React.isValidElement<any>(node)) return [];
  const {children} = node.props as {children?: React.ReactNode};
  return [node, ...React.Children.toArray(children).flatMap(descendants)];
}

function setup(t: TestContext) {
  const host = new HookHost();
  t.after(() => host.dispose());
  const panel = loadHooks<typeof import('../renderer/components/Subtitle/LiveCaptionHistory')>(
    'renderer/components/Subtitle/LiveCaptionHistory.tsx', host,
  );
  const actions: string[] = [];
  const props: React.ComponentProps<typeof LiveCaptionHistory> = {
    entries: [...entries], onClear: () => actions.push('clear'), onClose: () => actions.push('close'),
    onRead: text => actions.push(text),
  };
  const read = () => descendants(host.render(() => panel.LiveCaptionHistory(props)));
  const buttons = (label: string) => read().filter(node => node.type === 'button' && (
    node.props['aria-label'] === label || React.Children.toArray(node.props.children).some(child =>
      typeof child === 'string' && child.trim() === label)
  ));
  return {props, actions, buttons, read};
}

test('shows newest captions first and keeps copy all in chronological order across revisions', t => {
  const {props, actions, buttons, read} = setup(t);
  const copies = () => read().filter(node => typeof node.props.text === 'string').map(node => node.props.text);
  const times = () => read().filter(node => node.type === 'time').map(node => node.props.dateTime);
  assert.deepEqual(times(), entries.map(entry => new Date(entry.time).toISOString()).reverse());
  assert.deepEqual(copies(), ['おはよう。\n今日は', '今日は', 'おはよう。']);
  assert.deepEqual(props.entries, entries);
  props.entries[1] = {...entries[1], text: '今日は晴れです。'};
  assert.deepEqual(copies(), ['おはよう。\n今日は晴れです。', '今日は晴れです。', 'おはよう。']);
  buttons('Add to Read')[0].props.onClick();
  buttons('Add to Read')[1].props.onClick();
  assert.deepEqual(actions, ['今日は晴れです。', 'おはよう。']);
});

test('a clear request can be cancelled or closed and only confirmation clears history', t => {
  const {actions, buttons} = setup(t);
  buttons('Clear')[0].props.onClick();
  buttons('Cancel')[0].props.onClick();
  assert.deepEqual(actions, []);
  buttons('Clear')[0].props.onClick();
  buttons('Close caption history')[0].props.onClick();
  assert.deepEqual(actions, ['close']);
  buttons('Clear')[0].props.onClick();
  buttons('Clear all')[0].props.onClick();
  assert.deepEqual(actions, ['close', 'clear']);
});

test('incoming captions leave an older reading position alone until Latest is selected', t => {
  const {props, read, buttons} = setup(t);
  const list = read().find(node => node.type === 'ol')!;
  const scrolls: unknown[] = [];
  list.props.ref.current = {scrollTo: (options: unknown) => scrolls.push(options)};
  assert.equal(buttons('Latest').length, 0);
  list.props.onScroll({currentTarget: {scrollTop: 120}});
  props.entries = [...props.entries, {id: 7, time: entries[1].time + 1000, text: 'またね。'}];
  const latest = buttons('Latest')[0];
  assert.deepEqual(scrolls, []);
  latest.props.onClick();
  assert.deepEqual(scrolls, [{top: 0}]);
});

test('video history omits Read actions and an empty session has only its close button', () => {
  const render = (rows: typeof entries) => renderToStaticMarkup(React.createElement(LiveCaptionHistory, {
    entries: rows, dark: true, onClear() {}, onClose() {},
  }));
  const video = render(entries);
  assert.match(video, /Copy all/);
  assert.doesNotMatch(video, /Add to Read/);
  const empty = render([]);
  assert.match(empty, /No captions yet.*This session only/);
  assert.match(empty, /Close caption history/);
  assert.equal(empty.match(/<button/g)?.length, 1);
});
