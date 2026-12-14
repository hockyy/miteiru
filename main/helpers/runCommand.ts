import {spawn, SpawnOptions} from "child_process";

export class JobCancelledError extends Error {
  constructor(message = "Cancelled") {
    super(message);
    this.name = "JobCancelledError";
  }
}

export class CommandError extends Error {
  constructor(
    message: string,
    readonly code: number | null,
    readonly stderr: string
  ) {
    super(message);
    this.name = "CommandError";
  }
}

export const throwIfAborted = (signal?: AbortSignal) => {
  if (signal?.aborted) {
    throw new JobCancelledError();
  }
};

const killProcessTree = (pid: number | undefined) => {
  if (!pid) {
    return;
  }
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(pid), "/T", "/F"], {
      windowsHide: true,
      stdio: "ignore"
    }).on("error", () => undefined);
    return;
  }
  try {
    process.kill(pid, "SIGTERM");
  } catch {
    // Process already exited.
  }
};

export type RunCommandOptions = {
  signal?: AbortSignal;
  onStdout?: (chunk: string) => void;
  onStderr?: (chunk: string) => void;
  timeoutMs?: number;
  cwd?: string;
  /** For progress streams, keep only the diagnostic tail. Callbacks still receive every chunk. */
  captureTail?: number;
};

const appendOutput = (previous: string, chunk: string, tail?: number) => {
  if (tail == null) return previous + chunk;
  if (tail <= 0) return "";
  if (chunk.length >= tail) return chunk.slice(-tail);
  return previous.slice(chunk.length - tail) + chunk;
};

/** The factory also permits exercising the Tauri spawn lifecycle without launching OS processes. */
export const createCommandRunner = (spawnCommand: typeof spawn = spawn) => function runCommand(
  command: string,
  args: string[],
  options: RunCommandOptions = {}
): Promise<{stdout: string; stderr: string; code: number}> {
  const {signal, onStdout, onStderr, timeoutMs, cwd} = options;
  throwIfAborted(signal);

  return new Promise((resolve, reject) => {
    const spawnOptions: SpawnOptions = {
      cwd,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"]
    };
    const child = spawnCommand(command, args, spawnOptions);
    let stdout = "";
    let stderr = "";
    let settled = false;
    let timeout: NodeJS.Timeout | undefined;

    const finish = (error?: Error, result?: {stdout: string; stderr: string; code: number}) => {
      if (settled) {
        return;
      }
      settled = true;
      if (timeout) {
        clearTimeout(timeout);
      }
      signal?.removeEventListener("abort", onAbort);
      if (error) {
        reject(error);
        return;
      }
      resolve(result);
    };

    const stop = () => {
      // proc_spawn replies asynchronously in Tauri. Its child.kill() remembers this request
      // until a process id arrives; killing an undefined pid would leave the tool running.
      if (child.pid === undefined) child.kill();
      else killProcessTree(child.pid);
    };
    const onAbort = () => {
      stop();
      finish(new JobCancelledError());
    };

    if (signal) {
      signal.addEventListener("abort", onAbort, {once: true});
      if (signal.aborted) onAbort();
    }
    if (!settled && timeoutMs && timeoutMs > 0) {
      timeout = setTimeout(() => {
        stop();
        finish(new CommandError(`${command} timed out after ${timeoutMs}ms`, null, stderr));
      }, timeoutMs);
    }

    // A UTF-8 code point in a title or JSON field may span two OS pipe reads.
    child.stdout?.setEncoding("utf8").on("data", (data) => {
      const chunk = data.toString();
      stdout = appendOutput(stdout, chunk, options.captureTail);
      onStdout?.(chunk);
    });
    child.stderr?.setEncoding("utf8").on("data", (data) => {
      const chunk = data.toString();
      stderr = appendOutput(stderr, chunk, options.captureTail);
      onStderr?.(chunk);
    });
    child.on("error", (error) => {
      finish(error);
    });
    child.on("close", (code) => {
      if (signal?.aborted) {
        finish(new JobCancelledError());
        return;
      }
      if (code === 0) {
        finish(undefined, {stdout, stderr, code: 0});
        return;
      }
      finish(new CommandError(
        `${command} failed with code ${code}: ${stderr.slice(-800) || stdout.slice(-400)}`,
        code,
        stderr
      ));
    });
  });
};

export const runCommand = createCommandRunner();

export const isJobCancelled = (error: unknown) => error instanceof JobCancelledError;
