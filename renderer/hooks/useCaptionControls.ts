import type useLiveCaptions from './useLiveCaptions';
import {liveCaptionRefreshIntervals} from '../types/liveCaptions';
import {useAppControls} from './useAppControls';

/** Source selection, starting streams, and transcript contents stay with the learner. */
export function useCaptionControls(captions: ReturnType<typeof useLiveCaptions>, settings: boolean, inPlayer = false) {
  const {supported, running, starting, history, refreshIntervalMs, setRefreshIntervalMs} = captions;
  useAppControls(supported ? {
    scope: 'captions', modal: inPlayer && (settings || history.open) && 'captionPanel',
    dirty: running || starting ? 'Live captions are active and may stop on leaving this page.' : undefined,
    state: {
      status: captions.state, refreshIntervalMs,
      ...(history.open && {historyCount: history.entries.length}),
      capture: 'Choose the audio source and start captions in Miteiru.',
    },
    actions: {
      refresh: settings && {
        label: 'Set caption refresh interval in milliseconds',
        args: {ms: {type: 'string', enum: liveCaptionRefreshIntervals.map(String)}},
        run: ({ms}) => setRefreshIntervalMs(Number(ms)),
      },
      stop: running && !starting && {
        label: 'Stop live captions', confirm: 'Stop the current live captions session?', run: captions.toggle
      }
    }
  } : null);
}
