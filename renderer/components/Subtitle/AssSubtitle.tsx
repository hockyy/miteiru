import React, {useEffect, useMemo, useSyncExternalStore} from "react";
import type {AssEvent, AssScript} from "../../../main/helpers/assSubtitles";
import {activeLineIndicesAt, type Line, type SubtitleContainer} from "./DataStructures";
import {assAnchor, assOpacity, assPlacement, assShadow, assTextStyle, assTransform, assViewport, assWords, type AssWord} from "./assPresentation";
import {buildRubyCopyHtml, hasLevel} from "./subtitleLanguageSupport";
import {writeClipboardText} from "./Sentence";
import {escapeHtml} from "../../utils/html";
import {type PlaybackClock, usePlaybackValue} from "../../utils/playbackClock";
import {adjustTimeWithShift} from "../../utils/utils";
import {englishWords, type EnglishLookup} from "../../utils/englishDefinitions";
import {englishButton} from "./EnglishSubtitle";
import {useAssFonts, type AssFontLookup} from "../../hooks/useAssFonts";

interface WordActions {
  onEnglishWord?: EnglishLookup;
  setMeaning?: (word: string) => void;
  changeLearningState?: (word: string) => void;
  getLearningStateClass?: (word: string) => string;
}

interface AssSubtitleProps extends WordActions {
  videoPath?: string;
  clock: PlaybackClock;
  primary?: SubtitleContainer;
  primaryShift: number;
  secondary?: SubtitleContainer;
  secondaryShift: number;
  setExternalContent?: (text: string) => void;
  setRubyCopyContent?: (html: string) => void;
  showSpace?: boolean;
}

interface VisibleEvent {
  key: string;
  event: AssEvent;
  content: Line["content"];
  script: AssScript;
  shift: number;
  language: string;
  primary: boolean;
}

// The clock, a paused seek, and background word analysis all update the same snapshot.
// Keep its identity between cue changes so static text isn't rebuilt at playback rate.
function useVisibleEvents(clock: PlaybackClock, subtitle: SubtitleContainer | undefined, shift: number, primary: boolean) {
  const {subscribe, read} = useMemo(() => {
    let visible: VisibleEvent[] = [];
    const read = () => {
      if (!subtitle) return visible;
      const indices = activeLineIndicesAt(subtitle.lines, adjustTimeWithShift(clock.get(), shift));
      if (indices.length !== visible.length || indices.some((index, i) =>
        visible[i].event !== subtitle.ass.events[index] || visible[i].content !== subtitle.lines[index].content)) {
        visible = indices.map(index => ({
          key: `${subtitle.id}-${index}`, event: subtitle.ass.events[index], content: subtitle.lines[index].content,
          script: subtitle.ass, language: subtitle.language, shift, primary
        }));
      }
      return visible;
    };
    const subscribe = (update: () => void) => {
      if (!subtitle) return () => {};
      const unsubscribe = clock.subscribe(update);
      const unsubscribeAnalysis = subtitle.onChange(update);
      return () => {
        unsubscribe();
        unsubscribeAnalysis();
      };
    };
    return {subscribe, read};
  }, [clock, subtitle, shift, primary]);
  return useSyncExternalStore(subscribe, read, read);
}

/** The text itself is the hit target. A style change within a word stays inside one button. */
export function assText(event: AssEvent, height: number, language: string, content: Line["content"],
                        {setMeaning, changeLearningState, getLearningStateClass, onEnglishWord}: WordActions,
                        fontFor?: (font: string) => string | undefined) {
  const words: AssWord[] = onEnglishWord ? englishWords(event.text) : setMeaning ? assWords(event.text, content, language) : [];
  const result: React.ReactNode[] = [];
  const firstTransform = assTransform(event.runs[0].style);
  const mixed = event.runs.some(run => assTransform(run.style) !== firstTransform);
  // Shadow the whole outline when possible, including the border on boxed signs.
  const shadow = assShadow(event.runs[0].style, height);
  const mixedShadow = event.runs.some(run => assShadow(run.style, height) !== shadow);
  let runIndex = 0;
  let runStart = 0;
  let cursor = 0;
  // Consume runs in order, keeping spaces, punctuation and line breaks between tokens verbatim.
  const take = (until: number) => {
    const spans: React.ReactNode[] = [];
    while (cursor < until) {
      const run = event.runs[runIndex];
      const end = Math.min(until, runStart + run.text.length);
      const style = assTextStyle(run.style, height, fontFor?.(run.style.font));
      if (mixedShadow) style.textShadow = assShadow(run.style, height);
      if (mixed) {
        style.display = "inline-block";
        style.transform = assTransform(run.style);
      }
      spans.push(<span key={cursor} style={style}>{event.text.slice(cursor, end)}</span>);
      cursor = end;
      if (cursor === runStart + run.text.length) {
        runStart = cursor;
        runIndex++;
      }
    }
    return spans;
  };
  for (const word of words) {
    result.push(...take(word.start));
    if (onEnglishWord) {
      result.push(englishButton({text: event.text, start: word.start, end: word.end}, onEnglishWord, take(word.end)));
      continue;
    }
    result.push(<button type="button" key={word.start} className="ass-word"
        onMouseDown={e => e.preventDefault()}
        onClick={e => {
          const term = e.shiftKey ? word.surface : word.lookup;
          setMeaning(term);
          writeClipboardText(term);
        }}
        onContextMenu={e => {
          e.preventDefault();
          changeLearningState?.(word.savedForm?.((form) => hasLevel(form, getLearningStateClass)) ?? word.lookup);
        }}>{take(word.end)}</button>);
  }
  result.push(...take(event.text.length));
  return {children: result, transform: mixed ? undefined : firstTransform,
    filter: !mixedShadow && shadow ? `drop-shadow(${shadow})` : undefined};
}

function AssGroup({items, clock, actions, fontFor}: {
  items: VisibleEvent[]; clock: PlaybackClock; actions: WordActions; fontFor: AssFontLookup
}) {
  const {event: first, script, shift} = items[0];
  const positioned = first.position || first.move;
  // Reuse word buttons throughout a move or fade. A still frame needs no per-tick render.
  const text = useMemo(() => items.map(item => assText(item.event, item.script.height, item.language,
    item.content, item.primary ? {setMeaning: actions.setMeaning, changeLearningState: actions.changeLearningState, getLearningStateClass: actions.getLearningStateClass}
      : {onEnglishWord: actions.onEnglishWord}, font => fontFor(font, item.primary))), [items, actions, fontFor]);
  const time = usePlaybackValue(clock, seconds => {
    const t = adjustTimeWithShift(seconds, 0);
    const moving = first.move && t - shift < first.from + first.move.t2;
    if (moving || items.some(({event: e, shift: offset}) =>
      e.fade && (t - offset < e.from + e.fade.in || t - offset >= e.to - e.fade.out))) return t;
    return null;
  });
  return <div style={assPlacement(script, first, time === null ? first.to : time - shift)}>
    {items.map(({event, key, script, shift}, i) => {
      const {children, transform, filter} = text[i];
      const {x, y} = assAnchor(event.alignment);
      return <div key={key} style={{
        marginLeft: positioned ? 0 : `${100 * event.marginL / script.width}%`,
        marginRight: positioned ? 0 : `${100 * event.marginR / script.width}%`,
        opacity: time === null ? 1 : assOpacity(event, time - shift),
        filter, transform, transformOrigin: `${x}% ${y}%`,
        whiteSpace: event.noWrap ? "pre" : "pre-wrap",
        overflowWrap: "anywhere"
      }}>{children}</div>;
    })}
  </div>;
}

export function AssSubtitle({videoPath, clock, primary, primaryShift, secondary, secondaryShift, setExternalContent,
                              setRubyCopyContent, showSpace, setMeaning, changeLearningState, getLearningStateClass, onEnglishWord}: AssSubtitleProps) {
  const main = useVisibleEvents(clock, primary, primaryShift, true);
  const translation = useVisibleEvents(clock, secondary, secondaryShift, false);
  const fontFor = useAssFonts(videoPath, primary?.ass, secondary?.ass);
  useEffect(() => {
    if (!primary) return;
    setExternalContent?.(main.map(({event}) => event.text).join("\n"));
    setRubyCopyContent?.(main.map(({event, content}) => Array.isArray(content)
      ? buildRubyCopyHtml(content, Boolean(showSpace)) : escapeHtml(event.text)).join("<br>"));
  }, [primary, main, setExternalContent, setRubyCopyContent, showSpace]);

  if (!main.length && !translation.length) return null;
  // Stack ordinary dialogue sharing an anchor instead of painting the two tracks on
  // top of each other. Explicitly positioned signs always have their own coordinates.
  const groups = new Map<string, VisibleEvent[]>();
  for (const item of [...translation, ...main]) {
    const {layer, alignment, position, move} = item.event;
    const key = position || move ? item.key : `${layer}-${alignment}`;
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return <div className="pointer-events-none unselectable fixed inset-0 z-[11] m-auto overflow-hidden"
              style={assViewport((primary ?? secondary).ass)}>
    {Array.from(groups, ([key, items]) =>
      <AssGroup key={key} items={items} clock={clock} fontFor={fontFor}
        actions={{setMeaning, changeLearningState, getLearningStateClass, onEnglishWord}}/>)}
  </div>;
}
