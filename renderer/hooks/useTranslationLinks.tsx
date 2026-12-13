import {useCallback} from 'react';

const useTranslationLinks = (getContentString: () => string, lang: string) => {
  const openDeepL = useCallback(() => {
    const url = `https://www.deepl.com/translator#zh/en/${encodeURIComponent(getContentString())}`;
    window.miteiru.openExternal(url);
  }, [getContentString]);

  const openGoogleTranslate = useCallback(() => {
    const url = `https://translate.google.com/?sl=${lang}&tl=en&text=${encodeURIComponent(getContentString())}&op=translate`;
    window.miteiru.openExternal(url);
  }, [getContentString, lang]);

  return {
    openDeepL,
    openGoogleTranslate
  };
};

export default useTranslationLinks;
