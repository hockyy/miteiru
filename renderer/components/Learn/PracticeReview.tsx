import React, { useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, BookOpen, CheckCircle2, ChevronRight, Ear, Lightbulb, MessagesSquare, WholeWord } from 'lucide-react';
import type { PracticeChange, PracticeFeedback, PracticeKind, PracticeSpan } from '../../utils/translationPractice';
import { getLanguageDisplayName } from '../../languages/manifest';
import { UI_ACTION_BTN, UI_SECTION } from '../UI';
import { CopyButton } from '../Utils/CopyButton';
import { ModalShell } from '../Utils/ModalShell';
import { PracticeDictionary, WordMappings } from './PracticeDictionary';
import { canRead, lacksVoice, ReadAloud, voiceLabels } from './ReadAloud';
import { saveWordQuestion, SuggestedWords, wordStatus } from './SuggestedWords';
import { appControls, useAppControls } from '../../hooks/useAppControls';
import { useReadAloud } from '../../hooks/useReadAloud';
import { useSuggestedWords, type SuggestedWord } from '../../hooks/useSuggestedWords';

export const categories: Record<PracticeKind, [string, string]> = {
  grammar: ['Grammar', 'bg-sky-100 text-sky-900'],
  vocabulary: ['Vocabulary', 'bg-violet-100 text-violet-900'],
  spelling: ['Spelling', 'bg-amber-100 text-amber-950'],
  order: ['Word order', 'bg-cyan-100 text-cyan-950'],
  meaning: ['Meaning', 'bg-rose-100 text-rose-900'],
  style: ['Style', 'bg-emerald-100 text-emerald-900'],
};

type Side = 'source' | 'original' | 'replacement';
type View = 'Edits' | 'Patterns' | 'Plain';
type Links = {
  active: number[];
  highlight: (indices: number[]) => void;
  explain: (index: number) => void;
};

export const practiceLine = 'mt-1.5 whitespace-pre-wrap text-base font-medium leading-[1.9] [overflow-wrap:anywhere] @min-[440px]:text-lg';

/** A transcript can be misheard, so it is labelled as what the assistant heard. */
export function AnswerHeading({spoken, label = spoken ? 'Heard' : 'Your translation'}: {spoken?: boolean; label?: string}) {
  return (
    <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-blue-900">
      {spoken && <Ear size={16} aria-hidden="true" />} {label}
    </h2>
  );
}

/** Split at all note boundaries. Overlapping notes share a button, never duplicate text.
 * Without links the marks only show where to look. Explanations would give a covered fix away. */
export function MarkedLine({text, side, changes, view = 'Edits', links}: {
  text: string; side: Side; changes: PracticeChange[]; view?: View; links?: Links;
}) {
  if (view === 'Plain') return <>{text}</>;
  const edges = new Set([0, text.length]);
  for (const change of changes) {
    for (const {start, end} of change[side]) { edges.add(start); edges.add(end); }
  }
  const sorted = [...edges].sort((a, b) => a - b);
  return <>{sorted.slice(1).map((end, i) => {
    const start = sorted[i];
    const part = text.slice(start, end);
    const notes = changes.flatMap((change, index) =>
      change[side].some(span => span.start <= start && span.end >= end) ? [index] : []);
    if (!notes.length) return part;
    const active = notes.find(index => links?.active.includes(index));
    const index = active ?? notes[0];
    const change = changes[index];
    const [label, category] = categories[change.kind];
    const original = side === 'original' && change.mark === 'strike';
    const tint = view === 'Patterns' ? category : side === 'source' ? 'bg-yellow-100 text-blue-950'
      : original ? 'bg-rose-100 text-rose-900' : side === 'original' ? 'bg-amber-100 text-amber-950' : 'bg-emerald-100 text-emerald-950';
    const decoration = view === 'Edits' && original ? 'line-through decoration-rose-600'
      : change.mark === 'underline' || view === 'Patterns' ? 'underline decoration-2 underline-offset-4' : '';
    const shape = `inline max-w-full rounded-sm text-left whitespace-pre-wrap box-decoration-clone [overflow-wrap:anywhere] ${tint} ${decoration}`;
    if (!links) {
      return <mark key={start} className={`${shape} [&+mark]:ml-0.5`}>{part}<span className="sr-only select-none"> ({label})</span></mark>;
    }
    return (
      <button type="button" key={start} aria-haspopup="dialog" title={change.explanation}
        aria-label={`${part} · ${label} · Note ${index + 1}`}
        className={`${shape} [&+button]:ml-0.5 ${active !== undefined ? 'ring-2 ring-blue-500' : ''}`}
        onMouseEnter={() => links.highlight(notes)} onMouseLeave={() => links.highlight([])}
        onFocus={() => links.highlight(notes)} onBlur={() => links.highlight([])} onClick={() => links.explain(index)}>
        {part}
      </button>
    );
  })}</>;
}

const excerpts = (text: string, spans: PracticeSpan[]) => spans.map(s => text.slice(s.start, s.end)).join(' … ');

function PhrasePair({feedback, change, lang}: {feedback: PracticeFeedback; change: PracticeChange; lang: string}) {
  const before = excerpts(feedback.attempt, change.original);
  const after = excerpts(feedback.translation, change.replacement);
  const showBefore = before && before !== after;
  return (
    <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 font-bold" lang={lang}>
      {showBefore && (change.mark === 'strike'
        ? <del className="text-rose-800 decoration-rose-500">{before}</del> : <span>{before}</span>)}
      {showBefore && after && <ArrowRight className="self-center text-blue-600" size={15} aria-label="becomes" />}
      {after && <span className="text-emerald-800">{after}</span>}
      {change.reading && <span className="text-sm font-medium text-blue-800">{change.reading}</span>}
    </span>
  );
}

function Explanation({feedback, index, lang, select}: {
  feedback: PracticeFeedback; index: number; lang: string; select: (index: number | null) => void;
}) {
  const change = feedback.changes[index];
  const source = excerpts(feedback.sentence, change.source);
  useAppControls({
    scope: 'explanation', modal: true,
    state: { index, count: feedback.changes.length, kind: change.kind },
    actions: {
      previous: index > 0 && { label: 'Previous note.', run: () => select(index - 1) },
      next: index + 1 < feedback.changes.length && { label: 'Next note.', run: () => select(index + 1) },
      close: { label: 'Close the explanation.', run: () => select(null) },
    },
  });
  return (
    <ModalShell title={categories[change.kind][0]} icon={<Lightbulb size={20} className="text-yellow-200" />}
      maxWidthClassName="max-w-xl" minSizeClassName="min-w-0" onClose={() => select(null)}
      footer={<div className="flex items-center justify-between gap-3">
        <button type="button" className={UI_ACTION_BTN} disabled={!index} onClick={() => select(index - 1)}>← Previous</button>
        <span className="text-sm">{index + 1} of {feedback.changes.length}</span>
        <button type="button" className={UI_ACTION_BTN} disabled={index + 1 >= feedback.changes.length}
          onClick={() => select(index + 1)}>Next →</button>
      </div>}>
      <div aria-live="polite" className="space-y-4 [overflow-wrap:anywhere]">
        <div className={`${UI_SECTION} space-y-2 p-4 text-lg text-blue-950`}>
          {source && <p className="text-sm text-blue-800">{source}</p>}
          <PhrasePair feedback={feedback} change={change} lang={lang} />
        </div>
        {change.pattern && <p className="font-bold text-yellow-200" lang={lang}>{change.pattern}</p>}
        <p className="leading-relaxed">{change.explanation}</p>
        {change.example && <div className="space-y-1 border-l-2 border-blue-200 pl-4">
          <p className="text-lg font-bold" lang={lang}>{change.example}</p>
          {change.exampleMeaning && <p className="text-sm text-blue-100">{change.exampleMeaning}</p>}
        </div>}
      </div>
    </ModalShell>
  );
}

interface ReviewProps {
  visible?: boolean;
  /** A word popup or another window lies over the review, out of reach of its Stop button. */
  covered?: boolean;
  /** Live captions are listening, or about to. */
  captioning?: boolean;
  feedback: PracticeFeedback;
  spoken?: boolean;
  sourceLang: string;
  targetLang: string;
  onMoveToAnalyzer: () => void;
  onLookup: (word: string) => void;
  /** The tool chosen on another try at this sentence, so the same kind of note can be compared. */
  initialTab?: string;
  onTab?: (tab: string) => void;
  /** Saved word levels, and the write that never lowers one. Without both, no words are offered. */
  getLearningState?: (word: string) => number;
  onSaveWord?: (word: string) => Promise<'saved' | 'unchanged'>;
}

// Whether captions hear the PC depends on their audio source, so this says only what could happen.
const captionWarning = 'Live captions may pick up the sound. If you’re sharing, viewers could see this sentence.';

export function PracticeReview({
  feedback, spoken, sourceLang, targetLang, onMoveToAnalyzer, onLookup, initialTab = 'Notes', onTab, visible = true, covered = false, captioning = false,
  getLearningState, onSaveWord,
}: ReviewProps) {
  const mapOnly = !feedback.attempt;
  const [view, setView] = useState<View>('Edits');
  const [tab, showTab] = useState(mapOnly ? 'Word by word' : initialTab);
  const setTab = (next: string) => { showTab(next); onTab?.(next); };
  const [active, highlight] = useState<number[]>([]);
  const [selected, explain] = useState<number | null>(null);
  const {sentence, attempt, translation, correct} = feedback;
  // A correct answer is shown once. Notes quoting only the attempt still belong on that line.
  const changes = correct ? feedback.changes.map(change => change.replacement.length
    ? change : {...change, replacement: change.original}) : feedback.changes;
  const links = {active, highlight, explain};
  const toEnglish = targetLang === 'en';
  const studyLang = toEnglish ? sourceLang : targetLang;
  // Only the study-language sentence on this card is ever read. Another try, a covered answer or another view
  // replaces the card, which stops it.
  const studyText = toEnglish ? sentence : translation;
  const speech = useReadAloud({ lang: studyLang, text: studyText, active: visible && !covered && selected === null });
  const readable = canRead(speech, studyText);
  const voices = speech.voices ?? [];
  const labels = voiceLabels(voices);
  const [check, setCheck] = useState<'' | 'checking' | 'missing'>('');
  const checkVoices = async () => {
    setCheck(lacksVoice(speech) ? 'checking' : '');
    await speech.reloadVoices();
    setCheck('missing');
  };
  const listen = (slow: boolean) => {
    if (!captioning || window.confirm(`${captionWarning}\n\nRead it aloud?`)) void speech.listen(slow);
  };
  const captioned = useRef(captioning);
  useLayoutEffect(() => {
    if (captioning && !captioned.current) speech.stop();
    captioned.current = captioning;
  }, [captioning, speech]);
  // Subscribe before playback so even a popup that opens during synthesis cancels the request.
  useLayoutEffect(() => visible ? appControls.onModalOpen(speech.stop) : undefined, [visible, speech.stop]);
  const suggested = useSuggestedWords({
    lang: studyLang, suggestion: translation, answer: attempt, spoken: !!spoken,
    active: visible && !toEnglish && !mapOnly && !correct && !!getLearningState && !!onSaveWord,
  });
  const words = suggested.words ?? [];
  // Under a popup or an explanation the list stays in place, so closing that never moves the page, but offers nothing.
  const wordsInReach = words.length > 0 && !covered && selected === null;
  const statusOf = ({ word }: SuggestedWord) => wordStatus(getLearningState(word));
  const [savingWord, setSavingWord] = useState<number | null>(null);
  const [failedWord, setFailedWord] = useState<number | null>(null);
  const saveRunning = useRef(false);
  /** One word the learner chose, by its own button or in the prompt. Two quick presses save it once. */
  async function saveWord(index: number) {
    if (saveRunning.current) return false;
    saveRunning.current = true;
    setSavingWord(index);
    setFailedWord(null);
    try {
      await onSaveWord(words[index].word);
      return true;
    } catch {
      // Never log or pass on the cause. It could quote the word.
      setFailedWord(index);
      return false;
    } finally {
      saveRunning.current = false;
      setSavingWord(null);
    }
  }
  useAppControls(!visible ? null : {
    scope: 'review',
    state: {
      tab, view, sourceLang, targetLang, mapOnly, notes: changes.length,
      // The code says whether to add a voice or just try again. It never contains the sentence.
      speech: { available: readable, speaking: speech.speaking, failed: !!speech.error, error: speech.error },
      ...(voices.length > 1 && { voice: labels[voices.findIndex(voice => voice.id === speech.voice)] ?? null }),
      // Numbers as the learner sees them. The words themselves stay on the page.
      ...(wordsInReach && {
        words: { token: suggested.token, items: words.map((word, index) => ({ number: index + 1, status: statusOf(word) })) },
      }),
    },
    actions: {
      listen: readable && !speech.speaking && {
        label: 'Read the study-language sentence on this card aloud with a voice installed on this PC. Its text stays in the window. '
          + 'This returns once it starts. Check state.review.speech for a failure, and use review.stop at any time.',
        args: { slow: { type: 'boolean', optional: true } },
        // Speakers can be overheard, so the learner decides every time, even though nothing is sent.
        confirm: `Read this sentence aloud through your speakers?${captioning ? ` ${captionWarning}` : ''}`,
        // Only one action runs at a time. Waiting for Windows here would keep review.stop out until the audio is ready.
        run: ({slow}) => { void speech.listen(!!slow); },
      },
      stop: !!speech.speaking && { label: 'Stop reading aloud.', run: speech.stop },
      voice: voices.length > 1 && {
        label: 'Choose the installed voice for this language. Nothing is read aloud.',
        args: { name: { type: 'string', enum: labels } },
        run: ({name}) => speech.setVoice(voices[labels.indexOf(name)].id),
      },
      checkVoices: speech.supported && (lacksVoice(speech) || (speech.error === 'failed' && !speech.voices)) && {
        label: 'Look again for an installed voice, after the learner adds one in Windows Settings. Nothing is read aloud.', run: checkVoices,
      },
      saveWord: wordsInReach && savingWord === null && words.some(word => statusOf(word) === 'new') && {
        label: 'Save one new word from the suggestion to Learning, by the number beside it on screen. The learner sees the word and '
          + 'decides each time. Check its status in state.review.words afterwards.',
        args: { token: { type: 'string', enum: [suggested.token] }, number: { type: 'integer', minimum: 1, maximum: words.length } },
        nativeDecision: 'always',
        confirm: ({number}) => {
          const word = words[number - 1];
          if (statusOf(word) !== 'new') throw new Error('This word is already saved.');
          // The prompt blocks the page, and the Stop button with it.
          speech.stop();
          return saveWordQuestion(word);
        },
        run: async ({number}) => { if (!await saveWord(number - 1)) throw new Error('The word could not be saved. Try again.'); },
      },
      tab: {
        label: 'Choose a feedback tool.',
        args: { tab: { type: 'string', enum: [...(mapOnly ? [] : ['Notes']), 'Word by word', 'Dictionary'] } },
        run: args => setTab(args.tab),
      },
      view: changes.length > 0 && {
        label: 'Choose how to display corrections.',
        args: { view: { type: 'string', enum: ['Edits', 'Patterns', 'Plain'] } },
        run: args => setView(args.view),
      },
      explain: changes.length > 0 && (tab === 'Notes' || view !== 'Plain') && {
        label: 'Open an explanation by its zero-based note index.',
        args: { index: { type: 'integer', minimum: 0, maximum: changes.length - 1 } },
        run: ({index}) => explain(index),
      },
      read: {
        label: 'Move the study-language sentence into Read.',
        confirm: 'Replace Read with this sentence? Google may translate it if auto-translate is on.',
        run: onMoveToAnalyzer,
      },
    },
  });
  const line = (text: string, side: Side) => (
    <p lang={side === 'source' ? sourceLang : targetLang} className={practiceLine}>
      <MarkedLine text={text} side={side} changes={changes} view={view} links={links} />
    </p>
  );
  const readAloud = <ReadAloud speech={speech} labels={labels} text={studyText} lang={studyLang} check={check}
    onListen={listen} onCheck={() => void checkVoices()} />;
  return (
    <div className="grid grid-cols-1 items-start gap-3 @min-[780px]:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] @min-[780px]:gap-4">
      <div className="min-w-0 space-y-3 @min-[780px]:sticky @min-[780px]:top-4">
        <article className={`${UI_SECTION} divide-y divide-blue-200`}>
          <section className="p-3 @min-[440px]:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-blue-900">{getLanguageDisplayName(sourceLang)} sentence</h2>
              {!!changes.length && <div className="flex rounded-lg bg-blue-50 p-1" role="group" aria-label="Show corrections">
                {(['Edits', 'Patterns', 'Plain'] as const).map(mode => (
                  <button type="button" key={mode} onClick={() => setView(mode)} aria-pressed={view === mode}
                    className="rounded-md px-2 py-1 text-xs font-bold text-blue-800 hover:bg-white aria-pressed:bg-yellow-100 aria-pressed:text-blue-900 aria-pressed:ring-1 aria-pressed:ring-yellow-200">
                    {mode}
                  </button>
                ))}
              </div>}
            </div>
            {line(sentence, 'source')}
            {toEnglish && readAloud}
          </section>
          {!correct && !mapOnly && <section className="p-3 @min-[440px]:p-4">
            <AnswerHeading spoken={spoken} />
            {line(attempt, 'original')}
          </section>}
          <section className={`p-3 @min-[440px]:p-4 ${correct ? 'bg-emerald-50' : 'bg-blue-50'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className={`flex items-center gap-1.5 text-sm font-extrabold ${correct ? 'text-emerald-800' : 'text-blue-900'}`}>
                <CheckCircle2 size={16} aria-hidden="true" /> {mapOnly ? getLanguageDisplayName(targetLang) : correct ? 'Your translation works' : 'Suggested translation'}
              </h2>
              <div className="flex flex-wrap gap-1.5">
                <CopyButton text={translation} className="border-blue-200 bg-white font-semibold text-blue-800 hover:bg-yellow-100" />
                <button type="button" className={UI_ACTION_BTN} onClick={onMoveToAnalyzer}
                  title={`Study the ${getLanguageDisplayName(studyLang)} sentence in Read`}>Open in Read <ArrowRight size={13} aria-hidden="true" /></button>
              </div>
            </div>
            {line(translation, 'replacement')}
            {!toEnglish && readAloud}
          </section>
        </article>
        {feedback.explanation && <p role="status" className="flex items-start gap-2 px-1 text-sm leading-relaxed text-blue-950 [overflow-wrap:anywhere]">
          <Lightbulb className="mt-0.5 shrink-0 fill-yellow-200 text-blue-800" size={18} aria-hidden="true" /> {feedback.explanation}
        </p>}
      </div>
      <aside className={`${UI_SECTION} @container`} aria-label="Translation details">
        <div className="flex flex-wrap gap-1 border-b border-blue-200 bg-blue-50 p-2" role="group" aria-label="Feedback tools">
          {([['Notes', MessagesSquare], ['Word by word', WholeWord], ['Dictionary', BookOpen]] as const).map(([name, Icon]) =>
            name === 'Notes' && mapOnly ? null : (
            <button key={name} type="button" onClick={() => setTab(name)} aria-pressed={tab === name}
              className="inline-flex flex-auto items-center justify-center gap-1.5 rounded-lg px-1.5 py-2 text-xs font-bold text-blue-800 hover:bg-white aria-pressed:bg-yellow-100 aria-pressed:text-blue-900 aria-pressed:ring-1 aria-pressed:ring-yellow-200 @min-[390px]:px-2 @min-[390px]:text-sm">
              <Icon size={15} className="hidden @min-[390px]:block" aria-hidden="true" /> {name}{name === 'Notes' && !!changes.length && ` (${changes.length})`}
            </button>
          ))}
        </div>
        {tab === 'Dictionary' ? <div className="px-2 @min-[390px]:px-3">
          <PracticeDictionary lang={studyLang} text={toEnglish ? sentence : translation} onLookup={onLookup} />
        </div> : tab === 'Word by word' ? <div className="px-2 @min-[390px]:px-3">
          <WordMappings feedback={feedback} toEnglish={toEnglish} studyLang={studyLang} onLookup={onLookup} />
        </div> : changes.length ? <>
          <p className="bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800">
            Hover or focus to match phrases. Select a phrase or note for details.
          </p>
          <ol className="divide-y divide-blue-200">
            {changes.map((change, index) => {
              const [label, color] = categories[change.kind];
              return <li key={index}>
                <button type="button" aria-haspopup="dialog" onClick={() => explain(index)}
                  onMouseEnter={() => highlight([index])} onMouseLeave={() => highlight([])}
                  onFocus={() => highlight([index])} onBlur={() => highlight([])}
                  className={`block w-full space-y-1.5 p-3 text-left [overflow-wrap:anywhere] focus-visible:ring-inset @min-[390px]:px-4 ${active.includes(index) ? 'bg-yellow-100 shadow-[inset_3px_0_0] shadow-yellow-200' : ''}`}>
                  <span className="flex items-center justify-between gap-2">
                    <span className={`rounded-md px-2 py-0.5 text-xs font-extrabold ${color}`}>{index + 1} · {label}</span>
                    <ChevronRight size={16} className="text-blue-600" aria-hidden="true" />
                  </span>
                  <PhrasePair feedback={feedback} change={change} lang={targetLang} />
                  <span className="block text-sm leading-relaxed text-blue-900">{change.explanation}</span>
                </button>
              </li>;
            })}
          </ol>
        </> : <p className="p-5 text-sm text-blue-800">
          {correct ? 'No changes needed.' : 'No individual edits were provided.'} Open Word by word to explore the sentence.
        </p>}
      </aside>
      {words.length > 0 && <SuggestedWords words={words} statusOf={statusOf} saving={savingWord} failed={failedWord} onSave={saveWord} />}
      {visible && selected !== null && changes[selected] && <Explanation feedback={feedback} lang={targetLang} index={selected} select={explain} />}
    </div>
  );
}
