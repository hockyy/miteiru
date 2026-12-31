/** Draws a study sheet for phones, 1080 px wide and as tall as its content. Bundled fonts only, no network. */
import type {InfographicCharacter, InfographicComparison, InfographicContent} from '../../main/infographic/model';
import {toolLanguageInfo} from '../../main/language/languages';
import {
  deep, flow, INK, kana, MUTED, noto, PAPER, Pen, sideBySide, stack, themes, type, type Block, type Mark, type Theme,
} from './paintInfographicPen';
import {
  CLEAN, clusters, compose, furigana, linkMeanings, placeEdits, placeWords, sentenceCuts, type PlacedWord, type Ruby,
} from './paintInfographicText';
import {breakdown, characterTreeBlock} from './paintInfographicTree';
import {loadRadicals} from './radicals/data';
import {sheetRadicals} from './infographicTree';

const WIDTH = 1080;
const MARGIN = 60;
const INNER = WIDTH - 2 * MARGIN;
const MAX_HEIGHT = 16000;

const HAIR = '#d5dff2';
const PALE = '#edf2fc';
const CREAM = '#fff6d3';
const BEFORE = {color: '#be123c', fill: '#ffe1e6'};
const AFTER = {color: '#047857', fill: '#cdf5e1'};
const heading = type(46, 800, 58);
const body = type(44, 600, 60);
const label = type(42, 700, 56);

/** Furigana wider than a line at the smallest size cannot sit above its kanji. */
const placeable = (ruby: Ruby) => Math.max(ruby.end - ruby.start, ruby.text.length * .48) <= 11;

interface Sheet {
  pen: Pen;
  content: InfographicContent;
  theme: Theme;
  words: PlacedWord[];
  rubies: Ruby[];
  showReadings: boolean;
  trees: Map<InfographicCharacter, ReturnType<typeof breakdown>>;
  characterSenses: Record<string, string>;
  /** The full reading, when furigana cannot carry all of it. */
  reading?: string;
}

const translation = (text: string) => {
  const size = text.length <= 36 ? 76 : text.length <= 90 ? 64 : 56;
  return type(size, 800, size * 1.34);
};

function sentenceHero({pen, content, theme, words, rubies, reading}: Sheet, tall: number) {
  const cuts = sentenceCuts(content.source, words, rubies);
  const marks = words.map(({start, end, number}) => ({start, end, number, color: theme.marks[(number - 1) % theme.marks.length]}));
  return stack(46,
    pen.largest(pen.sentence(content.source, {
      width: INNER, color: theme.text, cuts, rubies, marks, numeral: theme.numeral,
    }), content.kind === 'word' ? 300 : 164, 72, tall),
    reading && pen.text(reading, kana(48, 600, 68), theme.text, INNER),
    pen.text(content.meaning, translation(content.meaning), theme.text, INNER, linkMeanings(content.meaning, words), theme));
}

function kanjiHero({pen, content, theme, showReadings}: Sheet, size: number) {
  const glyph = pen.glyph(content.source, size, theme.text);
  const reading = showReadings && (content.reading ?? content.characters?.find(row => row.text === content.source)?.reading);
  const notes = (width: number) => {
    const meaning = pen.text(content.meaning, translation(content.meaning), theme.text, width);
    return {...stack(18, reading && pen.text(reading, kana(84, 800, 108), theme.text, width), meaning), worst: meaning.worst};
  };
  const side = notes(INNER - glyph.width - 56);
  // A long meaning reads better under the character than in a narrow column.
  if (side.worst > CLEAN || side.height > glyph.height) return stack(52, glyph, notes(INNER));
  return {
    width: INNER, height: glyph.height,
    draw(x: number, y: number) {
      glyph.draw(x, y);
      side.draw(x + glyph.width + 56, y + (glyph.height - side.height) / 2);
    },
  };
}

/** The try and its correction share one size and left edge, so everything unchanged lines up. */
function reviewHero({pen, content, theme, rubies, reading}: Sheet): Block {
  const {source, review} = content;
  const places = placeEdits(review, source);
  const same = review.attempt === source;
  const pad = 40;
  const width = INNER - 2 * pad;
  const marks = (side: 'before' | 'after', look: typeof AFTER, dashed: boolean): Mark[] => places.flatMap((place, i) => {
    const spans = same && !place[side].length ? place[side === 'after' ? 'before' : 'after'] : place[side];
    return spans.map((span, part) => ({...span, ...look, dashed, badge: INK, number: part ? undefined : i + 1}));
  });
  const tried = marks('before', BEFORE, true);
  const fixed = marks('after', AFTER, false);
  // Nobody recorded a reading for the learner's own wording, so it has no furigana.
  const line = (text: string, spans: Mark[], readings: Ruby[]) => pen.sentence(text, {
    width, color: INK, marks: spans, rubies: readings, cuts: sentenceCuts(text, [], readings, spans),
  });
  const attempt = same ? undefined : line(review.attempt, tried, []);
  const correction = line(source, fixed, rubies);
  const fits = (size: number) => {
    const pair = [attempt?.(size), correction(size)];
    return pair.every(block => !block || block.worst <= CLEAN) && pair.reduce((sum, block) => sum + (block?.height ?? 0), 0) <= 1100;
  };
  let size = 104;
  while (size > 60 && !fits(size)) size -= 4;
  const before = attempt?.(size);
  const after = correction(size);
  const card = (title: string, color: string, ...blocks: (Block | '' | undefined)[]): Block => {
    const inner = stack(18, pen.text(title, label, color, width), ...blocks);
    const height = inner.height + 2 * pad;
    return {
      width: INNER, height,
      draw(x, y) {
        pen.box(x, y, INNER, height, PAPER, 32);
        inner.draw(x + pad, y + pad);
      },
    };
  };
  const arrow: Block = {
    width: INNER, height: 72,
    draw(x, y) {
      const middle = x + pad + 26;
      const fade = pen.ctx.createLinearGradient(0, y - 6, 0, y + 72);
      fade.addColorStop(0, BEFORE.color);
      fade.addColorStop(1, AFTER.color);
      pen.path([[middle, y + 10], [middle, y + 58]], fade, 14);
      pen.path([[middle - 20, y + 40], [middle, y + 60], [middle + 20, y + 40]], AFTER.color, 14);
    },
  };
  return stack(44,
    pen.text(content.meaning, translation(content.meaning), theme.text, INNER),
    stack(0,
      before && card('Your try', BEFORE.color, before),
      before && arrow,
      card(same ? 'Your try works' : 'Suggested', AFTER.color, after,
        reading && pen.text(reading, kana(44, 600, 62), MUTED, width))));
}

/** Each edit joins the learner's wording to the new wording, side by side or one above the other. */
function changes({pen, content: {source, review}}: Sheet): Block {
  const wording = kana(62, 700, 84);
  const pad = 22;
  const phrase = (text: string, look: typeof AFTER): Block => {
    const inner = pen.text(text, wording, INK, INNER - 2 * pad);
    const [width, height] = [inner.width + 2 * pad, inner.height + 16];
    return {
      width, height,
      draw(x, y) {
        pen.box(x, y, width, height, look.fill, 18);
        inner.draw(x + pad, y + 8);
      },
    };
  };
  const missing = (text: string): Block => {
    const inner = pen.text(text, body, MUTED, INNER);
    return {width: inner.width, height: 100, draw: (x, y) => inner.draw(x, y + 20)};
  };
  const rows = review.edits.map(({before, after, explanation}, i) => {
    const note = pen.text(explanation, body, INK, INNER);
    const kept = before === after || (review.attempt === source && !(before && after));
    if (kept) {
      const only = phrase(before ?? after, AFTER);
      return stack(18, {
        width: only.width, height: only.height,
        draw(x, y) {
          only.draw(x + 72, y);
          pen.disc(x + 28, y + 50, i + 1, INK, PAPER, 28);
        },
      } satisfies Block, note);
    }
    const from = before ? phrase(before, BEFORE) : missing('Add');
    const to = after ? phrase(after, AFTER) : missing('Leave out');
    const link = 152;
    const beside = from.width + link + to.width <= INNER;
    const pair: Block = {
      width: INNER, height: beside ? Math.max(from.height, to.height) : from.height + 124 + to.height,
      draw(x, y) {
        from.draw(x, y);
        const [x1, y1, x2, y2] = beside
          ? [x + from.width + 12, y + 50, x + from.width + link - 16, y + 50]
          : [x + 60, y + from.height + 12, x + 60, y + from.height + 108];
        const fade = pen.ctx.createLinearGradient(x1, y1, x2, y2);
        fade.addColorStop(.15, BEFORE.color);
        fade.addColorStop(.85, AFTER.color);
        pen.path([[x1, y1], [x2, y2]], fade, 12);
        pen.path(beside ? [[x2 - 18, y2 - 18], [x2, y2], [x2 - 18, y2 + 18]] : [[x2 - 18, y2 - 18], [x2, y2], [x2 + 18, y2 - 18]],
          AFTER.color, 12);
        pen.disc((x1 + x2) / 2 - (beside ? 8 : 0), (y1 + y2) / 2 - (beside ? 0 : 8), i + 1, INK, PAPER, 26);
        if (beside) to.draw(x + from.width + link, y);
        else to.draw(x, y + from.height + 124);
      },
    };
    return stack(18, pair, note);
  });
  return stack(60, review.summary && pen.text(review.summary, type(52, 800, 70), INK, INNER), ...rows);
}

/** Every stroke runs from a word to its number, and the numbers share one line down the sheet. */
function wordLinks({pen, content, showReadings}: Sheet): Block {
  const {words, review} = content;
  const big = kana(84, 800, 104);
  const small = kana(46, 600, 58);
  const widest = 420;
  const natural = words.map(({text, reading}) => Math.max(pen.measure(text, big), showReadings && reading ? pen.measure(reading, small) : 0));
  const column = Math.max(150, ...natural.filter(width => width <= widest));
  const rail = column + 24 + 48 + 30;
  const right = rail + 30 + 26;
  return stack(48, ...words.map((word, i): Block => {
    const color = deep[i % deep.length];
    const long = natural[i] > column;
    const text = pen.text(word.text, big, INK, long ? INNER : column);
    const reading = showReadings && word.reading && pen.text(word.reading, small, color, long ? INNER : column);
    const size = Array.from(word.meaning).length <= 30 ? 58 : 48;
    const meaning = stack(4, pen.text(word.meaning, type(size, 800, size * 1.2), INK, INNER - right),
      word.role && pen.text(word.role, label, MUTED, INNER - right));
    const japanese = stack(0, text, reading);
    const top = long ? japanese.height + 14 : 0;
    const middle = top + (long ? 34 : 52);
    const lift = middle - size * .6;
    return {
      width: INNER, height: Math.max(japanese.height, lift + meaning.height),
      draw(x, y) {
        japanese.draw(x, y);
        pen.path([[x + (long ? 7 : text.width + 30), y + middle], [x + rail, y + middle]], color, 13);
        // A review already numbers its edits, so its words keep only the stroke.
        if (review) pen.box(x + rail - 16, y + middle - 16, 32, 32, color, 16);
        else pen.disc(x + rail, y + middle, i + 1, color, PAPER, 30);
        meaning.draw(x + right, y + lift);
      },
    };
  }));
}

/** One shared sense per card. Reuse the numbered links only for a whole, contiguous run of words. */
function comparison({pen, theme, content, words, showReadings}: Sheet, group: InfographicComparison): Block {
  const pad = 32;
  const gap = 48;
  const width = INNER - 2 * pad;
  const half = (width - gap) / 2;
  const start = content.source.indexOf(group.text);
  const run = words.filter(word => word.start >= start && word.end <= start + group.text.length);
  const badges = !content.review && run.length <= 4 && run.map(({word}) => word.text).join('') === group.text ? run : [];
  const indent = badges.length ? badges.length * 64 + 12 : 0;
  const meaning = pen.text(group.meaning, type(52, 800, 76), theme.text, width - indent);
  // A single equivalent can sit directly beside the Japanese. For a larger set, share one heading.
  const pair = group.entries.length === 1;
  const entries: InfographicComparison['entries'] = pair
    ? [{language: 'ja', text: group.text, reading: group.reading}, ...group.entries] : group.entries;
  const head = pair ? meaning : stack(6, flow(width - indent, 32,
    [pen.text(group.text, kana(64, 800, 84), theme.text, width - indent), meaning]),
    showReadings && group.reading && pen.text(group.reading, kana(44, 600, 60), theme.text, width - indent));

  function expression({text, language, reading, explanation}: InfographicComparison['entries'][number], available: number) {
    const info = toolLanguageInfo(language);
    const family = info.script ?? (language === 'vi' ? 'latin' : language === 'ja' ? 'japanese' : 'traditional');
    const caption = (text: string) => pen.text(text, label, deep[0], available);
    const name = info.script && available === half ? stack(0, caption('Mandarin'), caption(`(${info.script})`))
      : caption(info.script ? `Mandarin (${info.script})` : info.name);
    const phrase = pen.text(text, {...type(60, 800, 82), family}, INK, available);
    const sound = showReadings && reading ? pen.text(reading, kana(44, 600, 60), MUTED, available) : undefined;
    const note = explanation ? pen.text(explanation, body, INK, available) : undefined;
    const compact = phrase.height <= 82 && (!sound || sound.height <= 60) && (!note || note.height <= 240 && note.worst <= CLEAN);
    const block = (height = name.height) => stack(10, {...name, height}, stack(0, phrase, sound), note);
    return {block, compact, labelHeight: name.height};
  }

  const rows: Block[] = [];
  for (let i = 0; i < entries.length; i++) {
    const left = expression(entries[i], half);
    const right = entries[i + 1] && expression(entries[i + 1], half);
    if (left.compact && right?.compact) {
      const height = Math.max(left.labelHeight, right.labelHeight);
      rows.push(sideBySide(gap, half, [left.block(height), right.block(height)]));
      i++;
    } else rows.push(expression(entries[i], width).block());
  }
  const top = head.height + 2 * pad;
  const height = top + rows.reduce((sum, row) => sum + row.height + 2 * pad, 0);
  return {
    width: INNER, height,
    draw(x, y) {
      pen.box(x, y, INNER, height, PAPER, 32);
      pen.box(x, y, INNER, top, theme.hero, [32, 32, 0, 0]);
      badges.forEach(({number}, i) => pen.disc(x + pad + 26 + i * 64, y + pad + 42, number,
        theme.marks[(number - 1) % theme.marks.length], theme.numeral, 26));
      head.draw(x + pad + indent, y + pad);
      let at = y + top;
      for (const row of rows) {
        if (at > y + top) pen.box(x + pad, at - 2, width, 4, HAIR);
        row.draw(x + pad, at + pad);
        at += row.height + 2 * pad;
      }
    },
  };
}

function grammarTree({pen, content: {grammar}}: Sheet): Block {
  const indent = 72;
  const node = (index: number, depth: number): Block => {
    const width = INNER - depth * indent;
    const head = stack(6, pen.text(grammar[index].text, kana(60, 800, 78), INK, width), pen.text(grammar[index].explanation, body, MUTED, width));
    const children = grammar.flatMap(({parent}, i) => parent === index ? [node(i, depth + 1)] : []);
    const below = stack(36, ...children);
    const color = deep[depth % deep.length];
    return {
      width, height: head.height + (children.length ? 36 + below.height : 0),
      draw(x, y) {
        let at = y + head.height + 36;
        for (const child of children) {
          pen.path([[x + 14, y + head.height + 14], [x + 14, at + 40], [x + indent - 18, at + 40]], color, 10);
          at += child.height + 36;
        }
        head.draw(x, y);
        below.draw(x + indent, y + head.height + 36);
      },
    };
  };
  return stack(64, ...grammar.flatMap(({parent}, i) => parent === undefined ? [node(i, 0)] : []));
}

/** How the sheet reads this kanji, or else the whole word whose reading it shares. */
function contextReading({pen, theme, content, rubies, showReadings}: Sheet, {text, reading}: InfographicCharacter, width: number) {
  if (!showReadings) return undefined;
  const titled = (title: string, block: Block) => stack(2, pen.text(title, type(42, 700, 50), theme.text, width), block);
  const size = (value: string, largest: number) => Math.max(44, Math.min(largest, Math.floor(width / clusters(value).length)));
  const line = (value: string, largest = 64) => {
    const fit = size(value, largest);
    return pen.text(value, kana(fit, 800, fit * 1.3), theme.text, width);
  };
  const found = new Map(rubies.map(ruby => [content.source.slice(ruby.start, ruby.end), ruby.text] as const)
    .filter(([base]) => base.includes(text)).map(([base, ruby]) => [`${base} ${ruby}`, {base, ruby}]));
  const [only] = found.size === 1 ? found.values() : [];
  const own = reading ?? (only?.base === text ? only.ruby : undefined);
  if (own) return titled(`In this ${content.kind === 'word' ? 'word' : 'sentence'}`, line(own));
  if (!only) return undefined;
  // 部屋 is read へや as a whole. Set above the word, へや cannot be taken for a reading of 部.
  const {base, ruby} = only;
  const whole = clusters(base).length <= 4 && clusters(ruby).length <= 5;
  return titled('Word', whole ? pen.sentence(base, {
    width, color: theme.text, rubies: [{start: 0, end: base.length, text: ruby}], cuts: [],
  })(size(base, 76)) : stack(0, line(base, 56), line(ruby, 48)));
}

type Fact = [title: string, values: string[]];
function dictionaryFacts({pen, trees, content, characterSenses}: Sheet, row: InfographicCharacter, width: number) {
  const info = trees.get(row);
  const tree = info?.glyphs.length && !undrawable(info.glyphs.join('') + (info.radical ?? '')).length
    ? characterTreeBlock(pen, info, width) : undefined;
  // Keep unverified author text separate from the drawing. Never draw a partial set.
  const parts = !tree && row.components?.length && !undrawable(row.components.join('')).length ? row.components : undefined;
  const radical = row.radical && !undrawable(row.radical).length && !(tree && info.radical) ? [row.radical] : undefined;
  const notes = [...(parts ?? []), ...(radical && !info?.radical ? radical : [])];
  const sense = characterSenses[content.characters.indexOf(row)];
  const given = (facts: [string, string[] | undefined][]) => facts.filter((fact): fact is Fact => fact[1]?.length > 0);
  return {
    tree,
    japanese: given([
      ['Kun (JP)', row.kun?.map(reading => reading.replace('.', '·'))], ['On (JP)', row.on],
      ['Notes', notes], ['Radical', info?.radical && radical],
    ]),
    other: given([['Sense', sense ? [sense] : undefined], ['Mandarin', row.mandarin], ['Cantonese', row.jyutping]]),
  };
}

/** Readings stay whole and line up under each other beside their label. */
function factRow(pen: Pen, [title, values]: Fact, width: number): Block {
  const value = kana(48, 600, 64);
  const name = pen.text(title, {...label, leading: 64}, MUTED, width);
  const side = width - name.width - 24;
  const beside = values.every(text => pen.measure(text, value) <= side);
  const list = flow(beside ? side : width, 28, values.map(text => pen.text(text, value, INK, width)));
  if (!beside) return stack(0, name, list);
  return {
    width, height: list.height,
    draw(x, y) {
      name.draw(x, y);
      list.draw(x + name.width + 24, y);
    },
  };
}

/** Color holds the reading used here. White holds what a dictionary lists. */
function characterCard(sheet: Sheet, row: InfographicCharacter, width: number, wide: boolean) {
  const {pen, theme} = sheet;
  const pad = 32;
  const radius = 32;
  const zone = wide ? 356 : width;
  const left = wide ? zone : 0;
  const inner = width - left - 2 * pad;
  const glyph = pen.glyph(row.text, wide ? 220 : 176, theme.text);
  const context = contextReading(sheet, row, zone - 2 * pad - (wide ? 0 : glyph.width + 28));
  const {japanese, other, tree} = dictionaryFacts(sheet, row, inner);
  const facts = stack(10, pen.text(row.meaning, type(52, 800, 66), INK, inner), ...japanese.map(fact => factRow(pen, fact, inner)));
  const below = stack(10, tree, row.memory && pen.text(row.memory, type(42, 600, 56), MUTED, inner));
  const total = facts.height + (below.height ? below.height + 10 : 0);
  const languages = stack(0, ...other.map(fact => factRow(pen, fact, inner)));
  const strip = other.length ? languages.height + 40 : 0;
  const reading = stack(24, glyph, context);
  return {
    top: wide ? 0 : Math.max(180, context?.height ?? 0) + 2 * pad,
    body: Math.max(total + strip, wide ? reading.height : 0) + 2 * pad,
    treeStart: tree ? facts.height + 10 : 0,
    /** Cards in a row share both heights, so their edges line up. */
    draw(x: number, y: number, top: number, tall: number, treeStart: number) {
      pen.box(x, y, width, tall, PAPER, radius);
      pen.box(x, y, zone, wide ? tall : top, theme.hero, wide ? [radius, 0, 0, radius] : [radius, radius, 0, 0]);
      if (wide) reading.draw(x + pad, y + (tall - reading.height) / 2);
      else {
        glyph.draw(context ? x + pad : x + (width - glyph.width) / 2, y + (top - glyph.height) / 2);
        context?.draw(x + pad + glyph.width + 28, y + (top - context.height) / 2);
      }
      facts.draw(x + left + pad, y + top + pad);
      // Align neighboring roots using only spare space in the shorter card.
      const spare = tall - top - 2 * pad - strip - total;
      const offset = tree ? Math.min(spare, treeStart - facts.height - 10) : 0;
      below.draw(x + left + pad, y + top + pad + facts.height + 10 + offset);
      if (!strip) return;
      pen.box(x + left + pad, y + tall - strip - 4, inner, 4, HAIR);
      languages.draw(x + left + pad, y + tall - strip + 14);
    },
  };
}

function characterCards(sheet: Sheet, rows: InfographicCharacter[]): Block {
  const gap = 28;
  const half = (INNER - gap) / 2;
  const pairs = Array.from({length: Math.ceil(rows.length / 2)}, (_, i) => rows.slice(2 * i, 2 * i + 2));
  return stack(gap, ...pairs.map((pair): Block => {
    const alone = pair.length === 1;
    const cards = pair.map(row => characterCard(sheet, row, alone ? INNER : half, alone));
    const top = Math.max(...cards.map(card => card.top));
    const height = top + Math.max(...cards.map(card => card.body));
    const treeStart = Math.max(...cards.map(card => card.treeStart));
    return {width: INNER, height, draw: (x, y) => cards.forEach((card, i) => card.draw(x + i * (half + gap), y, top, height, treeStart))};
  }));
}

/** The hero already shows this kanji and its meaning, so its facts get room in two columns. */
function kanjiFacts(sheet: Sheet, row: InfographicCharacter): Block {
  const {pen, content} = sheet;
  const {japanese, other, tree} = dictionaryFacts(sheet, row, INNER);
  const half = (INNER - 40) / 2;
  const rows = (facts: Fact[]) => {
    const cells = facts.map(([title, values]) => stack(0, pen.text(title, label, MUTED, half),
      flow(half, 30, values.map(text => pen.text(text, kana(62, 700, 82), INK, half)))));
    return cells.flatMap((_, i) => i % 2 ? [] : [sideBySide(40, half, cells.slice(i, i + 2))]);
  };
  return stack(34, row.meaning !== content.meaning && pen.text(row.meaning, type(58, 800, 74), INK, INNER),
    ...(tree ? [...rows(japanese), tree, ...rows(other)] : rows([...japanese, ...other])),
    row.memory && pen.text(row.memory, body, MUTED, INNER));
}

function pictureSize(image: CanvasImageSource) {
  if ('naturalWidth' in image) return [image.naturalWidth, image.naturalHeight];
  if ('videoWidth' in image) return [image.videoWidth, image.videoHeight];
  if ('displayWidth' in image) return [image.displayWidth, image.displayHeight];
  return [image.width, image.height].map(side => typeof side === 'number' ? side : side.baseVal.value);
}

/** The whole picture, edge to edge. A very tall one gets side margins, never a crop. */
function picture(pen: Pen, image: CanvasImageSource, caption?: string): Block {
  const [width, height] = pictureSize(image);
  if (!(width > 0 && height > 0)) throw new Error('The picture has not loaded. Replace or remove it, then preview again.');
  const scale = Math.min(WIDTH / width, 1440 / height);
  const text = caption && pen.text(caption, type(42, 600, 58), MUTED, INNER);
  return {
    width: WIDTH, height: Math.round(height * scale) + (text ? text.height + 60 : 0),
    draw(x, y) {
      pen.ctx.imageSmoothingQuality = 'high';
      pen.ctx.drawImage(image, x + (WIDTH - width * scale) / 2, y, width * scale, Math.round(height * scale));
      if (text) text.draw(MARGIN, y + Math.round(height * scale) + 30);
    },
  };
}

const support = new Map<string, boolean>();
/** A character no installed font covers paints the same box as an unassigned one. */
function undrawable(text: string): string[] {
  const letters = [...new Set(clusters(text).map(part => part.segment))].filter(part => !/^[\s\x20-\x7eぁ-ヿ]+$/u.test(part));
  if (letters.some(part => !support.has(part))) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d', {willReadFrequently: true});
    ctx.font = `600 48px ${noto}`;
    const pixels = (part: string) => {
      ctx.clearRect(0, 0, 64, 64);
      ctx.fillText(part, 8, 50);
      return ctx.getImageData(0, 0, 64, 64).data;
    };
    const empty = pixels('\u2fdf');
    for (const part of letters) if (!support.has(part)) support.set(part, pixels(part).some((value, i) => value !== empty[i]));
  }
  return letters.filter(part => !support.get(part));
}

async function loadFonts(content: InfographicContent, credits: string[], trees: Sheet['trees']) {
  const parts = (content.characters ?? []).flatMap(row => {
    const info = trees.get(row);
    return [row.radical ?? info?.radical ?? '', ...(row.components ?? info?.glyphs ?? [])];
  }).join('');
  const text = JSON.stringify([content, credits]) + parts;
  const faces: [string, string][] = [['Nunito Variable', text], ['Noto Sans JP Variable', text]];
  const entries = content.comparisons?.flatMap(group => group.entries) ?? [];
  const simplified = parts + entries.filter(entry => entry.language === 'zh-Hans').map(entry => entry.text).join('');
  const traditional = entries.filter(entry => entry.language === 'zh-Hant' || entry.language === 'yue').map(entry => entry.text).join('');
  if (simplified) faces.push(['Noto Sans SC Variable', simplified]);
  if (traditional) faces.push(['Noto Sans TC Variable', traditional]);
  // A face that fails to load leaves the system font, which is then measured the same way.
  await Promise.allSettled(faces.map(([family, sample]) => document.fonts.load(`700 48px "${family}"`, sample)));
}

export async function paintInfographic(
  original: InfographicContent, {image, credits, characterSenses = {}}: {
    image?: CanvasImageSource; credits: string[]; characterSenses?: Record<string, string>;
  },
  loadData = loadRadicals,
): Promise<HTMLCanvasElement> {
  const content: InfographicContent = JSON.parse(compose(JSON.stringify(original)));
  const rows = content.characters ?? [];
  const data = await sheetRadicals(rows.filter(row => row.radical || row.components?.length).map(row => row.text).join(''), loadData);
  const trees = new Map(rows.map(row => [row, breakdown(row, data)]));
  await loadFonts(content, credits, trees);
  const unknown = undrawable(JSON.stringify([{...content, characters: content.characters?.map(row =>
    ({...row, radical: undefined, components: undefined}))}, credits]));
  if (unknown.length) throw new Error(`No font on this computer can draw ${unknown.join(' ')}. Replace it, then preview again.`);

  const canvas = document.createElement('canvas');
  canvas.lang = 'ja';
  canvas.width = WIDTH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('The picture could not be drawn in this window. Restart Miteiru and try again.');
  const pen = new Pen(ctx);

  const {kind, review, grammar, memory, layout} = content;
  // No color chosen means Auto.
  const theme: Theme = themes[layout?.theme ?? (review || kind === 'kanji' ? 'sky' : 'sun')];
  const showReadings = layout?.showReadings !== false;
  const words = placeWords(content.source, content.words);
  const found = showReadings ? furigana(content, words) : {rubies: [], complete: true};
  const rubies = found.rubies.filter(placeable);
  const covered = found.complete && rubies.length === found.rubies.length;
  const sheet: Sheet = {pen, content, theme, words, rubies, showReadings, trees, characterSenses, ...(!covered && {reading: content.reading})};
  const own = kind === 'kanji' && content.characters?.find(row => row.text === content.source);
  const characters = (content.characters ?? []).filter(row => row !== own);
  const titled = (title: string, block: Block) => stack(44, pen.text(title, heading, INK, INNER), block);

  const sections: {name: string; fill: string; block: Block; pad?: number; bleed?: boolean}[] = [];
  const add = (name: string, fill: string, block: Block | false | '' | undefined, rest = {}) => {
    if (block && block.height) sections.push({name, fill, block, ...rest});
  };
  const pad = image ? 76 : 100;
  add('The sentence', theme.hero, review ? reviewHero(sheet) : kind === 'kanji' ? kanjiHero(sheet, image ? 520 : 600)
    : sentenceHero(sheet, image ? 620 : 860), {pad: review ? 72 : pad});
  if (review) add('Changes', PAPER, (review.summary || review.edits.length > 0) && changes(sheet));
  if (image) add('The picture', PAPER, picture(pen, image, content.imageCaption), {pad: 0, bleed: true});
  if (own) add('Kanji', PAPER, kanjiFacts(sheet, own));
  if (content.words?.length) add('Word links', PAPER, titled('Word links', wordLinks(sheet)));
  if (content.comparisons?.length) add('Across languages', PALE,
    titled('Across languages', stack(32, ...content.comparisons.map(group => comparison(sheet, group)))));
  if (grammar?.length) add('Grammar', CREAM, titled('Grammar', grammarTree(sheet)));
  if (characters.length) add('Kanji', PALE, titled('Kanji', characterCards(sheet, characters)));
  const foot = theme.footText;
  add('The memory hook', theme.foot, memory && stack(24, pen.text('Memory hook', heading, theme === themes.ink ? foot : theme.accent, INNER),
    pen.text(memory, type(60, 800, 80), foot, INNER)));
  add('The credits', theme.foot, credits.length > 0 && stack(4, ...credits.map(line =>
    pen.text(line, type(32, 600, 46), theme.footNote, INNER))), {pad: 48});

  const tall = (section: typeof sections[number]) => Math.ceil(section.block.height + 2 * (section.pad ?? 76));
  const height = sections.reduce((sum, section) => sum + tall(section), 0);
  if (height > MAX_HEIGHT) {
    const [largest] = [...sections].sort((a, b) => tall(b) - tall(a));
    const px = (value: number) => value.toLocaleString('en-US');
    throw new Error(`This sheet would be ${px(height)} px tall, and the limit is ${px(MAX_HEIGHT)}. `
      + `Remove or shorten some of it. ${largest.name} takes the most room (${px(tall(largest))} px).`);
  }
  canvas.height = height;
  let y = 0;
  for (const section of sections) {
    pen.box(0, y, WIDTH, tall(section), section.fill);
    section.block.draw(section.bleed ? 0 : MARGIN, y + (section.pad ?? 76));
    y += tall(section);
  }
  return canvas;
}
