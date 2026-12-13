import {useCallback, useRef, useState} from 'react';

// Only the one-time word hint needs to render when the first line appears. Commands read the
// current line when invoked, without re-rendering the video page or rebinding shortcuts per cue.
const useContentString = () => {
  const content = useRef<string | any[]>('');
  const ruby = useRef('');
  const [hasShownContent, setHasShownContent] = useState(false);
  const getContentString = useCallback(() => {
    const current = content.current;
    return typeof current === 'string' ? current : current.map(token => token.origin).join('');
  }, []);
  const setExternalContent = useCallback((next: string | any[]) => {
    content.current = next;
    if (!hasShownContent && getContentString()) setHasShownContent(true);
  }, [hasShownContent, getContentString]);
  const getRubyContent = useCallback(() => ruby.current, []);
  const setRubyCopyContent = useCallback((next: string) => { ruby.current = next; }, []);

  return {hasShownContent, getContentString, setExternalContent, getRubyContent, setRubyCopyContent};
};

export default useContentString;
