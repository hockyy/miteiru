import {useLayoutEffect, useRef, useState} from 'react';
import {canRead, lacksVoice, voiceLabels} from '../components/Learn/ReadAloud';
import type {AppControl} from '../utils/appControls';
import {appControls} from './useAppControls';
import {useReadAloud} from './useReadAloud';

interface SpokenTextInput {
  lang: string;
  text: string;
  active: boolean;
  captioning: boolean | null;
  what: 'sentence' | 'word';
  /** Extra warning for an assistant requesting a flashcard hint. */
  caution?: string;
  /** Practice rechecks Windows when the learner reopens a review. */
  refreshOnOpen?: boolean;
}

/** Share the same local player, privacy boundary and stop behavior across Read, Practice and lookups. */
export function useSpokenText({lang, text, active, captioning, what, caution, refreshOnOpen}: SpokenTextInput) {
  const enabled = active && captioning !== null;
  const speech = useReadAloud({lang, text, active: enabled, refreshOnOpen});
  const voices = speech.voices ?? [];
  const labels = voiceLabels(voices);
  const available = enabled && canRead(speech, text);
  const [check, setCheck] = useState<'' | 'checking' | 'missing'>('');
  const checkVoices = async () => {
    if (!enabled) return;
    setCheck(lacksVoice(speech) ? 'checking' : '');
    await speech.reloadVoices();
    setCheck('missing');
  };

  // A change to the warning invalidates an earlier click or decision, even on the same text.
  const captioned = useRef(captioning);
  useLayoutEffect(() => {
    if (captioning && !captioned.current) speech.stop();
    captioned.current = captioning;
  }, [captioning, speech.stop]);
  useLayoutEffect(() => enabled ? appControls.onModalOpen(speech.stop) : undefined, [enabled, speech.stop]);

  const warning = `Live captions may pick up the sound. If you’re sharing, viewers could see this ${what}.`;
  function play(slow: boolean) {
    if (available && captioning === captioned.current) void speech.listen(slow);
  }
  function listen(slow = false) {
    if (available && (!captioning || window.confirm(`${warning}\n\nRead it aloud?`))) play(slow);
  }

  const state = {
    speech: {available, speaking: speech.speaking, failed: !!speech.error, error: speech.error},
    ...(voices.length > 1 && {voice: labels[voices.findIndex(voice => voice.id === speech.voice)] ?? null}),
  };
  const actions: Record<'listen' | 'stop' | 'voice' | 'checkVoices', AppControl | false> = {
    listen: available && !speech.speaking && {
      label: `Read this ${what} aloud with a voice installed on this PC. Its text stays in the window.`,
      ...(what === 'sentence' && {args: {slow: {type: 'boolean', optional: true}}}),
      confirm: [`Read this ${what} aloud through your speakers?`, caution, captioning && warning].filter(Boolean).join(' '),
      // Waiting for Windows here would keep Stop out until the audio is ready.
      run: ({slow}) => play(what === 'sentence' && !!slow),
    },
    stop: enabled && !!speech.speaking && {label: 'Stop reading aloud.', run: speech.stop},
    voice: voices.length > 1 && {
      label: 'Choose the installed voice for this language. Nothing is read aloud.',
      args: {name: {type: 'string', enum: labels}},
      run: ({name}) => speech.setVoice(voices[labels.indexOf(name)].id),
    },
    checkVoices: enabled && speech.supported && (lacksVoice(speech) || (speech.error === 'failed' && !speech.voices)) && {
      label: 'Look again for an installed voice, after the learner adds one in Windows Settings. Nothing is read aloud.', run: checkVoices,
    },
  };
  return {speech, labels, check, listen, checkVoices, state, actions};
}
