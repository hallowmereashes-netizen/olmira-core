import type { VideoRenderRequest } from "./render-request.js";
import type { RenderFailure } from "./render-result.js";

export type VideoRenderJobStatus =
  | "queued"
  | "processing"
  | "completed"
  | "failed"
  | "cancelled";

export interface VideoRenderJob {
  readonly jobId: string;
  readonly request: VideoRenderRequest;
  readonly status: VideoRenderJobStatus;
  readonly attempts: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly startedAt?: string;
  readonly completedAt?: string;
  readonly failure?: RenderFailure;
}
