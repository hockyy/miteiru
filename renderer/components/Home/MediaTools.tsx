import React from 'react';
import {ExternalLink, FolderOpen, RefreshCw} from 'lucide-react';
import {capabilityRows, ffmpegSetupHint, TOOLS_WITHOUT_NOTE, ytDlpSetupSteps} from '../../utils/toolSetup';
import {Button} from '../Utils/Button';

export interface MediaToolsProps {
  toolsCheckInProgress: boolean;
  toolsCheckDetails?: Record<string, {available: boolean; isInternal?: boolean}>;
  isDownloading: string | false;
  onRefreshTools: () => void;
  onOpenToolsFolder: () => void;
  onDownloadTool: (toolName: string) => void;
}

/** Both entry points use Home's tool check. The download links open the publisher's site. */
export function MediaTools({toolsCheckInProgress, toolsCheckDetails, isDownloading, onRefreshTools,
  onOpenToolsFolder, onDownloadTool}: MediaToolsProps) {
  const platform = typeof window === 'undefined' ? '' : window.miteiru?.platform ?? '';
  const rows = capabilityRows(toolsCheckDetails);
  return <div className="space-y-2 text-xs text-slate-600">
    <p>{TOOLS_WITHOUT_NOTE}</p>
    <ul className="divide-y divide-blue-100 rounded-xl border border-blue-100 bg-white">
      {rows.map(row => (
        <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
          <div>
            <b className="text-sm text-blue-950">{row.title}</b>
            <p>{row.needs} · {toolsCheckDetails ? row.found ? 'Found' : 'Not found' : toolsCheckInProgress ? 'Checking…' : 'Not checked'}</p>
          </div>
          {toolsCheckDetails && !row.found && (
            <Button type="secondary" size="small" disabled={!!isDownloading} onPress={() => onDownloadTool(row.getTool)}>
              <ExternalLink size={14} aria-hidden="true"/>
              {isDownloading === row.getTool ? 'Opening…' : `Get ${row.getTool === 'ffmpeg' ? 'FFmpeg' : 'yt-dlp'}`}
            </Button>
          )}
        </li>
      ))}
    </ul>
    {toolsCheckDetails && !rows[0].found && ytDlpSetupSteps(platform).map(step => <p key={step}>{step}</p>)}
    {toolsCheckDetails && !rows[1].found && <p>{ffmpegSetupHint(platform)}</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="secondary" size="small" onPress={onOpenToolsFolder}>
        <FolderOpen size={14} aria-hidden="true"/>Open tools folder
      </Button>
      <Button type="secondary" size="small" disabled={toolsCheckInProgress} onPress={onRefreshTools}>
        <RefreshCw size={14} aria-hidden="true"/>{toolsCheckInProgress ? 'Checking…' : 'Check again'}
      </Button>
    </div>
  </div>;
}
