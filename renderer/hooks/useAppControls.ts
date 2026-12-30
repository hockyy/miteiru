import {useLayoutEffect, useRef} from 'react';
import {AppControls, type AppScope} from '../utils/appControls';

export const appControls = new AppControls();

/** Replace closures on commit without moving a dialog to the top on every re-render. */
export function useAppControls(scope: AppScope | null) {
  const key = useRef(Symbol());
  useLayoutEffect(() => { appControls.register(key.current, scope); });
  useLayoutEffect(() => {
    const owner = key.current;
    return () => appControls.register(owner, null);
  }, []);
}
