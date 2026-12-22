import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { languageCodes } from '../../languages/manifest';
import { englishWordRows, type PracticeFeedback, type PracticeSpan } from '../../utils/translationPractice';
import type { ConversationToken } from '../Meaning/relatedPhrases';
import { getSubtitleLanguageSupport } from '../Subtitle/subtitleLanguageSupport';
import { UI_ACTION_BTN } from '../UI';
import { getVocabReadingPreview } from '../VideoPlayer/vocabReadingPreview';

type Props = { lang: string; text: string; onLookup: (word: string) => void };
type Word = { word: string; headword: string; reading: string | null; meaning: string };
type Result = { lang: string; text: string; words: Word[] | null };

const dictionaryForm = (token: ConversationToken) =>
  token.basicForm && token.basicForm !== '*' ? token.basicForm : token.origin.trim();

async function dictionaryWords(lang: string, text: string, active: () => boolean): Promise<Word[]> {
  const support = getSubtitleLanguageSupport(lang);
  if (!support || !text.trim()) return [];
  const tokens: (ConversationToken & { meaning?: string })[] = await window.backend.invoke('analyzeText', text);
  if (!active()) return [];

  // Use the full sentence for contextual senses, even though punctuation gets no row.
  const rows = tokens.flatMap((token, index) => {
    const word = token.origin.trim();
    if (!/[\p{L}\p{N}]/u.test(word)) return [];
    const headword = dictionaryForm(token);
    const reading = getVocabReadingPreview([token], lang);
    // Subtitle hints skip short Japanese words like を. In the dictionary they matter.
    const lookup = token.userDictionaryMeaning ? null : support.lookup(token, tokens, index) ?? (lang === languageCodes.japanese
      ? { target: headword, reading: token.hiragana, pos: token.pos } : null);
    return [{ word, headword, reading, lookup, meaning: token.userDictionaryMeaning || token.meaning || '' }];
  });

  const pending = rows.filter(row => row.lookup);
  if (pending.length) {
    const glosses = await window.backend.invoke(support.glossChannel, pending.map(row => row.lookup));
    if (!Array.isArray(glosses) || glosses.length !== pending.length || glosses.some(gloss => typeof gloss !== 'string')) {
      throw new Error('Invalid dictionary response');
    }
    pending.forEach((row, i) => { row.meaning = glosses[i] || row.meaning; });
  }
  return rows;
}

type WordMappingsProps = {
  feedback: PracticeFeedback;
  toEnglish: boolean;
  studyLang: string;
  onLookup: (word: string) => void;
};

// Several entries can share a phrase. Keep every character of the sentence exactly once.
function highlightedSentence(text: string, spans: PracticeSpan[]) {
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  for (const { start, end } of spans.sort((a, b) => a.start - b.start)) {
    if (end <= cursor) continue;
    parts.push(text.slice(cursor, start), (
      <mark key={cursor} className="rounded bg-yellow-200 font-bold text-blue-950">
        {text.slice(Math.max(start, cursor), end)}
      </mark>
    ));
    cursor = end;
  }
  return [...parts, text.slice(cursor)];
}

export function WordMappings({ feedback, toEnglish, studyLang, onLookup }: WordMappingsProps) {
  const rows = useMemo(() => englishWordRows(feedback, toEnglish), [feedback, toEnglish]);
  const [hovered, setHovered] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const active = hovered ?? focused;
  const englishText = toEnglish ? feedback.translation : feedback.sentence;
  const studyText = toEnglish ? feedback.sentence : feedback.translation;
  const side = toEnglish ? 'source' : 'replacement';
  const spans = active === null ? [] : rows[active]?.matches.flatMap(match => match[side]) ?? [];
  const lookupId = useRef(0);
  useEffect(() => () => { lookupId.current++; }, [studyLang, studyText]);

  async function lookup(word: string, start: number) {
    const id = ++lookupId.current;
    let headword = word;
    if (studyLang === languageCodes.japanese) {
      // An aligned quote may be a conjugation (帰った → 帰る) or a whole phrase.
      // Use the lemma only for an exact token at the selected position in this sentence.
      try {
        const tokens: ConversationToken[] = await window.backend.invoke('analyzeText', studyText);
        let cursor = 0;
        for (const token of tokens) {
          const offset = studyText.indexOf(token.origin, cursor);
          if (offset < 0 || offset > start) break;
          if (offset === start && token.origin === word) headword = dictionaryForm(token);
          cursor = offset + token.origin.length;
        }
      } catch { /* The exact quote can still be looked up. */ }
    }
    if (lookupId.current === id) onLookup(headword);
  }

  if (!rows.length) return <p className="py-3 text-sm text-blue-800">No English words to match.</p>;
  return (
    <div className="min-w-0 py-2 [overflow-wrap:anywhere]">
      <p lang={studyLang} className="whitespace-pre-wrap rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-base leading-relaxed text-blue-950 @min-[390px]:text-lg">
        {highlightedSentence(studyText, spans)}
      </p>
      {!rows.some(row => row.matches.length) && <p className="mt-2 text-sm text-blue-800">
        This review has no word matches. Open Dictionary for individual definitions.
      </p>}
      <ol aria-label="English words in sentence order" className="mt-1 max-h-[48vh] divide-y divide-blue-200 overflow-y-auto">
        {rows.map(({ english, matches }, index) => (
          <li key={english.start}
            className={`grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-2 rounded-lg p-2 text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600 @min-[390px]:gap-3 ${active === index ? 'bg-yellow-100' : ''}`}
            onMouseEnter={() => setHovered(index)} onMouseLeave={() => setHovered(null)}
            onFocus={() => { setHovered(null); setFocused(index); }} onBlur={() => setFocused(null)}
            tabIndex={matches.some(match => match[side].length) ? undefined : 0}>
            <strong lang="en" className="pt-0.5 text-blue-950">{englishText.slice(english.start, english.end)}</strong>
            <div className="min-w-0 space-y-2">
              {!matches.length && <span className="text-blue-800">No match provided</span>}
              {matches.map((match, i) => (
                <div key={i}>
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    {!match[side].length && <span className="text-blue-800">No separate equivalent</span>}
                    {match[side].map(({ start, end }) => {
                      const word = studyText.slice(start, end);
                      return (
                        <button key={`${start}-${end}`} type="button" lang={studyLang} onClick={() => lookup(word, start)}
                          title={`Look up ${word}`}
                          className="max-w-full text-left text-base font-bold text-blue-800 underline decoration-blue-300 underline-offset-4 hover:decoration-blue-700">
                          {word}
                        </button>
                      );
                    })}
                    {match.reading && !!match[side].length && <span className="text-xs text-blue-800">{match.reading}</span>}
                  </div>
                  <p className="mt-0.5 text-blue-900">{match.gloss}</p>
                </div>
              ))}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function PracticeDictionary({ lang, text, onLookup }: Props) {
  const [result, setResult] = useState<Result | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    dictionaryWords(lang, text, () => active).then(
      words => { if (active) setResult({ lang, text, words }); },
      () => { if (active) setResult({ lang, text, words: null }); },
    );
    return () => { active = false; };
  }, [lang, text, retry]);

  if (result?.lang !== lang || result.text !== text) {
    return <p role="status" className="py-3 text-sm text-blue-800">Looking up words…</p>;
  }
  if (!result.words) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 py-3 text-sm text-red-800">
        Couldn’t load the dictionary.
        <button type="button" className={UI_ACTION_BTN} onClick={() => { setResult(null); setRetry(n => n + 1); }}>
          Try again
        </button>
      </div>
    );
  }
  if (!result.words.length) {
    return <p role="status" className="py-3 text-sm text-blue-800">No words to look up in this sentence.</p>;
  }
  return (
    <ol aria-label="Words in sentence order" className="divide-y divide-blue-200">
      {result.words.map(({ word, headword, reading, meaning }, index) => (
        <li key={index}>
          <button type="button" title={`Look up ${headword}`} onClick={() => onLookup(headword)}
            className="grid w-full grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] items-center gap-2 rounded-lg p-2 text-left [overflow-wrap:anywhere] hover:bg-yellow-100 focus-visible:bg-yellow-100 focus-visible:ring-inset @min-[390px]:gap-3">
            <span lang={lang} className="min-w-0">
              <strong className="block text-base text-blue-950">{word}</strong>
              {reading && reading !== word && <span className="block text-xs text-blue-800">{reading}</span>}
            </span>
            <span className="min-w-0 text-sm text-blue-900">
              {headword !== word && <span className="block font-semibold text-blue-800" lang={lang}>{headword}</span>}
              {meaning ? <span className="line-clamp-2">{meaning}</span> : <span className="text-blue-800">Open dictionary</span>}
            </span>
            <ChevronRight size={15} className="text-blue-500" aria-hidden="true" />
          </button>
        </li>
      ))}
    </ol>
  );
}
