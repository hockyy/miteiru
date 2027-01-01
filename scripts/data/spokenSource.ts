// Authoring input for the pack builder, tests and development builds.
// Production workers and pages load the versioned .mtrpack at runtime.
import {readSpokenPack} from "../../main/dictionary/studyPacks";
import revisions from "../../main/dictionary/studyRevisions.json";
import ja from "../../main/dictionary/spoken/ja.json";
import jaPhrases from "../../main/dictionary/spoken/jaPhrases.json";
import jaHints from "../../main/dictionary/spoken/jaHints.json";
import zh from "../../main/dictionary/spoken/zh.json";
import zhPhrases from "../../main/dictionary/spoken/zhPhrases.json";
import zhHints from "../../main/dictionary/spoken/zhHints.json";
import readings from "../../main/dictionary/spoken/zhReadings.json";
import variants from "../../main/dictionary/spoken/zhVariants.json";
import splits from "../../main/dictionary/spoken/zhSplits.json";
import zhBoundaries from "../../main/dictionary/spoken/zhBoundaries.json";
import yueBoundaries from "../../main/dictionary/spoken/yueBoundaries.json";
import yue from "../../main/dictionary/spoken/yue.json";
import yuePhrases from "../../main/dictionary/spoken/yuePhrases.json";
import yueHints from "../../main/dictionary/spoken/yueHints.json";
import yueWords from "../../main/dictionary/spoken/yueWords.json";
import vi from "../../main/dictionary/spoken/vi.json";

export const spokenSource = readSpokenPack({
  id: "spoken", format: 1, revision: revisions.spoken,
  ja: {entries: ja, phrases: jaPhrases, ...jaHints},
  yue: {entries: yue, phrases: yuePhrases, boundaries: yueBoundaries, words: yueWords, ...yueHints},
  zh: {entries: zh, phrases: zhPhrases, splits, readings, variants, boundaries: zhBoundaries, ...zhHints},
  vi
});
