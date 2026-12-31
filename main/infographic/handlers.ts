import {BrowserWindow, ipcMain} from "../../renderer/platform/backend/shims/desktop";
import {enrichInfographic, type InfographicDictionaryDeps} from "./dictionary";
import {createInfographicStore} from "./store";
import {matchInfographic} from "./matches";
import type {InfographicContent} from "./model";

/** Register once in the backend worker. The local assistant uses this same ordered writer. */
export function registerInfographicHandlers(language: InfographicDictionaryDeps) {
  const enrich = async (source: string) => {
    const facts = await enrichInfographic(source, language);
    return (await matchInfographic(facts, language)).content;
  };
  const drafts = createInfographicStore(() => {
    BrowserWindow.getAllWindows().forEach(window => window.webContents.send("infographic:changed"));
  }, undefined, enrich);
  ipcMain.handle("infographic:list", () => drafts.list());
  ipcMain.handle("infographic:get", (_event, id) => drafts.get(id));
  ipcMain.handle("infographic:create", (_event, input) => drafts.create(input));
  ipcMain.handle("infographic:commit", (_event, id, revision, change) => drafts.commit(id, revision, change));
  ipcMain.handle("infographic:remove", (_event, id, revision) => drafts.remove(id, revision));
  ipcMain.handle("infographic:enrich", (_event, source) => enrich(source));
  ipcMain.handle("infographic:matches", async (_event, id, revision) => {
    const draft = await drafts.get(id);
    if (!draft || draft.revision !== revision || draft.raw !== undefined || draft.issues.length) {
      throw new Error("Reopen the current valid revision before previewing.");
    }
    return matchInfographic(draft.candidate as InfographicContent, language);
  });
  return drafts;
}
