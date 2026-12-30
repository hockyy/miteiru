import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import type {LineView, Track} from '../main/subtitling/types';
import {HookHost, loadHooks} from './helpers/reactHookHost';

function elements(node: React.ReactNode): React.ReactElement<any>[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  return React.isValidElement<{children?: React.ReactNode}>(node) ? [node, ...elements(node.props.children)] : [];
}

/** Exercise the handler bound to the actual textarea, including its current disabled state. */
function panel(track: Track, text: string, {busy = false, finished = false, checked = false, drilling = false, last = false, retry = false} = {}) {
  const host = new HookHost();
  const actions: string[] = [];
  const translation = {text, offered: true, compared: finished, verdict: retry ? 'again' as const : null, waiting: null, reviews: [], covered: 0};
  const line: LineView = {
    id: 'one', number: 1, startMs: 0, endMs: 800, changed: false,
    ja: {text, open: !finished, ending: finished ? 'caught' : null, tries: [],
      ...(checked ? {checked: 'まて', check: {caught: 0, total: 1, done: false, notes: [], tiles: []}} : {})},
    translations: {en: translation, id: translation},
    ...(finished ? {answer: {text: '待って', words: []}} : {}),
  };
  const noop = () => {};
  const props = {line, text, busy, input: {current: null}, onText: noop, renderLine: () => null,
    onNext: last ? undefined : () => actions.push('next'), onAgain: () => actions.push('retry')};
  const body = host.render(() => {
    if (track === 'ja') {
      const {JapanesePanel} = loadHooks<typeof import('../renderer/components/Subtitling/JapanesePanel')>(
        'renderer/components/Subtitling/JapanesePanel.tsx', host);
      const child = JapanesePanel({...props, drilling, preferred: 'id', onCheck: () => actions.push('check'),
        onTranslate: lang => actions.push(lang), onHint: noop, onReveal: noop, onAccept: noop, onPlay: noop});
      assert.equal(typeof child.type, 'function');
      return child.type(child.props);
    }
    const {TranslationPanel} = loadHooks<typeof import('../renderer/components/Subtitling/TranslationPanel')>(
      'renderer/components/Subtitling/TranslationPanel.tsx', host);
    return TranslationPanel({...props, lang: track, onCompare: () => actions.push('compare'), onAsk: noop,
      onWithdraw: noop, onJudge: noop, onJapanese: noop});
  });
  const items = elements(body);
  const textarea = items.find(item => item.type === 'textarea')!;
  const enter = (extra = {}) => {
    let prevented = false;
    textarea.props.onKeyDown({key: 'Enter', nativeEvent: {}, preventDefault: () => { prevented = true; }, ...extra});
    return prevented;
  };
  return {actions, enter, blanks: items.find(item => item.props.children === 'Show me the blanks')?.props};
}

test('empty Enter neither asks for blanks nor replaces a previous correction', () => {
  for (const text of ['', '  ', '　\n']) {
    const initial = panel('ja', text);
    assert.equal(initial.enter(), true);
    assert.deepEqual(initial.actions, []);
    assert.equal(initial.blanks.disabled, false);
    initial.blanks.onPress();
    assert.deepEqual(initial.actions, ['check']);
    const previous = panel('ja', text, {checked: true});
    previous.enter();
    assert.deepEqual(previous.actions, []);
  }
});

test('Japanese Enter respects the input method and cannot resubmit or advance a busy line', () => {
  for (const options of [{}, {finished: true}, {finished: true, drilling: true}]) {
    const busy = panel('ja', '待って', {...options, busy: true});
    busy.enter();
    assert.deepEqual(busy.actions, []);
    const ready = panel('ja', '待って', options);
    for (const extra of [{shiftKey: true}, {altKey: true}, {nativeEvent: {isComposing: true}}, {nativeEvent: {keyCode: 229}}]) {
      assert.equal(ready.enter(extra), false);
    }
    ready.enter({repeat: true});
    ready.enter();
    assert.deepEqual(ready.actions, [options.drilling ? 'next' : options.finished ? 'id' : 'check']);
  }
});

test('Enter on the last translation never compares it twice and still allows an explicit retry', () => {
  for (const track of ['en', 'id'] as const) {
    const attempt = track === 'en' ? 'Wait!' : 'Tunggu!';
    for (const [options, expected] of [
      [{}, ['compare']], [{finished: true}, ['next']], [{finished: true, last: true}, []],
      [{finished: true, last: true, retry: true}, ['retry']], [{finished: true, busy: true}, []],
    ] as const) {
      const translation = panel(track, attempt, options);
      translation.enter();
      assert.deepEqual(translation.actions, expected);
    }
  }
});
