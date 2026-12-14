import {ipcMain} from "../../../renderer/platform/backend/shims/desktop";
import {spawn} from "child_process";
import os from "os";
import path from "path";
import fs from "fs/promises";
import {findBestLanguageMatch} from "../../helpers/getSubtitles";
import {CAPTION_CODE, compactCaptionMap, listYoutubeCaptionTracks} from "../../helpers/youtubeCaptions";
import {downloadYoutubeCaption} from "../../helpers/youtubeCaptionDownload";
import {parseSubtitleCues} from "../../helpers/subtitleParser";
import {requireMediaTool} from "./mediaTools";
import {YOUTUBE_STREAM_FORMAT_ARGS, youtubeStreamSource} from "../../helpers/youtubeStream";

// YouTube video ids and subtitle language codes (en, en-US, zh-Hant, ja-orig, ...).
const YOUTUBE_VIDEO_ID = /^[A-Za-z0-9_-]{6,20}$/;
const SUBTITLE_LANGUAGE = CAPTION_CODE;

// What went wrong, from yt-dlp's stderr: its last ERROR: line, not the whole dump.
const ytDlpErrorMessage = (stderr: string, code: number | null) => {
  const lines = stderr.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const message = [...lines].reverse().find((line) => line.startsWith("ERROR:")) ?? lines[lines.length - 1];
  return message ? message.replace(/^ERROR:\s*/, "") : `yt-dlp exited with code ${code}`;
};

const YT_DLP_TIMEOUT_MS = 120_000;

export const runYtDlp = (ytDlpPath: string, args: string[], timeoutMs = YT_DLP_TIMEOUT_MS) => new Promise<string>((resolve, reject) => {
  const child = spawn(ytDlpPath, args);
  // Stream the UTF-8 decode. Do not retain both the byte chunks and a concatenated copy.
  let stdout = "";
  let stderr = "";

  // A stalled yt-dlp would otherwise leave the subtitle picker loading forever.
  const timer = setTimeout(() => {
    child.kill();
    reject(new Error(`yt-dlp did not finish within ${Math.round(timeoutMs / 1000)} seconds.`));
  }, timeoutMs);

  child.stdout.setEncoding("utf8").on("data", (data) => { stdout += data; });
  child.stderr.setEncoding("utf8").on("data", (data) => { stderr = (stderr + data).slice(-8192); });
  child.on("error", (err) => {
    clearTimeout(timer);
    reject(new Error(`Failed to run yt-dlp: ${err.message}`));
  });
  child.on("close", (code) => {
    clearTimeout(timer);
    if (code === 0) {
      resolve(stdout);
    } else {
      reject(new Error(ytDlpErrorMessage(stderr, code)));
    }
  });
});

// Restrict yt-dlp's output before it crosses process and worker boundaries. A full
// description also contains every unused quality, thumbnail, chapter and fragment.
const CAPTION_INFO_FIELDS = [
  "title", "channel", "uploader", "duration", "upload_date", "view_count", "live_status",
  "subtitles", "automatic_captions", "http_headers"
];
const STREAM_INFO_FIELDS = [...CAPTION_INFO_FIELDS, "url", "is_live", "requested_formats"];
const printFields = (fields: string[]) => ["--simulate", "--print", `%(.{${fields.join(",")}})j`];
const MAX_STREAM_INFOS = 8;

function readVideoInfo(output: string) {
  try {
    const info = JSON.parse(output);
    if (!info || typeof info !== "object" || Array.isArray(info)) throw new Error();
    info.subtitles = compactCaptionMap(info.subtitles);
    info.automatic_captions = compactCaptionMap(info.automatic_captions);
    if (Array.isArray(info.requested_formats)) {
      info.requested_formats = info.requested_formats.map(({url, http_headers}) => ({url, http_headers}));
    }
    return info;
  } catch {
    throw new Error("yt-dlp returned video data that could not be read.");
  }
}

/** Playback, the language picker and the title share one lookup and the same signed URLs. */
const INFO_LIFETIME_MS = 20 * 60_000;
const youtubeInfoCache = new Map<string, { at: number; info: Promise<any> }>();

export const youtubeInfo = (videoID: string): Promise<any> => {
  const now = Date.now();
  const cached = youtubeInfoCache.get(videoID);
  if (cached && now - cached.at < INFO_LIFETIME_MS) return cached.info;
  // Bound the cache even when quickly opening many different videos.
  for (const [id, entry] of youtubeInfoCache) {
    if (now - entry.at >= INFO_LIFETIME_MS) youtubeInfoCache.delete(id);
  }
  while (youtubeInfoCache.size >= MAX_STREAM_INFOS) youtubeInfoCache.delete(youtubeInfoCache.keys().next().value);
  const info = (async () => {
    const ytDlpPath = await requireMediaTool("yt-dlp");
    const output = await runYtDlp(ytDlpPath, [
      ...printFields(STREAM_INFO_FIELDS),
      "--no-playlist",
      "--no-warnings",
      ...YOUTUBE_STREAM_FORMAT_ARGS,
      `https://www.youtube.com/watch?v=${videoID}`
    ]);
    return readVideoInfo(output);
  })();
  youtubeInfoCache.set(videoID, {at: now, info});
  // A failed run is not kept, so the next try runs yt-dlp again.
  info.catch(() => {
    if (youtubeInfoCache.get(videoID)?.info === info) youtubeInfoCache.delete(videoID);
  });
  return info;
};

// What the AI assistant's tools (main/mcp) read of a description: its captions and what names the
// video, never its streams.
const captionInfoOf = (info: any) => Object.fromEntries(CAPTION_INFO_FIELDS.filter((key) => key in (info ?? {})).map((key) => [key, info[key]]));
const captionInfoCache = new Map<string, { at: number; info: Promise<any> }>();
const MAX_CAPTION_INFOS = 30;

/**
 * A video's description without its streams, for tools that look at many videos and play none (a
 * search checks up to 15): keeping each one's stream list for 20 minutes would hold tens of MB. A
 * full description already cached serves it. `timeoutMs` bounds a run this starts, so a stalled
 * check frees its place soon.
 */
export const youtubeCaptionInfo = (videoID: string, timeoutMs?: number): Promise<any> => {
  const now = Date.now();
  const full = youtubeInfoCache.get(videoID);
  if (full && now - full.at < INFO_LIFETIME_MS) return full.info.then(captionInfoOf);
  const cached = captionInfoCache.get(videoID);
  if (cached && now - cached.at < INFO_LIFETIME_MS) return cached.info;
  for (const [id, entry] of captionInfoCache) {
    if (now - entry.at >= INFO_LIFETIME_MS) captionInfoCache.delete(id);
  }
  // The oldest go first once there are too many (Map keeps insertion order).
  while (captionInfoCache.size >= MAX_CAPTION_INFOS) captionInfoCache.delete(captionInfoCache.keys().next().value);
  const info = (async () => {
    const ytDlpPath = await requireMediaTool("yt-dlp");
    const output = await runYtDlp(ytDlpPath, [
      ...printFields(CAPTION_INFO_FIELDS), "--no-playlist", "--no-warnings", `https://www.youtube.com/watch?v=${videoID}`
    ], timeoutMs);
    return readVideoInfo(output);
  })();
  captionInfoCache.set(videoID, {at: now, info});
  info.catch(() => {
    if (captionInfoCache.get(videoID)?.info === info) captionInfoCache.delete(videoID);
  });
  return info;
};

type DownloadedSubtitle = {filePath: string; language: string};
const subtitleDownloads = new Map<string, Promise<DownloadedSubtitle>>();
const subtitleFiles = new Map<string, {at: number; subtitle: DownloadedSubtitle}>();
const MAX_CACHED_SUBTITLE_FILES = 32;

/** `describe` gives the caption URLs: the full description by default, the caption-only one for the tools. */
export const downloadSubtitle = (videoID: string, lang: string, describe: (videoID: string) => Promise<any> = youtubeInfo): Promise<DownloadedSubtitle> => {
  const key = `${videoID}:${lang}`;
  const active = subtitleDownloads.get(key);
  if (active) return active;

  const download = (async () => {
    const now = Date.now();
    for (const [cachedKey, entry] of subtitleFiles) {
      if (now - entry.at >= INFO_LIFETIME_MS) subtitleFiles.delete(cachedKey);
    }
    const cached = subtitleFiles.get(key);
    if (cached) {
      try {
        await fs.access(cached.subtitle.filePath);
        return cached.subtitle;
      } catch {
        subtitleFiles.delete(key);
      }
    }

    const tempDirPath = await fs.mkdtemp(path.join(os.tmpdir(), "miteiru_youtube_"));
    const outputBase = path.join(tempDirPath, `${videoID}_${lang}`);
    try {
      let filePath: string | undefined;
      try {
        // The title lookup and language picker already extracted these signed URLs. A new yt-dlp
        // run per selected track repeats all player/manifest requests, especially costly on long videos.
        const caption = await downloadYoutubeCaption(await describe(videoID), lang);
        if (caption) {
          const captionPath = `${outputBase}.${caption.ext}`;
          await fs.writeFile(captionPath, caption.content, "utf8");
          filePath = captionPath;
        }
      } catch (error) {
        // Expired URLs or a caption-only HLS playlist still work through yt-dlp's downloader.
        console.warn(`[IPC] Retrying YouTube captions with yt-dlp for ${videoID} (${lang}):`, error.message);
      }

      if (!filePath) {
        const ytDlpPath = await requireMediaTool("yt-dlp");
        await runYtDlp(ytDlpPath, [
          "--write-subs", "--write-auto-subs",
          "--sub-langs", lang, "--sub-format", "vtt/srt",
          "--skip-download", "--no-playlist", "--no-warnings",
          "--socket-timeout", "15", "--retries", "1",
          "--output", outputBase, `https://youtube.com/watch?v=${videoID}`
        ]);
        const files = await fs.readdir(tempDirPath);
        const downloadedFile = files.find((file) => file.endsWith(".vtt")) ?? files.find((file) => file.endsWith(".srt"));
        if (!downloadedFile) throw new Error(`Could not find downloaded subtitle file for ${videoID} (${lang})`);
        filePath = path.join(tempDirPath, downloadedFile);
      }

      const subtitle = {filePath, language: lang};
      subtitleFiles.set(key, {at: Date.now(), subtitle});
      if (subtitleFiles.size > MAX_CACHED_SUBTITLE_FILES) subtitleFiles.delete(subtitleFiles.keys().next().value);
      return subtitle;
    } catch (error) {
      await fs.rm(tempDirPath, {recursive: true, force: true}).catch(() => undefined);
      throw error;
    }
  })();
  subtitleDownloads.set(key, download);
  download.finally(() => subtitleDownloads.delete(key)).catch(() => undefined);
  return download;
};

export function registerYoutubeHandlers() {
  // Where mpv plays a YouTube video from (main/helpers/youtubeStream.ts); {ok: false} sends the page
  // to the YouTube embed instead.
  ipcMain.handle("resolveYoutubeStream", async (_event, videoID) => {
    try {
      if (!YOUTUBE_VIDEO_ID.test(String(videoID))) throw new Error(`Invalid YouTube video id: ${videoID}`);
      return {ok: true, ...youtubeStreamSource(await youtubeInfo(String(videoID)))};
    } catch (error) {
      console.warn(`[IPC] resolveYoutubeStream: ${videoID} plays in the YouTube embed:`, error.message);
      return {ok: false, error: error.message};
    }
  });

  ipcMain.handle("getYoutubeSubtitleLanguages", async (event, videoID) => {
    console.log(`[IPC] getYoutubeSubtitleLanguages called for ${videoID}`);
    try {
      if (!YOUTUBE_VIDEO_ID.test(String(videoID))) throw new Error(`Invalid YouTube video id: ${videoID}`);
      const info = await youtubeInfo(String(videoID));
      const languages = listYoutubeCaptionTracks(info);

      console.log(`[IPC] Found ${languages.length} available subtitle languages for ${videoID}`);
      return {languages};
    } catch (error) {
      console.error(`[IPC] Error getting YouTube subtitle languages for ${videoID}:`, error);
      return {languages: [], error: error.message};
    }
  });

  ipcMain.handle("downloadYoutubeSubtitle", async (event, videoID, lang) => {
    console.log(`[IPC] downloadYoutubeSubtitle called for ${videoID} (${lang})`);
    try {
      if (!YOUTUBE_VIDEO_ID.test(String(videoID)) || !SUBTITLE_LANGUAGE.test(String(lang))) {
        throw new Error(`Invalid YouTube video id or language: ${videoID} (${lang})`);
      }
      return {success: true, ...await downloadSubtitle(String(videoID), String(lang))};
    } catch (error) {
      console.error(`[IPC] Error downloading YouTube subtitle for ${videoID} (${lang}):`, error);
      return {
        success: false,
        error: error.message
      };
    }
  });

  ipcMain.handle("getYoutubeSubtitle", async (event, videoID, lang) => {
    try {
      const language = String(lang ?? "ja");
      if (!YOUTUBE_VIDEO_ID.test(String(videoID)) || !SUBTITLE_LANGUAGE.test(language)) {
        throw new Error("Invalid YouTube video id or subtitle language.");
      }
      const info = await youtubeInfo(String(videoID));
      const availableLanguages = [...new Set([...Object.keys(info.subtitles ?? {}), ...Object.keys(info.automatic_captions ?? {})])]
        .filter((code) => code !== "live_chat");
      const bestMatch = findBestLanguageMatch(language, availableLanguages);
      if (!bestMatch) return [];
      const {filePath} = await downloadSubtitle(String(videoID), bestMatch);
      return parseSubtitleCues(await fs.readFile(filePath, "utf8"))
        .map((cue) => ({
          start: (cue.from / 1000).toFixed(3),
          dur: ((cue.to - cue.from) / 1000).toFixed(3),
          text: cue.text.replace(/<[^>]*>/g, "").trim()
        }))
        .filter((cue) => cue.text);
    } catch (error) {
      console.error("Error fetching subtitles:", error);
      return [];
    }
  });

  // From the yt-dlp run the player and the subtitle list share, so naming the video costs no extra run.
  ipcMain.handle("getYoutubeVideoTitle", async (_event, videoID: string) => {
    try {
      if (!YOUTUBE_VIDEO_ID.test(String(videoID))) return null;
      const {title} = await youtubeInfo(String(videoID));
      return typeof title === "string" && title ? title : null;
    } catch (error) {
      console.error(`[IPC] Error getting YouTube title for ${videoID}:`, error);
      return null;
    }
  });
}
