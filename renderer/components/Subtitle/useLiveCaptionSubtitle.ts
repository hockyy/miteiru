import {useEffect, useState} from "react";
import {Line, SubtitleContainer} from "./DataStructures";
import {fillLineWithLearningContent, isLearningSubtitleLanguage, TokenizeMiteiru} from "./subtitleLanguageSupport";

const liveCaptionStartTime = 0;
const liveCaptionEndTime = 1000000;

function plainLiveCaption(caption: string, lang: string) {
  const subtitle = new SubtitleContainer();
  subtitle.language = lang;
  // Live text must match history even if the player strips bracketed cues from files.
  subtitle.lines.push(new Line(liveCaptionStartTime, liveCaptionEndTime, caption, false));
  return subtitle;
}

export const buildLiveCaptionSubtitle = async (
  caption: string,
  lang: string,
  tokenizeMiteiru: TokenizeMiteiru,
  current: () => boolean = () => true
) => {
  const subtitle = plainLiveCaption(caption, lang);
  const [line] = subtitle.lines;

  if (isLearningSubtitleLanguage(lang)) {
    // The general subtitle error reporter includes the line. Keep live speech out of logs.
    await fillLineWithLearningContent(line, lang, async text => {
      try {
        return await tokenizeMiteiru(text);
      } catch {
        return [];
      }
    }, subtitle.frequency, current);
    if (!line.content.length) line.content = caption;
  }

  return subtitle;
};

export const useLiveCaptionSubtitle = (
  caption: string,
  lang: string,
  tokenizeMiteiru: TokenizeMiteiru
) => {
  const [liveSubtitle, setLiveSubtitle] = useState(() => new SubtitleContainer(""));

  useEffect(() => {
    let cancelled = false;

    if (!caption) {
      setLiveSubtitle(new SubtitleContainer(""));
      return () => {
        cancelled = true;
      };
    }

    // Publish the words before the next refresh (100 ms minimum) if analysis is still pending.
    const fallback = setTimeout(() => setLiveSubtitle(plainLiveCaption(caption, lang)), 80);
    buildLiveCaptionSubtitle(caption, lang, tokenizeMiteiru, () => !cancelled)
    .then((subtitle) => {
      if (cancelled) return;
      clearTimeout(fallback);
      setLiveSubtitle(subtitle);
    })
    .catch(() => {
      if (cancelled) return;
      clearTimeout(fallback);
      setLiveSubtitle(plainLiveCaption(caption, lang));
    });

    return () => {
      cancelled = true;
      clearTimeout(fallback);
    };
  }, [caption, lang, tokenizeMiteiru]);

  return liveSubtitle;
};
