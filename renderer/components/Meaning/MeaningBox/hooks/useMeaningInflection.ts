import { useEffect, useMemo, useState } from "react";
import { videoConstants } from "../../../../utils/constants";
import type { InflectionTable } from "../../../../../main/handler/languages/inflectionTypes";
import type { MeaningContentState } from "../types";

const collectPosTags = (meaningContent: MeaningContentState): string[] => {
  const tags = new Set<string>();
  for (const sense of meaningContent.sense ?? []) {
    for (const pos of sense.partOfSpeech ?? []) {
      if (pos) tags.add(pos);
    }
  }
  return Array.from(tags);
};

const resolveDictionaryForm = (
  term: string,
  meaningContent: MeaningContentState,
): string => {
  const singleText = meaningContent.single?.[0]?.text;
  if (typeof singleText === "string" && singleText.trim()) {
    return singleText.trim();
  }
  return term;
};

export const useMeaningInflection = (
  term: string,
  lang: string,
  meaningContent: MeaningContentState,
) => {
  // A private and a public dictionary entry can have the same clicked term. Tie the
  // table to the exact entry so its forms never surface under a different entry.
  const request = useMemo(() => lang === videoConstants.japaneseLang && term.trim() ? {
    term, dictionaryForm: resolveDictionaryForm(term, meaningContent), posTags: collectPosTags(meaningContent),
  } : null, [lang, term, meaningContent]);
  const [result, setResult] = useState<{request: typeof request; table: InflectionTable | null} | null>(null);

  useEffect(() => {
    if (!request) {
      setResult(null);
      return;
    }

    let cancelled = false;
    window.backend
      .invoke("getInflectionTable", request)
      .then((table: InflectionTable | null) => {
        if (!cancelled) setResult({request, table});
      }, () => {
        if (!cancelled) setResult({request, table: null});
      });

    return () => {
      cancelled = true;
    };
  }, [request]);

  return {table: result?.request === request ? result.table : null, loading: !!request && result?.request !== request};
};
