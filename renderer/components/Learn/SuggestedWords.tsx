import React, { useRef } from 'react';
import { Check } from 'lucide-react';
import { readingDiffers } from '../../../main/mcp/videoCoverage';
import type { SuggestedWord } from '../../hooks/useSuggestedWords';
import { UI_ACTION_BTN, UI_HINT_TEXT, UI_SECTION } from '../UI';

export type WordStatus = 'new' | 'learning' | 'known';
/** Level 3 only means common in the open subtitles. Such a word was never saved. */
export const wordStatus = (level: number): WordStatus => level === 1 ? 'learning' : level === 2 ? 'known' : 'new';

export const savedWordNotice = 'Saved words join Flashcards, and connected assistants can see them.';

/** コンピューター needs no こんぴゅーたー beside it. */
const readingBeside = ({ word, reading }: SuggestedWord) => reading && readingDiffers(word, reading) ? reading : '';

/** The only place outside the page that shows a word. The learner decides here on each one an assistant asks for. */
export const saveWordQuestion = (item: SuggestedWord) => [
  `Save “${item.word}” to Learning?`, [readingBeside(item), item.meaning].filter(Boolean).join(' · '), savedWordNotice,
].filter(Boolean).join('\n\n');

/** Words the review used and the learner's answer didn't. They are saved one at a time, and none is chosen in advance. */
export function SuggestedWords({ words, statusOf, saving, failed, onSave }: {
  words: SuggestedWord[]; statusOf: (word: SuggestedWord) => WordStatus;
  /** Positions in the list, or null. */
  saving: number | null; failed: number | null;
  onSave: (index: number) => Promise<boolean>;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  // The pressed button becomes a badge, which can't keep the keyboard focus.
  const save = async (index: number) => { if (await onSave(index)) heading.current?.focus(); };
  return (
    <section aria-labelledby="suggested-words" className={UI_SECTION}>
      <div className="border-b border-blue-200 bg-blue-50 px-3 py-2 @min-[440px]:px-4">
        <h2 id="suggested-words" ref={heading} tabIndex={-1} className="text-sm font-extrabold text-blue-900 outline-none">Words in the suggestion</h2>
        <p className={`${UI_HINT_TEXT} mt-0.5 leading-relaxed`}>
          These are in the suggested translation but not in your answer, which may also have been fine.
        </p>
      </div>
      <ol className="divide-y divide-blue-100">
        {words.map((item, index) => {
          const { word, meaning } = item;
          const reading = readingBeside(item);
          const status = statusOf(item);
          return (
            <li key={word} className="flex items-center gap-3 px-3 py-2 @min-[440px]:px-4">
              <span className="min-w-7 shrink-0 rounded-md bg-yellow-100 px-1 py-0.5 text-center text-xs font-extrabold tabular-nums text-blue-900">{index + 1}</span>
              <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                <p className="flex flex-wrap items-baseline gap-x-2" lang="ja">
                  <strong className="text-base text-blue-950">{word}</strong>
                  {reading && <span className="text-xs text-blue-800">{reading}</span>}
                </p>
                {meaning && <p className="line-clamp-2 text-sm text-blue-900">{meaning}</p>}
              </div>
              {status === 'new' ? <button type="button" className={`${UI_ACTION_BTN} shrink-0`} disabled={saving !== null}
                aria-label={`Save word ${index + 1} to Learning`} onClick={() => void save(index)}>
                {saving === index ? 'Saving…' : '+ Learning'}
              </button> : <span className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-bold ${status === 'known'
                ? 'bg-emerald-50 text-emerald-800' : 'bg-yellow-100 text-blue-900'}`}>
                <Check size={13} aria-hidden="true" /> {status === 'known' ? 'Known' : 'Learning'}
              </span>}
            </li>
          );
        })}
      </ol>
      <div className="space-y-1 border-t border-blue-200 bg-blue-50 px-3 py-2 @min-[440px]:px-4">
        {failed !== null && <p role="alert" className="text-xs font-bold text-red-800">Couldn’t save word {failed + 1}. Try again.</p>}
        <p className={UI_HINT_TEXT}>{savedWordNotice}</p>
      </div>
    </section>
  );
}
