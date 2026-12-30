/** Measuring and drawing for the study sheet: text blocks, furigana, numbered strokes. Bundled fonts only. */
import {breakLines, CLEAN, clusters, lineCuts, type Cut, type Link, type Ruby, type Span} from './paintInfographicText';

export const INK = '#14224d';
export const MUTED = '#4a587c';
export const PAPER = '#ffffff';
export const deep = ['#1d4ed8', '#c8321a', '#0b7a4b', '#7a3bc2', '#b3256b', '#0b6f85'];
export const themes = {
  sun: {hero: '#ffd02e', text: INK, marks: deep, numeral: PAPER, foot: INK, footText: PAPER, footNote: '#c3cfee', accent: '#ffd02e'},
  sky: {hero: '#a5d5ff', text: INK, marks: deep, numeral: PAPER, foot: INK, footText: PAPER, footNote: '#c3cfee', accent: '#a5d5ff'},
  ink: {
    hero: INK, text: PAPER, numeral: INK, foot: '#ffd02e', footText: INK, footNote: INK, accent: INK,
    marks: ['#8fb9ff', '#ff9d88', '#72dfae', '#cda9ff', '#ff9fcb', '#74dbea'],
  },
};
export type Theme = typeof themes.sun;

// Nunito has no ǐ, ǒ or ǚ, so pinyin and Japanese are set in Noto. Only Noto Sans SC has common parts such as 釒.
export const noto = '"Noto Sans JP Variable", "Noto Sans SC Variable", "Noto Sans TC Variable", "Yu Gothic", "Hiragino Sans", sans-serif';
const families = {
  latin: `"Nunito Variable", ${noto}`, japanese: noto,
  simplified: `"Noto Sans SC Variable", ${noto}`, traditional: `"Noto Sans TC Variable", ${noto}`,
};

interface Type { size: number; weight: number; leading: number; family?: keyof typeof families }
export const type = (size: number, weight: number, leading: number): Type => ({size, weight, leading});
export const kana = (size: number, weight: number, leading: number): Type => ({size, weight, leading, family: 'japanese'});

/** Measured first. Drawn only once the whole sheet is known to fit. */
export interface Block { width: number; height: number; draw(x: number, y: number): void }
/** `worst` tells whether a line had to end inside a word. */
export interface TextBlock extends Block { worst: number }
export interface Mark extends Span { color: string; number?: number; badge?: string; fill?: string; dashed?: boolean }

const DISC = 22;
const BADGE = 2 * DISC + 16;

/** Leaves out anything the sheet has no data for. */
export function stack(gap: number, ...blocks: (Block | false | '' | undefined)[]): Block {
  const items = blocks.filter((block): block is Block => !!block);
  return {
    width: Math.max(0, ...items.map(item => item.width)),
    height: items.reduce((sum, item) => sum + item.height, gap * Math.max(0, items.length - 1)),
    draw(x, y) {
      for (const item of items) {
        item.draw(x, y);
        y += item.height + gap;
      }
    },
  };
}

/** Left to right, wrapping between blocks and never inside one. */
export function flow(width: number, gap: number, blocks: Block[]): Block {
  const rows: Block[][] = [];
  let used = Infinity;
  for (const block of blocks) {
    if (used + gap + block.width > width) {
      rows.push([]);
      used = -gap;
    }
    rows.at(-1).push(block);
    used += gap + block.width;
  }
  return stack(0, ...rows.map((row): Block => ({
    width: row.reduce((sum, block) => sum + block.width, gap * (row.length - 1)),
    height: Math.max(...row.map(block => block.height)),
    draw(x, y) {
      for (const block of row) {
        block.draw(x, y);
        x += block.width + gap;
      }
    },
  })));
}

export const sideBySide = (gap: number, width: number, blocks: Block[]): Block => ({
  width: blocks.length * (width + gap) - gap, height: Math.max(...blocks.map(block => block.height)),
  draw: (x, y) => blocks.forEach((block, i) => block.draw(x + i * (width + gap), y)),
});

export class Pen {
  constructor(readonly ctx: CanvasRenderingContext2D) {}

  use({size, weight, family = 'latin'}: Type, color = INK) {
    this.ctx.font = `${weight} ${size}px ${families[family]}`;
    // Japanese sits on a square grid. Kerning made for proportional kana would bend it.
    this.ctx.fontKerning = family === 'japanese' ? 'none' : 'normal';
    // Unhinted widths scale exactly, so one measurement serves every size.
    this.ctx.textRendering = 'geometricPrecision';
    this.ctx.textAlign = 'left';
    this.ctx.textBaseline = 'alphabetic';
    this.ctx.fillStyle = color;
  }

  /**
   * The bundled Noto comes in many files. WebView2 shapes a run with the file that has its plain letters,
   * and that file holds a loose macron but not ū, so wū came out with the macron beside the u. On its own,
   * a marked letter is drawn from the file that has it whole. Nunito places its marks correctly.
   */
  private runs(text: string, {family}: Type) {
    return family === 'japanese' ? text.split(/([\u0100-\u024f\u1e00-\u1eff])/u).filter(Boolean) : [text];
  }

  measure(text: string, set: Type) {
    this.use(set);
    return this.runs(text, set).reduce((sum, run) => sum + this.ctx.measureText(run).width, 0);
  }

  write(text: string, set: Type, color: string, x: number, y: number) {
    this.use(set, color);
    for (const run of this.runs(text, set)) {
      this.ctx.fillText(run, x, y);
      x += this.ctx.measureText(run).width;
    }
  }

  /** Measures from the start of the text once, so any line is a subtraction. */
  ruler(text: string, set: Type) {
    this.use(set);
    const at = new Map([[0, 0]]);
    let start = 0;
    for (const run of this.runs(text, set)) {
      const before = at.get(start);
      for (const {index, segment} of clusters(run)) {
        const end = index + segment.length;
        at.set(start + end, before + this.ctx.measureText(run.slice(0, end)).width);
      }
      start += run.length;
    }
    return (from: number, to: number) => at.get(to) - at.get(from);
  }

  box(x: number, y: number, width: number, height: number, fill: string, radius: number | number[] = 0) {
    this.ctx.beginPath();
    this.ctx.roundRect(x, y, width, height, radius);
    this.ctx.fillStyle = fill;
    this.ctx.fill();
  }

  /** A rounded stroke through every point. */
  path(points: [number, number][], color: string | CanvasGradient, width: number, dash: number[] = []) {
    const {ctx} = this;
    ctx.beginPath();
    points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.setLineDash(dash);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  disc(x: number, y: number, number: number, color: string, numeral: string, radius = DISC) {
    this.ctx.beginPath();
    this.ctx.arc(x, y, radius, 0, 2 * Math.PI);
    this.ctx.fillStyle = color;
    this.ctx.fill();
    const set = type(radius * (number > 9 ? 1.14 : 1.36), 800, 0);
    this.use(set, numeral);
    this.ctx.textAlign = 'center';
    this.ctx.fillText(String(number), x, y + set.size * .355);
  }

  text(value: string, set: Type, color: string, width: number, links: Link[] = [], theme: Theme = themes.sun): TextBlock {
    const across = this.ruler(value, set);
    // Its number follows any closing punctuation, clear of descenders.
    const badges = links.map(link => ({...link, after: link.end + /^\p{P}*/u.exec(value.slice(link.end))[0].length}));
    const span = (from: number, to: number) =>
      across(from, to) + badges.filter(({after}) => after > from && after <= to).length * BADGE;
    const {lines, worst} = breakLines(value, lineCuts(value), span, width);
    const middle = set.leading / 2 + set.size * (set.family === 'japanese' ? .38 : .35);
    return {
      worst, height: lines.length * set.leading,
      width: Math.max(...lines.map(({start, end}) => span(start, end))),
      draw: (x, y) => lines.forEach((line, row) => {
        const base = y + row * set.leading + middle;
        let at = line.start;
        let left = x;
        const put = (to: number) => {
          this.write(value.slice(at, to), set, color, left, base);
          left += across(at, to);
          at = to;
        };
        for (const {start, end, after, number} of badges) {
          const tint = theme.marks[(number - 1) % theme.marks.length];
          const from = Math.max(start, line.start);
          const to = Math.min(end, line.end);
          if (from < to) {
            const under = base + set.size * .3;
            this.path([[left + across(at, from) + 5, under], [left + across(at, to) - 5, under]], tint, 10);
          }
          if (after > line.start && after <= line.end) {
            put(after);
            this.disc(left + 12 + DISC, base - set.size * .27, number, tint, theme.numeral);
            left += BADGE;
          }
        }
        put(line.end);
      }),
    };
  }

  /** One character, trimmed to its ink so it lines up with the margin. */
  glyph(text: string, size: number, color: string): Block {
    const set = kana(size, 700, size);
    this.use(set);
    const ink = this.ctx.measureText(text);
    return {
      width: ink.actualBoundingBoxLeft + ink.actualBoundingBoxRight,
      height: ink.actualBoundingBoxAscent + ink.actualBoundingBoxDescent,
      draw: (x, y) => {
        this.use(set, color);
        this.ctx.fillText(text, x + ink.actualBoundingBoxLeft, y + ink.actualBoundingBoxAscent);
      },
    };
  }

  /** Japanese with furigana above and numbered strokes below, measured once for any size. */
  sentence(text: string, {width, color, cuts, rubies = [], marks = [], numeral = PAPER}: {
    width: number; color: string; cuts: Cut[]; rubies?: Ruby[]; marks?: Mark[]; numeral?: string;
  }) {
    const em = this.ruler(text, kana(100, 800, 0));
    const readings = rubies.map(ruby => ({...ruby, letters: clusters(ruby.text), em: this.measure(ruby.text, kana(100, 600, 0)) / 100}));
    return (size: number): TextBlock => {
      const set = kana(size, 800, size);
      const small = kana(Math.min(96, Math.max(34, Math.round(size * .4))), 600, 0);
      const across = (from: number, to: number) => em(from, to) * size / 100;
      const placed = readings.map(ruby => {
        const room = ruby.em * small.size;
        const base = across(ruby.start, ruby.end);
        return {...ruby, room, base, need: Math.max(0, room + 6 - base)};
      });
      const span = (from: number, to: number) => across(from, to) +
        placed.reduce((sum, ruby) => ruby.start >= from && ruby.end <= to ? sum + ruby.need : sum, 0);
      const {lines, worst} = breakLines(text, cuts, span, width);
      const above = rubies.length ? small.size * 1.12 : 0;
      const below = marks.some(mark => mark.number) ? 2 * DISC + 10 : marks.length ? 26 : 0;
      const tops: number[] = [];
      let height = 0;
      lines.forEach((row, i) => {
        const marked = marks.some(mark => mark.start < row.end && mark.end > row.start);
        tops.push(height);
        height += above + size + (marked ? below : 0);
        // Without a stroke in between, the next line's furigana needs more distance from this one.
        if (i < lines.length - 1) height += size * (marked ? .2 : rubies.length ? .42 : .34);
      });

      const line = ({start, end}: Span, x: number, y: number) => {
        const pieces: {start: number; end: number; x: number; ruby?: typeof placed[number]}[] = [];
        let left = x;
        const plain = (from: number, to: number) => {
          if (from >= to) return;
          pieces.push({start: from, end: to, x: left});
          left += across(from, to);
        };
        let at = start;
        placed.filter(ruby => ruby.start >= start && ruby.end <= end).forEach((ruby, i, row) => {
          plain(at, ruby.start);
          // Long furigana may hang over plain kana or into the margin, never over another reading.
          const spare = small.size * .45;
          const free = {before: ruby.start > at ? spare : ruby.start === start ? 28 : 0, after: ruby.end < (row[i + 1]?.start ?? end) ? spare : 0};
          left += Math.max(0, ruby.need / 2 - free.before);
          pieces.push({start: ruby.start, end: ruby.end, x: left, ruby});
          left += ruby.base + Math.max(0, ruby.need / 2 - free.after);
          at = ruby.end;
        });
        plain(at, end);
        const position = (index: number, closing: boolean) => {
          const piece = pieces.find(item => closing ? item.start < index && index <= item.end : item.start <= index && index < item.end);
          return piece.x + across(piece.start, index);
        };
        const spans = marks.filter(mark => mark.start < end && mark.end > start).map(mark => ({
          ...mark, first: mark.start >= start,
          left: position(Math.max(mark.start, start), false), right: position(Math.min(mark.end, end), true),
        }));
        const top = y + above;
        for (const mark of spans) if (mark.fill) this.box(mark.left + 2, top - 2, mark.right - mark.left - 4, size + 8, mark.fill, 14);
        for (const piece of pieces) this.write(text.slice(piece.start, piece.end), set, color, piece.x, top + size * .88);
        this.use(small, color);
        this.ctx.textAlign = 'center';
        for (const {x: from, ruby} of pieces) {
          if (!ruby) continue;
          // One kana above each kanji would claim they read that way on their own. Keep the reading together.
          const step = Math.max(ruby.room, Math.min(ruby.base, ruby.room * 1.3)) / ruby.letters.length;
          ruby.letters.forEach(({segment}, i) => this.ctx.fillText(segment,
            from + ruby.base / 2 + (i - (ruby.letters.length - 1) / 2) * step, y + small.size * .9));
        }
        const under = top + size + 8 + (marks.some(mark => mark.number) ? DISC : 8);
        let clear = -Infinity;
        for (const mark of spans.sort((a, b) => a.left + a.right - b.left - b.right)) {
          this.path([[mark.left + 9, under], [Math.max(mark.left + 9, mark.right - 9), under]], mark.color, 11, mark.dashed ? [4, 19] : []);
          if (!mark.number || !mark.first) continue;
          const middle = Math.max(clear, (mark.left + mark.right) / 2);
          this.disc(middle, under, mark.number, mark.badge ?? mark.color, numeral);
          clear = middle + 2 * DISC + 4;
        }
      };
      return {
        worst, height, width: Math.max(...lines.map(({start, end}) => span(start, end))),
        draw: (x, y) => lines.forEach((row, i) => line(row, x, y + tops[i])),
      };
    };
  }

  /** The largest size that keeps every word whole and stays within the height. */
  largest(make: (size: number) => TextBlock, from: number, to: number, tall: number) {
    for (let size = from; size > to; size -= 4) {
      const block = make(size);
      if (block.worst <= CLEAN && block.height <= tall) return block;
    }
    return make(to);
  }
}
