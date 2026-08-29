import { MediaPipelineError } from "./errors.js";
import type { MediaPathPolicy } from "./path-policy.js";
import { nodeProcessRunner, type ProcessRunner } from "./process-runner.js";

export interface MediaProbeResult {
  durationMs: number; width?: number; height?: number; fps?: number; videoCodec?: string;
  audioCodec?: string; sampleRate?: number; channels?: number; container?: string; bitrate?: number;
  hasVideo: boolean; hasAudio: boolean;
}
const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const number = (value: unknown): number | undefined => { const parsed = Number(value); return Number.isFinite(parsed) ? parsed : undefined; };
const text = (value: unknown): string | undefined => typeof value === "string" && value ? value : undefined;
const fps = (value: unknown): number | undefined => {
  if (typeof value !== "string") return undefined;
  const parts = value.split("/").map(Number); const numerator = parts[0]; const denominator = parts[1] ?? 1;
  return numerator !== undefined && Number.isFinite(numerator / denominator) && denominator !== 0 ? numerator / denominator : undefined;
};

export const parseFfprobeJson = (input: string): MediaProbeResult => {
  let root: Record<string, unknown>;
  try { root = record(JSON.parse(input)); } catch { throw new MediaPipelineError("PROBE_FAILED"); }
  const streams = Array.isArray(root.streams) ? root.streams.map(record) : [];
  const video = streams.find((stream) => stream.codec_type === "video"); const audio = streams.find((stream) => stream.codec_type === "audio");
  const format = record(root.format); const durationSeconds = number(format.duration) ?? Math.max(0, ...streams.map((stream) => number(stream.duration) ?? 0));
  if (!video && !audio) throw new MediaPipelineError("INVALID_MEDIA");
  return {
    durationMs: Math.round(durationSeconds * 1000), width: number(video?.width), height: number(video?.height),
    fps: fps(video?.avg_frame_rate ?? video?.r_frame_rate), videoCodec: text(video?.codec_name),
    audioCodec: text(audio?.codec_name), sampleRate: number(audio?.sample_rate), channels: number(audio?.channels),
    container: text(format.format_name), bitrate: number(format.bit_rate), hasVideo: Boolean(video), hasAudio: Boolean(audio),
  };
};

export const probeMedia = async (
  assetPath: string,
  dependencies: { pathPolicy: MediaPathPolicy; runner?: ProcessRunner; ffprobePath?: string; timeoutMs?: number; signal?: AbortSignal },
): Promise<MediaProbeResult> => {
  const safePath = dependencies.pathPolicy.resolveAsset(assetPath);
  const result = await (dependencies.runner ?? nodeProcessRunner).run(dependencies.ffprobePath ?? "ffprobe", [
    "-v", "error", "-print_format", "json", "-show_format", "-show_streams", safePath,
  ], { timeoutMs: dependencies.timeoutMs ?? 30_000, signal: dependencies.signal });
  if (result.exitCode !== 0) throw new MediaPipelineError("INVALID_MEDIA");
  return parseFfprobeJson(result.stdout);
};
