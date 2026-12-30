import React, { useCallback, useLayoutEffect, useMemo, useState } from 'react';
import { defaultMeaningBoxStyling } from '../../../utils/CJKStyling';
import { useCaptioning } from '../../../hooks/useCaptioning';
import useSpeech from '../../../hooks/useSpeech';
import { useSpokenText } from '../../../hooks/useSpokenText';
import { useStoreData } from '../../../hooks/useStoreData';
import { DEFAULT_OPENROUTER_MODEL } from '../../../utils/openRouterConstants';
import { useUserNotes } from '../../../hooks/useUserNotes';
import { useAppControls } from '../../../hooks/useAppControls';
import { getDictionaryDefinitions } from '../meaningEntries';
import { spokenWord } from '../spokenWord';
import { getUserDictionaryProvenance } from '../userDictionaryProvenance';
import { UserNotesSection } from '../UserNotesSection';
import { CharacterSection } from '../../Radicals/CharacterSection';
import { CharacterContent } from './components/entries/CharacterContent';
import { MeaningContent } from './components/entries/MeaningContent';
import { DictionarySection } from './components/DictionarySection';
import { GrammarInLine } from '../../Learn/GrammarInLine';
import { lacksVoice, SpeechFailure, VoiceHelp } from '../../Learn/ReadAloud';
import { ConversationSection } from './components/ConversationSection';
import { InflectionSection } from './components/InflectionSection';
import { MeaningBoxHeader } from './components/MeaningBoxHeader';
import { MeaningBoxShell } from './components/MeaningBoxShell';
import { PitchAccentSection } from './components/PitchAccentSection';
import { QuickActionsSection } from './components/QuickActionsSection';
import Toast from '../../VideoPlayer/Toast';
import { useMeaningAnkiExport } from './hooks/useMeaningAnkiExport';
import { useMeaningCopyShortcuts } from './hooks/useMeaningCopyShortcuts';
import { useMeaningInflection } from './hooks/useMeaningInflection';
import {
  useMeaningInflectionAi,
} from './hooks/useMeaningInflectionAi';
import { useMeaningLookup } from './hooks/useMeaningLookup';
import { useMeaningRomajied } from './hooks/useMeaningRomajied';
import { useMeaningUserNotes } from './hooks/useMeaningUserNotes';
import { videoConstants } from '../../../utils/constants';
import {useMandarinHsk} from '../../../hooks/useMandarinHsk';
import {lookupHsk} from '../../../utils/mandarinHsk';
import type { InflectionRow } from '../../../../main/handler/languages/inflectionTypes';
import type { MeaningBoxProps } from './types';
import {lineUsage} from '../../../../main/language/cantoneseUsage';
import {japaneseLineTag} from '../meaningEntries';
import {exampleLanguage} from '../../../utils/mandarinScript';

/**
 * Modal dictionary + notes panel for a single term.
 *
 * Composed of:
 * - {@link MeaningBoxHeader} — navigation, TTS, headword ruby
 * - {@link DictionarySection} — kanji/hanzi (single-character lookups) + word senses
 * - {@link QuickActionsSection} — clipboard + Anki export
 * - {@link PitchAccentSection} — Japanese pitch contour per headword variant
 * - {@link UserNotesSection} — personal notes (also used for Anki backs)
 * - {@link InflectionSection} — collapsible conjugation table (Japanese)
 */
const MeaningBox = ({
  meaning,
  privateLookup = false,
  contextTokens,
  contextTranslation,
  onOpenGrammar,
  setMeaning,
  tokenizeMiteiru,
  subtitleStyling = defaultMeaningBoxStyling,
  customComponent = null,
  lang,
  setLearningLevel = null,
  getLearningState = null,
  showMeaning = true,
  hskEnabled = false,
  sidebarInsets = {},
  onBack = null,
  showCloseButton = false,
  resumeConsent,
  onNoteEditingChange,
  sentenceCopyKey = null,
}: MeaningBoxProps) => {
  const [selectedVoice] = useStoreData('tts.option.voice', '');
  const [openRouterApiKey] = useStoreData('openrouter.apiKey', '');
  const [openRouterModel] = useStoreData('openrouter.model', DEFAULT_OPENROUTER_MODEL);
  const usage = lang === videoConstants.cantoneseLang ? lineUsage(contextTokens, meaning)
    : lang === videoConstants.japaneseLang ? japaneseLineTag(contextTokens, meaning) : undefined;
  const displayLang = exampleLanguage(lang, meaning, contextTokens);

  const {
    meaningContent,
    meaningCharacter,
    otherMeanings,
    meaningIndex,
    tags,
    goToPreviousMeaning,
    goToNextMeaning,
    isOpen,
  } = useMeaningLookup(meaning, lang, showMeaning, usage);
  const hskWords = useMandarinHsk(lang, hskEnabled && isOpen);
  const hskLevel = lookupHsk(hskWords, meaning);

  const { romajiedData, rubyHtmlContent } = useMeaningRomajied(
    meaning,
    lang,
    meaningContent,
    tokenizeMiteiru,
  );
  // Taken from the entry on screen. The header's ruby loads after it, and until then still holds the previous word.
  // A Chinese entry can list several written forms, and only the one looked up is read.
  const forms = lang === videoConstants.japaneseLang
    ? meaningContent.single.map(form => form.text)
    : (meaningContent.simplified?.includes(meaning) ? meaningContent.simplified : meaningContent.content)?.split('，') ?? [];
  const written = (forms.includes(meaning) ? meaning : forms[0]) || meaning;
  // A flashcard's front can still be heard, because the learner may want that hint. Vietnamese spelling already shows the sound.
  const givesAway = !showMeaning && lang !== videoConstants.vietnameseLang;
  const caution = givesAway ? 'This gives away its reading.' : undefined;
  // This panel also opens over videos and flashcards, where Windows Live Captions can go on listening, so it looks for itself.
  const captioning = useCaptioning(isOpen);
  const spoken = useSpokenText({
    lang, text: isOpen ? spokenWord(lang, written, otherMeanings, meaningIndex) : '', active: isOpen, captioning, what: 'word', caution,
  });
  const { speech } = spoken;
  const { stop: stopSpeech } = speech;
  // Two entries can be spelled and read alike, so moving to another one stops the sound itself.
  useLayoutEffect(() => stopSpeech(), [meaningIndex, stopSpeech]);
  // On Windows only an installed voice ever reads a word. There is no way back to the browser's, which may be online.
  const offline = speech.supported;
  const browser = useSpeech(!offline);
  const speaking = offline ? !!speech.speaking : browser.speaking;
  const [helpFor, setHelpFor] = useState('');

  useMeaningCopyShortcuts(isOpen, meaning, rubyHtmlContent);

  const { table: inflectionTable } = useMeaningInflection(meaning, lang, meaningContent);
  const notesApi = useUserNotes();
  const { getUserNote, setUserNote, userNotes } = notesApi;

  const {
    noteKey,
    userNote,
    isGeneratingNote,
    saveNote,
    deleteNote,
    generateNoteWithAI,
  } = useMeaningUserNotes(meaning, lang, notesApi);

  const wordMeaning = useMemo(() => {
    const definitions = getDictionaryDefinitions(meaningContent, lang);
    return definitions[0] ?? '';
  }, [lang, meaningContent]);

  const {
    inflectionExamples,
    isGenerating: isGeneratingInflectionExamples,
    errorMessage: inflectionAiError,
    generateExamples: generateInflectionExamples,
  } = useMeaningInflectionAi({
    openRouterApiKey,
    openRouterModel,
    noteTerm: noteKey,
    legacyNoteTerm: meaning,
    getUserNote,
    setUserNote,
    userNotes,
  });

  const handleGenerateInflectionExamples = useCallback(
    async (rows: InflectionRow[]) => {
      if (!inflectionTable) {
        return;
      }
      await generateInflectionExamples(inflectionTable, rows, wordMeaning);
    },
    [generateInflectionExamples, inflectionTable, wordMeaning],
  );

  const { isExportingAnki, exportToAnki, ankiExportModal, ankiNotice } = useMeaningAnkiExport({
    meaning,
    lang,
    tokenizeMiteiru,
    meaningContent,
    romajiedData,
    userNote,
  });

  const unavailable = lacksVoice(speech) || (speech.error === 'failed' && !speech.voices);
  const speakInBrowser = () => browser.speak(written, { lang, voice: selectedVoice });
  const handleSpeak = () => {
    if (speaking) (offline ? speech : browser).stop();
    else if (!offline) speakInBrowser();
    else if (unavailable) setHelpFor(meaning);
    else spoken.listen();
  };
  // Help for a missing voice waits until the learner asks to hear this word.
  const helping = offline && helpFor === meaning;
  const checkVoices = () => void spoken.checkVoices();
  const speechNote = helping && (lacksVoice(speech) || spoken.check === 'checking')
    ? <VoiceHelp lang={lang} check={spoken.check} onCheck={checkVoices} />
    : offline && speech.error === 'failed' && (helping || speech.voices) ? <SpeechFailure voices={speech.voices} onCheck={checkVoices} /> : null;

  const handleClose = useCallback(() => setMeaning(''), [setMeaning]);

  const handleNavigateToTerm = useCallback(
    (term: string) => setMeaning(term),
    [setMeaning],
  );

  const characterPanel = useMemo(() => {
    if (!showMeaning || meaningCharacter.literal !== meaning) {
      return null;
    }
    return (
      <CharacterContent
        lang={lang}
        meaningCharacter={meaningCharacter}
      />
    );
  }, [lang, meaning, meaningCharacter, showMeaning]);

  const meaningPanel = useMemo(() => {
    if (!showMeaning) {
      return null;
    }
    return (
      <MeaningContent meaningContent={meaningContent} lang={lang} tags={tags} displayLang={displayLang} />
    );
  }, [lang, displayLang, meaningContent, showMeaning, tags]);

  // A flashcard's front (showMeaning false) shows the word only: its reading, pitch, notes and
  // conjugations would give the answer away.
  const headerStyling = useMemo(
    () => (showMeaning ? subtitleStyling : {...subtitleStyling, showFurigana: false}),
    [showMeaning, subtitleStyling]
  );

  // Flashcards use this same panel as the card body. Keep the review controls available
  // there, and keep the reading and definitions hidden until the answer is revealed.
  const popup = !customComponent;
  const privateEntry = !!(meaningContent.userDictionary || getUserDictionaryProvenance(meaningContent, lang));
  useAppControls(isOpen ? {
    scope: 'lookup', modal: popup && 'lookup',
    state: {
      ...(privateLookup ? {privateLookup: true} : {word: meaning}), lang, speaking, ...(offline && {speech: spoken.state.speech}), level: getLearningState?.(meaning),
      entry: meaningIndex + 1, count: otherMeanings.length, exporting: isExportingAnki,
      ...(showMeaning && !privateEntry && !privateLookup && {
        notFound: !!meaningContent.notFound, definitions: getDictionaryDefinitions(meaningContent, lang).slice(0, 30),
        headwords: meaningContent.single.slice(0, 20).map(({text, reading}) => ({text, reading})), hskLevel,
      }),
    },
    actions: {
      close: showCloseButton && {label: 'Close word meaning', confirm: resumeConsent, run: handleClose},
      back: !!onBack && {label: 'Back to the previous word', run: onBack},
      previous: meaningIndex > 0 && {label: 'Previous dictionary entry', run: goToPreviousMeaning},
      next: meaningIndex + 1 < otherMeanings.length && {label: 'Next dictionary entry', run: goToNextMeaning},
      level: !!setLearningLevel && !!getLearningState && {
        label: 'Save as New (0), Learning (1) or Known (2)',
        args: {level: {type: 'integer', minimum: 0, maximum: 2}},
        nativeDecision: privateLookup ? 'always' : undefined,
        confirm: ({level}) => {
          if (level === 0) return 'Reset the current word to New?';
          if (privateLookup) return `Save the Practice word 「${meaning}」 as ${level === 1 ? 'Learning' : 'Known'}? Connected assistants can see saved words.`;
        },
        run: ({level}) => setLearningLevel(meaning, level),
      },
      speak: offline ? spoken.actions.listen && {
        ...spoken.actions.listen,
        label: 'Pronounce this word with a voice installed on this PC. This returns once it starts. '
          + 'Check state.lookup.speech for a failure, and use lookup.stop at any time.',
      } : browser.supported && !speaking && {
        label: 'Pronounce this word',
        confirm: ['Read this term aloud? Your selected speech service may process it online.', caution].filter(Boolean).join(' '),
        run: speakInBrowser,
      },
      stop: offline ? spoken.actions.stop : speaking && {label: 'Stop pronunciation', run: browser.stop},
      checkVoices: offline && spoken.actions.checkVoices,
      anki: !isExportingAnki && {
        label: 'Preview this word for Anki (learner confirms in Miteiru)', run: () => { void exportToAnki(); },
      },
    },
  } : null);

  if (!isOpen) {
    return <>{ankiExportModal}<Toast info={ankiNotice} /></>;
  }

  return (
    <>
      {ankiExportModal}
      <Toast info={ankiNotice} />
      <MeaningBoxShell
        sidebarInsets={sidebarInsets}
        onClose={handleClose}
        customComponent={customComponent}
        header={
          <MeaningBoxHeader
            meaning={meaning}
            hsk={hskLevel ?? undefined}
            meaningIndex={meaningIndex}
            otherMeaningsCount={otherMeanings.length}
            romajiedData={romajiedData}
            lang={lang}
            setMeaning={setMeaning}
            subtitleStyling={headerStyling}
            speaking={speaking}
            canSpeak={offline ? speaking || unavailable || spoken.state.speech.available : browser.supported}
            onSpeak={handleSpeak}
            speakHint={givesAway ? 'Hear it · gives away the reading' : undefined}
            speechNote={speechNote}
            onPrevious={goToPreviousMeaning}
            onNext={goToNextMeaning}
            getLearningState={getLearningState}
            setLearningLevel={setLearningLevel}
            onBack={onBack}
            onClose={showCloseButton ? handleClose : null}
          />
        }
      >
        {/* What the word means comes first; tools and extras follow. */}
        <DictionarySection
          characterContent={characterPanel}
          meaningContent={meaningPanel}
        />

        {showMeaning && meaningIndex === 0 && !meaningContent.userDictionary &&
          lang === videoConstants.japaneseLang && contextTokens?.length > 0 && (
            <GrammarInLine popup={popup} tokens={contextTokens} term={meaning} translation={contextTranslation} onOpen={onOpenGrammar} />
        )}

        {showMeaning && meaningIndex === 0 && !meaningContent.userDictionary && !meaningContent.notFound && (
          <ConversationSection lang={displayLang} term={meaning} tokens={contextTokens} onNavigate={handleNavigateToTerm} />
        )}

        {showMeaning && meaningIndex === 0 && (
          <CharacterSection popup={popup} key={lang + '/' + meaning} lang={displayLang} text={meaning} onLookup={handleNavigateToTerm} />
        )}

        <QuickActionsSection
          meaning={meaning}
          rubyHtmlContent={rubyHtmlContent}
          isExportingAnki={isExportingAnki}
          onExportAnki={exportToAnki}
          sentenceCopyKey={sentenceCopyKey}
        />

        {showMeaning && <PitchAccentSection romajiedData={romajiedData} lang={lang} />}

        {showMeaning && <UserNotesSection
          key={noteKey}
          privateLookup={privateLookup}
          popup={popup}
          onEditingChange={onNoteEditingChange}
          isLoading={notesApi.isLoading}
          readFailed={notesApi.readFailed}
          term={meaning}
          lang={lang}
          displayLang={displayLang}
          tokenizeMiteiru={tokenizeMiteiru}
          userNote={userNote}
          onSave={saveNote}
          onDelete={deleteNote}
          onAIGenerate={generateNoteWithAI}
          isGenerating={isGeneratingNote}
          onNavigateToTerm={handleNavigateToTerm}
        />}

        {showMeaning && lang === videoConstants.japaneseLang && inflectionTable ? (
          <InflectionSection
            popup={popup}
            privateEntry={privateEntry || privateLookup}
            table={inflectionTable}
            lang={lang}
            tokenizeMiteiru={tokenizeMiteiru}
            examples={inflectionExamples}
            onNavigateToTerm={handleNavigateToTerm}
            onGenerateExamples={handleGenerateInflectionExamples}
            isGenerating={isGeneratingInflectionExamples}
            errorMessage={inflectionAiError}
          />
        ) : null}
      </MeaningBoxShell>
    </>
  );
};

export default MeaningBox;
