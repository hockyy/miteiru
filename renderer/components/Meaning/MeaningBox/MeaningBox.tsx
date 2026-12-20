import React, { useCallback, useMemo } from 'react';
import { defaultMeaningBoxStyling } from '../../../utils/CJKStyling';
import useSpeech from '../../../hooks/useSpeech';
import { useStoreData } from '../../../hooks/useStoreData';
import { DEFAULT_OPENROUTER_MODEL } from '../../../utils/openRouterConstants';
import { useUserNotes } from '../../../hooks/useUserNotes';
import { getDictionaryDefinitions } from '../meaningEntries';
import { UserNotesSection } from '../UserNotesSection';
import { CharacterSection } from '../../Radicals/CharacterSection';
import { CharacterContent } from './components/entries/CharacterContent';
import { MeaningContent } from './components/entries/MeaningContent';
import { DictionarySection } from './components/DictionarySection';
import { GrammarInLine } from '../../Learn/GrammarInLine';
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
  sentenceCopyKey = null,
}: MeaningBoxProps) => {
  const { speak, stop, speaking, supported } = useSpeech();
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
  const speechText = useMemo(
    () => romajiedData[0]?.romajied.map((token) => token.origin).join('') || meaning,
    [meaning, romajiedData],
  );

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

  const handleSpeak = useCallback(() => {
    if (speaking) {
      stop();
    } else {
      speak(speechText, { lang, voice: selectedVoice });
    }
  }, [lang, selectedVoice, speak, speaking, speechText, stop]);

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
            speechSupported={supported}
            onSpeak={handleSpeak}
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
            <GrammarInLine tokens={contextTokens} term={meaning} translation={contextTranslation} onOpen={onOpenGrammar} />
        )}

        {showMeaning && meaningIndex === 0 && !meaningContent.userDictionary && !meaningContent.notFound && (
          <ConversationSection lang={displayLang} term={meaning} tokens={contextTokens} onNavigate={handleNavigateToTerm} />
        )}

        {showMeaning && meaningIndex === 0 && (
          <CharacterSection key={lang + '/' + meaning} lang={displayLang} text={meaning} onLookup={handleNavigateToTerm} />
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
