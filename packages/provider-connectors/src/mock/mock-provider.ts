import type {
  GenerationJob,
  GenerationRequest,
  GenerationResult,
  Provider,
  ProviderCapability,
  ProviderConnectionStatus,
  ProviderDescriptor,
} from "../contracts.js";
import { ProviderError } from "../errors.js";
import { transitionGenerationJob } from "../state-machine.js";

export type MockScenario = "success" | "processing" | "failure" | "timeout";

const requestKey = (request: GenerationRequest): string =>
  [request.channelId, request.projectId, request.capability, request.idempotencyKey].join(":");

const jobKey = (job: GenerationJob): string =>
  [job.channelId, job.projectId, job.capability, job.idempotencyKey].join(":");

const mediaFor = (capability: ProviderCapability): Pick<GenerationResult, "mediaType" | "mimeType"> => {
  if (capability === "image-generation") return { mediaType: "image", mimeType: "image/png" };
  if (capability === "video-generation") return { mediaType: "video", mimeType: "video/mp4" };
  return { mediaType: "audio", mimeType: "audio/mpeg" };
};

export class DeterministicMockProvider implements Provider {
  readonly descriptor: ProviderDescriptor = {
    name: "mock",
    capabilities: ["image-generation", "video-generation", "voice-generation"],
    billable: false,
  };

  private readonly jobs = new Map<string, GenerationJob>();

  constructor(private readonly scenario: MockScenario = "success") {}

  async getConnectionStatus(): Promise<ProviderConnectionStatus> {
    return "ready";
  }

  async submit(request: GenerationRequest): Promise<GenerationJob> {
    const key = requestKey(request);
    const existing = this.jobs.get(key);
    if (existing) return existing;
    const now = request.createdAt;
    const pending: GenerationJob = {
      jobId: `mock-job-${request.requestId}`,
      providerJobId: `mock-provider-${request.requestId}`,
      requestId: request.requestId,
      idempotencyKey: request.idempotencyKey,
      provider: "mock",
      capability: request.capability,
      channelId: request.channelId,
      projectId: request.projectId,
      status: "pending",
      createdAt: now,
      updatedAt: now,
    };

    const submitted = transitionGenerationJob(pending, { status: "submitted", updatedAt: now });
    const processing = transitionGenerationJob(submitted, { status: "processing", updatedAt: now });
    const job = this.scenario === "failure"
      ? transitionGenerationJob(processing, {
        status: "failed",
        updatedAt: now,
        error: new ProviderError("JOB_FAILED").toNormalized(),
      })
      : this.scenario === "timeout"
        ? transitionGenerationJob(processing, {
          status: "failed",
          updatedAt: now,
          error: new ProviderError("JOB_TIMEOUT", { retryable: true }).toNormalized(),
        })
        : this.scenario === "processing"
          ? processing
          : this.complete(processing);
    this.jobs.set(key, job);
    return job;
  }

  async getJob(job: GenerationJob): Promise<GenerationJob> {
    const key = jobKey(job);
    const stored = this.jobs.get(key);
    if (!stored) throw new ProviderError("JOB_FAILED");
    if (this.scenario === "processing" && stored.status === "processing") {
      const completed = this.complete(stored);
      this.jobs.set(key, completed);
      return completed;
    }
    return stored;
  }

  async cancel(job: GenerationJob): Promise<GenerationJob> {
    const key = jobKey(job);
    const stored = this.jobs.get(key);
    if (!stored) throw new ProviderError("JOB_FAILED");
    const cancelled = transitionGenerationJob(stored, {
      status: "cancelled",
      updatedAt: stored.updatedAt,
    });
    this.jobs.set(key, cancelled);
    return cancelled;
  }

  private complete(job: GenerationJob): GenerationJob {
    const media = mediaFor(job.capability);
    const result: GenerationResult = {
      resultId: `mock-result-${job.requestId}`,
      jobId: job.jobId,
      provider: "mock",
      capability: job.capability,
      channelId: job.channelId,
      projectId: job.projectId,
      mediaType: media.mediaType,
      mimeType: media.mimeType,
      sourceReference: `mock://generated/${job.requestId}`,
      metadata: { deterministic: true },
      completedAt: job.updatedAt,
    };
    if (job.capability === "image-generation" || job.capability === "video-generation") {
      result.width = 1920;
      result.height = 1080;
    }
    if (job.capability === "video-generation" || job.capability === "voice-generation") {
      result.durationSeconds = 10;
    }
    return transitionGenerationJob(job, {
      status: "completed",
      updatedAt: job.updatedAt,
      result,
    });
  }
}
