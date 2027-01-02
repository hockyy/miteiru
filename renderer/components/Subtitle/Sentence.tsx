import {renderSubtitleHtml} from "../../utils/subtitleHtml";
import styled from "styled-components";
import { CJKStyling, defaultLearningColorStyling } from "../../utils/CJKStyling";
import { getTextShadowFromStroke } from "../../utils/subtitleStroke";
import React, { ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { isMixed, toRomaji } from "../../../main/language/wanakana"
import {mandarinToneColor, type MandarinTone} from "../../utils/mandarinTones";
import {hskUnderline, type HskLevel} from "../../utils/mandarinHsk";

export const writeClipboardText = (value: string) => {
  navigator.clipboard?.writeText(value).catch((error) => {
    console.warn('Failed to copy sentence text:', error);
  });
};

const strokeShadow = (width: string, color: string) => getTextShadowFromStroke(width, color);

const disableWebkitStroke = `
  -webkit-text-stroke-width: 0;
  -webkit-text-stroke-color: transparent;
`;

const rubyOverReadingClass = (...extra: string[]) =>
  ["ruby-over-reading", ...extra].filter(Boolean).join(" ");

/** Marks an annotation row that is switched on, so an empty one still keeps its height (globals.css). */
const reservedRow = (classes: string, rowOn?: boolean) => rowOn ? `${classes} ruby-row-reserved` : classes;

const meaningRubyClass = (positionMeaningTop?: boolean) =>
  positionMeaningTop ? "ruby-over-reading" : "ruby-under-reading";

const StyledSentence = styled.button<{ $subtitleStyling: CJKStyling }>`
  ${disableWebkitStroke}
  text-shadow: ${props => strokeShadow(props.$subtitleStyling.stroke.width, props.$subtitleStyling.stroke.color)};

  ruby, rt {
    ${disableWebkitStroke}
  }

  ruby {
    -webkit-text-fill-color: ${props => props.$subtitleStyling.text.color};
    ruby-align: center;
  }

  rt {
    text-align: center;
  }

  .state0 {
    -webkit-text-fill-color: ${() => defaultLearningColorStyling.learningColor[0].color};
  }

  .state1 {
    -webkit-text-fill-color: ${() => defaultLearningColorStyling.learningColor[1].color};
  }

  .state2 {
    -webkit-text-fill-color: ${() => defaultLearningColorStyling.learningColor[2].color};
  }

  .state3 {
    -webkit-text-fill-color: ${() => defaultLearningColorStyling.learningColor[3].color};
  }

  &:hover .state0 {
    -webkit-text-fill-color: ${() => defaultLearningColorStyling.learningColor[0].hoverColor};
  }

  &:hover .state1 {
    -webkit-text-fill-color: ${() => defaultLearningColorStyling.learningColor[1].hoverColor};
  }

  &:hover .state2 {
    -webkit-text-fill-color: ${() => defaultLearningColorStyling.learningColor[2].hoverColor};
  }

  &:hover .state3 {
    -webkit-text-fill-color: ${() => defaultLearningColorStyling.learningColor[3].hoverColor};
  }

  &:hover, &:hover ruby {
    -webkit-text-fill-color: ${props => props.$subtitleStyling.text.hoverColor};
    text-shadow: ${props => strokeShadow(props.$subtitleStyling.stroke.width, props.$subtitleStyling.stroke.hoverColor)};
  }

  &:hover rt.internalMeaning {
    -webkit-text-fill-color: ${props => props.$subtitleStyling.textMeaning?.hoverColor ?? props.$subtitleStyling.text.hoverColor};
    text-shadow: ${props => strokeShadow(props.$subtitleStyling.stroke.width, props.$subtitleStyling.stroke.hoverColor)};
  }
`

const StyledChineseSentence = styled.button<{ $subtitleStyling: CJKStyling }>`
  ${disableWebkitStroke}
  text-shadow: ${props => strokeShadow(props.$subtitleStyling.stroke.width, props.$subtitleStyling.stroke.color)};

  ruby, rt {
    ${disableWebkitStroke}
  }

  ruby {
    -webkit-text-fill-color: ${props => props.$subtitleStyling.text.color};
    ruby-align: center;
  }

  rt {
    text-align: center;
  }

  .state0 {
    -webkit-text-fill-color: ${() => defaultLearningColorStyling.learningColor[0].color};
  }

  .state1 {
    -webkit-text-fill-color: ${() => defaultLearningColorStyling.learningColor[1].color};
  }

  .state2 {
    -webkit-text-fill-color: ${() => defaultLearningColorStyling.learningColor[2].color};
  }

  .state3 {
    -webkit-text-fill-color: ${() => defaultLearningColorStyling.learningColor[3].color};
  }

  &:hover .state0 {
    -webkit-text-fill-color: ${() => defaultLearningColorStyling.learningColor[0].hoverColor};
  }

  &:hover .state1 {
    -webkit-text-fill-color: ${() => defaultLearningColorStyling.learningColor[1].hoverColor};
  }

  &:hover .state2 {
    -webkit-text-fill-color: ${() => defaultLearningColorStyling.learningColor[2].hoverColor};
  }

  &:hover .state3 {
    -webkit-text-fill-color: ${() => defaultLearningColorStyling.learningColor[3].hoverColor};
  }

  &:hover ruby, &:hover rt {
    -webkit-text-fill-color: ${props => props.$subtitleStyling.text.hoverColor};
    text-shadow: ${props => strokeShadow(props.$subtitleStyling.stroke.width, props.$subtitleStyling.stroke.hoverColor)};
  }

  &:hover .state0 {
    -webkit-text-fill-color: ${() => defaultLearningColorStyling.learningColor[0].hoverColor};
    text-shadow: ${props => strokeShadow(props.$subtitleStyling.stroke.width, props.$subtitleStyling.stroke.hoverColor)};
  }

  &:hover .state1 {
    -webkit-text-fill-color: ${() => defaultLearningColorStyling.learningColor[1].hoverColor};
    text-shadow: ${props => strokeShadow(props.$subtitleStyling.stroke.width, props.$subtitleStyling.stroke.hoverColor)};
  }

  &:hover .state2 {
    -webkit-text-fill-color: ${() => defaultLearningColorStyling.learningColor[2].hoverColor};
    text-shadow: ${props => strokeShadow(props.$subtitleStyling.stroke.width, props.$subtitleStyling.stroke.hoverColor)};
  }

  &:hover rt.internalMeaning {
    -webkit-text-fill-color: ${props => props.$subtitleStyling.textMeaning?.hoverColor ?? props.$subtitleStyling.text.hoverColor};
    text-shadow: ${props => strokeShadow(props.$subtitleStyling.stroke.width, props.$subtitleStyling.stroke.hoverColor)};
  }

`

interface SentenceParam {
  origin: string,
  setMeaning: any,
  separation?: any,
  extraClass: string,
  subtitleStyling: CJKStyling,
  wordMeaning?: string,
  /** A phrase spanning multiple buttons supplies the single meaning row. */
  sharedMeaning?: boolean,
  basicForm?: string,
  /** The form the word is saved under, when that isn't the basic form. */
  savedForm?: string,
  getLearningStateClass?: any,
  changeLearningState?: any,
  pinyin?: string[],
  reading?: string[],
  spokenTones?: (MandarinTone | null)[],
  hskLevel?: HskLevel | null
}

export const JapaneseSentence = ({
  origin,
  setMeaning,
  separation,
  extraClass,
  subtitleStyling,
  basicForm = '',
  wordMeaning = '',
  sharedMeaning = false,
  changeLearningState = () => '',
  getLearningStateClass = () => ''
}: SentenceParam) => {
  const [separationContent, setSeparationContent] = useState([]);
  const mixedOrigin = useMemo(() => isMixed(origin), [origin]);

  const [learningClassName, setLearningClassName] = useState('');
  useEffect(() => {
    if (!getLearningStateClass) return;
    setLearningClassName(() => {
      if (subtitleStyling.learning) return getLearningStateClass(basicForm || origin);
      return '';
    })
  }, [basicForm, origin, getLearningStateClass, subtitleStyling]);

  const handleChange = useCallback((pressedString) => {
    if (!pressedString) return;
    writeClipboardText(pressedString);
    setMeaning(pressedString)
  }, [setMeaning]);

  const handleClick = useCallback((e) => {
    handleChange(e.shiftKey ? origin : (basicForm || origin));
  }, [handleChange, origin, basicForm]);

  const handleRightClick = useCallback((e: React.MouseEvent) => {
    // Right-click saves the word; the webview's own menu would open on top of that.
    e.preventDefault();
    // Unknown words have no basic form; fall back to the surface form like left-click.
    changeLearningState(basicForm || origin);
  }, [changeLearningState, basicForm, origin]);

  useEffect(() => {
    setSeparationContent(() => {
      return separation.map((val, index) => {
        // Plain text only: these render inside an <rt>, and nested <rt>/<rp> is invalid HTML.
        const hiragana = val.hiragana ?? '';
        const romaji = val.romaji != '' ? val.romaji : toRomaji(val.main);
        const showHelp = val.isKanji || val.isMixed || mixedOrigin;
        const showRomaji = (val.isKana || showHelp);
        const showFurigana = ((val.isKana && subtitleStyling.showFuriganaOnKana) || showHelp);
        return <ruby className="ruby-under-reading" style={{
          rubyPosition: "under",
        }} key={index}>
          <ruby className={rubyOverReadingClass(learningClassName)}
            style={{ rubyPosition: "over" }}>
            {/* @ts-expect-error rb wtf eslint*/}
            <rb>{val.main}</rb>
            <rt className={"unselectable"}>{subtitleStyling.showFurigana && showFurigana && hiragana}</rt>
          </ruby>
          <rt className={reservedRow("unselectable", subtitleStyling.showRomaji)}>{subtitleStyling.showRomaji && showRomaji && romaji}</rt>
        </ruby>
      })
    })
  }, [separation, subtitleStyling, learningClassName, origin, mixedOrigin]);


  return <StyledSentence
    $subtitleStyling={subtitleStyling}
    className={extraClass}
    onClick={handleClick}
    onContextMenu={handleRightClick}>
    {sharedMeaning ? separationContent : <ruby className={meaningRubyClass(subtitleStyling.positionMeaningTop)} style={{
      rubyPosition: subtitleStyling.positionMeaningTop ? "over" : "under",
      WebkitTextFillColor: wordMeaning ? subtitleStyling.textMeaning.color : '',
    }}>
      {/* @ts-expect-error rb wtf eslint*/}
      <rb>{separationContent}</rb>
      <rt style={{ fontWeight: subtitleStyling.textMeaning.weight }}
        className={reservedRow("internalMeaning unselectable", subtitleStyling.showMeaning)}>{
          subtitleStyling.showMeaning
          && wordMeaning.length <= subtitleStyling.maximalMeaningLengthPerCharacter * origin.length
          && wordMeaning}</rt>

    </ruby>}
  </StyledSentence>
}

export const PlainSentence = ({ origin }) => {
  return <div>{renderSubtitleHtml(origin)}</div>
}

export const KanjiSentence = ({
  setMeaning,
  separation,
  extraClass,
  subtitleStyling,
}: SentenceParam) => {
  const handleChange = useCallback((newWord) => {
    writeClipboardText(newWord);
    setMeaning(newWord)
  }, [setMeaning]);
  return <>
    {separation.map((val, index) => {
      // A reading that repeats the kana under it (べる over べる, ちょっと over ちょっと) says nothing.
      const reading = val.hiragana && val.hiragana !== val.main ? val.hiragana : '';
      return <ruby className="ruby-over-reading" style={{
        rubyPosition: "over",
        WebkitTextFillColor: subtitleStyling.text.color,
      }} key={index}>
        <span className="ruby-reading-base">
          {Array.from(val.main).map((char, idx) => {
            return <StyledSentence
              key={idx}
              $subtitleStyling={subtitleStyling}
              className={extraClass}
              onClick={() => {
                handleChange(char)
              }}><>{char as ReactNode}</>
            </StyledSentence>
          })}
        </span>
        <rt className={"unselectable"}>{subtitleStyling.showFurigana ? reading : ''}</rt>
      </ruby>
    })}
  </>
}


export const HanziSentence = ({
  origin,
  setMeaning,
  extraClass,
  subtitleStyling,
  pinyin
}: SentenceParam) => {
  const handleChange = useCallback((newWord) => {
    writeClipboardText(newWord);
    setMeaning(newWord)
  }, [setMeaning]);
  return <>
    {Array.from(origin).map((val, index) => {
      return <StyledChineseSentence
        key={index}
        $subtitleStyling={subtitleStyling}
        className={extraClass}
        onClick={() => {
          handleChange(val)
        }}>
        <ruby className="ruby-over-reading" style={{ rubyPosition: "over" }}>
          {/* @ts-expect-error rb wtf eslint*/}
          <rb>{val}</rb>
          <rt className={"unselectable"}>{index < (pinyin ?? '').length ? pinyin[index] : ''}</rt>
        </ruby>
      </StyledChineseSentence>
    })}
  </>
}


export const ChineseSentence = ({
  origin,
  setMeaning,
  separation,
  extraClass,
  subtitleStyling,
  spokenTones,
  hskLevel,
  basicForm = '',
  savedForm = '',
  wordMeaning = '',
  sharedMeaning = false,
  changeLearningState = () => '',
  getLearningStateClass = () => ''
}: SentenceParam) => {
  // 左 typed for 咗 opens 咗, as 食べた opens 食べる. Shift-click opens what was typed.
  const word = basicForm || origin;
  const saved = savedForm || word;
  const handleChange = useCallback((pressedString) => {
    writeClipboardText(pressedString);
    setMeaning(pressedString)
  }, [setMeaning]);
  const [learningClassName, setLearningClassName] = useState('');
  const [separationContent, setSeparationContent] = useState([]);
  useEffect(() => {
    if (!getLearningStateClass) return;
    setLearningClassName(() => {
      if (subtitleStyling.learning) return getLearningStateClass(saved);
      return '';
    })
  }, [subtitleStyling, saved, getLearningStateClass]);

  const handleClick = useCallback((e: React.MouseEvent) => {
    handleChange(e.shiftKey ? origin : word);
  }, [handleChange, origin, word]);

  const handleRightClick = useCallback((e: React.MouseEvent) => {
    // Right-click saves the word; the webview's own menu would open on top of that.
    e.preventDefault();
    changeLearningState(saved);
  }, [changeLearningState, saved]);

  useEffect(() => {
    // Check if this is Vietnamese (no jyutping/pinyin but has separation)
    const isVietnamese = separation.length > 0 &&
      !separation.some(s => s.jyutping || s.pinyin);
    setSeparationContent(() => {
      const elements = [];

      separation.forEach((val, index) => {
        const tone = subtitleStyling.mandarinToneColors ? spokenTones?.[index] : null;
        const color = mandarinToneColor(tone, subtitleStyling.mandarinTonePalette);
        const target = subtitleStyling.mandarinToneTarget ?? 'both';
        const underline = subtitleStyling.mandarinHsk ? hskUnderline(hskLevel, subtitleStyling.mandarinHskAbove) : undefined;
        const hanziStyle = {...underline, ...(color && target !== 'pinyin' ? {WebkitTextFillColor: color} : {})};
        const pinyinStyle = color && target !== 'hanzi' ? {WebkitTextFillColor: color} : undefined;
        // Add the main ruby element
        elements.push(
          <ruby className={rubyOverReadingClass(learningClassName)}
            style={{
              rubyPosition: "over",
            }} key={`word-${index}`}>
            {/* @ts-expect-error rb wtf eslint*/}
            <rb style={hanziStyle} data-mandarin-tone={color && target !== 'pinyin' ? tone : undefined}>{val.main}</rb>
            <rt style={pinyinStyle} data-mandarin-tone={pinyinStyle ? tone : undefined}
                className="unselectable">{subtitleStyling.showFurigana && learningClassName !== 'state2' && (val.jyutping ?? val.pinyin)}</rt>
          </ruby>
        );

        // For Vietnamese, add a space ruby element between components (except after spaces or at the end)
        if (isVietnamese && index < separation.length - 1) {
          elements.push(
            <ruby key={`space-${index}`} style={{ fontSize: '0.8em' }}>
              {/* @ts-expect-error rb wtf eslint*/}
              <rb>{' '}</rb>
            </ruby>
          );
        }
      });

      return elements;
    });
  }, [separation, subtitleStyling, learningClassName, spokenTones, hskLevel])

  return <StyledChineseSentence
    $subtitleStyling={subtitleStyling}
    data-hsk-level={subtitleStyling.mandarinHsk && hskLevel !== undefined ? hskLevel ?? 'unlisted' : undefined}
    className={extraClass}
    onClick={handleClick}
    onContextMenu={handleRightClick}>
    {sharedMeaning ? separationContent : <ruby className={meaningRubyClass(subtitleStyling.positionMeaningTop)} style={{
      rubyPosition: subtitleStyling.positionMeaningTop ? "over" : "under",
      WebkitTextFillColor: wordMeaning ? subtitleStyling.textMeaning.color : '',
    }}>
      {/* @ts-expect-error rb wtf eslint*/}
      <rb>{separationContent}</rb>
      <rt style={{ fontWeight: subtitleStyling.textMeaning.weight }}
        className={reservedRow("internalMeaning unselectable", subtitleStyling.showMeaning || subtitleStyling.learning)}>{
          (subtitleStyling.showMeaning || learningClassName === 'state0' || learningClassName === 'state3')
          && wordMeaning.length <= subtitleStyling.maximalMeaningLengthPerCharacter * origin.length
          && wordMeaning}</rt>

    </ruby>}
  </StyledChineseSentence>
}


export const TokenLikeSentence = ({
  setMeaning,
  extraClass,
  subtitleStyling,
  reading,
  separation
}: SentenceParam) => {
  const handleChange = useCallback((newWord) => {
    writeClipboardText(newWord);
    setMeaning(newWord)
  }, [setMeaning]);
  // Todo: Add space between the ruby between the maps only if index not the last
  return <>
    {separation.map((val, index) => {
      return <StyledChineseSentence
        key={index}
        $subtitleStyling={subtitleStyling}
        className={extraClass}
        style={{ marginRight: index === separation.length - 1 ? 0 : '0.3em' }}
        onClick={() => {
          handleChange(val.main)
        }}>
        <ruby className="ruby-over-reading" style={{ rubyPosition: "over" }}>
          {/* @ts-expect-error rb wtf eslint*/}
          <rb>{val.main}</rb>
          <rt className={"unselectable"}>{index < (reading ?? '').length ? reading[index] : ''}</rt>
        </ruby>
      </StyledChineseSentence>
    })}
  </>
}
