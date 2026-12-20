import React, { useEffect, useMemo, useState } from 'react';
import { noteExampleFocus } from '../../utils/noteExamples';
import { ChineseSentence, JapaneseSentence } from '../Subtitle/Sentence';
import { getSubtitleTokenPresentation, textWordSeparator } from '../Subtitle/subtitleLanguageSupport';
import { CJKStyling, defaultNoteExampleStyling } from '../../utils/CJKStyling';

type TokenizedWord = {
  origin: string;
  separation: unknown[];
  basicForm?: string;
};

interface NoteExampleSentenceProps {
  sentence: string;
  focusTerm?: string;
  relatedTerms?: readonly string[];
  lang: string;
  tokenizeMiteiru: (text: string) => Promise<unknown>;
  setMeaning?: (term: string) => void;
  subtitleStyling?: CJKStyling;
  className?: string;
}

export const NoteExampleSentence: React.FC<NoteExampleSentenceProps> = ({
  sentence,
  focusTerm,
  relatedTerms,
  lang,
  tokenizeMiteiru,
  setMeaning = () => {},
  subtitleStyling,
  className = '',
}) => {
  const [tokens, setTokens] = useState<TokenizedWord[] | null>(null);

  const styling = useMemo(
    () => subtitleStyling ?? defaultNoteExampleStyling,
    [subtitleStyling],
  );

  useEffect(() => {
    let cancelled = false;
    const trimmed = sentence.trim();

    if (!trimmed) {
      setTokens([]);
      return () => {
        cancelled = true;
      };
    }

    setTokens(null);

    tokenizeMiteiru(trimmed)
      .then((result) => {
        if (cancelled) {
          return;
        }
        setTokens(Array.isArray(result) ? result as TokenizedWord[] : []);
      })
      .catch((error) => {
        console.error('Failed to tokenize example sentence:', error);
        if (!cancelled) {
          setTokens([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [sentence, tokenizeMiteiru, lang]);

  if (!sentence.trim()) {
    return null;
  }

  if (tokens === null) {
    return <span className={`text-black/70 ${className}`}>{sentence}</span>;
  }

  if (tokens.length === 0) {
    return <span className={`text-black ${className}`}>{sentence}</span>;
  }

  const focus = noteExampleFocus(focusTerm, tokens, relatedTerms);
  return (
    <span className={`note-example-sentence inline leading-relaxed ${className}`}>
      {tokens.map((token, index) => {
        const presentation = getSubtitleTokenPresentation(token);
        const validBasicForm = token.basicForm != '' && token.basicForm != '*';
        const SentenceComponent = presentation.sentenceKind === 'chinese'
          ? ChineseSentence
          : JapaneseSentence;

        return (
          <React.Fragment key={`${token.origin}-${index}`}>
            <SentenceComponent
              origin={token.origin}
              separation={token.separation}
              setMeaning={setMeaning}
              extraClass={focus.has(index) ? "meaning-note-example note-example-focus unselectable" : "meaning-note-example unselectable"}
              subtitleStyling={styling}
              basicForm={validBasicForm ? token.basicForm : ''}
              wordMeaning=""
            />
            {index + 1 < tokens.length ? textWordSeparator(token, Boolean(styling.showSpace)) : ''}
          </React.Fragment>
        );
      })}
    </span>
  );
};

/** Pack tips can pair a setting with a line of dialogue. Leave the stored
 * string intact so copying, editing and exporting still use plain text. */
export function NoteUsageTip({
  text, fromPack, lang, tokenizeMiteiru, setMeaning, focusTerm,
}: Pick<NoteExampleSentenceProps, 'lang' | 'tokenizeMiteiru' | 'setMeaning' | 'focusTerm'> & {
  text: string;
  fromPack: boolean;
}) {
  const scene = fromPack && /^([^\r\n]+)\n([^\r\n]+?) — ([^\r\n]+)$/u.exec(text);
  if (!scene || !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(scene[2])) {
    return (
      <p className="whitespace-pre-line break-words text-sm font-medium leading-relaxed text-blue-800">
        {text || <span className="italic text-blue-400">No usage tip</span>}
      </p>
    );
  }
  const [, setting, sentence, translation] = scene;
  return (
    <div className="space-y-1.5 break-words border-l-2 border-blue-300 pl-3">
      <p lang="en" className="text-xs font-bold text-blue-700">{setting}</p>
      <p lang={lang} className="text-base leading-relaxed">
        <NoteExampleSentence {...{sentence, lang, tokenizeMiteiru, setMeaning, focusTerm}} />
      </p>
      <p lang="en" className="text-sm font-medium leading-relaxed text-blue-900">{translation}</p>
    </div>
  );
}
