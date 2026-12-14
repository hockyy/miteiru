import {useEffect, useRef, useState} from "react";
import {mountYoutubeEmbed, type YoutubePlayer} from "../../utils/youtubePlayer";
import type {PlaybackClock} from "../../utils/playbackClock";

export default function YoutubeEmbed({source, muted, start, onReady, clock}: {
  source: {src: string};
  muted: boolean;
  start: number;
  onReady: (player: YoutubePlayer | null) => void;
  clock: PlaybackClock;
}) {
  const mount = useRef<HTMLDivElement>(null);
  const [failure, setFailure] = useState("");
  useEffect(() => {
    setFailure("");
    const dispose = mountYoutubeEmbed(mount.current, {
      source: source.src, muted, start, clock, onReady,
      onError: (error) => setFailure(error.message)
    });
    return () => {
      dispose();
      onReady(null);
    };
  }, [source, muted, start, clock, onReady]);
  return (
    <div className="video-container pointer-events-none z-0">
      <div className="video" ref={mount}/>
      {failure && (
        <div className="fixed inset-0 flex items-center justify-center bg-black/90 text-sm text-white" role="alert">
          {failure} Try another video or check yt-dlp in Settings &amp; tools.
        </div>
      )}
    </div>
  );
}
