import React from "react";
import {PrimarySubtitle, SecondarySubtitle} from "./Subtitle";
import {ScrollingLyrics} from "./ScrollingLyrics";
import {AssSubtitle} from "./AssSubtitle";
import {SubtitleContainer} from "./DataStructures";
import {CJKStyling} from "../../utils/CJKStyling";
import {SubtitleMode} from "../../utils/utils";
import type {PlaybackClock} from "../../utils/playbackClock";
import {hasEnglishTranslation, type EnglishLookup} from "../../utils/englishDefinitions";

interface SubtitleDisplayProps {
  videoPath?: string;
  // Primary subtitle props
  showPrimarySub: boolean;
  setMeaning: (newMeaning: string) => void;
  clock: PlaybackClock;
  primarySub: SubtitleContainer;
  primaryShift: number;
  primaryStyling: CJKStyling;
  getLearningStateClass?: (newMeaning: string) => string;
  changeLearningState?: (newMeaning: string) => void;
  setExternalContent?: (content: any[] | string) => void;
  setRubyCopyContent: any;

  // Secondary subtitle props
  showSecondarySub: boolean;
  secondarySub: SubtitleContainer;
  secondaryShift: number;
  secondaryStyling: CJKStyling;
  onEnglishWord?: EnglishLookup;

  // Mode
  subtitleMode: SubtitleMode;
}

export const SubtitleDisplay = ({
  videoPath,
  // Primary props
  showPrimarySub,
  setMeaning,
  clock,
  primarySub,
  primaryShift,
  primaryStyling,
  getLearningStateClass,
  changeLearningState,
  setExternalContent,
  setRubyCopyContent,

  // Secondary props
  showSecondarySub,
  secondarySub,
  secondaryShift,
  secondaryStyling,
  onEnglishWord,

  // Mode
  subtitleMode
}: SubtitleDisplayProps) => {
  const englishLookup = React.useMemo(() =>
    onEnglishWord && showSecondarySub && hasEnglishTranslation(secondarySub.path, secondarySub.lines)
      ? onEnglishWord : undefined, [onEnglishWord, showSecondarySub, secondarySub]);

  // Karaoke mode: only show scrolling lyrics, no secondary subtitle
  if (subtitleMode === SubtitleMode.Karaoke) {
    return (
      <>
        {showPrimarySub && (
          <ScrollingLyrics
            clock={clock}
            subtitle={primarySub}
            shift={primaryShift}
            setMeaning={setMeaning}
            subtitleStyling={primaryStyling}
            changeLearningState={changeLearningState}
            getLearningStateClass={getLearningStateClass}
            setExternalContent={setExternalContent}
            setRubyCopyContent={setRubyCopyContent}
          />
        )}
      </>
    );
  }

  // Keep study-language actions separate from English translation lookups.
  const primaryAss = showPrimarySub && primarySub.ass ? primarySub : undefined;
  const secondaryAss = showSecondarySub && secondarySub.ass ? secondarySub : undefined;
  return (
    <>
      {(primaryAss || secondaryAss) && (
        <AssSubtitle videoPath={videoPath} clock={clock} primary={primaryAss} primaryShift={primaryShift}
          secondary={secondaryAss} secondaryShift={secondaryShift}
          onEnglishWord={englishLookup}
          setMeaning={setMeaning} changeLearningState={changeLearningState} getLearningStateClass={getLearningStateClass}
          setExternalContent={setExternalContent} setRubyCopyContent={setRubyCopyContent}
          showSpace={primaryStyling.showSpace}/>
      )}
      {showPrimarySub && !primaryAss && (
        <PrimarySubtitle
          setMeaning={setMeaning}
          clock={clock}
          subtitle={primarySub}
          shift={primaryShift}
          subtitleStyling={primaryStyling}
          getLearningStateClass={getLearningStateClass}
          changeLearningState={changeLearningState}
          setExternalContent={setExternalContent}
          setRubyCopyContent={setRubyCopyContent}
        />
      )}
      {showSecondarySub && !secondaryAss && (
        <SecondarySubtitle
          onEnglishWord={englishLookup}
          clock={clock}
          subtitle={secondarySub}
          shift={secondaryShift}
          subtitleStyling={secondaryStyling}
        />
      )}
    </>
  );
};
