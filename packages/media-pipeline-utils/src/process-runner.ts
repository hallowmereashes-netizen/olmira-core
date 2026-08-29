import { spawn } from "node:child_process";
import { MediaPipelineError } from "./errors.js";

export interface ProcessResult { exitCode: number; stdout: string; stderr: string; }
export interface ProcessRunOptions { timeoutMs: number; signal?: AbortSignal; }
export interface ProcessRunner { run(command: string, args: readonly string[], options: ProcessRunOptions): Promise<ProcessResult>; }

export const nodeProcessRunner: ProcessRunner = {
  run: (command, args, options) => new Promise((resolve, reject) => {
    if (options.signal?.aborted) return reject(new MediaPipelineError("PROCESS_CANCELLED"));
    const child = spawn(command, [...args], { shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = ""; let stderr = ""; let settled = false;
    const finish = (action: () => void): void => { if (!settled) { settled = true; clearTimeout(timer); action(); } };
    child.stdout.setEncoding("utf8"); child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => { stdout += chunk; });
    child.stderr.on("data", (chunk: string) => { stderr += chunk; });
    child.once("error", () => finish(() => reject(new MediaPipelineError("INVALID_MEDIA"))));
    child.once("close", (code) => finish(() => resolve({ exitCode: code ?? -1, stdout, stderr: stderr.slice(0, 512) })));
    const abort = (): void => { child.kill(); finish(() => reject(new MediaPipelineError("PROCESS_CANCELLED"))); };
    options.signal?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(() => { child.kill(); finish(() => reject(new MediaPipelineError("PROCESS_TIMEOUT"))); }, options.timeoutMs);
  }),
};
