import {spawn} from "child_process";
import os from "node:os";
import path from "path";
import * as fsPromises from "node:fs/promises";
import {sys} from "../../../renderer/platform/backend/sys";
import {app} from "../../../renderer/platform/backend/shims/desktop";
import {systemMediaToolPaths, ytDlpDownloadLink} from "../../helpers/mediaToolPaths";

export type ToolName = "yt-dlp" | "ffmpeg" | "ffprobe";

interface ToolConfig {
  name: ToolName;
  check_command: string;
  download_link: string;
  executable_name: string;
  internal_path?: string;
}

export const MEDIA_TOOLS_CONFIG: ToolConfig[] = [
  {
    name: "yt-dlp",
    check_command: "--version",
    download_link: ytDlpDownloadLink(process.platform),
    executable_name: process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp"
  },
  {
    name: "ffmpeg",
    check_command: "-version",
    download_link: "https://ffmpeg.org/download.html",
    executable_name: process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg"
  },
  {
    name: "ffprobe",
    check_command: "-version",
    download_link: "https://ffmpeg.org/download.html",
    executable_name: process.platform === "win32" ? "ffprobe.exe" : "ffprobe"
  }
];

const mediaToolsCache = {
  result: null,
  timestamp: 0,
  CACHE_DURATION: 30000
};

/** Folder where users put their own yt-dlp / ffmpeg / ffprobe for Miteiru. */
export function getMiteiruToolsPath(): string {
  return path.join(app.getPath("userData"), "tools");
}

// Older versions used <temp>/miteiru_tools. Temp is per-user on Windows and macOS, so tools
// placed there still count; on Linux /tmp is shared, and another user could plant a binary.
const legacyToolsPath = (): string | null =>
  process.platform === "linux" ? null : path.join(os.tmpdir(), "miteiru_tools");

const localToolPaths = (executableName: string): string[] =>
  [getMiteiruToolsPath(), legacyToolsPath()]
    .filter((dir): dir is string => Boolean(dir))
    .map((dir) => path.join(dir, executableName));

const findTool = (name: ToolName): ToolConfig => MEDIA_TOOLS_CONFIG.find((tool) => tool.name === name);

const runsSuccessfully = (command: string, args: string[]) => new Promise<boolean>((resolve) => {
  const child = spawn(command, args, {stdio: "ignore", timeout: 10000});
  child.on("close", (code) => resolve(code === 0));
  child.on("error", () => resolve(false));
});

type ToolLocation = {available: boolean; path: string | null; isInternal: boolean};
type Which = (name: string) => Promise<string | null>;

async function locate(tool: ToolConfig, which: Which, verify = false): Promise<ToolLocation> {
  const local = localToolPaths(tool.executable_name);
  const candidates = [...local, ...systemMediaToolPaths(tool.name)];
  for (const [index, candidate] of candidates.entries()) {
    const isInternal = index < local.length;
    const command = isInternal || path.isAbsolute(candidate)
      ? await fsPromises.stat(candidate).then((stat) => stat.isFile() ? candidate : null, () => null)
      : await which(candidate).catch(() => null);
    if (command && (!verify || await runsSuccessfully(command, [tool.check_command]))) {
      return {available: true, path: command, isInternal};
    }
  }
  return {available: false, path: null, isInternal: false};
}

/** The home screen needs a location. Only an explicit refresh runs the version checks. */
export const checkToolPath = (tool: ToolConfig, verify = false) =>
  locate(tool, (name) => sys("proc_which", {name}), verify);

export async function toolIsInstalled(name: ToolName, which: Which): Promise<boolean> {
  return (await locate(findTool(name), which)).available;
}

const pending = new Map<ToolName, Promise<ToolLocation>>();

async function lookup(name: ToolName): Promise<string | null> {
  if (Date.now() - mediaToolsCache.timestamp < mediaToolsCache.CACHE_DURATION) {
    const hit = mediaToolsCache.result?.details?.[name];
    if (hit?.available) return hit.path;
  }
  // Do not start yt-dlp and ffprobe just to convert a local audio file. Concurrent
  // requests for the same tool share a lookup. A newly installed tool is visible immediately.
  let location = pending.get(name);
  if (!location) {
    location = checkToolPath(findTool(name)).finally(() => pending.delete(name));
    pending.set(name, location);
  }
  return (await location).path;
}

export async function requireMediaTool(name: ToolName): Promise<string> {
  const command = await lookup(name);
  if (command) return command;
  throw new Error(`${name} was not found. Put ${findTool(name).executable_name} in ${getMiteiruToolsPath()} or on your PATH.`);
}

export async function checkMediaTools(forceRefresh = false) {
  const now = Date.now();

  if (!forceRefresh && mediaToolsCache.result &&
    (now - mediaToolsCache.timestamp) < mediaToolsCache.CACHE_DURATION) {
    console.log("[Media Tools Check] Using cached result");
    return mediaToolsCache.result;
  }

  if (forceRefresh) {
    console.log("[Media Tools Check] Force refresh requested");
  }

  console.log("[Media Tools Check] Performing fresh check...");

  try {
    const toolsStatus = {};
    const missingTools = [];
    const availableTools = [];

    const toolChecks = await Promise.all(MEDIA_TOOLS_CONFIG.map((tool) => checkToolPath(tool, forceRefresh)));
    for (const [index, tool] of MEDIA_TOOLS_CONFIG.entries()) {
      const toolCheck = toolChecks[index];

      toolsStatus[tool.name] = {
        available: toolCheck.available,
        path: toolCheck.path,
        isInternal: toolCheck.isInternal,
        config: tool
      };

      if (toolCheck.available) {
        availableTools.push(`${tool.name}${toolCheck.isInternal ? " (internal)" : ""}`);
      } else {
        missingTools.push(tool.name);
      }

      console.log(`[Media Tools Check] ${tool.name}: ${toolCheck.available ? "OK" : "Missing"} ${toolCheck.isInternal ? "(internal)" : "(system)"}`);
    }

    const allAvailable = missingTools.length === 0;

    const result = {
      ok: allAvailable ? 1 : 0,
      message: allAvailable
        ? `All optional tools available: ${availableTools.join(", ")}`
        : missingTools.length === MEDIA_TOOLS_CONFIG.length
          ? "These add YouTube captions, audio conversion and support for more subtitle formats."
          : `Available: ${availableTools.join(", ")} | Optional: ${missingTools.join(", ")}`,
      details: toolsStatus,
      missingTools,
      availableTools,
      cached: false
    };

    mediaToolsCache.result = {...result, cached: true};
    mediaToolsCache.timestamp = now;

    console.log("[Media Tools Check] Fresh check completed, result cached");
    return result;
  } catch (error) {
    const errorResult = {
      ok: 0,
      message: `Error checking optional tools: ${error.message}`,
      details: {},
      missingTools: MEDIA_TOOLS_CONFIG.map(t => t.name),
      availableTools: [],
      cached: false
    };

    mediaToolsCache.result = {...errorResult, cached: true};
    mediaToolsCache.timestamp = now;

    return errorResult;
  }
}
