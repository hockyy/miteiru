import {useCallback, useMemo, useState} from 'react';
import {DEFAULT_FLOATING_FONT, FLOATING_FONT_PRESETS} from '../utils/fonts';
import {useStoreData} from './useStoreData';

/** The main window owns the preference. The detached display has no store access. */
export function useFloatingCaptionFont(enabled: boolean) {
  const [value, save, loaded, failed] = useStoreData('captions.floatingFont', DEFAULT_FLOATING_FONT,
    stored => typeof stored === 'string' && stored.trim() ? stored : DEFAULT_FLOATING_FONT,
    {requireSuccessfulIO: true});
  const [error, setError] = useState('');
  const choose = useCallback(async (family: string) => {
    try {
      await save(family);
      setError('');
    } catch {
      setError('Couldn’t save the floating caption font. Try again.');
      throw new Error('Couldn’t save the floating caption font.');
    }
  }, [save]);
  const preset = useCallback(async (name: unknown) => {
    const option = FLOATING_FONT_PRESETS.find(font => font.label === name);
    if (!option) throw new Error('Choose a built-in floating caption font.');
    return choose(option.value);
  }, [choose]);
  return useMemo(() => enabled && loaded ? {
    value, choose, preset, failed,
    error: failed ? 'Couldn’t load the floating caption font.' : error,
  } : undefined, [enabled, loaded, value, choose, preset, failed, error]);
}

export type FloatingCaptionFont = NonNullable<ReturnType<typeof useFloatingCaptionFont>>;
