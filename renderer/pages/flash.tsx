import React, {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import Head from 'next/head';
import {useRouter} from 'next/router';
import useMiteiruTokenizer from "../hooks/useMiteiruTokenizer";
import MeaningBox from '../components/Meaning/MeaningBox';
import {DeckChoice, GradeLine} from '../components/Flash/FlashStatus';
import {Button} from "../components/Utils/Button";
import {getMiteiruAppName} from "../utils/utils";
import {
  flashKeyAction,
  formatTimeUntil,
  GRADE_KEY_LABELS,
  isUndoKey,
  type Difficulty,
  type FlashDeck,
} from "../utils/flashcards";
import {isTextEntryTarget} from "../utils/keyboardTargets";
import {hasCtrlModifier} from "../utils/platform";
import {useFlashSitting} from "../hooks/useFlashSitting";
import useLearningState from "../hooks/useLearningState";
import useLearningKeyBind from "../hooks/useLearningKeyBind";
import {useAppControls} from "../hooks/useAppControls";
import {useStoreData} from "../hooks/useStoreData";
import {
  HOME_BODY,
  HOME_HEADER,
  HOME_ICON_BADGE,
  HOME_SECTION,
  HOME_SECTION_LABEL,
  HOME_SHELL,
  UI_PAGE_BG
} from "../components/UI/miteiruUiTheme";

const VocabFlashCards: React.FC = () => {
  const {lang, tokenizeMiteiru, tokenizerModeLoaded} = useMiteiruTokenizer();
  const router = useRouter();
  // The card panel is an overlay; it starts below the header so Home stays reachable.
  const headerRef = useRef<HTMLElement>(null);
  const [headerBottom, setHeaderBottom] = useState(0);
  useLayoutEffect(() => {
    const header = headerRef.current;
    const update = () => setHeaderBottom(Math.ceil(header?.getBoundingClientRect().bottom ?? 0));
    update();
    // A long message can wrap, and the counts can move to a second row on a narrow window.
    const size = new ResizeObserver(update);
    if (header) size.observe(header);
    window.addEventListener('resize', update);
    return () => {
      size.disconnect();
      window.removeEventListener('resize', update);
    };
  }, []);
  const cardInsets = useMemo(() => ({top: `${headerBottom + 8}px`}), [headerBottom]);

  const learning = useLearningState(lang);
  const {setLearningLevel, getLearningState} = learning;
  const [storedDeck, setStoredDeck, deckLoaded] = useStoreData<FlashDeck>('flash.deck', 'all');
  const deck = storedDeck === 'learning' ? 'learning' : 'all';
  const [editingNote, setEditingNote] = useState(false);
  const sitting = useFlashSitting({
    lang, store: learning, deck: deckLoaded ? deck : null, onDeck: setStoredDeck, editingNote,
  });
  const {
    loaded, total, card: currentWord, answerShown: showAnswer, finished, reviewedCount, last, due, canUndo, canGrade,
    showAnswer: revealAnswer, grade, undo, levelChanged, heldByNote, chooseDeck,
  } = sitting;

  // Cards are kept per language, and the language is chosen on Home.
  const noLanguage = tokenizerModeLoaded && !lang;

  // Space shows the answer; 1-4 grade it. Not while typing in a field.
  useEffect(() => {
    if (!currentWord) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || isTextEntryTarget(event.target)) return;
      const action = flashKeyAction(event.key, showAnswer);
      if (!action) return;
      event.preventDefault();
      if (action.type === 'show') revealAnswer();
      else void grade(action.difficulty);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentWord, showAnswer, revealAnswer, grade]);

  // Also on the last screen, where the final card can still be a slip.
  useEffect(() => {
    if (!canUndo) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isUndoKey(event)) return;
      event.preventDefault();
      void undo();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canUndo, undo]);

  const saveLevel = useCallback((word: string, level: number) => {
    // New takes the card away, and an open note with it.
    if (level === 0 && heldByNote()) return;
    setLearningLevel(word, level);
    levelChanged(word, level);
  }, [setLearningLevel, levelChanged, heldByNote]);

  const mayLeave = useCallback(() => !editingNote || window.confirm('Leave and discard the note you are editing?'), [editingNote]);
  // useLearningKeyBind follows these two shortcuts without asking, so ask before it hears them.
  useEffect(() => {
    if (!editingNote) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!hasCtrlModifier(event) || event.shiftKey || (event.code !== 'KeyH' && event.code !== 'KeyL') || mayLeave()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [editingNote, mayLeave]);

  useAppControls({
    scope: 'flash',
    state: {lang, noLanguage, ...sitting.controls.state},
    actions: {
      video: loaded && !total && {label: 'Open a video', leavesPage: true, run: () => router.push('/video')},
      ...sitting.controls.actions,
    },
  });

  const customComponent = useMemo(() => {
    if (!currentWord) return null;

    const [, state] = currentWord;
    const now = Date.now();
    const gradeButton = (difficulty: Difficulty, label: string, title?: string) => (
        <Button type="secondary" disabled={!canGrade} onPress={() => void grade(difficulty)} title={title}>
          {label} <kbd className="ml-1 rounded border border-current px-1 text-[10px] font-bold opacity-70">
          {GRADE_KEY_LABELS[difficulty]}</kbd>
        </Button>
    );

    return (
        <div className={`${HOME_SECTION} m-3 flex flex-col items-center gap-2 p-3 text-center text-blue-950`}>
          <div className="text-sm font-bold">
            Card {sitting.index + 1} of {sitting.deckSize}
          </div>
          <div className="text-xs text-blue-800">
            {state.updTime > now ? `Not due yet · due in ${formatTimeUntil(state.updTime, now)}` : 'Due now'}
          </div>
          {!showAnswer ? (
              <Button type="primary" onPress={revealAnswer}>
                Show answer <kbd className="ml-1 rounded border border-current px-1 text-[10px] font-bold opacity-70">Space</kbd>
              </Button>
          ) : (
              <>
                <div className={'flex flex-row flex-wrap justify-center gap-2'}>
                  {gradeButton('hard', 'Hard 🧠', 'See it again tomorrow')}
                  {gradeButton('good', 'Good 😊', 'See it again in 3 days')}
                  {gradeButton('easy', 'Easy 😎', 'See it again in a week')}
                  {gradeButton('banish', 'Banish 👻', 'I know this, hide it for a year')}
                </div>
                <div className="text-[11px] text-blue-800">Banish: I know this, hide it for a year.</div>
              </>
          )}
        </div>
    );
  }, [currentWord, sitting.index, sitting.deckSize, showAnswer, revealAnswer, grade, canGrade]);

  useLearningKeyBind(() => {
  }, () => {
  }, () => {
  });
  return (
      <React.Fragment>
        <Head>
          <title>{getMiteiruAppName()} - Vocabulary Flash Cards</title>
        </Head>
        <div className={`${UI_PAGE_BG} flex flex-col items-center gap-4`}>
          <section className={HOME_SHELL} ref={headerRef}>
            <header className={HOME_HEADER}>
              <div className="flex items-center gap-3">
                <div className={HOME_ICON_BADGE}>🃏</div>
                <div>
                  <div className="text-sm font-black tracking-tight text-blue-950">Flashcards</div>
                  <div className="text-[11px] font-bold text-blue-800">
                    {!total ? 'Review the words you learn'
                      : finished ? 'All done for today'
                      : sitting.reviewAll ? `${sitting.deckSize} words` : `${sitting.deckSize - sitting.index} due today`}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                {total > 0 && <DeckChoice deck={deck} due={due} disabled={!sitting.canChoose} onDeck={chooseDeck}/>}
                <Button type="secondary" size="small" onPress={() => { if (mayLeave()) void router.push('/home'); }}
                        title="Back to the home page (Ctrl + H)">
                  ← Home
                </Button>
              </div>
            </header>
            {total > 0 && <GradeLine lang={lang} last={last} message={sitting.message} failed={sitting.failed} canUndo={canUndo} onUndo={() => void undo()}/>}
            {noLanguage && (
                <div className={HOME_BODY}>
                  <section className={HOME_SECTION}>
                    <div className={HOME_SECTION_LABEL}>Choose a language first</div>
                    <div className="space-y-3 bg-white px-4 py-3 text-sm text-blue-900">
                      <p>
                        Cards are kept for each language. On Home, pick the language you’re learning and press
                        Flashcards.
                      </p>
                      <Button type="primary" onPress={() => router.push('/home')}>Choose a language</Button>
                    </div>
                  </section>
                </div>
            )}
            {loaded && !total && (
                <div className={HOME_BODY}>
                  <section className={HOME_SECTION}>
                    <div className={HOME_SECTION_LABEL}>No cards yet</div>
                    <div className="space-y-3 bg-white px-4 py-3 text-sm text-blue-900">
                      <p>
                        Cards are the words you save while watching or reading. Right-click a word in the subtitles,
                        or choose Learning or Known in its popup; it shows up here to review.
                      </p>
                      <Button type="primary" onPress={() => router.push('/video')}>Open a video</Button>
                    </div>
                  </section>
                </div>
            )}
            {finished && (
                <div className={HOME_BODY}>
                  <section className={HOME_SECTION}>
                    <div className={HOME_SECTION_LABEL}>All done for today</div>
                    <div className="space-y-3 bg-white px-4 py-3 text-sm text-blue-900">
                      <p>
                        {reviewedCount} card{reviewedCount === 1 ? '' : 's'} reviewed
                        {sitting.nextReview ? ` · ${sitting.nextReview}` : ''}
                      </p>
                      {deck === 'learning' && due.all > 0 && (
                          <p>
                            No Learning words are due. {due.all} other word{due.all === 1 ? ' is' : 's are'}.
                          </p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        {deck === 'learning' && due.all > 0 && (
                            <Button type="primary" disabled={!sitting.canChoose} onPress={() => chooseDeck('all')}>Review all words</Button>
                        )}
                        {sitting.canReviewMore && <Button type="secondary" onPress={sitting.reviewMore}>Review more anyway</Button>}
                      </div>
                    </div>
                  </section>
                </div>
            )}
          </section>
          {currentWord && (
              <MeaningBox
                  lang={lang}
                  meaning={currentWord[0]}
                  setMeaning={() => {
                  }}
                  tokenizeMiteiru={tokenizeMiteiru}
                  sidebarInsets={cardInsets}
                  customComponent={customComponent}
                  setLearningLevel={saveLevel}
                  getLearningState={getLearningState}
                  showMeaning={showAnswer}
                  onNoteEditingChange={setEditingNote}
              />
          )}
        </div>
      </React.Fragment>
  );
};

export default VocabFlashCards;
