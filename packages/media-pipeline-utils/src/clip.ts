import { createHash } from "node:crypto";
import { assertAuthenticatedOwnership, type AuthenticatedGenerationContext } from "@olmira/core-provider-connectors/server";
import { MediaPipelineError } from "./errors.js";
import type { MediaPathPolicy } from "./path-policy.js";
import { nodeProcessRunner, type ProcessRunner } from "./process-runner.js";
import type { MediaOwnership } from "./transcript.js";

export interface ClipExtractionRequest extends MediaOwnership {
  sourceAssetId: string; sourcePath: string; sourceDurationMs: number; startMs: number; endMs: number;
  outputExtension?: "mp4" | "mov"; overwrite?: boolean;
}
export interface ChildClipArtifact extends MediaOwnership {
  id: string; sourceAssetId: string; outputPath: string; startMs: number; endMs: number; durationMs: number;
  provenance: { kind: "source-clip"; sourceAssetId: string; startMs: number; endMs: number; };
}

export const validateClipRange = (
  startMs: number, endMs: number, sourceDurationMs: number,
  policy: { minimumDurationMs?: number; maximumDurationMs?: number } = {},
): void => {
  const duration = endMs - startMs; const minimum = policy.minimumDurationMs ?? 250; const maximum = policy.maximumDurationMs ?? 180_000;
  if (![startMs, endMs, sourceDurationMs].every(Number.isInteger) || startMs < 0 || endMs <= startMs || endMs > sourceDurationMs ||
    duration < minimum || duration > maximum) throw new MediaPipelineError("INVALID_TIME_RANGE");
};

export const deterministicClipId = (request: Pick<ClipExtractionRequest, "channelId" | "projectId" | "sourceAssetId" | "startMs" | "endMs">): string =>
  createHash("sha256").update(`${request.channelId}\0${request.projectId}\0${request.sourceAssetId}\0${request.startMs}\0${request.endMs}`).digest("hex").slice(0, 24);

export const extractChildClip = async (
  request: ClipExtractionRequest,
  context: AuthenticatedGenerationContext,
  dependencies: { pathPolicy: MediaPathPolicy; runner?: ProcessRunner; ffmpegPath?: string; timeoutMs?: number; signal?: AbortSignal;
    minimumDurationMs?: number; maximumDurationMs?: number },
): Promise<ChildClipArtifact> => {
  assertAuthenticatedOwnership(context, request);
  validateClipRange(request.startMs, request.endMs, request.sourceDurationMs, dependencies);
  const sourcePath = dependencies.pathPolicy.resolveAsset(request.sourcePath); const id = deterministicClipId(request);
  const outputPath = dependencies.pathPolicy.resolveOutput(`clip-${id}.${request.outputExtension ?? "mp4"}`, request.overwrite);
  const result = await (dependencies.runner ?? nodeProcessRunner).run(dependencies.ffmpegPath ?? "ffmpeg", [
    "-v", "error", request.overwrite ? "-y" : "-n", "-ss", (request.startMs / 1000).toFixed(3),
    "-i", sourcePath, "-t", ((request.endMs - request.startMs) / 1000).toFixed(3), "-map", "0", "-c", "copy", outputPath,
  ], { timeoutMs: dependencies.timeoutMs ?? 120_000, signal: dependencies.signal });
  if (result.exitCode !== 0) throw new MediaPipelineError("INVALID_MEDIA");
  return { id, sourceAssetId: request.sourceAssetId, channelId: request.channelId, projectId: request.projectId,
    outputPath, startMs: request.startMs, endMs: request.endMs, durationMs: request.endMs - request.startMs,
    provenance: { kind: "source-clip", sourceAssetId: request.sourceAssetId, startMs: request.startMs, endMs: request.endMs } };
};
