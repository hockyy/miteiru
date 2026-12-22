import React, { useState } from 'react';
import { ArrowRight, BookOpen, CheckCircle2, ChevronRight, Lightbulb, MessagesSquare, WholeWord } from 'lucide-react';
import type { PracticeChange, PracticeFeedback, PracticeKind, PracticeSpan } from '../../utils/translationPractice';
import { getLanguageDisplayName } from '../../languages/manifest';
import { UI_ACTION_BTN, UI_SECTION } from '../UI';
import { CopyButton } from '../Utils/CopyButton';
import { ModalShell } from '../Utils/ModalShell';
import { PracticeDictionary, WordMappings } from './PracticeDictionary';

const categories: Record<PracticeKind, [string, string]> = {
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

/** Split at all note boundaries. Overlapping notes share a button, never duplicate text. */
function MarkedLine({text, side, changes, view, links}: {
  text: string; side: Side; changes: PracticeChange[]; view: View; links: Links;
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
    const active = notes.find(index => links.active.includes(index));
    const index = active ?? notes[0];
    const change = changes[index];
    const [label, category] = categories[change.kind];
    const original = side === 'original' && change.mark === 'strike';
    const tint = view === 'Patterns' ? category : side === 'source' ? 'bg-yellow-100 text-blue-950'
      : original ? 'bg-rose-100 text-rose-900' : side === 'original' ? 'bg-amber-100 text-amber-950' : 'bg-emerald-100 text-emerald-950';
    const decoration = view === 'Edits' && original ? 'line-through decoration-rose-600'
      : change.mark === 'underline' || view === 'Patterns' ? 'underline decoration-2 underline-offset-4' : '';
    return (
      <button type="button" key={start} aria-haspopup="dialog" title={change.explanation}
        aria-label={`${part} · ${label} · Note ${index + 1}`}
        className={`inline rounded-sm text-left whitespace-pre-wrap box-decoration-clone [&+button]:ml-0.5 ${tint} ${decoration} ${active !== undefined ? 'ring-2 ring-blue-500' : ''}`}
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
      {showBefore && after && <ArrowRight className="self-center text-slate-400" size={15} aria-label="becomes" />}
      {after && <span className="text-emerald-800">{after}</span>}
      {change.reading && <span className="text-sm font-medium text-slate-600">{change.reading}</span>}
    </span>
  );
}

function Explanation({feedback, index, lang, select}: {
  feedback: PracticeFeedback; index: number; lang: string; select: (index: number | null) => void;
}) {
  const change = feedback.changes[index];
  const source = excerpts(feedback.sentence, change.source);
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
        <div className="space-y-2 rounded-xl bg-white p-4 text-lg text-blue-950">
          {source && <p className="text-sm text-slate-600">{source}</p>}
          <PhrasePair feedback={feedback} change={change} lang={lang} />
        </div>
        {change.pattern && <p className="font-bold text-yellow-200" lang={lang}>{change.pattern}</p>}
        <p className="leading-relaxed">{change.explanation}</p>
        {change.example && <div className="space-y-1 border-l-2 border-sky-300 pl-4">
          <p className="text-lg font-bold" lang={lang}>{change.example}</p>
          {change.exampleMeaning && <p className="text-sm text-slate-200">{change.exampleMeaning}</p>}
        </div>}
      </div>
    </ModalShell>
  );
}

interface ReviewProps {
  feedback: PracticeFeedback;
  sourceLang: string;
  targetLang: string;
  onMoveToAnalyzer: () => void;
  onLookup: (word: string) => void;
}

export function PracticeReview({feedback, sourceLang, targetLang, onMoveToAnalyzer, onLookup}: ReviewProps) {
  const mapOnly = !feedback.attempt;
  const [view, setView] = useState<View>('Edits');
  const [tab, setTab] = useState(mapOnly ? 'Word by word' : 'Notes');
  const [active, highlight] = useState<number[]>([]);
  const [selected, explain] = useState<number | null>(null);
  const {sentence, attempt, translation, correct} = feedback;
  // A correct answer is shown once. Notes quoting only the attempt still belong on that line.
  const changes = correct ? feedback.changes.map(change => change.replacement.length
    ? change : {...change, replacement: change.original}) : feedback.changes;
  const links = {active, highlight, explain};
  const toEnglish = targetLang === 'en';
  const studyLang = toEnglish ? sourceLang : targetLang;
  const line = (text: string, side: Side) => (
    <p lang={side === 'source' ? sourceLang : targetLang}
      className="mt-1.5 whitespace-pre-wrap text-lg font-medium leading-[1.9] [overflow-wrap:anywhere]">
      <MarkedLine text={text} side={side} changes={changes} view={view} links={links} />
    </p>
  );
  return (
    <div className="grid items-start gap-4 min-[860px]:grid-cols-[1.05fr_1fr]">
      <div className="min-w-0 space-y-3 min-[860px]:sticky min-[860px]:top-4">
        <article className={`${UI_SECTION} divide-y divide-blue-100`}>
          <section className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-blue-800">{getLanguageDisplayName(sourceLang)} sentence</h2>
              {!!changes.length && <div className="flex rounded-lg bg-blue-50 p-1" role="group" aria-label="Show corrections">
                {(['Edits', 'Patterns', 'Plain'] as const).map(mode => (
                  <button type="button" key={mode} onClick={() => setView(mode)} aria-pressed={view === mode}
                    className="rounded-md px-2 py-1 text-xs font-bold text-blue-900 aria-pressed:bg-white aria-pressed:shadow-sm">
                    {mode}
                  </button>
                ))}
              </div>}
            </div>
            {line(sentence, 'source')}
          </section>
          {!correct && !mapOnly && <section className="p-4">
            <h2 className="text-sm font-extrabold text-slate-600">Your translation</h2>
            {line(attempt, 'original')}
          </section>}
          <section className="bg-emerald-50/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-emerald-800">
                <CheckCircle2 size={16} aria-hidden="true" /> {mapOnly ? getLanguageDisplayName(targetLang) : correct ? 'Your translation works' : 'Suggested translation'}
              </h2>
              <div className="flex gap-1">
                <CopyButton text={translation} className="border-emerald-200 bg-white text-emerald-800 hover:bg-emerald-100" />
                <button type="button" className={UI_ACTION_BTN} onClick={onMoveToAnalyzer}
                  title={`Study the ${getLanguageDisplayName(studyLang)} sentence`}>Analyzer <ArrowRight size={13} /></button>
              </div>
            </div>
            {line(translation, 'replacement')}
          </section>
        </article>
        {feedback.explanation && <p role="status" className="flex items-start gap-2 px-1 text-sm leading-relaxed text-blue-950 [overflow-wrap:anywhere]">
          <Lightbulb className="mt-0.5 shrink-0 text-amber-600" size={18} aria-hidden="true" /> {feedback.explanation}
        </p>}
      </div>
      <aside className={UI_SECTION} aria-label="Translation details">
        <div className="flex flex-wrap gap-1 border-b border-blue-100 bg-white p-2" role="group" aria-label="Feedback tools">
          {([['Notes', MessagesSquare], ['Word by word', WholeWord], ['Dictionary', BookOpen]] as const).map(([name, Icon]) =>
            name === 'Notes' && mapOnly ? null : (
            <button key={name} type="button" onClick={() => setTab(name)} aria-pressed={tab === name}
              className="flex flex-auto items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-sm font-bold text-blue-900 hover:bg-blue-50 aria-pressed:bg-blue-100">
              <Icon size={16} aria-hidden="true" /> {name}{name === 'Notes' && !!changes.length && ` (${changes.length})`}
            </button>
          ))}
        </div>
        {tab === 'Dictionary' ? <div className="px-3">
          <PracticeDictionary lang={studyLang} text={toEnglish ? sentence : translation} onLookup={onLookup} />
        </div> : tab === 'Word by word' ? <div className="px-3">
          <WordMappings feedback={feedback} toEnglish={toEnglish} studyLang={studyLang} onLookup={onLookup} />
        </div> : changes.length ? <>
          <p className="bg-blue-50/70 px-4 py-2 text-xs font-semibold text-blue-800">
            Hover to match phrases. Select a phrase or note to see the details.
          </p>
          <ol className="divide-y divide-blue-100">
            {changes.map((change, index) => {
              const [label, color] = categories[change.kind];
              return <li key={index}>
                <button type="button" aria-haspopup="dialog" onClick={() => explain(index)}
                  onMouseEnter={() => highlight([index])} onMouseLeave={() => highlight([])}
                  onFocus={() => highlight([index])} onBlur={() => highlight([])}
                  className={`block w-full space-y-1.5 px-4 py-3 text-left [overflow-wrap:anywhere] ${active.includes(index) ? 'bg-blue-50 shadow-[inset_3px_0_0] shadow-blue-500' : ''}`}>
                  <span className="flex items-center justify-between gap-2">
                    <span className={`rounded-md px-2 py-0.5 text-xs font-extrabold ${color}`}>{index + 1} · {label}</span>
                    <ChevronRight size={16} className="text-blue-600" aria-hidden="true" />
                  </span>
                  <PhrasePair feedback={feedback} change={change} lang={targetLang} />
                  <span className="block text-sm leading-relaxed text-slate-700">{change.explanation}</span>
                </button>
              </li>;
            })}
          </ol>
        </> : <p className="p-5 text-sm text-slate-700">
          {correct ? 'No changes needed.' : 'No individual edits were provided.'} Open Word by word to explore the sentence.
        </p>}
      </aside>
      {selected !== null && changes[selected] && <Explanation feedback={feedback} lang={targetLang} index={selected} select={explain} />}
    </div>
  );
}
