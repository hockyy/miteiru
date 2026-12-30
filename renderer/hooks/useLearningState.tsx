import {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {SaveIfNewResult} from '../../main/handler/learning';
import {sortAndFilterTopXPercentToJson} from "../utils/utils";
import {videoConstants} from "../utils/constants";
import {useStoreData} from "./useStoreData";
import type {Difficulty, GradeResult, LastGrade, SavedCard, UndoResult} from "../utils/flashcards";
import {LEARNING_STATE_CHANGED_EVENT} from "../utils/learningStateEvents";

type Words = Record<string, SavedCard>;
type Edit = {card: SavedCard; order: number};
type Session = {
  lang: string;
  order: number;
  edits: Map<string, Edit>;
  pending: Map<string, number>;
};

const useLearningState = (lang: string) => {
  const [loaded, setLoaded] = useState<{lang: string; words: Words} | null>(null);
  const savedWords = loaded && loaded.lang === lang ? loaded.words : null;
  const [cached, setCached] = useState(new Map<string, Edit>());
  const active = useRef<Session | null>(null);
  const [analysis, setAnalysis] = useState({});
  const [frequencyPrimary, setFrequencyPrimary] = useState(new Map<string, number>);
  const [learningPercentage, setLearningPercentage] = useStoreData('learningPercentage', 30);
  const [refreshTrigger, setRefreshTrigger] = useState(0); // Trigger for vocabulary refresh

  // Pending replies belong to this visit to the language, even if we later switch back.
  useLayoutEffect(() => {
    active.current = {lang, order: 0, edits: new Map(), pending: new Map()};
    setLoaded(null);
    setCached(new Map());
    return () => { active.current = null; };
  }, [lang]);

  const getSavedLevel = useCallback((content: string): number | undefined => {
    const edit = cached.get(content);
    if (edit) return edit.card.level;
    if (savedWords && Object.hasOwn(savedWords, content)) return savedWords[content].level;
  }, [cached, savedWords]);

  // Frequency is a subtitle display hint. It cannot tell Practice whether a card already exists.
  const getLearningState = useCallback((content: string): number =>
    getSavedLevel(content) ?? (Object.hasOwn(analysis, content) ? 3 : 0), [getSavedLevel, analysis]);

  const getLearningStateClass = useCallback((content) => {
    return `state${getLearningState(content)}`
  }, [getLearningState]);

  const [reloadCount, setReloadCount] = useState(0);
  const reload = useCallback(() => {
    setReloadCount(count => count + 1);
    setRefreshTrigger(count => count + 1);
  }, []);

  // Keep the immediate copy for consecutive clicks and give React an immutable snapshot.
  const remember = useCallback((session: Session, word: string, edit: Edit) => {
    session.edits.set(word, edit);
    setCached(new Map(session.edits));
    setRefreshTrigger(count => count + 1);
  }, []);

  // State updaters must stay pure (React may call them twice), so the IPC write happens outside.
  const saveLearningEntry = useCallback((content: string, card: SavedCard) => {
    const session = active.current;
    if (!session || session.lang !== lang) return;
    session.pending.delete(content);
    const edit = {card, order: ++session.order};
    remember(session, content, edit);
    const failed = () => {
      if (session !== active.current || session.edits.get(content) !== edit) return;
      session.edits.delete(content);
      reload();
    };
    // Submit before the popup checks whether its edit invalidated the undo offer.
    window.backend.invoke('updateContent', content, lang, card).then(ok => {
      if (ok === false) failed();
    }, failed);
  }, [lang, reload, remember]);

  /** Moves the word to the next level (New, Learning, Known, then New again) and returns that level. */
  const changeLearningState = useCallback((content: string): number | undefined => {
    if (!content) return undefined;
    const currentLevel = active.current?.edits.get(content)?.card.level ?? getLearningState(content);
    const nextLevel = (currentLevel + 1) % videoConstants.learningStateLength;
    saveLearningEntry(content, {level: nextLevel, updTime: Date.now()});
    return nextLevel;
  }, [getLearningState, saveLearningEntry]);

  /** Saves the word at a chosen level (0 New, 1 Learning, 2 Known), as the three-part control in the popup does. */
  const setLearningLevel = useCallback((content: string, level: number) => {
    if (!content) return;
    saveLearningEntry(content, {level, updTime: Date.now()});
  }, [saveLearningEntry]);

  // Conditional saves, grades and undo only update the cache after the backend confirms them.
  const review = useCallback(async <T extends SaveIfNewResult | GradeResult | UndoResult,>(word: string, save: () => Promise<T>) => {
    const session = active.current;
    if (!session || session.lang !== lang) throw new Error('The review language has changed.');
    const order = ++session.order;
    session.pending.set(word, order);
    try {
      const result = await save();
      if (session !== active.current || session.pending.get(word) !== order) return result;
      if ('card' in result) {
        remember(session, word, {card: result.card, order});
      } else if (result.status === 'changed') {
        // The word may have disappeared, so don't carry a cached copy into the reload.
        session.edits.delete(word);
        reload();
      }
      return result;
    } finally {
      if (session.pending.get(word) === order) session.pending.delete(word);
    }
  }, [lang, reload, remember]);

  const saveWordIfNew = useCallback(async (word: string) => {
    try {
      const result = await review<SaveIfNewResult>(word, () => window.backend.invoke('saveWordIfNew', word, lang));
      return result.status;
    } catch {
      throw new Error('Could not save the word.');
    }
  }, [lang, review]);
  const gradeCard = useCallback((word: string, difficulty: Difficulty) =>
    review<GradeResult>(word, () => window.backend.invoke('gradeCard', word, lang, difficulty)), [lang, review]);
  const undoGrade = useCallback((last: LastGrade) =>
    review<UndoResult>(last.word, () => window.backend.invoke('undoGrade', last, lang)), [lang, review]);
  const readLastGrade = useCallback((): Promise<LastGrade | null> =>
    window.backend.invoke('readLastGrade', lang), [lang]);

  // A progress file or Gist loaded from Settings writes the words without going through this hook.
  useEffect(() => {
    const onChanged = (event: Event) => {
      if ((event as CustomEvent<{lang: string}>).detail?.lang !== lang) return;
      reload();
    };
    window.addEventListener(LEARNING_STATE_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(LEARNING_STATE_CHANGED_EVENT, onChanged);
  }, [lang, reload]);

  useEffect(() => {
    const session = active.current;
    if (!session) return;
    const started = session.order;
    let cancelled = false;
    const finish = (stored: Words) => {
      if (cancelled || session !== active.current) return;
      // updTime is a due date. Only the order in the backend queue tells us which edit wins.
      for (const [word, edit] of session.edits) {
        if (edit.order <= started && Object.hasOwn(stored, word)) session.edits.delete(word);
      }
      for (const [word, order] of session.pending) {
        if (order <= started && Object.hasOwn(stored, word)) session.pending.delete(word);
      }
      setCached(new Map(session.edits));
      const words = session.edits.size ? {...stored, ...Object.fromEntries(
        Array.from(session.edits, ([word, edit]) => [word, edit.card])
      )} : stored;
      setLoaded({lang, words});
    };
    window.backend.invoke('loadLearningState', lang).then(val => finish(val ?? {}), (error) => {
      if (cancelled) return;
      // Counted as no saved words, so pages waiting on savedWords (Flashcards) don't wait forever.
      console.error('Could not load the saved words:', error);
      finish({});
    });
    return () => {
      cancelled = true;
    };
  }, [lang, reloadCount]);

  useEffect(() => {
    setAnalysis(sortAndFilterTopXPercentToJson(frequencyPrimary, learningPercentage));
  }, [frequencyPrimary, learningPercentage]);

  return {
    getLearningStateClass,
    getLearningState,
    getSavedLevel,
    changeLearningState,
    setLearningLevel,
    saveWordIfNew,
    frequencyPrimary,
    setFrequencyPrimary,
    learningPercentage,
    setLearningPercentage,
    gradeCard,
    undoGrade,
    readLastGrade,
    refreshTrigger,
    // Only a load replaces this snapshot. Local edits must not restart the flashcard sitting.
    savedWords,
  };
}

export default useLearningState;
