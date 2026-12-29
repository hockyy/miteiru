import React, {useEffect, useState} from 'react';
import type {LiveCaptionLevel} from '../../types/liveCaptions';

const quiet: LiveCaptionLevel = {level: 0, speech: false};

/** Keep frequent level updates out of the subtitle renderer and history. */
export function LiveCaptionActivity({local, dark = false}: {local: boolean; dark?: boolean}) {
  const [{level, speech}, setSignal] = useState(quiet);

  useEffect(() => {
    const api = window.miteiru.liveCaptions;
    setSignal(quiet);
    let reset: ReturnType<typeof setTimeout>;
    const update = (signal: LiveCaptionLevel) => {
      clearTimeout(reset);
      if (!signal.speech && !signal.level) {
        setSignal(quiet);
        return;
      }
      setSignal(signal);
      // A silent loopback device can stop sending samples altogether.
      reset = setTimeout(() => setSignal(quiet), local ? 800 : 1500);
    };
    // Windows and Apple supply only text. Signal new words without claiming a measured level.
    const unsubscribe = local ? api.onLevel?.(update) : api.onCaption?.(text => update({level: 0, speech: !!text.trim()}));
    return () => {
      unsubscribe?.();
      clearTimeout(reset);
    };
  }, [local]);

  const percent = Math.round(level * 100);
  const label = local ? speech ? 'Voice' : percent ? 'Audio' : 'Quiet' : speech ? 'Words' : 'On';
  const title = local ? `${label} · Input level ${percent}%` : speech ? 'Receiving captions' : 'Live captions on';
  const color = speech ? dark ? 'text-emerald-300' : 'text-green-800'
    : percent ? dark ? 'text-sky-300' : 'text-blue-800' : dark ? 'text-slate-300' : 'text-slate-600';

  return (
    <span title={title} className={`inline-flex shrink-0 items-center gap-1.5 text-xs font-bold ${color} ${dark ? 'pl-1.5' : ''}`}>
      {local ? (
        <span role="meter" aria-label="Input level" aria-valuemin={0} aria-valuemax={100}
          aria-valuenow={percent} aria-valuetext={title} className="flex h-4 items-end gap-0.5">
          {[0, 1, 2, 3, 4].map(index => (
            <span key={index} aria-hidden="true" style={{height: 4 + index * 3}}
              className={`w-[3px] rounded-full bg-current ${percent > index * 20 ? '' : 'opacity-30'}`}/>
          ))}
        </span>
      ) : (
        <span aria-hidden="true" className={`size-2 rounded-full ${speech ? 'bg-current' : 'border border-current'}`}/>
      )}
      <span className={dark ? 'sr-only @min-[215px]:not-sr-only @min-[215px]:w-10' : 'w-10'}>{label}</span>
    </span>
  );
}
