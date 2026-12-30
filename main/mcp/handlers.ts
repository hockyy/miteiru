import {BrowserWindow, ipcMain} from "../../renderer/platform/backend/shims/desktop";
import {runtime} from "../../renderer/platform/backend/shims/runtime";
import {createPracticeInbox} from "./practiceInbox";
import {declineOpenRequest, pendingOpenTicket, takeOpenRequest} from "./windowRequests";
import {createAppRequests} from "./appRequests";

/**
 * The program path as one shell word. Windows paths can't hold a double quote; on macOS and Linux a
 * double-quoted path still expands $ and backticks, so it is single-quoted there.
 */
const shellWord = (text: string, platform: string) => (
  platform === "win32" ? `"${text}"` : `'${text.replace(/'/g, `'\\''`)}'`
);

/** What Settings shows for connecting an AI assistant to this Miteiru. */
export const assistantConnectInfo = (command: string, platform: string = process.platform) => ({
  command,
  claudeCode: `claude mcp add miteiru -- ${shellWord(command, platform)} --mcp`,
  json: JSON.stringify({mcpServers: {miteiru: {command, args: ["--mcp"]}}}, null, 2),
  // macOS runs an app opened straight from Downloads from a temporary copy whose path changes on every
  // launch, so a command saved now would stop working.
  warning: /\/AppTranslocation\//.test(command)
    ? "macOS is running Miteiru from a temporary copy. Move Miteiru to your Applications folder and open it from there, or this command stops working."
    : null
});

export const registerAppControls = () => {
  const controls = createAppRequests(request => BrowserWindow.getAllWindows()[0].webContents.send("assistant:control", request));
  ipcMain.handle("assistant:control-result", (_event, reply) => controls.receive(reply));
  return controls.request;
};

export const registerAssistantHandlers = () => {
  // The video page asks once it can open a video, and again on each assistant:open-video event.
  ipcMain.handle("assistant:pending-video", () => pendingOpenTicket());
  ipcMain.handle("assistant:take-open-request", (_event, ticket) => takeOpenRequest(ticket));
  // A page holding typed text asked the learner first, and they chose to stay.
  ipcMain.handle("assistant:decline-open-request", (_event, ticket) => declineOpenRequest(ticket));
  // The AppImage path when running from one, else this executable (src-tauri/src/sys/info.rs).
  ipcMain.handle("assistant:connect-info", async () => assistantConnectInfo(runtime.mcpCommand || runtime.exePath));

  const practice = createPracticeInbox(() => {
    BrowserWindow.getAllWindows().forEach(window => window.webContents.send("practice:changed"));
  });
  ipcMain.handle("practice:list", () => practice.list());
  ipcMain.handle("practice:enqueue", (_event, input) => practice.enqueue(input));
  ipcMain.handle("practice:try", (_event, rowId, lastRequestId, input) => practice.retry(rowId, lastRequestId, input));
  ipcMain.handle("practice:remove", (_event, id) => practice.remove(id));
  return practice;
};
