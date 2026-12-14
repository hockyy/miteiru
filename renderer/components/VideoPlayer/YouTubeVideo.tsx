import {useEffect, useMemo, useState} from 'react';
import dynamic from 'next/dynamic';
import {NativeVideo} from './NativeVideo';
import {isTauri} from '../../utils/nativePlayer';
import {extractVideoId} from '../../utils/utils';
import type {PlaybackClock} from '../../utils/playbackClock';

// Defer the embed adapter and the YouTube API until native playback is unavailable.
const Loading = () => (
    <div className="pointer-events-none fixed inset-0 z-0 flex items-center justify-center text-sm font-semibold text-white/70">
      Loading from YouTube…
    </div>
);
const YoutubeEmbed = dynamic(() => import('./YoutubeEmbed'), {
  ssr: false,
  loading: ({error}) => {
    if (error) throw error;
    return <Loading/>;
  }
});

type Stream = { url: string; headers: Record<string, string> };
type Mode =
  | { kind: 'resolving' }
  | { kind: 'native'; stream: Stream }
  /** `start`: where mpv had got to when it failed, so the embed carries on from there. */
  | { kind: 'embed'; start: number };

/** How long yt-dlp gets to find the streams before the embed plays the video instead. */
const RESOLVE_TIMEOUT_MS = 30_000;

/** The streams yt-dlp finds for a YouTube link (main/helpers/youtubeStream.ts), or null. */
const resolveStream = async (url: string): Promise<Stream | null> => {
  const videoId = extractVideoId(url);
  if (!videoId || !isTauri()) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), RESOLVE_TIMEOUT_MS);
  });
  try {
    const result = await Promise.race([window.backend.invoke('resolveYoutubeStream', videoId), timeout]) as
      { ok: boolean; url?: string; headers?: Record<string, string> } | null;
    return result?.ok && result.url ? {url: result.url, headers: result.headers ?? {}} : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

/**
 * A YouTube video. In the desktop shell, yt-dlp finds its streams and mpv plays them like a local
 * file: hardware decoding, Miteiru's own subtitles, and none of the embed's limits (videos that
 * refuse embedding, YouTube's captions over Miteiru's). Without yt-dlp, or when it or the stream
 * fails, the YouTube embed plays the video instead.
 */
export const YouTubeVideo = ({options, onReady, clock}: { options: any; onReady: (player: any) => void; clock: PlaybackClock }) => {
  // The source object is new on every open, so opening the same link again looks up its streams again.
  const source = options.sources[0];
  const url: string = source.src;
  const [mode, setMode] = useState<Mode>({kind: 'resolving'});

  useEffect(() => {
    let cancelled = false;
    setMode({kind: 'resolving'});
    resolveStream(url).then((stream) => {
      if (!cancelled) setMode(stream ? {kind: 'native', stream} : {kind: 'embed', start: 0});
    });
    return () => {
      cancelled = true;
    };
  }, [source, url]);

  const modeOptions = useMemo(() => {
    if (mode.kind === 'native') {
      return {...options, sources: [{...options.sources[0], path: mode.stream.url, httpHeaders: mode.stream.headers}]};
    }
    return options;
  }, [mode, options]);

  if (mode.kind === 'resolving') return <Loading/>;
  if (mode.kind === 'native') {
    return (
        <NativeVideo options={modeOptions} onReady={onReady} clock={clock}
                     onError={(seconds) => setMode({kind: 'embed', start: Math.floor(seconds)})}/>
    );
  }
  return <YoutubeEmbed source={source} muted={options.muted} start={mode.start} onReady={onReady} clock={clock}/>;
};

export default YouTubeVideo;
