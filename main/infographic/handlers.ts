import {BrowserWindow, ipcMain} from "../../renderer/platform/backend/shims/desktop";
import {enrichInfographic, type InfographicDictionaryDeps} from "./dictionary";
import {createInfographicStore} from "./store";

/** Register once in the backend worker. The local assistant uses this same ordered writer. */
export function registerInfographicHandlers(language: InfographicDictionaryDeps) {
  const drafts = createInfographicStore(() => {
    BrowserWindow.getAllWindows().forEach(window => window.webContents.send("infographic:changed"));
  });
  ipcMain.handle("infographic:list", () => drafts.list());
  ipcMain.handle("infographic:get", (_event, id) => drafts.get(id));
  ipcMain.handle("infographic:create", (_event, input) => drafts.create(input));
  ipcMain.handle("infographic:commit", (_event, id, revision, change) => drafts.commit(id, revision, change));
  ipcMain.handle("infographic:remove", (_event, id, revision) => drafts.remove(id, revision));
  ipcMain.handle("infographic:enrich", (_event, source) => enrichInfographic(source, language));
  return drafts;
}
