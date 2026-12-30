import type useLiveCaptions from './useLiveCaptions';
import {liveCaptionRefreshIntervals} from '../types/liveCaptions';
import {useAppControls} from './useAppControls';
import {FLOATING_FONT_OPTIONS, FLOATING_FONT_PRESETS, fontLabel} from '../utils/fonts';

/** Source selection, starting streams, and transcript contents stay with the learner. */
export function useCaptionControls(captions: ReturnType<typeof useLiveCaptions>, settings: boolean, inPlayer = false) {
  const {supported, running, starting, history, refreshIntervalMs, setRefreshIntervalMs, floatingFont} = captions;
  useAppControls(supported ? {
    scope: 'captions', modal: inPlayer && (settings || history.open) && 'captionPanel',
    dirty: running || starting ? 'Live captions are active and may stop on leaving this page.' : undefined,
    state: {
      status: captions.state, refreshIntervalMs,
      ...(settings && floatingFont && {font: fontLabel(floatingFont.value, FLOATING_FONT_OPTIONS)}),
      ...(history.open && {historyCount: history.entries.length}),
      capture: 'Choose the audio source and start captions in Miteiru.',
    },
    actions: {
      share: settings && captions.sharing && !captions.sharing.open && {
        label: 'Inspect phone and OBS sharing options. Opening settings leaves capture and sharing unchanged.',
        run: () => captions.sharing.setOpen(true),
      },
      font: settings && floatingFont && !floatingFont.failed && {
        label: 'Choose a built-in font for floating captions',
        args: {font: {type: 'string', enum: FLOATING_FONT_PRESETS.map(option => option.label)}},
        run: ({font}) => floatingFont.preset(font),
      },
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
