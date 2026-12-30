import React, {memo} from "react";
import {CJKStyling} from "../../utils/CJKStyling";
import {PrimarySubtitle} from "./Subtitle";
import {useLiveCaptionSubtitle} from "./useLiveCaptionSubtitle";

interface LiveCaptionOverlayProps {
  caption: string;
  localVideo?: boolean;
  subtitleStyling: CJKStyling;
  lang: string;
  tokenizeMiteiru: (text: string) => Promise<any[]>;
  setMeaning: (newMeaning: string) => void;
  getLearningStateClass?: (newMeaning: string) => string;
  changeLearningState?: (newMeaning: string) => void;
  setExternalContent?: (content: any[]) => void;
  setRubyCopyContent: any;
}

// The fixed subtitle box grows until it reaches the player controls. Only
// compact it on actual overflow, then keep the size steady across phrases.
function watchCaptionHeight(host: HTMLDivElement | null) {
  const box = host?.firstElementChild;
  if (!host || !box) return;
  const observer = new ResizeObserver(() => {
    if (box.scrollHeight <= box.clientHeight) return;
    observer.disconnect();
    host.dataset.compact = "";
  });
  const reset = () => {
    delete host.dataset.compact;
    observer.observe(box);
  };
  reset();
  window.addEventListener("resize", reset);
  return () => {
    observer.disconnect();
    window.removeEventListener("resize", reset);
  };
}

export const LiveCaptionOverlay = memo(({
  caption,
  localVideo,
  subtitleStyling,
  lang,
  tokenizeMiteiru,
  setMeaning,
  getLearningStateClass,
  changeLearningState,
  setExternalContent,
  setRubyCopyContent
}: LiveCaptionOverlayProps) => {
  const liveSubtitle = useLiveCaptionSubtitle(caption, lang, tokenizeMiteiru);

  if (!caption || liveSubtitle.lines.length === 0) return null;

  const overlay = (
    <PrimarySubtitle
      currentTime={0}
      subtitle={liveSubtitle}
      shift={0}
      setMeaning={setMeaning}
      subtitleStyling={subtitleStyling}
      getLearningStateClass={getLearningStateClass}
      changeLearningState={changeLearningState}
      setExternalContent={setExternalContent}
      setRubyCopyContent={setRubyCopyContent}
    />
  );
  if (!localVideo) return overlay;

  const offset = subtitleStyling.positionFromTop ? "--caption-top" : "--caption-bottom";
  return <div className="contents local-video-caption" ref={watchCaptionHeight}
    data-bottom={!subtitleStyling.positionFromTop || undefined}
    style={{[offset]: subtitleStyling.position} as React.CSSProperties}>
    {overlay}
  </div>;
});

LiveCaptionOverlay.displayName = "LiveCaptionOverlay";
