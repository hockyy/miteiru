/**
 * One run through the flashcards: which card is up, saving each grade before moving on, and taking the
 * last one back. The store decides every due date. This only shows the records it returns.
 */
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  deckCards,
  dueCards,
  nextReviewText,
  returnCard,
  type CardEntry,
  type Difficulty,
  type FlashDeck,
  type GradeResult,
  type LastGrade,
  type SavedCard,
  type UndoResult,
} from '../utils/flashcards';

/** The part of useLearningState a sitting needs. A rejected call saved nothing. */
export interface FlashStore {
  savedWords: Record<string, SavedCard> | null;
  gradeCard(word: string, difficulty: Difficulty): Promise<GradeResult>;
  undoGrade(last: LastGrade): Promise<UndoResult>;
  readLastGrade(): Promise<LastGrade | null>;
}

interface Options {
  lang: string;
  store: FlashStore;
  /** Null until the remembered choice has loaded, so the first deck is the right one. */
  deck: FlashDeck | null;
  onDeck: (deck: FlashDeck) => void | Promise<void>;
  /** Changing the card would close an open note and lose it. */
  editingNote: boolean;
}

interface Sitting {
  cards: CardEntry[];
  index: number;
  /** "Review more anyway" goes round every card. The due deck ends after its last one. */
  all: boolean;
  finished: boolean;
}

/** Moves on from a graded card. If the deck was rebuilt meanwhile, the card now showing is another one and stays. */
function leaveCard(sitting: Sitting, word: string): Sitting {
  const {cards, index, all} = sitting;
  const at = cards.findIndex(([name]) => name === word);
  if (at === index) {
    return index + 1 < cards.length ? {...sitting, index: index + 1}
      : all ? {...sitting, index: 0} : {...sitting, finished: true};
  }
  return at > index && !all ? {...sitting, cards: cards.filter((_, i) => i !== at)} : sitting;
}

/** Takes a word that is no longer a card out of the run. The next one moves up, and nothing else shifts. */
function dropCard(sitting: Sitting, word: string): Sitting {
  const at = sitting.cards.findIndex(([name]) => name === word);
  if (at < 0) return sitting;
  const cards = sitting.cards.filter((_, i) => i !== at);
  const index = at < sitting.index ? sitting.index - 1 : sitting.index;
  if (index < cards.length) return {...sitting, cards, index};
  return {...sitting, cards, index: 0, finished: sitting.finished || !sitting.all || !cards.length};
}

const NOTE_OPEN = 'Save or cancel your note first.';

export function useFlashSitting({lang, store, deck, onDeck, editingNote}: Options) {
  const {savedWords} = store;
  const [words, setWords] = useState<Record<string, SavedCard>>({});
  const [sitting, setSitting] = useState<Sitting | null>(null);
  const [answerShown, setAnswerShown] = useState(false);
  const [reviewedCount, setReviewedCount] = useState(0);
  const [last, setLast] = useState<LastGrade | null>(null);
  const [message, setMessage] = useState('');
  /** Only a save that did not go through is an error. The other messages explain what happened. */
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  // A second press can come before React has rendered the first.
  const saving = useRef(false);
  const latest = useRef({lang, store});
  latest.current = {lang, store};

  const shownFor = useRef<{lang: string; words: object; deck: FlashDeck} | null>(null);
  useEffect(() => {
    // An assistant can change saved words at any time. Hold that until an open note is done.
    if (!lang || !savedWords || !deck || editingNote) return;
    const shown = shownFor.current;
    if (shown?.words === savedWords && shown.deck === deck && shown.lang === lang) return;
    shownFor.current = {lang, words: savedWords, deck};
    const current = shown?.words === savedWords ? words : savedWords;
    setWords(current);
    const due = dueCards(deckCards(current, deck), Date.now());
    setSitting({cards: due, index: 0, all: false, finished: !due.length});
    setAnswerShown(false);
    if (shown?.lang !== lang) {
      setReviewedCount(0);
      setLast(null);
      setMessage('');
    }
  }, [lang, savedWords, deck, editingNote, words]);

  // Any grade or undo makes an earlier answer about the last grade out of date.
  const offer = useRef(0);
  const checkLastGrade = useCallback(() => {
    const ticket = ++offer.current;
    latest.current.store.readLastGrade().then(found => {
      if (ticket === offer.current) setLast(found);
    }, () => {
      // Without an answer there is nothing safe to offer.
      if (ticket === offer.current) setLast(null);
    });
  }, []);
  useEffect(() => {
    if (lang && savedWords) checkLastGrade();
  }, [lang, savedWords, checkLastGrade]);

  /** One save at a time. False means nothing was saved. */
  const save = useCallback(async (failure: string, run: () => Promise<() => void>) => {
    if (saving.current) return true;
    saving.current = true;
    setBusy(true);
    setMessage('');
    setFailed(false);
    const startedIn = latest.current.lang;
    try {
      const show = await run();
      offer.current++;
      if (latest.current.lang === startedIn) show();
      return true;
    } catch (error) {
      console.error(failure, error);
      if (latest.current.lang === startedIn) {
        setMessage(failure);
        setFailed(true);
      }
      return false;
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }, []);

  const card = sitting && !sitting.finished ? sitting.cards[sitting.index] ?? null : null;
  const word = card?.[0];

  /** The note editor sits on the card, so anything that changes the card would throw its text away. */
  const heldByNote = useCallback(() => {
    if (editingNote) {
      setMessage(NOTE_OPEN);
      setFailed(false);
    }
    return editingNote;
  }, [editingNote]);
  useEffect(() => {
    if (!editingNote) setMessage(old => old === NOTE_OPEN ? '' : old);
  }, [editingNote]);

  const grade = useCallback((difficulty: Difficulty) => {
    if (!word || !answerShown || heldByNote()) return Promise.resolve(true);
    return save('That grade was not saved. Try again.', async () => {
      const result = await latest.current.store.gradeCard(word, difficulty);
      return () => {
        if (result.status === 'saved') {
          setWords(old => ({...old, [word]: result.card}));
          setLast(result.last);
          setReviewedCount(count => count + 1);
        } else {
          setWords(old => Object.fromEntries(Object.entries(old).filter(([name]) => name !== word)));
          setMessage(`${word} is no longer one of your cards, so nothing was saved.`);
        }
        setSitting(old => leaveCard(old, word));
        setAnswerShown(false);
      };
    });
  }, [word, answerShown, save, heldByNote]);

  const undo = useCallback(() => {
    if (!last || heldByNote()) return Promise.resolve(true);
    return save('Undo was not saved. Try again.', async () => {
      const result = await latest.current.store.undoGrade(last);
      return () => {
        setLast(null);
        if (result.status !== 'undone') {
          setMessage(result.status === 'expired' ? 'That grade can no longer be undone, so it was kept.'
            : `${last.word} changed after this grade, so it was left as it is.`);
          // Over a day old, or already replaced by a later grade that can still be undone.
          if (result.status === 'expired') checkLastGrade();
          return;
        }
        setWords(old => ({...old, [last.word]: result.card}));
        setSitting((old): Sitting => {
          const {cards, index} = returnCard(old.cards, old.index, [last.word, result.card]);
          return {cards, index, all: old.all, finished: false};
        });
        setReviewedCount(count => Math.max(0, count - 1));
        // The learner has already seen this answer and only wants to grade it again.
        setAnswerShown(true);
      };
    });
  }, [last, save, checkLastGrade, heldByNote]);

  /** The popup saves a level itself. Keep the counts right and stop offering an undo it has overtaken. */
  const levelChanged = useCallback((changed: string, level: number) => {
    // Choosing a level also makes the word due now, as the popup saves it.
    const record = {level, updTime: Date.now()};
    setWords(old => old[changed] ? {...old, [changed]: record} : old);
    checkLastGrade();
    if (level > 0) {
      setSitting(old => old && {...old, cards: old.cards.map(entry => entry[0] === changed ? [changed, record] : entry)});
      return;
    }
    // New means not saved, so it leaves this run at once, review-all included.
    setSitting(old => old && dropCard(old, changed));
    if (changed === word) setAnswerShown(false);
    setMessage(`${changed} is New now, so it left your cards.`);
    setFailed(false);
  }, [checkLastGrade, word]);

  const cards = useMemo(() => deckCards(words, deck ?? 'all'), [words, deck]);
  const chooseDeck = useCallback((choice: FlashDeck) => heldByNote() ? undefined : onDeck(choice), [heldByNote, onDeck]);
  const reviewMore = useCallback(() => {
    setSitting({cards, index: 0, all: true, finished: false});
    setAnswerShown(false);
  }, [cards]);
  const due = useMemo(() => {
    const count = (choice: FlashDeck) => dueCards(deckCards(words, choice), Date.now()).length;
    return {learning: count('learning'), all: count('all')};
  }, [words]);

  const total = useMemo(() => deckCards(words, 'all').length, [words]);
  const loaded = !!sitting;
  const finished = loaded && total > 0 && sitting.finished;
  const canUndo = !!last && !editingNote && !busy;
  const canChoose = loaded && total > 0 && !editingNote && !busy;
  const nextReview = finished ? nextReviewText(cards, Date.now()) : null;
  const ask = async (saved: Promise<boolean>) => {
    if (!await saved) throw new Error('Miteiru could not save that. The card is still open.');
  };

  return {
    loaded, total, card, answerShown, finished, reviewedCount, busy, message, failed, last, due, nextReview,
    deckSize: sitting?.cards.length ?? 0, index: sitting?.index ?? 0, reviewAll: !!sitting?.all,
    canUndo, canChoose, canReviewMore: finished && cards.length > 0,
    canGrade: !!card && answerShown && !editingNote && !busy,
    showAnswer: useCallback(() => setAnswerShown(true), []), grade, undo, reviewMore, levelChanged, chooseDeck, heldByNote,
    controls: {
      state: {
        loaded, total, reviewAll: !!sitting?.all, reviewedCount, finished, nextReview, deckSize: sitting?.cards.length ?? 0,
        card: card ? sitting.index + 1 : null, word: word ?? null, answerShown: !!card && answerShown,
        deck: deck ?? 'all', dueLearning: due.learning, dueAll: due.all, message,
        lastGrade: last && {word: last.word, difficulty: last.difficulty, due: new Date(last.due).toISOString()},
      },
      actions: {
        reviewMore: finished && cards.length > 0 && {label: 'Review all words in this deck', run: reviewMore},
        reveal: !!card && !answerShown && {label: 'Show answer', run: () => setAnswerShown(true)},
        grade: !!card && answerShown && !editingNote && !busy && {
          label: 'Grade this card and schedule review in 1, 3 or 7 days',
          args: {difficulty: {type: 'string' as const, enum: ['hard', 'good', 'easy']}},
          run: ({difficulty}: Record<string, any>) => ask(grade(difficulty)),
        },
        banish: !!card && answerShown && !editingNote && !busy && {
          label: 'Banish this card for a year',
          confirm: 'Hide this flashcard from review for a year?',
          run: () => ask(grade('banish')),
        },
        undo: canUndo && {label: 'Undo the last grade and return its card', run: () => ask(undo())},
        deck: canChoose && {
          label: 'Review all saved words or only Learning words',
          args: {deck: {type: 'string' as const, enum: ['all', 'learning']}},
          run: (inputs: Record<string, any>) => chooseDeck(inputs.deck),
        },
      },
    },
  };
}
