import type {JpGrammarEntry} from '../types/jpGrammar';
import {grammarLessons, type GrammarLesson} from './jpGrammarLessons';
import {N5} from './grammarLessons/N5';
import {N4} from './grammarLessons/N4';
import {N3} from './grammarLessons/N3';
import {N2} from './grammarLessons/N2';
import {N1} from './grammarLessons/N1';

export const practiceLessons: Readonly<Record<string, GrammarLesson>> = {
  ...grammarLessons, ...N5, ...N4, ...N3, ...N2, ...N1,
};

/** Sample the current search and level without disturbing the order of the catalog. */
export function examplePractice(entries: readonly JpGrammarEntry[]) {
  const items = entries.flatMap(entry => {
    const line = practiceLessons[entry.id];
    return line ? [{entry, line}] : [];
  });
  const n = Math.min(10, items.length);
  for (let i = 0; i < n; i++) {
    const other = i + Math.floor(Math.random() * (items.length - i));
    [items[i], items[other]] = [items[other], items[i]];
  }
  return items.slice(0, n);
}
