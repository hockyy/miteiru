import React from 'react';
import {PictureInPicture2, PanelsTopLeft} from 'lucide-react';
import type {CaptionWindowControl} from '../../hooks/useFloatingCaptions';

// Keep the switch in the main app so the display can always be unlocked.
export function CaptionClickThrough({control}: {control: CaptionWindowControl}) {
  if (!control.open || control.busy) return null;
  return (
    <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 text-xs font-bold"
      title="Let clicks reach the app under the captions. Turn off here to move them again.">
      <input type="checkbox" checked={control.clickThrough} onChange={event => control.setClickThrough(event.currentTarget.checked)}/>
      Click-through
    </label>
  );
}

export function FloatCaptionButton({control, dark = false}: {control: CaptionWindowControl; dark?: boolean}) {
  const label = control.open ? 'Close floating captions' : 'Float captions';
  const Icon = control.open ? PanelsTopLeft : PictureInPicture2;
  return (
    <button type="button" onClick={control.toggle} aria-label={label}
      title={control.open ? label : 'Float captions above other apps'} aria-busy={control.busy}
      className={dark
        ? 'inline-flex h-8 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-white/15 focus-visible:outline-white'
        : 'inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-xs font-bold text-blue-900 hover:bg-yellow-100 focus-visible:outline-blue-600'}>
      <Icon size={16} aria-hidden="true"/>
      {!dark && <span>{control.open ? 'Dock' : 'Float'}<span className="hidden @min-[540px]:inline"> captions</span></span>}
    </button>
  );
}
