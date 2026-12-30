import {useCallback, useState} from "react";

const useMeaning = () => {
  const [meaning, _setMeaning] = useState('');
  const [privateLookup, setPrivateLookup] = useState(false);
  // Using a linked list for history
  const [history, setHistory] = useState(null);

  const setMeaning = useCallback((newMeaning) => {
    if (newMeaning === '') {
      // Clear the history
      setHistory(null);
      setPrivateLookup(false);
      _setMeaning('');
    } else if(newMeaning != meaning) {
      // Update history with the current meaning
      setHistory({ value: meaning, next: history });
      _setMeaning(newMeaning);
    }
  }, [history, meaning])

  // Keep related terms and Back private until this entire dictionary visit ends.
  const openPrivateMeaning = useCallback((term: string) => {
    if (!term) return;
    setPrivateLookup(true);
    setMeaning(term);
  }, [setMeaning]);

  const undo = useCallback(() => {
    if (!history?.value) setPrivateLookup(false);
    if (history !== null) {
      _setMeaning(history.value);
      setHistory(history.next);
    } else {
      _setMeaning('');
    }
  }, [history]);

  // The first word's history entry is the empty "no word" state: there is only something to go back
  // to once another word has been opened from inside the popup.
  const canGoBack = history !== null && history.value !== '';

  return { meaning, setMeaning, undo, canGoBack, privateLookup, openPrivateMeaning };
};

export default useMeaning;
