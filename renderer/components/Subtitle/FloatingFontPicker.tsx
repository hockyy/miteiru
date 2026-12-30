import React from 'react';
import type {FloatingCaptionFont} from '../../hooks/useFloatingCaptionFont';
import {FLOATING_FONT_OPTIONS} from '../../utils/fonts';
import {FontPicker} from '../Utils/FontPicker';

export function FloatingFontPicker({font, dark = false}: {font: FloatingCaptionFont; dark?: boolean}) {
  return (
    <div className={dark ? 'space-y-1' : 'border-b border-blue-100 bg-white px-3 py-2 text-xs text-blue-950'}>
      {!font.failed && <div className={dark ? 'space-y-1.5' : 'flex flex-wrap items-center gap-2'}>
        <span className="font-bold">Floating caption font</span>
        <div className={dark ? '' : 'min-w-0 flex-1 basis-56 @min-[540px]:max-w-80'}>
          <FontPicker label="Floating caption font" options={FLOATING_FONT_OPTIONS}
            tone={dark ? 'dark' : 'light'} value={font.value} sample="あ 字 Aa"
            onChange={value => void font.choose(value).catch(() => {})}/>
        </div>
      </div>}
      {font.error && <p role="alert" className={dark ? 'text-amber-200' : 'text-red-800'}>{font.error}</p>}
    </div>
  );
}
