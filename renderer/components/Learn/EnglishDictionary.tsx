import React, { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { lookupEnglish, type EnglishLookupRow } from '../../utils/englishLookup';
import { UI_ACTION_BTN, UI_HINT_TEXT } from '../UI';

/** Local dictionary senses update as the learner types. Only an assistant aligns them in context. */
export function EnglishDictionary({ text, onLookup }: { text: string; onLookup: (word: string) => void }) {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<{ text: string; rows?: EnglishLookupRow[] }>();
  const query = text.trim();
  useEffect(() => {
    if (!open || !query) return;
    let current = true;
    const timer = setTimeout(() => {
      lookupEnglish(query).then(
        rows => { if (current) setResult({ text: query, rows }); },
        () => { if (current) setResult({ text: query }); },
      );
    }, 100);
    return () => { current = false; clearTimeout(timer); };
  }, [open, query]);

  return <div className="min-w-0 space-y-2">
    <button type="button" className={UI_ACTION_BTN} aria-expanded={open}
      onClick={() => setOpen(value => !value)}>
      <BookOpen size={15} aria-hidden="true" /> {open ? 'Hide word list' : 'Word by word · Offline'}
    </button>
    {open && <div className="space-y-1">
      <p className={UI_HINT_TEXT}>{!query ? 'Type English above to see Japanese words as you go.'
        : 'Choose a Japanese word for its full entry. These are possible meanings.'}</p>
      {!!query && (result?.text !== query ? <p role="status" className={UI_HINT_TEXT}>Looking up words…</p>
        : !result.rows ? <p role="alert" className={UI_HINT_TEXT}>Couldn’t open the offline dictionary.</p>
        : !result.rows.length ? <p className={UI_HINT_TEXT}>No words to look up yet.</p>
        : <ol aria-label="English to Japanese dictionary" className="max-h-[35vh] divide-y divide-blue-100 overflow-y-auto rounded-lg border border-blue-100 bg-white">
          {result.rows.map(({ english, matches, note }, index) =>
            <li key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] items-baseline gap-2 px-2 py-1.5 text-sm text-blue-950 hover:bg-blue-50 focus-within:bg-blue-50 [overflow-wrap:anywhere]">
              <strong lang="en">{english}</strong>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                {matches.map(({ word, reading }, i) => <button key={i} type="button" lang="ja"
                  title={`Look up ${word}`} onClick={() => onLookup(word)}
                  className="text-left font-bold text-blue-800 hover:underline focus:underline">
                  {word}{!!reading && reading !== word && <span className="ml-1 text-xs font-normal text-slate-600">{reading}</span>}
                </button>)}
                {note && <span className="w-full text-xs leading-relaxed text-slate-600">{note}</span>}
              </div>
            </li>)}
        </ol>)}
      {!!query && <p className={UI_HINT_TEXT}>JMdict · EDRDG · <a className="underline" href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a></p>}
    </div>}
  </div>;
}
