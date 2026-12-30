import React, {memo, useEffect, useLayoutEffect, useMemo, useRef, useState} from "react";
import {DEFAULT_FLOATING_FONT} from "../../utils/fonts";
import {
  advanceCaption, captionRest, emptyCaption, fadeMs, layoutCaption, settleCaption,
  type CaptionSpot, type CaptionWord, type MeasureWord
} from "./captionMotion";

interface FloatingCaptionTextProps {
  text: string;
  lang: string;
  fontFamily?: string;
  /** Off for people who turned animation off, here or in Windows: words simply appear. */
  motion: boolean;
}

const lineHeight = 1.36;
/** An outline of shadows, as in subtitleStroke.ts: a text stroke spikes on Chinese and Japanese glyphs. */
const outline = (width: number, steps: number) => Array.from({length: steps}, (_, i) => {
  const angle = i / steps * 2 * Math.PI;
  return `${(Math.cos(angle) * width).toFixed(4)}em ${(Math.sin(angle) * width).toFixed(4)}em`;
}).join();
// The outlines lie beneath: one dark edge and one purple rim around all the words together, so that
// no character's outline bites into its neighbour. With fewer steps the edge looks ragged.
const layers = [
  {name: "edges", textShadow: outline(.15, 32)},
  {name: "rims", textShadow: outline(.1, 16)},
  {name: "inks"}
];
const percent = (part?: number) => part ? `${part * 100}%` : undefined;

/** Latin words only, to pace a wipe before the new word is on the page. */
function captionRuler(fontFamily: string, lang: string): MeasureWord | undefined {
  if (typeof document === "undefined") return;
  const canvas = document.createElement("canvas");
  canvas.lang = lang;
  const ruler = canvas.getContext("2d");
  if (!ruler) return;
  // Canvas font strings can't resolve the language-specific CSS variables.
  const root = getComputedStyle(document.documentElement);
  const stack = fontFamily.replace(/var\((--miteiru-[\w-]+)\)/g, (_, name) => root.getPropertyValue(name));
  ruler.font = `700 100px ${stack}`;
  return text => ruler.measureText(text).width / 100;
}

const Word = memo(function Word({word}: {word: CaptionWord}) {
  const {text, entry, exit, active} = word;
  return <span className="caption-word" data-entry={entry} data-exit={exit?.how} data-active={active && ""}
    style={{
      "--delay": `${word.delay}ms`,
      "--span": `${word.span}ms`,
      "--from": percent(word.from),
      "--exit-delay": exit && `${exit.delay}ms`,
      "--exit-span": exit && `${exit.span}ms`,
      "--exit-from": percent(exit?.from),
      "--exit-hidden": percent(exit?.hidden),
      "--lean": active && `${active.lean}deg`
    } as React.CSSProperties}>{text}</span>;
});

/** Measures the words and moves them into their lines, before each paint. */
function trackLayout(stage: HTMLElement) {
  let words: readonly CaptionWord[] = [];
  let spots = new Map<number, CaptionSpot>();
  let moving = false;
  let family = "";
  let sizes = new WeakMap<Element, {text: string; em: number; longest: number; width: number}>();
  const slides = new WeakMap<Element, Animation>();

  /** Words keep to the lines they had `before`. Without any, as for a new window size, all are set afresh. */
  const place = (before: ReadonlyMap<number, CaptionSpot>) => {
    const style = getComputedStyle(stage);
    const em = parseFloat(style.fontSize);
    if (family !== style.fontFamily) {
      // A different face can change line breaks even when the text and window size stay the same.
      family = style.fontFamily;
      sizes = new WeakMap();
      before = new Map();
    }
    const width = stage.clientWidth;
    const longest = width - 1.2 * em;
    const row = Math.round(em * lineHeight);
    const rows = Math.max(1, Math.floor((stage.clientHeight + em * .1) / row));
    const pixels = window.devicePixelRatio || 1;
    const copies = words.map((_, i) => Array.from(stage.children, layer => layer.children[i] as HTMLElement));
    const widths = words.map(({text}, i) => {
      const [copy] = copies[i];
      const known = sizes.get(copy);
      if (known?.text === text && known.em === em && known.longest === longest) return known.width;
      copies[i].forEach(element => { element.style.fontSize = ""; });
      // The computed width ignores the pop, and the window's own opening animation.
      let size = parseFloat(getComputedStyle(copy).width);
      if (size > longest) {
        copies[i].forEach(element => { element.style.fontSize = `${longest / size}em`; });
        size = longest;
      }
      sizes.set(copy, {text, em, longest, width: size});
      return size;
    });

    const next = spots = layoutCaption(words, widths, em, width, before);
    const goal = ({x, row: line}: CaptionSpot) => ({x: Math.round(x * pixels) / pixels, y: -line * row});

    // How far each word is drawn from its new place. A word still sliding is not yet where it was sent,
    // and a new one starts out beside its neighbours, so a line always slides as one piece.
    const offsets = new Map<number, {x: number; y: number}>();
    const moved = new Set<number>();
    words.forEach((word, i) => {
      const spot = next.get(word.id);
      const was = before.get(word.id);
      if (!spot) return;
      if (was?.x !== spot.x || was.row !== spot.row) moved.add(spot.line);
      if (was?.line !== spot.line) return;
      const [x, y = 0] = getComputedStyle(copies[i][0]).translate.split(" ").map(parseFloat);
      const to = goal(spot);
      offsets.set(word.id, {x: x - to.x, y: y - to.y});
    });
    let left: {line: number; x: number; y: number} | undefined;
    words.forEach((word, i) => {
      const spot = next.get(word.id);
      if (!spot) return;
      if (!before.has(word.id)) {
        const near = left?.line === spot.line ? left : offsets.get(word.corrects ?? 0)
          ?? offsets.get(words.slice(i + 1).find(other => next.get(other.id)?.line === spot.line && offsets.has(other.id))?.id ?? 0);
        offsets.set(word.id, {x: near?.x ?? 0, y: near?.y ?? left?.y ?? 0});
      }
      if (!word.exit || word.exit.hold) left = {line: spot.line, x: 0, y: 0, ...offsets.get(word.id)};
    });

    // Transitions won't do for this: one that replaces another starts a frame before a new one does.
    const startTime = document.timeline.currentTime;
    words.forEach((word, i) => {
      const spot = next.get(word.id);
      const shown = !!spot && spot.row >= 0 && spot.row < rows;
      const rolledUp = !shown && copies[i][0].style.visibility === "" && before.has(word.id);
      for (const element of copies[i]) {
        // Not opacity: the entrances animate that, and would bring a hidden line back.
        element.style.visibility = shown ? "" : "hidden";
        if (!spot || (moving && !moved.has(spot.line))) continue;
        const to = goal(spot);
        const offset = offsets.get(word.id);
        element.style.translate = `${to.x}px ${to.y}px`;
        slides.get(element)?.cancel();
        if (!moving || !(offset?.x || offset?.y)) continue;
        const slide = element.animate({
          translate: [`${to.x + offset.x}px ${to.y + offset.y}px`, `${to.x}px ${to.y}px`],
          ...(rolledUp && {opacity: [1, 0], visibility: ["visible", "hidden"]})
        }, {duration: 200, easing: "cubic-bezier(.2, .7, .2, 1)"});
        if (startTime !== null) slide.startTime = startTime;
        slides.set(element, slide);
      }
    });

    // Characters that arrived as one word grow and tilt as one, from a point below them.
    for (let i = 0, end = 0; i < words.length; i = end) {
      const first = next.get(words[i].id);
      do end++; while (words[end]?.group === words[i].group && next.get(words[end].id)?.row === first?.row);
      const last = next.get(words[end - 1].id);
      const placed = before.has(words[i].id);
      if (!first || !last || (placed && !words[i].active)) continue;
      const size = last.x + widths[end - 1] - first.x;
      const middle = first.x + size * .25;
      for (let j = i; j < end; j++) {
        const active = words[j].active;
        for (const element of copies[j]) {
          // A wider face still has the same half-em of room to grow.
          if (active) element.style.setProperty("--swell", String(Math.min(active.swell, .5 * em / size)));
          element.style.transformOrigin = `${middle - (next.get(words[j].id)?.x ?? middle)}px 1.555em`;
          if (!placed) element.toggleAttribute("data-opens", first.start);
        }
      }
    }
  };

  const observer = new ResizeObserver(() => place(new Map()));
  observer.observe(stage);
  // Fonts load a range of characters at a time, and a fallback can be wider or narrower.
  const refit = () => {
    sizes = new WeakMap();
    place(spots);
  };
  document.fonts.addEventListener("loadingdone", refit);
  return {
    show(next: readonly CaptionWord[], motion: boolean) {
      words = next;
      moving = motion;
      place(spots);
    },
    stop() {
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", refit);
    }
  };
}

/**
 * Live captions for the pop-out window. New words bounce in
 * and the newest stays a little larger, a corrected word is wiped away as the right one is wiped in,
 * and everything else stays where it is.
 */
export function FloatingCaptionText({text, lang, motion, fontFamily = DEFAULT_FLOATING_FONT}: FloatingCaptionTextProps) {
  const measure = useMemo(() => captionRuler(fontFamily, lang), [fontFamily, lang]);
  const [shown, setShown] = useState(emptyCaption);
  let caption = shown;
  if (text !== shown.text || motion === shown.still) {
    // A font may have changed or finished loading since the outgoing words were measured.
    const words = shown.words.map(word => {
      if (!measure || word.wide) return word;
      const size = measure(word.text);
      return word.size === size ? word : {...word, size};
    });
    caption = advanceCaption({...shown, words}, {text, lang, now: performance.now(), still: !motion, measure});
    setShown(caption);
  }

  const stage = useRef<HTMLDivElement>(null);
  const layout = useRef<ReturnType<typeof trackLayout>>(null);
  useLayoutEffect(() => {
    const tracker = layout.current = trackLayout(stage.current!);
    return () => tracker.stop();
  }, []);
  useLayoutEffect(() => layout.current!.show(caption.words, motion), [caption, motion, fontFamily, lang]);

  // Drop the words that left, and once nothing moves any more, the finished animations.
  useEffect(() => {
    const rest = captionRest(caption);
    if (rest === undefined) return;
    const timer = setTimeout(() => setShown(state => settleCaption(state, performance.now())),
      Math.max(0, rest - performance.now()) + 10);
    return () => clearTimeout(timer);
  }, [caption]);

  return <div className="caption-text" lang={lang}>
    <p className="sr-only">{text}</p>
    <div ref={stage} className="caption-stage" aria-hidden="true" data-still={!motion || undefined}
      style={{fontFamily, "--fade": `${fadeMs}ms`} as React.CSSProperties}>
      {layers.map(({name, textShadow}) => <div key={name} className={`caption-${name}`} style={{textShadow}}>
        {caption.words.map(word => <Word key={word.id} word={word}/>)}
      </div>)}
    </div>
  </div>;
}
