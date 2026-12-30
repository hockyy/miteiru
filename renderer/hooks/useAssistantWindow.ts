import {useEffect, useLayoutEffect, useState} from 'react';
import Router, {useRouter} from 'next/router';
import {getCurrentWindow} from '@tauri-apps/api/window';
import type {AppRequest} from '../../main/mcp/appRequests';
import {getUpdateState} from '../platform/updates';
import {appControls, useAppControls} from './useAppControls';
import {useStoreData} from './useStoreData';

export const ASSISTANT_OPEN_VIDEO_EVENT = 'assistant:open-video';
const ask = (question: string) => window.confirm(question);
const updating = () => ['downloading', 'installing'].includes(getUpdateState().kind);

/** One listener above the router survives page changes. The reply reads the next committed tree,
 * including a newly mounted page, even when the app is in the background (no animation frames). */
export function useAssistantWindow() {
  const router = useRouter();
  const view = router.pathname.slice(1);
  const [tips, , tipsReady, tipsFailed] = useStoreData('forecast.boxTips', false);
  const [dictionary, , dictionaryReady, dictionaryFailed] = useStoreData('userDictionary.enabled', false);
  useAppControls({
    scope: 'app', state: {view},
    playbackWarning: tips || dictionary || !tipsReady || !dictionaryReady || tipsFailed || dictionaryFailed
      ? 'Opening media may send subtitles to paid AI study tools. Continue?' : undefined,
    actions: {
      quit: typeof window !== 'undefined' && window.miteiru?.platform === 'win32' && {
        label: 'Close idle Miteiru only when the learner asks. Never discards work. Verify disconnection after the reply.',
        idleOnly: true,
        run: async () => {
          if (updating()) throw new Error('An app update is in progress.');
          try {
            if (!await window.backend.invoke('app:prepare-quit')) throw new Error();
          } catch {
            throw new Error('Could not verify saved data. Miteiru will stay open.');
          }
        },
      },
      home: view !== 'home' && {
        label: 'Return to Home to choose a language or another activity', leavesPage: true,
        run: async () => {
          if (!await router.push('/home')) throw new Error('Navigation was cancelled.');
        }
      }
    }
  });

  const [committed, setCommitted] = useState<(() => void) | null>(null);
  useLayoutEffect(() => { committed?.(); }, [committed]);
  useEffect(() => {
    if (!window.backend) return;
    const afterCommit = () => new Promise<void>(resolve => setCommitted(() => resolve));
    let closeTimer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = window.backend.on('assistant:control', async (payload: AppRequest) => {
      const {ticket} = payload;
      try {
        if (payload.action || payload.unsaveCount) clearTimeout(closeTimer);
        const quit = payload.action?.id === 'app.quit';
        const before = quit && appControls.idleWindow();
        const snapshot = await appControls.handle(payload, ask, afterCommit);
        if (quit && (!before || before !== appControls.idleWindow() || updating() || Date.now() >= payload.expires)) {
          throw new Error('Miteiru is no longer idle. Inspect the window again.');
        }
        await window.backend.invoke('assistant:control-result', {
          ticket, snapshot: quit ? {...snapshot, closeRequested: true} : snapshot,
        });
        // Let the worker return the MCP reply before requesting the normal, cancellable window close.
        // An intervening edit, navigation, dialog, active save or new action cancels shutdown.
        if (quit) closeTimer = setTimeout(async () => {
          if (updating() || Date.now() >= payload.expires || before !== appControls.idleWindow()) return;
          try {
            if (await window.backend.invoke('app:prepare-quit') && !updating()
              && Date.now() < payload.expires && before === appControls.idleWindow()) {
              await getCurrentWindow().close();
            }
          } catch { /* Keep the window open on any save or close failure. */ }
        }, 250);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'The window could not complete this action.';
        await window.backend.invoke('assistant:control-result', {ticket, error: message});
      }
    });
    return () => { clearTimeout(closeTimer); unsubscribe(); };
  }, []);

  useEffect(() => {
    if (!window.backend) return;
    return window.backend.on(ASSISTANT_OPEN_VIDEO_EVENT, async () => {
      if (Router.pathname === '/video') return; // The mounted player checks before taking it.
      const ticket = await window.backend.invoke('assistant:pending-video');
      if (!ticket || Router.pathname === '/video') return;
      if (!appControls.canOpenVideo(ask) || !await Router.push('/video').catch(() => false)) {
        await window.backend.invoke('assistant:decline-open-request', ticket);
      }
    });
  }, []);
}
