import React, { useMemo, useState } from 'react';
import { useGrammarCatalog } from '../../hooks/useGrammarCatalog';
import { sameGrammarLine, useGrammarNotes } from '../../hooks/useGrammarNotes';
import type { GrammarLine, JpGrammarEntry } from '../../types/jpGrammar';
import { jlptLevelBadgeClass } from '../../utils/jpGrammarCatalog';
import { grammarLessons, type GrammarLesson } from '../../utils/jpGrammarLessons';
import { matchGrammarInTokens, type GrammarMatch } from '../../utils/jpGrammarMatcher';
import type { ConversationToken } from '../Meaning/relatedPhrases';
import { UI_ACTION_BTN, UI_ACTION_BTN_PRIMARY, UI_SECTION, UI_SECTION_LABEL } from '../UI';

export function GrammarLevel({entry}: {entry: JpGrammarEntry}) {
  return <span className={`rounded border px-1.5 py-0.5 text-xs font-bold ${jlptLevelBadgeClass[entry.level]}`}>
    {entry.level}
  </span>;
}

export function HighlightedLine({line, hide = false}: {line: GrammarLine; hide?: boolean}) {
  return (
    <p className="break-words text-base leading-relaxed text-blue-950" lang="ja">
      {line.sentence.slice(0, line.start)}
      {hide ? <span aria-label="Missing grammar" className="mx-1 rounded border-b-2 border-blue-600 bg-blue-100 px-2">＿＿＿</span> :
        <mark className="rounded border-b-2 border-amber-500 bg-yellow-100 font-bold text-blue-950">
          {line.sentence.slice(line.start, line.end)}
        </mark>}
      {line.sentence.slice(line.end)}
    </p>
  );
}

export function GrammarLessonCard({lesson, onAnalyze, children}: {
  lesson?: GrammarLesson; onAnalyze?: (text: string) => void; children?: React.ReactNode;
}) {
  if (!lesson) return null;
  return (
    <div className="space-y-1 text-sm leading-relaxed text-slate-700">
      <p className="font-semibold text-blue-900">{lesson.pattern}</p>
      <p>{lesson.tip}</p>
      <div className="mt-2 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2">
        <HighlightedLine line={lesson} />
        <p lang="en">{lesson.meaning}</p>
        {onAnalyze && <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <button type="button" className={UI_ACTION_BTN}
            onClick={() => onAnalyze(lesson.sentence)}>Send example to analyzer</button>
          {children}
        </div>}
      </div>
    </div>
  );
}

type OpenGrammar = (entry: JpGrammarEntry) => void;

function LineDetails({match, translation, onOpen}: {match: GrammarMatch; translation?: string; onOpen?: OpenGrammar}) {
  const notes = useGrammarNotes();
  const {entry} = match;
  const note = notes.getGrammarNote(entry.id);
  const saved = note?.lines?.some(line => sameGrammarLine(line, match));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [included, include] = useState('');

  async function save() {
    setBusy(true);
    setError(false);
    try {
      await notes.saveLine(entry.id, {...match, meaning: included === translation ? included : ''}, true);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 border-t border-blue-100 px-3 py-3">
      <HighlightedLine line={match} />
      {!saved && translation && (
        <label className="flex items-start gap-2 rounded-md bg-slate-50 p-2 text-sm text-slate-700">
          <input type="checkbox" className="mt-1" disabled={busy} checked={included === translation}
            onChange={event => include(event.target.checked ? translation : '')} />
          <span><span className="block text-xs font-semibold text-blue-900">Include translation</span>{translation}</span>
        </label>
      )}
      <p className="text-sm text-blue-900">
        <strong lang="ja">{entry.form}</strong> <span className="text-xs text-slate-600">{entry.reading}</span>
        <span className="block" lang="en">{entry.meaning}</span>
      </p>
      <GrammarLessonCard lesson={grammarLessons[entry.id]} />
      <div className="flex flex-wrap items-center gap-2">
        {saved ? <span role="status" className="text-xs font-semibold text-green-800">Saved in Learn → Grammar</span>
          : <button type="button" className={UI_ACTION_BTN_PRIMARY} onClick={save}
              disabled={busy || notes.isLoading || notes.readFailed}>{busy ? 'Saving…' : 'Save line'}</button>}
        {onOpen && <button type="button" className={UI_ACTION_BTN} onClick={() => onOpen(entry)}>Study this point</button>}
      </div>
      {notes.readFailed && <p role="alert" className="text-xs text-red-800">Could not load saved lines. Reopen this section to retry.</p>}
      {error && <p role="alert" className="text-xs text-red-800">Could not save this line. Try again.</p>}
    </div>
  );
}

function LineMatches({matches, popup, translation, onOpen}: {
  matches: GrammarMatch[]; popup: boolean; translation?: string; onOpen?: OpenGrammar;
}) {
  const [selected, select] = useState<number | null>(popup ? 0 : null);
  const [expanded, expand] = useState(false);
  const active = selected !== null ? matches[selected] : undefined;
  const visible = expanded ? matches : matches.slice(0, 5);
  return (
    <section aria-label="Grammar in this line" className={UI_SECTION}>
      <h3 className={UI_SECTION_LABEL}>Grammar in this line</h3>
      <div className="flex flex-wrap gap-1.5 p-2">
        {visible.map(({entry, start, end, sentence}, i) => (
          <button key={i} type="button" aria-expanded={selected === i}
            className={selected === i ? UI_ACTION_BTN_PRIMARY : UI_ACTION_BTN}
            onClick={() => select(selected === i ? null : i)}>
            <GrammarLevel entry={entry} />
            <span lang="ja" className="ml-1 break-words text-sm">{sentence.slice(start, end)}</span>
          </button>
        ))}
        {visible.length < matches.length && <button type="button" className={UI_ACTION_BTN}
          onClick={() => expand(true)}>Show {matches.length - visible.length} more</button>}
      </div>
      {active && <LineDetails key={selected} match={active} translation={translation} onOpen={onOpen} />}
    </section>
  );
}

export function grammarLineTranslation(matches: GrammarMatch[], tokens: readonly ConversationToken[], translation?: string) {
  if (!translation?.trim() || !matches.length) return undefined;
  // A translated paragraph cannot be reliably split to follow a single matching sentence.
  const full = tokens.map(t => t.origin).join('').trim();
  if (!matches.every(match => match.sentence === full) || full === translation.trim()) return undefined;
  return translation.trim();
}

export function GrammarInLine({tokens, term, translation, onOpen}: {
  tokens: readonly ConversationToken[];
  term?: string;
  translation?: string;
  onOpen?: OpenGrammar;
}) {
  const {entries} = useGrammarCatalog(tokens.length > 0);
  const matches = useMemo(() => matchGrammarInTokens(tokens, entries, term), [tokens, entries, term]);
  if (!matches.length) return null;
  return <LineMatches key={JSON.stringify([term, matches.map(m => [m.entry.id, m.start, m.sentence])])}
    matches={matches} popup={!!term} translation={grammarLineTranslation(matches, tokens, translation)} onOpen={onOpen} />;
}
