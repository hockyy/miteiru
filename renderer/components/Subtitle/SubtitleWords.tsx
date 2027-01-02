import React from "react";
import styled from "styled-components";
import {subtitlePhraseAt} from "../Meaning/relatedPhrases";
import type {CJKStyling} from "../../utils/CJKStyling";
import {videoConstants} from "../../utils/constants";
import {lookupHsk, type HskWords} from "../../utils/mandarinHsk";
import {mandarinSpokenTones} from "../../utils/mandarinTones";
import {getTextShadowFromStroke} from "../../utils/subtitleStroke";
import {ChineseSentence, JapaneseSentence} from "./Sentence";
import {getSubtitleTokenPresentation, wordSeparator} from "./subtitleLanguageSupport";
import {savedKey} from "../../../main/mcp/videoCoverage";

const PhraseButton = styled.button<{$style: CJKStyling}>`
  color: ${({$style}) => ($style.textMeaning ?? $style.text).color};
  -webkit-text-fill-color: currentColor;
  font-weight: ${({$style}) => ($style.textMeaning ?? $style.text).weight};
  text-shadow: ${({$style: {stroke}}) => getTextShadowFromStroke(stroke.width, stroke.color)};
  &:hover, &:focus-visible {
    color: ${({$style}) => ($style.textMeaning ?? $style.text).hoverColor};
    text-shadow: ${({$style: {stroke}}) => getTextShadowFromStroke(stroke.width, stroke.hoverColor)};
  }
`;

interface SubtitleWordsProps {
  tokens: any[];
  lang: string;
  hskWords: HskWords | null;
  meanings: readonly string[];
  setMeaning: (word: string) => void;
  subtitleStyling: CJKStyling;
  extraClass: string;
  getLearningStateClass?: (word: string) => string;
  changeLearningState?: (word: string) => void;
}

// Primary subtitles and scrolling lyrics use identical buttons. A phrase
// shares only the English row. Clicking or saving each word still works.
export function subtitleWords({tokens, lang, hskWords, meanings, setMeaning, subtitleStyling, extraClass,
  getLearningStateClass, changeLearningState}: SubtitleWordsProps) {
  const tones = lang === videoConstants.chineseLang && subtitleStyling.mandarinToneColors
    ? mandarinSpokenTones(tokens) : [];
  const separator = (i: number) => wordSeparator(tokens[i], Boolean(subtitleStyling.showSpace));
  const word = (i: number, sharedMeaning: boolean) => {
    const token = tokens[i];
    const Sentence = getSubtitleTokenPresentation(token).sentenceKind === "chinese" ? ChineseSentence : JapaneseSentence;
    return <Sentence
      origin={token.origin} separation={token.separation}
      basicForm={token.basicForm === "*" ? "" : token.basicForm}
      savedForm={savedKey(token, (form) => /^state[12]$/.test(getLearningStateClass?.(form) ?? ""))}
      spokenTones={tones[i]} hskLevel={lookupHsk(hskWords, token.origin)}
      extraClass={extraClass} subtitleStyling={subtitleStyling}
      wordMeaning={meanings[i] ?? ""} sharedMeaning={sharedMeaning}
      setMeaning={setMeaning} getLearningStateClass={getLearningStateClass} changeLearningState={changeLearningState}
    />;
  };
  const content: React.ReactNode[] = [];
  const limit = subtitleStyling.showMeaning && subtitleStyling.maximalMeaningLengthPerCharacter;
  for (let i = 0; i < tokens.length; i++) {
    const phrase = limit ? subtitlePhraseAt(lang, tokens, i, meanings, limit) : undefined;
    if (!phrase) {
      content.push(<React.Fragment key={i}>{word(i, false)}{separator(i)}</React.Fragment>);
      continue;
    }
    const end = i + phrase.parts!.length - 1;
    const buttons = phrase.parts!.map((_, j) => <React.Fragment key={i + j}>
      {word(i + j, true)}{i + j < end && separator(i + j)}
    </React.Fragment>);
    content.push(<React.Fragment key={i}>
      <ruby className={subtitleStyling.positionMeaningTop ? "ruby-over-reading" : "ruby-under-reading"}>
        <span className="ruby-reading-base">{buttons}</span>
        <rt className="internalMeaning unselectable">
          <PhraseButton type="button" $style={subtitleStyling} onClick={() => setMeaning(phrase.surface)}
            aria-label={phrase.surface + " · " + phrase.hint}>{phrase.hint}</PhraseButton>
        </rt>
      </ruby>{separator(end)}
    </React.Fragment>);
    i = end;
  }
  return content;
}
