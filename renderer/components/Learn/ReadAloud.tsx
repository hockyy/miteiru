import React from 'react';
import { Square, Turtle, Volume2 } from 'lucide-react';
import { MAX_SPEECH, type SpeechVoice, type useReadAloud } from '../../hooks/useReadAloud';
import { getLanguageDisplayName, languageCodes } from '../../languages/manifest';
import { UI_ACTION_BTN, UI_HINT_TEXT, UI_SELECT } from '../UI';

export type Speech = ReturnType<typeof useReadAloud>;

/** What the learner and an assistant call each voice. Windows says "Microsoft Haruka", and two can share a name. */
export function voiceLabels(voices: SpeechVoice[]) {
  const labels: string[] = [];
  for (const { name } of voices) {
    const short = name.replace(/^Microsoft /, '').trim() || 'Voice';
    let label = short;
    for (let n = 2; labels.includes(label); n++) label = `${short} (${n})`;
    labels.push(label);
  }
  return labels;
}

/** Windows has no voice for this language, which only the learner can change. */
export const lacksVoice = ({voices, error}: Speech) => error === 'no-voice' || voices?.length === 0;

// Windows lists its voices by region, and has none called Mandarin or Cantonese.
const windowsLanguage: Record<string, string> = {
  [languageCodes.mandarin]: 'Chinese (Simplified)', [languageCodes.cantonese]: 'Chinese (Traditional, Hong Kong SAR)',
};

/** Whether a voice is installed for this sentence, and the sentence is short enough to listen to. */
export const canRead = ({supported, voices, error}: Speech, text: string) => supported && !!voices?.length && error !== 'no-voice'
  && !!text.trim() && Array.from(text.trim()).length <= MAX_SPEECH;

/** How to add a voice for this language, and another look for it. */
export function VoiceHelp({lang, check, onCheck}: { lang: string; check: '' | 'checking' | 'missing'; onCheck: () => void }) {
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-2">
      <p role="status" className="min-w-0 flex-1 basis-60 leading-relaxed">
        {check === 'missing' && <strong>Not found yet. </strong>}
        In Windows, open Settings › Time &amp; language › Speech, choose Add voices and pick {windowsLanguage[lang] ?? getLanguageDisplayName(lang)}.
      </p>
      <button type="button" className={UI_ACTION_BTN} onClick={onCheck}>Check again</button>
    </div>
  );
}

/** `canChoose` where another voice can be picked beside it. */
export function SpeechFailure({voices, canChoose = false, onCheck}: Pick<Speech, 'voices'> & { canChoose?: boolean; onCheck: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-xs font-medium text-red-800">
      <p>{voices ? `Windows couldn’t read this aloud. Try again${canChoose ? ', or choose another voice' : ''}.` : 'Couldn’t find the voices on this PC.'}</p>
      {!voices && <button type="button" className={UI_ACTION_BTN} onClick={onCheck}>Try again</button>}
    </div>
  );
}

/** Listen to the study-language sentence above with a voice installed in Windows. Nothing leaves the PC. */
export function ReadAloud({speech, labels, text, lang, check, available, onListen, onCheck}: {
  speech: Speech; labels: string[]; text: string; lang: string; onListen: (slow: boolean) => void;
  /** Another look for a missing voice. The instructions stay open meanwhile, so its answer shows up in them. */
  check: '' | 'checking' | 'missing'; onCheck: () => void;
  /** False while it isn't known yet whether live captions would hear this. */
  available?: boolean;
}) {
  const {supported, voices, speaking, error} = speech;
  if (!supported) return null;
  if (lacksVoice(speech) || check === 'checking') return (
    <details className={`${UI_HINT_TEXT} mt-2`}>
      <summary className="w-fit cursor-pointer rounded-sm font-bold hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">
        Add a {getLanguageDisplayName(lang)} voice to listen
      </summary>
      <VoiceHelp lang={lang} check={check} onCheck={onCheck} />
    </details>
  );
  const fits = canRead(speech, text);
  const ready = fits && available !== false;
  // Finding the voices takes a moment. Keep the space, without buttons that flash by disabled.
  return (
    <div className={`mt-2 space-y-1.5 ${voices || error ? '' : 'invisible'}`}>
      <div className="flex flex-wrap items-center gap-2">
        {([['normal', 'Listen', Volume2], ['slow', 'Slow', Turtle]] as const).map(([speed, name, Icon]) => {
          // The pressed button turns into Stop in place, so it keeps the keyboard focus.
          const active = speaking === speed;
          return <button key={speed} type="button" disabled={!ready} data-active={active}
            title={active ? undefined : speed === 'slow' ? 'Read it aloud at 0.8× speed' : 'Read it aloud'}
            className={`${UI_ACTION_BTN} data-[active=true]:border-yellow-300 data-[active=true]:bg-yellow-100`}
            onClick={active ? speech.stop : () => onListen(speed === 'slow')}>
            {active ? <Square size={13} className="fill-current" aria-hidden="true" /> : <Icon size={14} aria-hidden="true" />} {active ? 'Stop' : name}
          </button>;
        })}
        {voices && voices.length > 1 && <div className="ml-auto w-28">
          <select id="practice-voice" aria-label="Voice" className={UI_SELECT} value={speech.voice} onChange={e => speech.setVoice(e.target.value)}>
            {voices.map((voice, index) => <option key={voice.id} value={voice.id}>{labels[index]}</option>)}
          </select>
        </div>}
      </div>
      {voices && !fits && <p className={UI_HINT_TEXT}>Listening works up to {MAX_SPEECH} characters.</p>}
      {error === 'failed' && <SpeechFailure voices={voices} canChoose={voices?.length > 1} onCheck={onCheck} />}
    </div>
  );
}
