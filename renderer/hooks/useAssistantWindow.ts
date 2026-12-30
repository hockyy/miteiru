import {useEffect, useLayoutEffect, useState, useSyncExternalStore} from 'react';
import Router, {useRouter} from 'next/router';
import {getCurrentWindow} from '@tauri-apps/api/window';
import type {AppRequest} from '../../main/mcp/appRequests';
import {getUpdateState} from '../platform/updates';
import {appControls, useAppControls} from './useAppControls';
import {useStoreData} from './useStoreData';
import {practiceWorkPending, subscribePracticeWork} from '../utils/privatePractice';
import {captionCloseState, guardPracticeClose, type CaptionCloseState} from '../utils/practiceCloseGuard';
import {measureSpeech} from './useReadAloud';

export const ASSISTANT_OPEN_VIDEO_EVENT = 'assistant:open-video';
// A hidden, disposable MCP test window has no learner to decide. Always decline.
const ask = (question: string) => window.__MITEIRU_MCP_TEST__ !== true && window.confirm(question);
const updating = () => ['downloading', 'installing'].includes(getUpdateState().kind);
const captionIdle = async () => captionCloseState(await window.miteiru.liveCaptions.getState()) === 'idle';

/** One listener above the router survives page changes. The reply reads the next committed tree,
 * including a newly mounted page, even when the app is in the background (no animation frames). */
export function useAssistantWindow() {
  const router = useRouter();
  const view = router.pathname.slice(1);
  const pending = useSyncExternalStore(subscribePracticeWork, practiceWorkPending, () => false);
  const [captions, setCaptions] = useState<CaptionCloseState>('unknown');
  const [speechTest, setSpeechTest] = useState<{lang: string; normal?: number; slow?: number; error?: string}>();
  useEffect(() => {
    if (window.miteiru?.platform !== 'win32' || !window.backend) return;
    const app = getCurrentWindow();
    let session: CaptionCloseState = 'unknown';
    return guardPracticeClose({
      listen: handler => app.listen('tauri://close-requested', handler),
      pending: () => practiceWorkPending() || appControls.hasUnsavedWork() || session === 'active' || session === 'history',
      subscribe: changed => {
        const work = subscribePracticeWork(changed);
        const drafts = appControls.onDraftChange(changed);
        let disposed = false;
        const read = (state: Parameters<typeof captionCloseState>[0]) => {
          if (disposed) return;
          session = captionCloseState(state);
          setCaptions(session);
          changed();
        };
        const live = window.miteiru.liveCaptions;
        const stop = live.onState(read);
        void live.getState().then(state => {
          if (session === 'unknown') read(state);
        }, () => { /* No safe quit until the next known state. */ });
        return () => { disposed = true; stop(); work(); drafts(); };
      },
      ask: () => ask('Closing Miteiru can lose unsaved work.'
        + (session === 'active' ? ' Live captions will stop and their session history will disappear.' : '')
        + (session === 'history' ? ' Caption history is only in memory and will disappear.' : '')
        + (practiceWorkPending() ? ' An OpenRouter exercise is unfinished or waiting to save. A request already sent may still cost money.' : '')
        + ' Close anyway?'),
      flush: async () => {
        if (!await window.backend.invoke('app:prepare-quit')) throw new Error('Could not verify saved data.');
      },
      close: () => app.close(),
      failed: () => window.alert('Could not verify safe closing. Keep Miteiru open until your work is saved.'),
    });
  }, []);
  const [tips, , tipsReady, tipsFailed] = useStoreData('forecast.boxTips', false);
  const [dictionary, , dictionaryReady, dictionaryFailed] = useStoreData('userDictionary.enabled', false);
  useAppControls({
    scope: 'app', state: {view, practicePending: pending, captionSession: captions, ...(speechTest && {speechTest})},
    playbackWarning: tips || dictionary || !tipsReady || !dictionaryReady || tipsFailed || dictionaryFailed
      ? 'Opening media may send subtitles to paid AI study tools. Continue?' : undefined,
    actions: {
      testSpeech: typeof window !== 'undefined' && window.__MITEIRU_MCP_TEST__ === true && {
        label: 'Decode a fixed synthetic phrase silently in the disposable Windows test profile.',
        args: {lang: {type: 'string', enum: ['ja', 'zh-CN', 'zh-TW', 'yue', 'vi']}},
        run: async ({lang}) => {
          try {
            const {normal, slow} = await measureSpeech(lang);
            setSpeechTest({lang, normal, slow});
          } catch (error) {
            setSpeechTest({lang, error: error instanceof Error && error.message === 'no-voice' ? 'no-voice' : 'failed'});
          }
        },
      },
      quit: !pending && captions === 'idle' && typeof window !== 'undefined' && window.miteiru?.platform === 'win32' && {
        label: 'Close idle Miteiru only when the learner asks. Never discards work. Verify disconnection after the reply.',
        idleOnly: true,
        run: async () => {
          if (updating()) throw new Error('An app update is in progress.');
          try {
            if (!await captionIdle() || !await window.backend.invoke('app:prepare-quit')) throw new Error();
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
          if (updating() || practiceWorkPending() || Date.now() >= payload.expires || before !== appControls.idleWindow()) return;
          try {
            if (await window.backend.invoke('app:prepare-quit') && await captionIdle() && !updating() && !practiceWorkPending()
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
