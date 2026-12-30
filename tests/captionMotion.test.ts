import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {FloatingCaptionText} from '../renderer/components/Subtitle/FloatingCaptionText';
import {DEFAULT_SUBTITLE_FONT, fontStackFor} from '../renderer/utils/fonts';
import {
  advanceCaption, captionRest, emptyCaption, layoutCaption, popMs, settleCaption, splitCaption,
  type CaptionSpot, type CaptionState, type CaptionWord
} from '../renderer/components/Subtitle/captionMotion';

const live = (state: CaptionState) => state.words.filter(word => !word.exit);
const gone = (state: CaptionState) => state.words.filter(word => word.exit);
const texts = (words: readonly CaptionWord[]) => words.map(word => word.text);
const find = (state: CaptionState, text: string) => live(state).find(word => word.text === text)!;

/** Says each [time, line] in turn and returns every state on the way. */
function play(lang: string, lines: [number, string][], still = false) {
  const states: CaptionState[] = [];
  for (const [now, text] of lines) states.push(advanceCaption(states.at(-1) ?? emptyCaption, {text, lang, now, still}));
  return states;
}

const em = 40;
const place = (state: CaptionState, before: ReadonlyMap<number, CaptionSpot> = new Map(), width = 796) =>
  layoutCaption(state.words, state.words.map(word => word.size * em), em, width, before);

test('repeated lines and changed spacing leave every word alone', () => {
  const [first, again, spaced] = play('ja', [[0, '今日は 晴れ'], [100, '今日は 晴れ'], [200, ' 今日は  晴れ ']]);
  assert.equal(again, first);
  assert.ok(spaced.words.every((word, i) => word === first.words[i]));
});

test('each word enters once, in order, and only the newest is active', () => {
  const line = '今日は駅の前で待ってるよ';
  const seen = new Map<number, CaptionWord>();
  const states = play('ja', Array.from(line, (_, i) => [i * 100, line.slice(0, i + 1)]));
  for (const state of states) {
    assert.equal(gone(state).length, 0);
    const active = live(state).filter(word => word.active);
    assert.ok(active.length > 0 && active.every(word => word.group === live(state).at(-1)!.group));
    for (const word of live(state)) {
      const before = seen.get(word.id);
      if (!before) assert.equal(word.entry, 'pop');
      else assert.ok(word.at === before.at && word.delay === before.delay && [before.entry, undefined].includes(word.entry));
      seen.set(word.id, word);
    }
  }
  assert.equal(seen.size, line.length);
  const [batch] = play('en', [[0, 'I want to go']]);
  assert.deepEqual(live(batch).map(word => word.at), [0, 60, 120, 180]);
});

test('the left edge rolls off without replaying what stays', () => {
  const lines: [string, string, string][] = [
    ['ja', '駅の前で待ってるよ。今朝のことだけど、レストランに行ってから先に帰ろうと思ったのにね', 'え'],
    ['yue', '係咪呀？我真係唔知你講緊乜嘢喎。佢哋啲嘢就係咁㗎啦。今日天氣好好，不如出去行吓', '啦'],
    ['zh-CN', '我今天下午打算和大家一起去看一场电影，还有人想要一起来吗？没有的话我就先走了', '哦'],
    ['en', 'we were waiting in front of the station and then everybody went home', ' early']
  ];
  for (const [lang, text, more] of lines) {
    const cut = lang === 'en' ? 'we were waiting '.length : 10;
    const [before, after] = play(lang, [[0, text], [2000, text.slice(cut) + more]]);
    const kept = live(after).filter(word => word.id < before.nextId);
    assert.equal(kept.length, splitCaption(text.slice(cut), lang).length, lang);
    assert.ok(kept.every(word => !word.entry), lang);
    assert.ok(gone(after).length > 0 && gone(after).every(word => word.exit!.how === 'fade'), lang);
    assert.deepEqual(live(after).filter(word => word.entry).map(word => word.entry), ['pop'], lang);
  }
});

test('a correction wipes only the wrong words, and the right ones never catch up with the wipe', () => {
  for (const [lang, wrong, right, context] of [
    ['ja', '今日は雨ですね。', '今日は晴れですね。', '今日はですね。'],
    ['yue', '我哋去食飯啦', '我哋去飲茶啦', '我哋去啦'],
    ['zh-CN', '他们在公园玩', '他们在公司玩', '他们在公玩']
  ]) {
    const [before, after] = play(lang, [[0, wrong], [2000, right]]);
    const kept = live(after).filter(word => before.words.some(({id}) => id === word.id));
    assert.equal(texts(kept).join(''), context);
    assert.ok(kept.every(word => !word.entry));
    const fixes = live(after).filter(word => word.entry);
    assert.ok(fixes.every(word => word.entry === 'wipe'));
    const reach = (words: CaptionWord[], start: (word: CaptionWord) => number, span: (word: CaptionWord) => number, now: number) =>
      words.reduce((sum, word) => sum + word.size * Math.min(1, Math.max(0, (now - start(word)) / span(word))), 0);
    for (let now = 2000; now < 2400; now += 10) {
      const wiped = reach(gone(after), word => word.exit!.at, word => word.exit!.span, now);
      const shown = reach(fixes, word => word.at, word => word.span, now);
      assert.ok(shown <= wiped || wiped === gone(after).length, `${right} at ${now}`);
    }
  }
});

test('letters that were right all along stand still inside a corrected word', () => {
  const [before, after] = play('en', [[0, 'I want too'], [2000, 'I want to']]);
  const [old] = gone(after);
  const word = find(after, 'to');
  assert.ok(Math.abs(old.exit!.from - 2 / 3) < 1e-9 && Math.abs(word.from! - 1) < 1e-9);
  assert.equal(word.active, find(before, 'too').active, 'same size and tilt');
  const [, grown] = play('en', [[0, 'go inter'], [300, 'go international']]);
  assert.equal(gone(grown).length, 0);
  assert.equal(live(grown)[1].id, 2, 'a word still being said just gets longer');
});

test('new speech after a correction waits for the wipe', () => {
  const [, state] = play('en', [[0, 'I want two'], [2000, 'I want to go home']]);
  const [to, go, home] = ['to', 'go', 'home'].map(text => find(state, text));
  assert.deepEqual([to.entry, go.entry, home.entry], ['wipe', 'pop', 'pop']);
  assert.ok(go.at >= to.at + to.span && home.at > go.at);
  assert.ok(home.active && !to.active);
});

test('case and punctuation change without any motion', () => {
  const [before, after] = play('en', [[0, 'hello world'], [2000, 'Hello, world.']]);
  assert.deepEqual(texts(after.words), ['Hello,', 'world.']);
  assert.ok(after.words.every((word, i) => word.id === before.words[i].id && !word.entry && !word.exit));
  const [, japanese] = play('ja', [[0, '今日は'], [2000, '今日は。']]);
  assert.deepEqual(texts(japanese.words), ['今', '日', 'は。']);
  assert.ok(japanese.words.every(word => !word.entry && !word.exit));
});

test('a word corrected on its way in carries on where the wrong one was', () => {
  const [before, after] = play('ja', [[0, '今日は天'], [2000, '今日は天気'], [2100, '今日は天才']]).slice(1);
  const [wrong, right] = [find(before, '気'), find(after, '才')];
  assert.equal(gone(after).length, 0);
  assert.deepEqual([right.entry, right.at, right.delay], ['pop', wrong.at, -100]);

  // However often it changes its mind, some version of the word is always on its way or on screen.
  let state = before;
  for (let i = 1; i < 30; i++) {
    const now = 2000 + i * 100;
    state = advanceCaption(state, {text: `今日は天${i % 2 ? '才' : '気'}`, lang: 'ja', now});
    assert.ok(live(state).at(-1)!.at - now < 100);
    assert.ok(gone(state).length <= 2);
  }
});

test('a last word that drops out and comes straight back never moves', () => {
  const [before, dropped, back] = play('ja', [[0, '今日は天気'], [1000, '今日は天'], [1200, '今日は天気']]);
  assert.equal(gone(dropped)[0].exit!.at, 1280);
  assert.ok(place(dropped, place(before)).get(gone(dropped)[0].id), 'it keeps its place while it waits');
  assert.equal(find(back, '気').id, find(before, '気').id);
  assert.ok(back.words.every(word => !word.exit && !word.entry));
  const [,, later] = play('ja', [[0, '今日は天気'], [1000, '今日は天'], [1400, '今日は天才']]);
  assert.equal(find(later, '才').entry, 'pop');
});

test('a window opened mid-sentence performs only the newest words', () => {
  const [state] = play('en', [[0, Array.from({length: 14}, (_, i) => `word${i}`).join(' ')]]);
  assert.deepEqual(state.words.map(word => word.entry), [...Array(6).fill('calm'), ...Array(8).fill('pop')]);
  assert.ok(state.words.every(word => word.at <= 240));
});

test('graphemes stay whole and punctuation stays with its word', () => {
  const text = '👩‍👩‍👧‍👦と🇯🇵で𠮷野家のか\u3099 ｶﾞ';
  const whole = Array.from(new Intl.Segmenter('und', {granularity: 'grapheme'}).segment(text), part => part.segment).filter(part => part.trim());
  assert.deepEqual(texts(splitCaption(text, 'ja') as unknown as CaptionWord[]), whole);
  assert.deepEqual(splitCaption('「今日」は、OK、yes (wow)!', 'ja').map(piece => piece.text),
    ['「今', '日」', 'は、', 'OK、', 'yes', '(wow)!']);
  assert.deepEqual(splitCaption('¥3,000 well-known 3.5', 'en').map(piece => piece.key), ['3,000', 'wellknown', '3.5']);
  assert.equal(splitCaption('ok', 'not a language').length, 1);
});

test('without motion the words are simply there', () => {
  const states = play('en', [[0, 'I want too'], [100, 'I want to'], [200, 'I want to go']], true);
  for (const state of states) assert.ok(state.words.every(word => !word.entry && !word.exit && !word.active));
  const [moving] = play('en', [[0, 'I want too']]);
  const stopped = advanceCaption(moving, {text: 'I want too', lang: 'en', now: 50, still: true});
  assert.deepEqual(stopped.words.map(word => [word.id, word.entry, word.active]), [1, 2, 3].map(id => [id, undefined, undefined]));
});

test('finished animations and departed words are dropped once, then the captions rest', () => {
  const [, state] = play('ja', [[0, '今日は雨'], [2000, '今日は雪']]);
  assert.equal(settleCaption(state, 2000), state);
  const wiped = settleCaption(state, captionRest(state)!);
  assert.equal(gone(wiped).length, 0);
  const rested = settleCaption(wiped, 2000 + popMs * 4);
  assert.ok(rested.words.every(word => !word.entry));
  assert.equal(captionRest(rested), undefined);
  assert.equal(settleCaption(rested, 9000), rested);
});

test('the newest line is centred, and finished lines hold still when the left edge rolls off', () => {
  const text = Array.from({length: 60}, (_, i) => String.fromCodePoint(0x4e00 + i)).join('');
  const [full] = play('zh-CN', [[0, text]]);
  const before = place(full);
  const rows = new Set(Array.from(before.values(), spot => spot.row));
  assert.deepEqual([...rows], [3, 2, 1, 0]);
  const newest = full.words.filter(word => before.get(word.id)!.row === 0).map(word => before.get(word.id)!.x);
  assert.ok(Math.abs((newest[0] + newest.at(-1)! + em) / 2 - 398) < 1e-6);

  const rolled = advanceCaption(full, {text: text.slice(12) + '啊', lang: 'zh-CN', now: 3000});
  const after = place(rolled, before);
  for (const word of rolled.words) {
    const was = before.get(word.id);
    const now = after.get(word.id)!;
    if (was && was.row > 0) assert.deepEqual([now.x, now.row, now.line], [was.x, was.row, was.line]);
  }
});

test('a word that just arrived moves to the next line whole, and small kana never starts one', () => {
  const [state] = play('ja', [[0, '一二三四五六七八九十学校']]);
  const words = state.words.map(word => ['学', '校'].includes(word.text) ? {...word, group: 11} : word);
  const spots = layoutCaption(words, words.map(() => em), em, 12.3 * em, new Map());
  assert.deepEqual(words.slice(-3).map(word => spots.get(word.id)!.row), [1, 0, 0]);
  const [kana] = play('ja', [[0, '一二三四五六七八九十ー']]);
  const single = kana.words.map(word => ({...word, group: word.id}));
  assert.equal(layoutCaption(single, single.map(() => em), em, 11.3 * em, new Map()).get(11)!.row, 0);
});

test('what follows a shorter correction closes up once the longer word has gone', () => {
  const [before, during] = play('ja', [[0, '今日は晴れですね'], [2000, '今日は雨ですね']]);
  const start = place(before);
  const waiting = place(during, start);
  const next = find(during, 'で').id;
  const shift = waiting.get(1)!.x - start.get(1)!.x;
  assert.equal(waiting.get(next)!.x - start.get(next)!.x, shift, 'it waits for the wipe to pass');
  assert.equal(waiting.get(gone(during)[0].id)!.x, waiting.get(find(during, '雨').id)!.x, 'old and new line up');
  const closed = place(settleCaption(during, captionRest(during)!), waiting);
  assert.equal(closed.get(next)!.x, closed.get(find(during, '雨').id)!.x + em);
});

test('any run of revisions shows exactly the caption, in place, without overlaps', () => {
  let seed = 7;
  const random = (below: number) => (seed = (seed * 48271) % 2147483647) % below;
  const vocabulary: Record<string, string[]> = {
    ja: ['今日', 'は', '駅', 'の', '前で', '待ってる', 'よ。', 'レストラン', 'に', 'ちょっと', 'ね、', 'OK'],
    yue: ['我哋', '今日', '去', '飲茶', '好唔好', '呀？', '佢', '真係', '唔知', '嘅，'],
    'zh-CN': ['我', '今天', '下午', '电影', '一起', '去', '看。', '大家', '吗？'],
    en: ['the ', 'station ', 'I ', 'want, ', 'going ', 'international ', 'to ', 'too ', 'home. ']
  };
  for (const [lang, words] of Object.entries(vocabulary)) {
    let state = emptyCaption;
    let spots = new Map<number, CaptionSpot>();
    let line: string[] = [];
    let now = 0;
    for (let i = 0; i < 400; i++) {
      const word = () => words[random(words.length)];
      const change = random(10);
      if (change < 6) line.push(...Array.from({length: 1 + random(3)}, word));
      else if (change < 8) line.splice(Math.max(0, line.length - 1 - random(3)), 1 + random(2), word());
      else if (change < 9 && line.length) line[random(line.length)] = word();
      else line = line.slice(0, -1);
      while (line.join('').length > 70) line = line.slice(1 + random(4));

      const text = line.join('').trim();
      const order = state.words.map(({id}) => id);
      // Include revisions arriving while the previous word is still in motion.
      now += 70 + random(260);
      state = advanceCaption(state, {text, lang, now});
      assert.equal(texts(live(state)).join(''), text.replaceAll(' ', ''), `${lang} ${i}`);
      const ids = state.words.map(({id}) => id);
      assert.equal(new Set(ids).size, ids.length);
      assert.deepEqual(ids.filter(id => order.includes(id)), order.filter(id => ids.includes(id)), 'nothing changes place on the page');

      spots = place(state, spots, 420);
      const placed = live(state).map(({id, size}) => ({...spots.get(id)!, right: spots.get(id)!.x + size * em}));
      placed.forEach((spot, at) => {
        assert.ok(spot.x >= -1e-6 && spot.right <= 420 + 1e-6, `${lang} ${i}: inside the window`);
        const left = placed[at - 1];
        if (left) assert.ok(left.row === spot.row ? left.right <= spot.x + 1e-6 : left.row === spot.row + 1, `${lang} ${i}: side by side`);
      });
      const last = state.words.filter(({exit}) => !exit || exit.hold).at(-1);
      if (last) assert.equal(spots.get(last.id)!.row, 0, 'the newest word is on the newest line');
    }
  }
});

test('screen readers get the caption once, as plain text', () => {
  const markup = renderToStaticMarkup(createElement(FloatingCaptionText, {text: '今日は <OK>', lang: 'ja', motion: true}));
  assert.match(markup, /<div class="caption-text" lang="ja"><p class="sr-only">今日は &lt;OK&gt;<\/p>/);
  assert.equal(markup.match(/aria-hidden="true"/g)?.length, 1);
  assert.match(markup.slice(markup.indexOf('aria-hidden')), /caption-word/);
});

test('the floating caption face applies to all layers and keeps the language fallback', () => {
  const render = (fontFamily?: string) => renderToStaticMarkup(createElement(FloatingCaptionText, {
    text: '今日 Live', lang: 'yue', motion: true, fontFamily
  }));
  assert.match(render(), /font-family:&quot;Fredoka&quot;, &quot;Nunito Variable&quot;, var\(--miteiru-cjk-font\)/);
  assert.match(render(DEFAULT_SUBTITLE_FONT), /font-family:var\(--miteiru-subtitle-font\)/);
  const selected = render(fontStackFor('Microsoft JhengHei'));
  assert.match(selected, /font-family:&quot;Microsoft JhengHei&quot;, var\(--miteiru-cjk-font\), sans-serif/);
  assert.equal(selected.match(/font-family:/g)?.length, 1);
  assert.doesNotMatch(selected, /Fredoka/);
});
