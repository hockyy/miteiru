import type {LineSummary, Track, Translation} from "./types";

/** A completed pass stays on the scorecard even while the learner works on a new version. */
export const lineDone = ({drafts}: LineSummary) => drafts.ja.done && (drafts.en.done || drafts.id.done);

/** Return the unfinished step, keeping a translation draft in its own language. */
export function unfinishedTrack(line: LineSummary, preferred: Translation): Track | undefined {
  const {ja, en, id} = line.drafts;
  if (!ja.done || ja.retry) return "ja";
  for (const lang of [preferred, preferred === "en" ? "id" : "en"] as const) {
    const draft = line.drafts[lang];
    if (draft.retry || (!draft.done && draft.text.trim())) return lang;
  }
  if (!en.done && !id.done) return preferred;
}
