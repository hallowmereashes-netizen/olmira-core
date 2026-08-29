import { MediaPipelineError } from "./errors.js";
import { validateTimedTranscript, type MediaOwnership, type TimedTranscript } from "./transcript.js";

export interface TranscriptionWorkerRequest extends MediaOwnership {
  jobId: string; sourceAssetId: string; localMediaPath: string; modelId: string; modelPath: string;
  device: "cpu" | "cuda"; language?: string; wordTimestamps: boolean; vadEnabled: boolean;
  timeoutMs: number;
}
export type TranscriptionProgress = { jobId: string; status: "loading" | "transcribing" | "normalizing"; progress: number };
export type TranscriptionWorkerResponse =
  | { jobId: string; status: "completed"; transcript: TimedTranscript }
  | { jobId: string; status: "failed" | "cancelled"; errorCode: "MODEL_NOT_AVAILABLE" | "INVALID_MEDIA" | "PROCESS_CANCELLED" | "PROCESS_TIMEOUT" };

export const validateWorkerRequest = (request: TranscriptionWorkerRequest): TranscriptionWorkerRequest => {
  if (!request.jobId.trim() || !request.sourceAssetId.trim() || !request.channelId.trim() || !request.projectId.trim() ||
    !request.localMediaPath.trim() || !request.modelId.trim() || !request.modelPath.trim() || request.timeoutMs < 1) {
    throw new MediaPipelineError("WORKER_INVALID_RESPONSE");
  }
  return request;
};

export const validateWorkerResponse = (response: TranscriptionWorkerResponse, expected: TranscriptionWorkerRequest): TranscriptionWorkerResponse => {
  if (response.jobId !== expected.jobId) throw new MediaPipelineError("WORKER_INVALID_RESPONSE");
  if (response.status === "completed") {
    validateTimedTranscript(response.transcript);
    if (response.transcript.sourceAssetId !== expected.sourceAssetId || response.transcript.channelId !== expected.channelId ||
      response.transcript.projectId !== expected.projectId) throw new MediaPipelineError("WORKER_INVALID_RESPONSE");
  }
  return response;
};
