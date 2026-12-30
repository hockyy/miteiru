import React, {useState} from 'react';
import {fontLanguages} from '../../utils/radicals/data';
import {practiceSet} from '../../utils/radicals/practice';
import {useAppControls} from '../../hooks/useAppControls';
import type {ExploreProps} from './Relatives';

export function Practice({data, region, onExplore, focus, visible, standalone, popup}: ExploreProps & {
  focus: string; visible?: boolean; standalone?: boolean; popup?: boolean;
}) {
  const [questions, setQuestions] = useState(() => practiceSet(data, region, focus));
  const [answers, setAnswers] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  const current = questions[index];
  const chosen = answers[index];
  const correct = chosen === current?.answer;
  const missed = questions.filter((item, i) => item.answer !== answers[i]);
  const again = () => {
    setQuestions(practiceSet(data, region, missed[0]?.glyph ?? ''));
    setAnswers([]);
    setIndex(0);
  };
  const answer = (choice: string) => setAnswers([...answers, choice]);
  useAppControls(!visible ? null : {
    scope: standalone ? 'characterPractice' : 'lookupCharacterPractice', modal: popup && 'lookup',
    state: {
      index, count: questions.length, prompt: current?.prompt, glyph: current?.glyph,
      chosen, correct: chosen ? correct : undefined, score: questions.length - missed.length,
    },
    actions: {
      answer: !!current && !chosen && {
        label: 'Select an answer.', args: {choice: {type: 'string', enum: current.choices}},
        run: ({choice}) => answer(choice),
      },
      next: !!chosen && {label: 'Next question or results.', run: () => setIndex(index + 1)},
      again: !current && {label: 'Practice again.', run: again},
    },
  });

  if (!current) {
    return <div className="mt-training">
      <h3>{questions.length - missed.length} of {questions.length} correct</h3>
      {missed.length > 0 && <>
        <p>Open a tree to review a missed answer.</p>
        {missed.map(item => <button key={item.glyph} type="button" className="mt-review"
          onClick={() => onExplore(item.glyph)}>
          <span className="mt-glyph" lang={fontLanguages[region]}>{item.glyph}</span> {item.reason}
        </button>)}
      </>}
      <button type="button" className="mt-primary" onClick={again}>Practice again</button>
    </div>;
  }

  return <div className="mt-training">
    <span className="mt-kicker">Question {index + 1} of {questions.length}</span>
    <h3 aria-live="polite">{current.prompt}</h3>
    <div className="mt-glyph mt-stimulus" lang={fontLanguages[region]}>{current.glyph}</div>
    <div className="mt-choices" role="group" aria-label="Answer">
      {current.choices.map(choice => <button key={choice} type="button" className="mt-glyph" disabled={!!chosen}
        lang={fontLanguages[region]} onClick={() => answer(choice)}
        data-result={!chosen ? '' : choice === current.answer ? 'answer' : choice === chosen ? 'miss' : ''}>
        {choice}
      </button>)}
    </div>
    <div role="status">{chosen && <>
      <strong>{correct ? 'Correct' : 'Answer · ' + current.answer}</strong>
      <p>{current.reason}</p>
    </>}</div>
    {chosen && <button type="button" className="mt-primary" onClick={() => setIndex(index + 1)}>
      {index === questions.length - 1 ? 'See results' : 'Next question →'}
    </button>}
  </div>;
}
