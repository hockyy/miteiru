import React from 'react';
import {MEANING_SECTION, MEANING_SECTION_LABEL} from '../../../UI/miteiruUiTheme';
import {conversationFor, type ConversationToken} from '../../relatedPhrases';
import {exampleLanguage} from '../../../../utils/mandarinScript';

type ConversationProps = {
  lang: string;
  term: string;
  tokens?: readonly ConversationToken[];
  onNavigate: (term: string) => void;
};

export function ConversationSection({lang: language, term, tokens, onNavigate}: ConversationProps) {
  const lang = exampleLanguage(language, term, tokens);
  const conversation = conversationFor(lang, term, tokens);
  if (!conversation) return null;
  const {example, related} = conversation;
  const start = example?.example.indexOf(example.surface) ?? -1;
  return (
    <section className={MEANING_SECTION} aria-label="In conversation">
      <h3 className={MEANING_SECTION_LABEL}>In conversation</h3>
      {example && (
        <div className="space-y-1 px-4 py-3">
          {example.contextHint && (
            <p className="text-sm font-semibold text-blue-900">
              <span lang={lang}>{example.surface}</span> · <span lang="en">{example.contextHint}</span>
            </p>
          )}
          <p lang={lang} className="text-base leading-relaxed text-blue-950">
            {example.example.slice(0, start)}
            <strong className="rounded bg-yellow-100 text-blue-900">{example.surface}</strong>
            {example.example.slice(start + example.surface.length)}
          </p>
          <p lang="en" className="text-sm text-slate-700">{example.translation}</p>
        </div>
      )}
      {related.map(({phrase, inLine}) => (
        <button
          key={phrase.surface}
          type="button"
          className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 border-t border-blue-100 px-4 py-2 text-left hover:bg-yellow-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-700"
          onClick={() => onNavigate(phrase.surface)}
        >
          <span className="min-w-0 flex-1">
            {inLine && <span className="block text-xs font-medium text-blue-700">In this line</span>}
            <span lang={lang} className="font-bold text-blue-900">{phrase.surface}</span>
            <span className="ml-2 text-xs text-slate-600">{phrase.reading}</span>
          </span>
          <span lang="en" className="text-sm text-slate-700">{phrase.hint}</span>
          <span aria-hidden="true" className="text-blue-700">›</span>
        </button>
      ))}
    </section>
  );
}
