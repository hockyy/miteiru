import React, {useId} from 'react';
import {AppWindow, Captions, Mic, RefreshCw, Volume2} from 'lucide-react';
import useLiveCaptions, {captionModelSelection} from '../../hooks/useLiveCaptions';
import {maxCaptionApps} from '../../types/liveCaptions';
import {CAPTIONS_PACK_ID, captionModel} from '../../utils/languagePacks';
import {UI_ACTION_BTN, UI_SELECT} from '../UI';
import {LiveCaptionPack} from './LiveCaptionPack';

interface LiveCaptionSourceProps {
  source?: ReturnType<typeof useLiveCaptions>['source'];
  disabled: boolean;
  dark?: boolean;
}

const kinds = [
  ['windows', 'Windows', Captions],
  ['system', 'System audio', Volume2],
  ['apps', 'Apps', AppWindow],
  ['mic', 'Microphone', Mic],
] as const;

function sourceStyle(selected: boolean, dark: boolean) {
  if (dark) return selected ? 'border-white bg-white text-slate-950' : 'border-white/10 bg-white/5 hover:bg-white/15';
  return selected ? 'border-blue-700 bg-blue-700 text-white' : 'border-blue-200 bg-white text-blue-900 hover:bg-yellow-100';
}

/** Choosing a source only lists devices. Start is a separate, explicit action. */
export function LiveCaptionSource({source, disabled, dark = false}: LiveCaptionSourceProps) {
  const name = useId();
  if (!source) return null;
  const {options, setOptions, devices, loading, error, refresh} = source;
  const {kind, ids} = options;
  const {model, alternative, supported, installed} = captionModelSelection(devices, options.packId);
  const selectStandard = () => setOptions({kind, ids});
  const local = kind !== 'windows';
  const apps = kind === 'apps';
  const choices = apps ? devices?.apps : kind === 'mic' ? devices?.microphones : undefined;
  const selected = choices?.filter(item => ids.includes(item.id));
  const selectedNames = selected?.map(item => item.name).join(', ');
  const atLimit = apps && ids.length >= maxCaptionApps;
  const muted = dark ? 'text-white/75' : 'text-blue-800';
  const warning = dark ? 'bg-amber-400/10 text-amber-100' : 'bg-amber-50 text-amber-900';

  return (
    <div className={`@container text-xs ${dark ? 'border-t border-white/15 pt-2' : 'border-b border-blue-100 bg-blue-50 px-3 py-3 text-blue-950'}`}>
      <fieldset disabled={disabled} className="min-w-0 space-y-2">
        <legend className="font-bold">Audio source</legend>
        <div className="grid grid-cols-1 gap-1.5 @min-[222px]:grid-cols-2 @min-[480px]:grid-cols-4">
          {kinds.map(([value, label, Icon]) => (
            <label key={value} className="relative">
              <input type="radio" className="peer sr-only" name={name} value={value}
                checked={kind === value} onChange={() => setOptions(value === 'windows' ? {kind: value, ids: []} : {...options, kind: value, ids: []})}/>
              <span className={`flex min-h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-1 py-1 font-bold peer-disabled:cursor-default peer-focus-visible:outline-2 peer-focus-visible:outline-offset-1 ${dark ? 'peer-focus-visible:outline-white' : 'peer-focus-visible:outline-blue-600'} ${sourceStyle(kind === value, dark)}`}>
                <Icon size={15} aria-hidden="true"/>{label}
              </span>
            </label>
          ))}
        </div>
        {local && !disabled && !error && devices && (
          <>
            {alternative && (
              <label className="flex flex-wrap items-center gap-1.5 font-bold">
                Caption model
                <select aria-label="Caption model" value={supported ? model.id : ''} disabled={loading}
                  onChange={event => event.currentTarget.value === CAPTIONS_PACK_ID ? selectStandard()
                    : setOptions({...options, packId: event.currentTarget.value})}
                  className={`max-w-full @min-[320px]:w-auto ${dark
                    ? 'w-full min-w-0 cursor-pointer rounded-lg border border-white/20 bg-slate-900 px-2 py-1.5 text-white focus-visible:outline-white'
                    : UI_SELECT}`}>
                  {!supported && <option disabled value="">Unavailable</option>}
                  <option value={CAPTIONS_PACK_ID}>{captionModel().label} (Standard)</option>
                  <option value={alternative.id}>{alternative.label}</option>
                </select>
              </label>
            )}
            {!supported ? (
              <div role="alert" className={`flex flex-wrap items-center justify-between gap-1.5 rounded-lg p-2 ${warning}`}>
                This model is unavailable for the current language.
                <button type="button" className="cursor-pointer font-bold underline underline-offset-2" onClick={selectStandard}>Use Standard</button>
              </div>
            ) : (
              <>
                {model.id !== CAPTIONS_PACK_ID && <p className={`leading-relaxed ${muted}`}>{model.description}</p>}
                {!installed && <LiveCaptionPack key={model.id} dark={dark} packId={model.id} compact={!!alternative} onInstalled={refresh}/>}
              </>
            )}
          </>
        )}
        {local && !disabled && (
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="font-bold" role="status">
              {loading ? 'Checking audio sources…' : atLimit ? `${maxCaptionApps} apps selected (limit)` : apps ? 'Choose one or more apps' :
                kind === 'mic' ? 'Choose one microphone' : 'Default playback device'}
            </span>
            <button type="button" onClick={refresh} disabled={loading} aria-label="Refresh audio sources"
              className={dark ? 'inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 font-bold hover:bg-white/20 disabled:opacity-60' : `${UI_ACTION_BTN} cursor-pointer`}>
              <RefreshCw size={13} aria-hidden="true" className={loading ? 'motion-safe:animate-spin' : ''}/>Refresh
            </button>
          </div>
        )}
        {local && !disabled && !loading && error && (
          <p role="alert" className={`select-text rounded-lg p-2 [overflow-wrap:anywhere] ${warning}`}>{error}</p>
        )}
        {selected && !disabled && !loading && !error && selected.length < ids.length && (
          <div role="alert" className={`flex flex-wrap items-center justify-between gap-1.5 rounded-lg p-2 ${warning}`}>
            <span>{apps ? 'An app you chose is unavailable.' : 'The microphone you chose is unavailable.'}</span>
            <button type="button" className="cursor-pointer font-bold underline underline-offset-2"
              onClick={() => setOptions({...options, ids: selected.map(item => item.id)})}>
              Remove unavailable
            </button>
          </div>
        )}
        {choices && !disabled && !loading && !error && (choices.length ? (
          <div role="group" aria-label={apps ? 'Apps to caption' : 'Microphone to caption'}
            className={`grid max-h-32 grid-cols-1 gap-0.5 overflow-y-auto overscroll-contain rounded-lg border p-1 @min-[480px]:grid-cols-2 ${dark ? 'border-white/15' : 'border-blue-200 bg-white'}`}>
            {choices.map(({id, name: label}) => (
              <label key={id} className={`flex min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 has-disabled:cursor-default has-disabled:opacity-50 ${dark ? 'hover:bg-white/10 has-checked:bg-white/15' : 'hover:bg-yellow-100 has-checked:bg-blue-100'}`}>
                <input type={apps ? 'checkbox' : 'radio'} name={`${name}-device`} value={id} checked={ids.includes(id)}
                  disabled={atLimit && !ids.includes(id)}
                  className={`size-3.5 shrink-0 cursor-pointer ${dark ? 'accent-emerald-300' : 'accent-blue-700'}`}
                  onChange={event => setOptions({...options, ids: !apps ? [id] : event.currentTarget.checked
                    ? [...ids, id] : ids.filter(value => value !== id)})}/>
                <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
              </label>
            ))}
          </div>
        ) : (
          <p role="status" className={muted}>
            {apps ? 'Play audio in an app, then refresh the list.' : 'Connect a microphone, then refresh the list.'}
          </p>
        ))}
        {disabled && selectedNames && <p title={selectedNames} className="line-clamp-2 font-bold [overflow-wrap:anywhere]">{selectedNames}</p>}
        <p className={`leading-relaxed ${muted}`}>
          {!local ? 'Windows Live Captions follows your system audio.'
            : disabled || (!alternative && installed) ? `${model.label} transcribes audio on this PC.`
              : 'Transcription runs on this PC.'}
          {local && disabled && model.id !== CAPTIONS_PACK_ID && ` ${model.description}`}
          {disabled ? ' Stop captions to change the source.' : local && ' Audio capture starts only when you start captions.'}
        </p>
      </fieldset>
    </div>
  );
}
