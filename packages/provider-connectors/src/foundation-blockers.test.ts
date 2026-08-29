import { describe, expect, it } from "vitest";
import {
  DeterministicMockProvider,
  GenerationCoordinator,
  ProviderError,
  ProviderRegistry,
  transitionGenerationJob,
  type GenerationJob,
  type GenerationRequest,
  type GenerationResult,
  type Provider,
  type ProviderCapability,
  type ProviderConnectionStatus,
  type ProviderDescriptor,
} from "./index.js";

const now = "2026-08-07T12:00:00.000Z";

const resultFor = (job: GenerationJob): GenerationResult => ({
  resultId: `result-${job.jobId}`,
  jobId: job.jobId,
  provider: job.provider,
  capability: job.capability,
  channelId: job.channelId,
  projectId: job.projectId,
  mediaType: "image",
  sourceReference: `mock://${job.jobId}`,
  mimeType: "image/png",
  metadata: {},
  completedAt: now,
});

const jobFor = (status: GenerationJob["status"] = "pending"): GenerationJob => {
  const job: GenerationJob = {
    jobId: "job-1",
    requestId: "request-1",
    idempotencyKey: "idem-1",
    provider: "mock",
    capability: "image-generation",
    channelId: "channel-a",
    projectId: "project-a",
    status,
    createdAt: now,
    updatedAt: now,
  };
  return status === "completed" ? { ...job, result: resultFor(job) } : job;
};

const requestFor = (overrides: Partial<GenerationRequest> = {}): GenerationRequest => ({
  requestId: "request-1",
  idempotencyKey: "idem-1",
  provider: "test",
  capability: "image-generation",
  input: { prompt: "synthetic" },
  channelId: "channel-a",
  projectId: "project-a",
  approval: { required: false, state: "not-required" },
  createdAt: now,
  ...overrides,
} as GenerationRequest);

class TestProvider implements Provider {
  readonly descriptor: ProviderDescriptor;
  submitCallCount = 0;
  failNext = false;
  responseOwnership?: { channelId?: string; projectId?: string };

  constructor(
    name = "test",
    capabilities: readonly ProviderCapability[] = ["image-generation"],
  ) {
    this.descriptor = { name, capabilities, billable: false };
  }

  async getConnectionStatus(): Promise<ProviderConnectionStatus> {
    return "ready";
  }

  async submit(request: GenerationRequest): Promise<GenerationJob> {
    this.submitCallCount += 1;
    if (this.failNext) {
      this.failNext = false;
      throw new ProviderError("PROVIDER_UNAVAILABLE", { retryable: true });
    }
    return {
      jobId: `job-${request.projectId}-${request.idempotencyKey}`,
      requestId: request.requestId,
      idempotencyKey: request.idempotencyKey,
      provider: this.descriptor.name,
      capability: request.capability,
      channelId: this.responseOwnership?.channelId ?? request.channelId,
      projectId: this.responseOwnership?.projectId ?? request.projectId,
      status: "processing",
      createdAt: request.createdAt,
      updatedAt: request.createdAt,
    };
  }

  async getJob(job: GenerationJob): Promise<GenerationJob> {
    return transitionGenerationJob(job, {
      status: "completed",
      updatedAt: now,
      result: resultFor(job),
    });
  }

  async cancel(job: GenerationJob): Promise<GenerationJob> {
    return transitionGenerationJob(job, { status: "cancelled", updatedAt: now });
  }
}

describe("central generation state machine", () => {
  it("pending → submitted geçişine izin verir", () => {
    expect(transitionGenerationJob(jobFor(), { status: "submitted", updatedAt: now }).status)
      .toBe("submitted");
  });

  it("submitted → processing geçişine izin verir", () => {
    expect(transitionGenerationJob(jobFor("submitted"), { status: "processing", updatedAt: now }).status)
      .toBe("processing");
  });

  it.each(["failed", "cancelled"] as const)("processing → %s geçişine izin verir", (status) => {
    expect(transitionGenerationJob(jobFor("processing"), { status, updatedAt: now }).status).toBe(status);
  });

  it("processing → completed sonucunu korur", () => {
    const processing = jobFor("processing");
    const result = resultFor(processing);
    expect(transitionGenerationJob(processing, { status: "completed", updatedAt: now, result }))
      .toMatchObject({ status: "completed", result });
  });

  it.each([
    ["completed", "cancelled"],
    ["failed", "processing"],
    ["cancelled", "completed"],
  ] as const)("terminal %s → %s geçişini reddeder", (current, next) => {
    expect(() => transitionGenerationJob(jobFor(current), {
      status: next,
      updatedAt: now,
      result: next === "completed" ? resultFor(jobFor(current)) : undefined,
    })).toThrowError(expect.objectContaining({ code: "INVALID_STATE_TRANSITION" }));
  });

  it("cancelled job içine completed result taşınmasını engeller", () => {
    const processing = jobFor("processing");
    const cancelled = transitionGenerationJob(processing, {
      status: "cancelled",
      updatedAt: now,
      result: resultFor(processing),
    });
    expect(cancelled.result).toBeUndefined();
  });

  it("MockProvider completed job cancel mutasyonunu reddeder", async () => {
    const provider = new DeterministicMockProvider();
    const completed = await provider.submit({ ...requestFor(), provider: "mock" });
    await expect(provider.cancel(completed))
      .rejects.toMatchObject({ code: "INVALID_STATE_TRANSITION" });
  });
});

describe("concurrent idempotency", () => {
  it("eşzamanlı submit çağrılarında provider yalnız bir kez çağrılır", async () => {
    const provider = new TestProvider();
    const registry = new ProviderRegistry();
    registry.register(provider);
    const coordinator = new GenerationCoordinator(registry);
    const [first, second, third] = await Promise.all([
      coordinator.submit(requestFor()),
      coordinator.submit(requestFor({ requestId: "request-2" })),
      coordinator.submit(requestFor({ requestId: "request-3" })),
    ]);
    expect(provider.submitCallCount).toBe(1);
    expect(new Set([first.jobId, second.jobId, third.jobId]).size).toBe(1);
  });

  it("farklı projectId ve idempotencyKey ayrı işler üretir", async () => {
    const provider = new TestProvider();
    const registry = new ProviderRegistry();
    registry.register(provider);
    const coordinator = new GenerationCoordinator(registry);
    const jobs = await Promise.all([
      coordinator.submit(requestFor()),
      coordinator.submit(requestFor({ projectId: "project-b", requestId: "request-2" })),
      coordinator.submit(requestFor({ idempotencyKey: "idem-2", requestId: "request-3" })),
    ]);
    expect(provider.submitCallCount).toBe(3);
    expect(new Set(jobs.map((job) => job.jobId)).size).toBe(3);
  });

  it("başarısız in-flight kaydı temizler ve güvenli retry yapar", async () => {
    const provider = new TestProvider();
    provider.failNext = true;
    const registry = new ProviderRegistry();
    registry.register(provider);
    const coordinator = new GenerationCoordinator(registry);
    await expect(coordinator.submit(requestFor())).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
    await expect(coordinator.submit(requestFor())).resolves.toMatchObject({ status: "processing" });
    expect(provider.submitCallCount).toBe(2);
  });
});

describe("provider registration collision", () => {
  it("duplicate key reddedilir ve önceki provider korunur", () => {
    const registry = new ProviderRegistry();
    const first = new TestProvider("same", ["image-generation"]);
    registry.register(first);
    expect(() => registry.register(new TestProvider("same", ["image-generation"])))
      .toThrowError(expect.objectContaining({ code: "PROVIDER_ALREADY_REGISTERED" }));
    expect(registry.getProviderForCapability("image-generation", "same")).toBe(first);
  });

  it("farklı capability ve farklı provider aynı capability ile kaydedilebilir", () => {
    const registry = new ProviderRegistry();
    const image = new TestProvider("same", ["image-generation"]);
    const video = new TestProvider("same", ["video-generation"]);
    const otherImage = new TestProvider("other", ["image-generation"]);
    registry.register(image);
    registry.register(video);
    registry.register(otherImage);
    expect(registry.getProviderForCapability("video-generation", "same")).toBe(video);
    expect(registry.getProviderForCapability("image-generation", "other")).toBe(otherImage);
  });

  it("çoklu capability collision denemesini atomik reddeder", () => {
    const registry = new ProviderRegistry();
    registry.register(new TestProvider("same", ["image-generation"]));
    expect(() => registry.register(new TestProvider("same", ["image-generation", "video-generation"])))
      .toThrowError(expect.objectContaining({ code: "PROVIDER_ALREADY_REGISTERED" }));
    const video = new TestProvider("same", ["video-generation"]);
    expect(() => registry.register(video)).not.toThrow();
  });
});

describe("ownership boundaries", () => {
  it.each(["channelId", "projectId"] as const)("boş %s provider çağrısından önce reddedilir", async (field) => {
    const provider = new TestProvider();
    const registry = new ProviderRegistry();
    registry.register(provider);
    const coordinator = new GenerationCoordinator(registry);
    await expect(coordinator.submit(requestFor({ [field]: " " })))
      .rejects.toMatchObject({ code: "INVALID_OWNERSHIP" });
    expect(provider.submitCallCount).toBe(0);
  });

  it.each(["channelId", "projectId"] as const)("yanlış provider %s yanıtını canonical store'a almaz", async (field) => {
    const provider = new TestProvider();
    provider.responseOwnership = { [field]: "wrong-owner" };
    const registry = new ProviderRegistry();
    registry.register(provider);
    const coordinator = new GenerationCoordinator(registry);
    await expect(coordinator.submit(requestFor()))
      .rejects.toMatchObject({ code: "PROVIDER_RESPONSE_INVALID" });
    await expect(coordinator.submit(requestFor({ requestId: "safe-retry" })))
      .rejects.toMatchObject({ code: "PROVIDER_RESPONSE_INVALID" });
    expect(provider.submitCallCount).toBe(2);
  });

  it("expected caller ownership request ile eşleşmeden provider çağrılmaz", async () => {
    const provider = new TestProvider();
    const registry = new ProviderRegistry();
    registry.register(provider);
    const coordinator = new GenerationCoordinator(registry);
    await expect(coordinator.submit(requestFor(), { channelId: "channel-a", projectId: "project-b" }))
      .rejects.toMatchObject({ code: "INVALID_OWNERSHIP" });
    expect(provider.submitCallCount).toBe(0);
  });

  it("cross-project getJob ve cancel reddedilir; doğru ownership çalışır", async () => {
    const provider = new TestProvider();
    const registry = new ProviderRegistry();
    registry.register(provider);
    const coordinator = new GenerationCoordinator(registry);
    const job = await coordinator.submit(requestFor());
    const wrongOwner = { channelId: "channel-a", projectId: "project-b" };
    await expect(coordinator.getJob(job.jobId, wrongOwner))
      .rejects.toMatchObject({ code: "INVALID_OWNERSHIP" });
    await expect(coordinator.cancel(job.jobId, wrongOwner))
      .rejects.toMatchObject({ code: "INVALID_OWNERSHIP" });
    await expect(coordinator.getJob(job.jobId, requestFor()))
      .resolves.toMatchObject({ status: "completed" });
  });
});
