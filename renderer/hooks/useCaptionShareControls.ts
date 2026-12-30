import {invoke} from '@tauri-apps/api/core';
import {useState} from 'react';
import {useAppControls} from './useAppControls';
import {CAPTION_TARGETS, type CaptionSharing, type CaptionShareOptions} from './useCaptionSharing';
import type {AppScope} from '../utils/appControls';

interface Diagnostic {
  ok: boolean;
  lines: number;
  reconnect: boolean;
  revoked: boolean;
  discoveryRecord: boolean;
  p50Us: number;
  p95Us: number;
}

async function check(operation: Promise<boolean>) {
  if (!await operation) throw new Error('Caption sharing could not finish. Check the Share window and inspect again.');
}

/** Deliberately whitelist every field. Pairing, credentials and captions stay outside MCP. */
export function captionShareScope(sharing: CaptionSharing, test: () => Promise<void>, report?: Diagnostic): AppScope {
  const {open, ready, busy, status, addresses, canTranslate} = sharing;
  const {active, localUrl, phoneUrl, obsUrl, subscribers, analysis, translationTarget} = status;
  const idle = ready && !busy;
  const nearby = open && idle && active && !!phoneUrl;
  const advertised = status.discovery === 'starting' || status.discovery === 'visible';
  // Supply the entire choice. A stale paid or remote option in the dialog cannot become an implicit default.
  const choices = (args: Record<string, any>): CaptionShareOptions => ({
    tailscaleIp: args.address === 'loopback' ? null : args.address,
    analysis: args.analysis === true, translationTarget: args.translate ?? null,
  });
  return {
    scope: 'captionShare',
    modal: open,
    dirty: active || busy ? 'Caption sharing is active or changing.' : undefined,
    state: {
      ready, open, active, busy: !!busy, protocol: 'SSE v1', analysis, translationTarget,
      subscribers, localUrl, phoneUrl, obsUrl, discovery: status.discovery, endedUnexpectedly: !!status.reason,
      ...(open && !active && {addresses, canTranslate}),
      ...(open && report && {test: report}),
    },
    actions: {
      manage: !open && active && {
        label: 'Manage the current caption sharing session.', run: () => sharing.setOpen(true),
      },
      close: open && idle && {
        label: 'Close sharing settings. This leaves an active share running.', run: () => sharing.setOpen(false),
      },
      refresh: open && idle && !active && {
        label: 'Check available Tailscale IPv4 addresses. No network changes.', run: sharing.refresh,
      },
      test: open && idle && !active && {
        label: 'Check synthetic captions and iPhone discovery metadata. Loopback only, no LAN announcement or capture.', run: test,
      },
      start: open && idle && !active && {
        label: 'Ask to share captions for this session. Pair in the app. Does not start capture.',
        args: {
          address: {type: 'string', enum: ['loopback', ...addresses]},
          analysis: {type: 'boolean', optional: true},
          ...(canTranslate && {translate: {type: 'string' as const, enum: Object.keys(CAPTION_TARGETS), optional: true}}),
        },
        confirm: args => sharing.startPrompt(choices(args)), nativeDecision: 'always',
        run: args => check(sharing.start(choices(args))),
      },
      discover: nearby && !advertised && {
        label: 'Ask to make this Tailscale share discoverable to nearby iPhones for two minutes.',
        confirm: 'Make this PC discoverable for two minutes? Devices on the local network can see its Tailscale address and port. Only use this on a trusted network. Pairing is still required.',
        run: () => check(sharing.discovery(true, status.sessionId)),
      },
      hide: nearby && advertised && {
        label: 'End nearby discovery. Keep the current sharing session and paired viewers.',
        run: () => check(sharing.discovery(false, status.sessionId)),
      },
      revoke: idle && active && {
        label: 'Disconnect all viewers and invalidate pairing credentials.',
        confirm: 'Revoke all viewers and outstanding pairing codes? The listener will stay open.',
        run: () => check(sharing.revoke()),
      },
      stop: active && busy !== 'stop' && {
        label: 'Stop sharing and revoke access. Keep local captions running.',
        confirm: 'Stop caption sharing and disconnect all viewers?',
        run: () => check(sharing.stop()),
      },
    },
  };
}

export function useCaptionShareControls(sharing: CaptionSharing | undefined) {
  const [report, setReport] = useState<Diagnostic>();
  useAppControls(sharing ? captionShareScope(sharing, async () => {
    setReport(undefined);
    const result = await invoke<Diagnostic>('caption_share_test');
    if (!result.ok || !result.reconnect || !result.revoked || !result.discoveryRecord) throw new Error('Synthetic caption test failed.');
    const {ok, lines, reconnect, revoked, discoveryRecord, p50Us, p95Us} = result;
    setReport({ok, lines, reconnect, revoked, discoveryRecord, p50Us, p95Us});
  }, report) : null);
}
