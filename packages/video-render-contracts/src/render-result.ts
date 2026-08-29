import type { VideoRenderJobStatus } from "./render-job.js";

export interface RenderFailure {
  readonly code: string;
  readonly message: string;
  readonly retryable: boolean;
  readonly details?: Readonly<Record<string, string>>;
}

export interface VideoRenderResult {
  readonly requestId: string;
  readonly jobId: string;
  readonly status: VideoRenderJobStatus;
  readonly outputPath?: string;
  readonly outputBytes?: number;
  readonly durationInFrames?: number;
  readonly codec?: string;
  readonly completedAt?: string;
  readonly checksum?: string;
  readonly failure?: RenderFailure;
}
