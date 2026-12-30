import React, { useEffect, useState } from 'react';
import { Button } from '../Utils/Button';
import { FontPicker } from '../Utils/FontPicker';
import { useAppFont } from '../../hooks/useAppFont';
import {useAppControls} from '../../hooks/useAppControls';
import { useStoreData } from '../../hooks/useStoreData';
import { useUpdateState } from '../../hooks/useUpdateState';
import { checkForUpdate, installUpdate, UPDATE_SETTING_KEY, updatesSupported, type UpdateState } from '../../platform/updates';
import { APP_FONT_OPTIONS } from '../../utils/fonts';
import { MITEIRU_PRIVACY_URL } from '../../utils/constants';
import { MediaTools, type MediaToolsProps } from './MediaTools';
import {capabilityRows} from '../../utils/toolSetup';
import {
  HOME_BODY,
  HOME_INNER_LABEL,
  HOME_INNER_PANEL,
  HOME_SECTION_LABEL,
  HOME_SHELL,
  HOME_STATUS_CHIP,
} from './homeMenuTheme';

const checkSymbol = ['❓', '✅', '🙃'] as const;

const StatusPill = ({
  symbol,
  message,
  variant = 'blue',
}: {
  symbol: string;
  message: string;
  variant?: 'blue' | 'green' | 'orange' | 'slate';
}) => {
  const variantClasses = {
    blue: 'bg-blue-50',
    green: 'bg-white',
    orange: 'bg-yellow-100',
    slate: 'bg-blue-50/80',
  };

  return (
    <div className={`${HOME_STATUS_CHIP} ${variantClasses[variant]}`}>
      <span>{symbol}</span>
      <span className="truncate">{message}</span>
    </div>
  );
};

interface HomeSystemPanelProps extends MediaToolsProps {
  /** Windows Live Captions can be used here (shown only where they can). */
  liveCaptionsSupported: boolean;
  toolsCheckOk: number;
  toolsCheckMessage: string;
  isRemovingCache: boolean;
  cacheCheckOk: number;
  cacheCheckMessage: string;
  showCacheStatus: boolean;
  onRemoveDictCaches: () => void;
  onApprovedClear: () => Promise<void>;
  languageBusy: boolean;
}

/** The interface font, for every screen. Subtitle fonts are set per subtitle in the video settings. */
const AppearancePanel = ({visible}: {visible: boolean}) => {
  const [open, setOpen] = useState(true);
  const [appFont, setAppFont, loaded] = useAppFont();
  const fonts = APP_FONT_OPTIONS.filter(option => !option.requires);
  useAppControls(visible ? {
    scope: 'appearance', state: {open, font: APP_FONT_OPTIONS.find(option => option.value === appFont)?.label},
    actions: {
      toggle: {label: 'Expand or collapse Appearance', run: () => setOpen(!open)},
      font: open && loaded && {
        label: 'Change the app font', args: {font: {type: 'string', enum: fonts.map(option => option.label)}},
        run: ({font}) => setAppFont(fonts.find(option => option.label === font)!.value)
      }
    }
  } : null);
  return (
    <details className={HOME_INNER_PANEL} open={open} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary className={`${HOME_INNER_LABEL} cursor-pointer rounded-t-2xl`}>Appearance</summary>
      <div className="space-y-2 bg-blue-50 px-3 py-2.5 text-sm text-blue-900">
        <div className="font-bold">Miteiru font</div>
        <FontPicker value={appFont} onChange={setAppFont} options={APP_FONT_OPTIONS} label="Miteiru font"
                    tone="light" sample="Aa あ 字"/>
        <p className="text-[11px] text-blue-800">Subtitle fonts are in the video settings (X), under Look.</p>
      </div>
    </details>
  );
};

const updateStatus = (state: UpdateState): string => {
  switch (state.kind) {
    case 'unsupported': return 'This copy of Miteiru does not update itself.';
    case 'checking': return 'Checking…';
    case 'current': return 'Miteiru is up to date.';
    case 'available': return `Miteiru ${state.version} is available.`;
    case 'downloading': return `Downloading Miteiru ${state.version}…`;
    case 'installing': return `Installing Miteiru ${state.version}…`;
    case 'error': return `Could not ${state.version ? 'install the update' : 'check for updates'}: ${state.message}`;
    default: return '';
  }
};

/** Updates from GitHub Releases (platform/updates.ts): the start-up check, and a manual one. */
const UpdatesPanel = ({visible}: {visible: boolean}) => {
  const [open, setOpen] = useState(false);
  const state = useUpdateState();
  const [checkOnStart, setCheckOnStart] = useStoreData<boolean>(UPDATE_SETTING_KEY, true);
  const [supported, setSupported] = useState<boolean | null>(null);
  useEffect(() => {
    updatesSupported().then(setSupported);
  }, []);
  const busy = state.kind === 'checking' || state.kind === 'downloading' || state.kind === 'installing';
  useAppControls(visible ? {
    scope: 'updates', state: {open, supported, status: state.kind, checkOnStart},
    actions: {
      toggle: {label: 'Expand or collapse Updates', run: () => setOpen(!open)},
      check: open && supported && !busy && {label: 'Check for updates', confirm: 'Check GitHub for Miteiru updates?', run: () => checkForUpdate()},
      onStart: open && supported && {
        label: 'Check for updates when Miteiru starts', args: {value: {type: 'boolean'}},
        confirm: 'Change whether Miteiru checks for updates on startup?', run: ({value}) => setCheckOnStart(value)
      }
    }
  } : null);
  return (
    <details className={HOME_INNER_PANEL} open={open} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary className={`${HOME_INNER_LABEL} cursor-pointer rounded-t-2xl`}>Updates</summary>
      <div className="space-y-2 bg-blue-50 px-3 py-2.5 text-sm text-blue-900">
        {supported === false ? (
          <p className="text-[12px] text-blue-800">{updateStatus({kind: 'unsupported'})} New versions are on GitHub.</p>
        ) : (
          <>
            <label className="flex items-center gap-2 font-semibold">
              <input type="checkbox" checked={checkOnStart} onChange={(event) => setCheckOnStart(event.target.checked)}/>
              Check for updates when Miteiru starts
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="secondary" size="small" disabled={busy || supported === null} onPress={() => checkForUpdate()}>
                Check now
              </Button>
              {state.kind === 'available' && (
                <Button size="small" onPress={() => installUpdate()}>Restart to update</Button>
              )}
            </div>
            {updateStatus(state) && <p className="break-words text-[12px] text-blue-800">{updateStatus(state)}</p>}
          </>
        )}
      </div>
    </details>
  );
};

export const HomeSystemPanel: React.FC<HomeSystemPanelProps> = ({
  liveCaptionsSupported,
  toolsCheckOk,
  toolsCheckMessage,
  isRemovingCache,
  cacheCheckOk,
  cacheCheckMessage,
  showCacheStatus,
  onRemoveDictCaches,
  onApprovedClear,
  languageBusy,
  ...mediaTools
}) => {
  const {toolsCheckDetails, toolsCheckInProgress} = mediaTools;
  const [open, setOpen] = useState(false);
  const [tools, setTools] = useState(false);
  const [troubleshooting, setTroubleshooting] = useState(false);
  useAppControls({
    scope: 'system', state: {open, tools, troubleshooting},
    actions: {
      open: !open && {label: 'Show Settings and tools', run: () => setOpen(true)},
      close: open && {label: 'Collapse Settings and tools', run: () => setOpen(false)},
      tools: open && {label: 'Expand or collapse Optional media tools', run: () => setTools(!tools)},
      checkTools: open && tools && !toolsCheckInProgress && {label: 'Check optional media tools', run: mediaTools.onRefreshTools},
      troubleshooting: open && {label: 'Expand or collapse Troubleshooting', run: () => setTroubleshooting(!troubleshooting)},
      clearCache: open && troubleshooting && !isRemovingCache && !languageBusy && {
        label: 'Clear old dictionary files', confirm: 'Remove old dictionary files? Your words and notes stay.',
        run: onApprovedClear
      }
    }
  });
  const rows = capabilityRows(toolsCheckDetails);
  const checked = Boolean(toolsCheckDetails);
  const allFound = checked && rows.every((row) => row.found);
  const toolsPillMessage = toolsCheckInProgress
    ? 'Checking tools…'
    : !checked
      ? toolsCheckMessage
      : allFound
        ? 'Optional media tools available'
        : 'Local playback ready';
  return (
  <details className={`${HOME_SHELL} group`} open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className={`${HOME_SECTION_LABEL} flex cursor-pointer list-none items-center justify-between gap-3 rounded-t-3xl [&::-webkit-details-marker]:hidden`}>
      <span>Settings &amp; tools</span>
      <span className="text-[11px] font-semibold normal-case tracking-normal text-blue-800 group-open:hidden">
        Font · Updates · YouTube and subtitle tools{liveCaptionsSupported ? ' · Live captions' : ''}
      </span>
      <span className="hidden text-[11px] font-semibold normal-case tracking-normal text-blue-800 group-open:inline">
        Collapse
      </span>
    </summary>

    <div className={`${HOME_BODY} bg-blue-100 pt-4`}>
      <div className="flex flex-wrap items-center gap-2">
        {liveCaptionsSupported && <StatusPill symbol="✅" message="Live captions available" variant="green" />}
        <StatusPill symbol={checkSymbol[checked && !toolsCheckInProgress ? 1 : toolsCheckOk]} message={toolsPillMessage} variant="blue" />
        {showCacheStatus && (
          <StatusPill symbol={checkSymbol[cacheCheckOk]} message={cacheCheckMessage} variant="slate" />
        )}
        <a href={MITEIRU_PRIVACY_URL} target="_blank" rel="noreferrer"
           className="ml-auto text-sm font-semibold text-blue-800 underline underline-offset-2 hover:text-blue-950">
          Privacy policy
        </a>
      </div>

      <AppearancePanel visible={open}/>

      <UpdatesPanel visible={open}/>

      <details className={HOME_INNER_PANEL} open={tools} onToggle={event => setTools(event.currentTarget.open)}>
        <summary className={`${HOME_INNER_LABEL} cursor-pointer rounded-t-2xl`}>Optional media tools</summary>
        <div className="px-3 py-2.5"><MediaTools {...mediaTools}/></div>
      </details>

      <details className={HOME_INNER_PANEL} open={troubleshooting} onToggle={event => setTroubleshooting(event.currentTarget.open)}>
        <summary className={`${HOME_INNER_LABEL} cursor-pointer rounded-t-2xl`}>Troubleshooting</summary>
        <div className="space-y-2 bg-blue-50 px-3 py-2.5 text-sm text-blue-900">
          <p className="text-[12px] text-blue-800">
            If a language will not load after an update, clearing old dictionary data can help.
            Your saved words and notes stay.
          </p>
          <Button type="secondary" size="small" disabled={isRemovingCache} onPress={onRemoveDictCaches}>
            {isRemovingCache ? 'Clearing…' : 'Clear old dictionary data'}
          </Button>
        </div>
      </details>
    </div>
  </details>
  );
};
