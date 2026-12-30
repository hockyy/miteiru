import {useEffect, useLayoutEffect, useState} from 'react';
import Router, {useRouter} from 'next/router';
import type {AppRequest} from '../../main/mcp/appRequests';
import {appControls, useAppControls} from './useAppControls';
import {useStoreData} from './useStoreData';

export const ASSISTANT_OPEN_VIDEO_EVENT = 'assistant:open-video';
const ask = (question: string) => window.confirm(question);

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
    return window.backend.on('assistant:control', async (payload: AppRequest) => {
      const {ticket} = payload;
      try {
        const snapshot = await appControls.handle(payload, ask, afterCommit);
        await window.backend.invoke('assistant:control-result', {ticket, snapshot});
      } catch (error) {
        const message = error instanceof Error ? error.message : 'The window could not complete this action.';
        await window.backend.invoke('assistant:control-result', {ticket, error: message});
      }
    });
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
