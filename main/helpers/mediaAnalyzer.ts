import {randomUUID} from 'node:crypto';
import {runCommand} from './runCommand';
import path from 'path';
import fs from 'fs/promises';
import os from 'os';
import {requireMediaTool} from '../handler/common/mediaTools';

/** File-name prefix of embedded subtitles extracted to the temp folder. */
const TEMP_SUBTITLE_PREFIX = 'miteiru_subtitle_';

interface MediaTrack {
  index: number;
  type: 'audio' | 'video' | 'subtitle';
  codec: string;
  language?: string;
  title?: string;
  default?: boolean;
}

interface MediaInfo {
  duration: number;
  audioTracks: MediaTrack[];
  subtitleTracks: MediaTrack[];
  videoTracks: MediaTrack[];
}

/** Rust dispatches by file signature and validates the selected track on the same file handle. */
export interface NativeSubtitleReader {
  tracks(filePath: string): Promise<MediaInfo | null>;
  /** A temporary file, or null if the container/track needs the external tool. */
  extract(filePath: string, streamIndex: number): Promise<string | null>;
}

let nativeReader: NativeSubtitleReader | null = null;

export const setNativeSubtitleReader = (reader: NativeSubtitleReader | null) => {
  nativeReader = reader;
};

export class MediaAnalyzer {
  static async analyzeFile(filePath: string): Promise<MediaInfo> {
    if (nativeReader) {
      try {
        const native = await nativeReader.tracks(filePath);
        if (native) return native;
      } catch (error) {
        console.warn('[media] native track reading failed, using ffprobe:', error);
      }
    }

    const command = await requireMediaTool('ffprobe');
    const {stdout} = await runCommand(command, [
      '-v', 'error', '-of', 'json', '-show_entries',
      'format=duration:stream=index,codec_type,codec_name:stream_tags=title,language:stream_disposition=default',
      '-i', filePath
    ], {captureTail: 4 * 1024 * 1024});
    try {
      return this.parseFFprobeOutput(JSON.parse(stdout));
    } catch (err) {
      throw new Error(`Failed to parse ffprobe output: ${err.message}`);
    }
  }

  static async extractSubtitleNatively(filePath: string, streamIndex: number): Promise<string | null> {
    return nativeReader?.extract(filePath, streamIndex) ?? null;
  }

  /** The stream index includes video, audio and data, not just subtitle tracks. */
  static async extractSubtitle(
    inputPath: string,
    streamIndex: number,
    outputFormat: 'srt' | 'ass' | 'vtt' = 'srt'
  ): Promise<string> {
    const command = await requireMediaTool('ffmpeg');
    const outputPath = path.join(os.tmpdir(), `${TEMP_SUBTITLE_PREFIX}${randomUUID()}_${streamIndex}.${outputFormat}`);
    try {
      await runCommand(command, [
        '-nostdin', '-v', 'error', '-i', inputPath, '-map', `0:${streamIndex}`,
        '-c:s', outputFormat === 'vtt' ? 'webvtt' : outputFormat, '-n', outputPath
      ], {captureTail: 4096});
      return outputPath;
    } catch (error) {
      await fs.unlink(outputPath).catch(() => undefined);
      throw error;
    }
  }

  /**
   * Get available subtitle formats for a track
   */
  static getSubtitleFormat(codec: string): 'srt' | 'ass' | 'vtt' {
    switch (codec.toLowerCase()) {
      case 'ass':
      case 'ssa':
        return 'ass';
      case 'webvtt':
        return 'vtt';
      default:
        return 'srt';
    }
  }

  /**
   * Clean up temporary subtitle files
   */
  static isTempSubtitlePath(filePath: unknown): boolean {
    if (typeof filePath !== 'string' || filePath === '') return false;
    const resolved = path.resolve(filePath);
    return path.dirname(resolved) === path.resolve(os.tmpdir())
      && path.basename(resolved).startsWith(TEMP_SUBTITLE_PREFIX);
  }

  static async cleanupTempFile(filePath: string): Promise<void> {
    try {
      await fs.unlink(filePath);
    } catch (error) {
      console.warn(`Failed to cleanup temp file ${filePath}:`, error);
    }
  }

  private static parseFFprobeOutput(data: any): MediaInfo {
    const streams = data.streams || [];
    const format = data.format || {};
    const audioTracks: MediaTrack[] = [];
    const subtitleTracks: MediaTrack[] = [];
    const videoTracks: MediaTrack[] = [];

    for (const stream of streams) {
      const tracks = stream.codec_type === 'audio' ? audioTracks
        : stream.codec_type === 'subtitle' ? subtitleTracks
        : stream.codec_type === 'video' ? videoTracks : null;
      tracks?.push({
        index: stream.index,
        type: stream.codec_type,
        codec: stream.codec_name,
        language: stream.tags?.language,
        title: stream.tags?.title,
        default: stream.disposition?.default === 1
      });
    }

    return {
      duration: parseFloat(format.duration) || 0,
      audioTracks,
      subtitleTracks,
      videoTracks
    };
  }
}
