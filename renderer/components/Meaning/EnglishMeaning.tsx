import React, {useEffect, useRef, useState} from "react";
import {ChevronLeft, X} from "lucide-react";
import {useDialogFocus} from "../../hooks/useDialogFocus";
import {useAppControls} from "../../hooks/useAppControls";
import {useLanguagePacks} from "../../hooks/useLanguagePacks";
import {englishDefinition, englishKey, englishWords, type EnglishEntry, type EnglishSelection} from "../../utils/englishDefinitions";
import {isTextEntryTarget} from "../../utils/keyboardTargets";
import {Button} from "../Utils/Button";
import {CopyButton} from "../Utils/CopyButton";
import {englishEntryDisplay, EnglishEntryView} from "./EnglishEntryView";
import {ENGLISH_PACK_ID, EnglishPackOffer} from "./EnglishPackOffer";
import {EnglishPersonalNote} from "./EnglishPersonalNote";
import {useMeaningCopyShortcuts} from "./MeaningBox/hooks/useMeaningCopyShortcuts";

const LINE_WORD = "cursor-pointer rounded-md px-0.5 transition-colors focus-visible:ring-2 focus-visible:ring-yellow-300 focus-visible:ring-offset-2 focus-visible:ring-offset-blue-950 ";

/**
 * The clicked line, as the foot of the card. Its words look the way the subtitle does and each opens
 * in place. `away`: the card shows a related word, so the clicked one is outlined as the way back.
 */
function SubtitleLine({text, start, away, onPick}: {
  text: string; start: number; away: boolean; onPick: (start: number, end: number) => void;
}) {
  // With the focus on a word, the arrow keys step through the line. Elsewhere they still seek the video.
  const step = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!by || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    event.stopPropagation();
    const words = Array.from(event.currentTarget.querySelectorAll("button"));
    const next = words[words.indexOf(event.target as HTMLButtonElement) + by];
    next?.focus();
    next?.click();
  };
  const line: React.ReactNode[] = [];
  let cursor = 0;
  for (const word of englishWords(text)) {
    const clicked = word.start === start;
    line.push(text.slice(cursor, word.start), <button type="button" key={word.start} aria-pressed={clicked && !away}
      title={clicked && away ? "Back to " + word.surface : undefined} onClick={() => onPick(word.start, word.end)}
      className={LINE_WORD + (!clicked ? "hover:bg-white/20" : away ? "text-yellow-300 ring-2 ring-yellow-300 hover:bg-white/20" : "bg-yellow-300 text-blue-950")}>
      {word.surface}
    </button>);
    cursor = word.end;
  }
  return <div role="group" aria-label="Words in this line" onKeyDown={step}
    className="max-h-[28vh] shrink-0 overflow-y-auto whitespace-pre-line bg-blue-950 px-5 py-3.5 text-center text-lg font-semibold leading-relaxed text-white">
    {line}{text.slice(cursor)}
  </div>;
}

/**
 * The card an English subtitle word opens. It rises from the bottom of the player, where the
 * translation usually is, and stands on the clicked line: the words stay under the pointer while the
 * definition above them changes height. The line is kept here, so it outlives its cue if the video
 * plays on. Copying, the note and the definition all belong to the word in the heading.
 */
export function EnglishMeaning({selection, onClose, resumeConsent}: {
  selection: EnglishSelection; onClose: () => void; resumeConsent?: string;
}) {
  const card = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const pressedOutside = useRef(false);
  const [{text, start, end}, setSelected] = useState(selection);
  // The related words opened from the clicked one, oldest first.
  const [trail, setTrail] = useState<string[]>([]);
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [found, setFound] = useState<{request: string; entry: EnglishEntry}>();
  const path = [text.slice(start, end), ...trail];
  const word = path[path.length - 1];
  const term = englishKey(word);

  // The list of packs is read only once a lookup says the dictionary is missing. When the pack
  // arrives, from here or from a download already running, the word on screen is looked up again.
  const entry = found?.entry;
  const packs = useLanguagePacks(!!entry?.packMissing);
  const installed = !!packs.status?.packs.some(({id, state}) => id === ENGLISH_PACK_ID && state !== "missing");
  const request = [attempt, installed, term].join(" ");
  const loading = found?.request !== request;
  useEffect(() => {
    let current = true;
    englishDefinition(term).catch((): EnglishEntry => ({senses: [], unavailable: true}))
      .then(entry => { if (current) setFound({request, entry}); });
    return () => { current = false; };
  }, [request, term]);
  useEffect(() => { if (body.current) body.current.scrollTop = 0; }, [term]);

  // A control that is replaced by what it opens hands the focus to the card. The next Tab starts at
  // the top, and Space is the player's again.
  const focusCard = () => card.current?.focus({preventScroll: true});
  const stopEditing = () => {
    setEditing(false);
    focusCard();
  };
  const dismiss = () => editing ? stopEditing() : onClose();
  const pick = (start: number, end: number) => {
    setSelected({text, start, end});
    setTrail([]);
    setEditing(false);
  };
  /** Opens a related word, or steps back to one already on the path. */
  const visit = (next: string) => {
    const at = path.findIndex(step => englishKey(step) === englishKey(next));
    setTrail(at < 0 ? [...trail, next] : trail.slice(0, at));
    stopEditing();
  };
  const retry = () => setAttempt(count => count + 1);
  useDialogFocus(card, {onEscape: dismiss});
  useMeaningCopyShortcuts(true, word, "");
  const words = englishWords(text);
  const related = loading ? [] : entry?.related?.map(item => item.word) ?? [];
  const display = !loading && entry && !entry.packMissing ? englishEntryDisplay(entry, expanded) : null;
  useAppControls({
    scope: 'english', modal: 'english',
    state: {
      word, loading, expanded, path, words: words.map(item => item.surface),
      ...(!loading && {
        packMissing: !!entry?.packMissing, unavailable: !!entry?.unavailable, related,
        definition: entry?.note?.definition ?? entry?.senses[0]?.[1],
        senses: display?.groups.flatMap(([, items]) => items.slice(0, display.limit)).slice(0, 24),
      }),
    },
    actions: {
      close: {label: 'Close English dictionary', confirm: resumeConsent, run: onClose},
      back: path.length > 1 && {label: 'Previous word', run: () => visit(path[path.length - 2])},
      select: words.length > 0 && {
        label: 'Choose a word in the line by zero-based index',
        args: {index: {type: 'integer', minimum: 0, maximum: words.length - 1}},
        run: ({index}) => pick(words[index].start, words[index].end),
      },
      related: related.length > 0 && {
        label: 'Open a related word', args: {word: {type: 'string', enum: related}}, run: ({word}) => visit(word),
      },
      expand: display?.extra > 0 && {
        label: 'Show all English meanings', args: {value: {type: 'boolean'}}, run: ({value}) => setExpanded(value),
      },
      retry: !loading && !!(entry?.unavailable || entry?.packMissing) && {label: 'Retry English lookup', run: retry},
    },
  });

  return <div className="fixed inset-y-0 z-[21] flex items-end justify-center bg-blue-950/25 px-3 pb-[9vh] pt-3 transition-[left,right] duration-300 ease-out"
    // Between the open side panels, as the subtitles are (the video page sets these).
    style={{left: "var(--subtitle-inset-left, 0px)", right: "var(--subtitle-inset-right, 0px)"}}
    onMouseDown={event => { pressedOutside.current = event.target === event.currentTarget; }}
    onClick={event => {
      // Neither the end of a text selection nor the second click of a double-clicked subtitle word.
      if (pressedOutside.current && event.target === event.currentTarget && event.detail < 2) dismiss();
    }}>
    <div ref={card} tabIndex={-1} role="dialog" aria-modal="true" aria-label={"English dictionary: " + word} lang="en"
      // A mouse press leaves the focus alone, so Space and the arrow keys go on working for the player.
      onMouseDown={event => { if ((event.target as Element).closest("button")) event.preventDefault(); }}
      onKeyDown={event => {
        // Ahead of the page, where Backspace closes the card.
        if (event.key !== "Backspace" || path.length < 2 || isTextEntryTarget(event.target)) return;
        event.preventDefault();
        event.stopPropagation();
        visit(path[path.length - 2]);
      }}
      className="flex max-h-[min(42rem,80vh)] w-full max-w-[30rem] flex-col overflow-y-auto overflow-x-hidden rounded-2xl border border-blue-200 bg-white text-blue-950 shadow-[0_6px_24px_-8px_rgba(30,58,138,0.35)] outline-none transition-[opacity,translate] duration-200 ease-out [overflow-wrap:anywhere] starting:translate-y-2 starting:opacity-0 motion-reduce:transition-none">
      <header className="flex shrink-0 items-start gap-2 border-b border-blue-200 bg-blue-50 py-3 pl-5 pr-3">
        <div className="min-w-0 flex-1">
          {path.length > 1 && <nav aria-label="Words you came from" className="-ml-1.5 mb-0.5 flex flex-wrap items-center">
            {path.slice(0, -1).map((step, i) => <Button key={step} type="link" className="gap-0.5 text-sm font-bold text-blue-700"
              aria-label={"Back to " + step} title={i === path.length - 2 ? "Back to " + step + " (Backspace)" : undefined}
              onPress={() => visit(step)}><ChevronLeft size={15} aria-hidden="true"/>{step}</Button>)}
          </nav>}
          <h2 className="text-2xl font-extrabold leading-tight">{word}</h2>
        </div>
        <CopyButton key={term} text={word} label="Copy word" shortcut="W"
          className="mt-0.5 border-blue-200 bg-white font-bold text-blue-900 hover:bg-yellow-100 focus-visible:ring-2 focus-visible:ring-blue-500"/>
        <button type="button" onClick={onClose} aria-label="Close dictionary" title="Close (Esc)"
          className="cursor-pointer rounded-full p-1.5 text-blue-900 transition-colors hover:bg-blue-200 focus-visible:ring-2 focus-visible:ring-blue-500">
          <X size={20} aria-hidden="true"/>
        </button>
      </header>

      <div ref={body} className="relative min-h-24 flex-auto overflow-y-auto overscroll-contain px-5 py-4 text-[15px] leading-6 [&::-webkit-scrollbar]:block! [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-blue-300">
        {/* The last entry holds the card's height until the next one is read, so stepping never flickers. */}
        <div aria-live="polite" aria-busy={loading} className={loading ? "invisible" : undefined}>
          {entry && !entry.packMissing &&
            <EnglishEntryView word={word} term={term} entry={entry} expanded={expanded} onExpand={setExpanded} onVisit={visit} onRetry={retry}/>}
        </div>
        {entry?.packMissing && <EnglishPackOffer packs={packs} opening={loading} onRetry={retry} onAct={focusCard}/>}
        {loading && !entry?.packMissing && <p role="status" className="absolute left-5 top-4 text-sm text-blue-800 transition-opacity delay-300 starting:opacity-0">
          Looking up “{word}”…
        </p>}
      </div>

      <div className="shrink-0 border-t border-blue-100 px-5 py-3">
        <EnglishPersonalNote key={term} word={word} term={term} editing={editing} onEdit={on => on ? setEditing(true) : stopEditing()}/>
      </div>
      <SubtitleLine text={text} start={start} away={trail.length > 0} onPick={pick}/>
    </div>
  </div>;
}
