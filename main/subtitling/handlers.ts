import {app, BrowserWindow, dialog, ipcMain} from "../../renderer/platform/backend/shims/desktop";
import {getStore} from "../handler/common/storeHandlers";
import {analyzeText} from "../handler/languages/analyzer";
import type {PracticeTools} from "../mcp/practiceInbox";
import {createSubtitling, type Subtitling} from "./service";

/** Registered once in the backend worker, which is the only owner of the learner's subtitles. */
export function registerSubtitling() {
  const subtitling = createSubtitling({
    userData: app.getPath("userData"),
    documents: app.getPath("documents"),
    // Clips are Japanese whatever language the learner loaded last.
    analyze: text => analyzeText(text, {tokenizerMode: "kuromoji"}),
    settings: getStore,
    notify: (clip, line, lang, covered) => BrowserWindow.getAllWindows().forEach(window => window.webContents.send("subtitling:changed", {clip, line, lang, covered})),
  });
  const {shelf, useFolder, open, go, write, check, hint, reveal, accept, again, compare, judge, ask, withdraw} = subtitling;
  ipcMain.handle("subtitling:shelf", () => shelf());
  // The page never passes a path. It comes from the native picker, or from files the learner dropped (below).
  ipcMain.handle("subtitling:choose-folder", async () => {
    const {filePaths, canceled} = await dialog.showOpenDialog({title: "Choose a folder of clips", properties: ["openDirectory"]});
    return canceled || !filePaths[0] ? null : useFolder(filePaths[0]);
  });
  ipcMain.handle("subtitling:standard-folder", () => useFolder(null));
  ipcMain.handle("subtitling:open", (_event, clip) => open(clip));
  ipcMain.handle("subtitling:go", (_event, clip, line, track, retry) => go(clip, line, track, retry === true));
  ipcMain.handle("subtitling:write", (_event, clip, line, track, text) => write(clip, line, track, text));
  ipcMain.handle("subtitling:check", (_event, clip, line, text) => check(clip, line, text));
  ipcMain.handle("subtitling:hint", (_event, clip, line, word) => hint(clip, line, word));
  ipcMain.handle("subtitling:reveal", (_event, clip, line) => reveal(clip, line));
  ipcMain.handle("subtitling:accept", (_event, clip, line) => accept(clip, line));
  ipcMain.handle("subtitling:again", (_event, clip, line, track) => again(clip, line, track));
  ipcMain.handle("subtitling:compare", (_event, clip, line, track, text) => compare(clip, line, track, text));
  ipcMain.handle("subtitling:judge", (_event, clip, line, track, verdict) => judge(clip, line, track, verdict));
  ipcMain.handle("subtitling:ask", (_event, clip, line, track, text) => ask(clip, line, track, text));
  ipcMain.handle("subtitling:withdraw", (_event, clip, line, track) => withdraw(clip, line, track));
  return subtitling;
}

/** One inbox for assistants: practice sentences and subtitles come back from the same two tools, oldest first. */
export function withSubtitles(practice: PracticeTools, subtitling: Pick<Subtitling, "pending" | "answer">): PracticeTools {
  return {
    pending: async (limit, id) => {
      const [sentences, subtitles] = await Promise.all([practice.pending(limit, id), subtitling.pending(limit, id)]);
      const requests: {createdAt: number}[] = [...sentences.requests, ...subtitles.requests];
      return {
        total: sentences.total + subtitles.total,
        requests: requests.sort((a, b) => a.createdAt - b.createdAt).slice(0, limit),
      } as Awaited<ReturnType<PracticeTools["pending"]>>;
    },
    answer: async (id, response) => await subtitling.answer(id, response) ?? practice.answer(id, response),
  };
}
