import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  GenerationCoordinator,
  ProcessLocalIdempotencyStore,
  ProviderError,
  ProviderRegistry,
  assertGenerationApproved,
  createGenerationRequestFingerprint,
  downloadProviderAsset,
  redactSensitiveData,
  runWithRetry,
  runWithOperationTimeout,
  type GenerationJob,
  type GenerationRequest,
  type GenerationResult,
  type IdempotencyRecord,
  type IdempotencyReservation,
  type IdempotencyStore,
  type NormalizedProviderError,
  type Provider,
  type ProviderConnectionStatus,
  type ProviderDescriptor,
  type RetryScheduler,
} from "./index.js";

const NOW = "2026-08-11T12:00:00.000Z";

class SharedPersistentStore implements IdempotencyStore {
  readonly persistent = true;
  private readonly delegate = new ProcessLocalIdempotencyStore();
  get(key: string): Promise<IdempotencyRecord | undefined> { return this.delegate.get(key); }
  reserve(key: string, token: string, now: string, staleAfterMs: number): Promise<IdempotencyReservation> {
    return this.delegate.reserve(key, token, now, staleAfterMs);
  }
  complete(key: string, token: string, job: GenerationJob, now: string): Promise<void> {
    return this.delegate.complete(key, token, job, now);
  }
  fail(key: string, token: string, error: NormalizedProviderError, now: string): Promise<void> {
    return this.delegate.fail(key, token, error, now);
  }
  release(key: string, token: string): Promise<void> { return this.delegate.release(key, token); }
}

class CountingBillableProvider implements Provider {
  readonly descriptor: ProviderDescriptor = {
    name: "billable-fixture",
    capabilities: ["image-generation"],
    billable: true,
  };
  submits = 0;
  failNext = false;
  gate?: Promise<void>;

  async getConnectionStatus(): Promise<ProviderConnectionStatus> { return "ready"; }
  async submit(request: GenerationRequest): Promise<GenerationJob> {
    this.submits += 1;
    if (this.gate) await this.gate;
    if (this.failNext) {
      this.failNext = false;
      throw new ProviderError("PROVIDER_UNAVAILABLE", { retryable: true });
    }
    return {
      jobId: `job-${request.requestId}`,
      requestId: request.requestId,
      idempotencyKey: request.idempotencyKey,
      provider: request.provider,
      capability: request.capability,
      channelId: request.channelId,
      projectId: request.projectId,
      status: "submitted",
      createdAt: request.createdAt,
      updatedAt: request.createdAt,
    };
  }
  async getJob(job: GenerationJob): Promise<GenerationJob> { return job; }
  async cancel(job: GenerationJob): Promise<GenerationJob> { return { ...job, status: "cancelled" }; }
}

const approvedRequest = (overrides: Partial<GenerationRequest> = {}): GenerationRequest => {
  const draft: GenerationRequest = {
    requestId: "request-1",
    idempotencyKey: "logical-1",
    provider: "billable-fixture",
    capability: "image-generation",
    input: { prompt: "a calm moon", width: 1024, height: 1024 },
    channelId: "channel-a",
    projectId: "project-a",
    approval: { required: true, state: "required" },
    createdAt: NOW,
    ...overrides,
  } as GenerationRequest;
  return {
    ...draft,
    approval: {
      required: true,
      state: "approved",
      approvedAt: NOW,
      approvedBy: "user-123",
      authority: "server",
      requestFingerprint: createGenerationRequestFingerprint(draft),
    },
  };
};

const setup = (provider = new CountingBillableProvider(), store = new SharedPersistentStore()) => {
  const registry = new ProviderRegistry();
  registry.register(provider);
  return { provider, store, registry };
};

const authFor = (request: GenerationRequest) => ({
  actorId: "user-123",
  ownership: { channelId: request.channelId, projectId: request.projectId },
  authenticatedAt: NOW,
  source: "server-session" as const,
});

describe("persistent idempotency", () => {
  it("reuses a completed job after coordinator restart", async () => {
    const { provider, store, registry } = setup();
    const request = approvedRequest();
    const first = await new GenerationCoordinator(registry, { idempotencyStore: store })
      .submitAuthorized(request, authFor(request));
    const second = await new GenerationCoordinator(registry, { idempotencyStore: store })
      .submitAuthorized(request, authFor(request));
    expect(second).toEqual(first);
    expect(provider.submits).toBe(1);
  });

  it("atomically allows only one coordinator to submit", async () => {
    let release!: () => void;
    const provider = new CountingBillableProvider();
    provider.gate = new Promise<void>((resolve) => { release = resolve; });
    const { store, registry } = setup(provider);
    const request = approvedRequest();
    const first = new GenerationCoordinator(registry, { idempotencyStore: store })
      .submitAuthorized(request, authFor(request));
    await Promise.resolve();
    await expect(new GenerationCoordinator(registry, { idempotencyStore: store })
      .submitAuthorized(request, authFor(request)))
      .rejects.toMatchObject({ code: "IDEMPOTENCY_IN_PROGRESS" });
    release();
    await first;
    expect(provider.submits).toBe(1);
  });

  it("allows a safe retry after a failed reservation", async () => {
    const provider = new CountingBillableProvider();
    provider.failNext = true;
    const { store, registry } = setup(provider);
    const coordinator = new GenerationCoordinator(registry, {
      idempotencyStore: store,
      retryPolicy: { maxAttempts: 1, baseDelayMs: 0, maxDelayMs: 0, jitterRatio: 0 },
    });
    const request = approvedRequest();
    await expect(coordinator.submitAuthorized(request, authFor(request))).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
    await expect(coordinator.submitAuthorized(request, authFor(request))).resolves.toMatchObject({ status: "submitted" });
    expect(provider.submits).toBe(2);
  });

  it("keeps identical requests isolated by project", async () => {
    const { provider, store, registry } = setup();
    const first = approvedRequest();
    const second = approvedRequest({ requestId: "request-2", projectId: "project-b" });
    await new GenerationCoordinator(registry, { idempotencyStore: store }).submitAuthorized(first, authFor(first));
    await new GenerationCoordinator(registry, { idempotencyStore: store }).submitAuthorized(second, authFor(second));
    expect(provider.submits).toBe(2);
  });

  it("takes over only stale reservations", async () => {
    const store = new ProcessLocalIdempotencyStore();
    await expect(store.reserve("key", "one", NOW, 1000)).resolves.toMatchObject({ acquired: true });
    await expect(store.reserve("key", "two", "2026-08-11T12:00:00.500Z", 1000))
      .resolves.toMatchObject({ acquired: false });
    await expect(store.reserve("key", "three", "2026-08-11T12:00:02.000Z", 1000))
      .resolves.toMatchObject({ acquired: true });
  });

  it("fails closed for billable providers without a persistent store", async () => {
    const { registry } = setup();
    const request = approvedRequest();
    await expect(new GenerationCoordinator(registry).submitAuthorized(request, authFor(request)))
      .rejects.toMatchObject({ code: "IDEMPOTENCY_STORE_REQUIRED" });
  });
});

describe("server and client export boundary", () => {
  it("publishes a browser-safe root and an explicit server entry", () => {
    const packageJson = JSON.parse(readFileSync("packages/provider-connectors/package.json", "utf8"));
    expect(packageJson.exports["."].default).toBe("./dist/client.js");
    expect(packageJson.exports["./server"].default).toBe("./dist/server.js");
    const client = readFileSync("packages/provider-connectors/src/client.ts", "utf8");
    expect(client).not.toMatch(/HiggsfieldProvider|ElevenLabsProvider|GenerationCoordinator/);
    expect(client).not.toMatch(/HIGGSFIELD_API_KEY|ELEVENLABS_API_KEY/);
    const server = readFileSync("packages/provider-connectors/src/server.ts", "utf8");
    expect(server).toMatch(/adapters\/higgsfield/);
    expect(server).toMatch(/adapters\/elevenlabs/);
  });

  it("keeps secret environment names out of the browser-safe surface", () => {
    const clientSurface = ["client.ts", "contracts.ts", "assets.ts"]
      .map((file) => readFileSync(`packages/provider-connectors/src/${file}`, "utf8"))
      .join("\n");
    expect(clientSurface).not.toContain("HIGGSFIELD_API_KEY");
    expect(clientSurface).not.toContain("ELEVENLABS_API_KEY");
  });
});

describe("safe provider logging", () => {
  it("redacts cause, authorization, prompt and nested secrets", () => {
    const raw = {
      cause: new Error("Bearer live-secret-token"),
      headers: { Authorization: "Bearer abc.def", safe: "ok" },
      prompt: "private user prompt",
      nested: { apiKey: "super-secret", list: [{ text: "private" }, "token=hidden"] },
    };
    const serialized = JSON.stringify(redactSensitiveData(raw));
    expect(serialized).not.toContain("live-secret-token");
    expect(serialized).not.toContain("abc.def");
    expect(serialized).not.toContain("private user prompt");
    expect(serialized).not.toContain("super-secret");
    expect(serialized).not.toContain("token=hidden");
    expect(serialized).toContain("ok");
  });

  it("does not use raw console logging in production provider sources", () => {
    const files = ["coordinator.ts", "logging.ts", "errors.ts", "adapters/base-skeleton.ts",
      "adapters/higgsfield.ts", "adapters/elevenlabs.ts"];
    const sources = files.map((file) => readFileSync(`packages/provider-connectors/src/${file}`, "utf8"));
    expect(sources.join("\n")).not.toMatch(/console\.(log|error|warn)\s*\(/);
  });
});

describe("retry, cancellation and timeout policies", () => {
  const scheduler = (): RetryScheduler & { delays: number[] } => ({
    delays: [],
    random: () => 0.5,
    async sleep(delayMs) { this.delays.push(delayMs); },
  });

  it("retries transient errors with deterministic exponential backoff", async () => {
    const clock = scheduler();
    let attempts = 0;
    const result = await runWithRetry(async () => {
      attempts += 1;
      if (attempts < 3) throw new ProviderError("RATE_LIMITED");
      return "ok";
    }, { maxAttempts: 3, baseDelayMs: 100, maxDelayMs: 1000, jitterRatio: 0 }, clock);
    expect(result).toBe("ok");
    expect(attempts).toBe(3);
    expect(clock.delays).toEqual([100, 200]);
  });

  it("does not retry authentication or invalid requests", async () => {
    const clock = scheduler();
    let attempts = 0;
    await expect(runWithRetry(async () => {
      attempts += 1;
      throw new ProviderError("AUTH_FAILED");
    }, { maxAttempts: 3, baseDelayMs: 1, maxDelayMs: 2, jitterRatio: 0 }, clock))
      .rejects.toMatchObject({ code: "AUTH_FAILED" });
    expect(attempts).toBe(1);
    expect(clock.delays).toEqual([]);
  });

  it("stops at max attempts without creating a new logical request", async () => {
    const clock = scheduler();
    let attempts = 0;
    await expect(runWithRetry(async () => {
      attempts += 1;
      throw new ProviderError("PROVIDER_UNAVAILABLE", { retryable: true });
    }, { maxAttempts: 2, baseDelayMs: 5, maxDelayMs: 10, jitterRatio: 0 }, clock))
      .rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
    expect(attempts).toBe(2);
    expect(clock.delays).toEqual([5]);
  });

  it("rejects an AbortSignal before submit", async () => {
    const { registry } = setup();
    const controller = new AbortController();
    controller.abort();
    const request = approvedRequest();
    await expect(new GenerationCoordinator(registry, { idempotencyStore: new SharedPersistentStore() })
      .submitAuthorized(request, authFor(request), { signal: controller.signal }))
      .rejects.toMatchObject({ code: "OPERATION_CANCELLED" });
  });

  it("enforces an expired deadline before provider submission", async () => {
    const { provider, registry } = setup();
    const request = approvedRequest();
    await expect(new GenerationCoordinator(registry, {
      idempotencyStore: new SharedPersistentStore(),
      retryPolicy: { maxAttempts: 1, baseDelayMs: 0, maxDelayMs: 0, jitterRatio: 0 },
    }).submitAuthorized(request, authFor(request), { deadlineAt: "2000-01-01T00:00:00.000Z" }))
      .rejects.toMatchObject({ code: "JOB_TIMEOUT" });
    expect(provider.submits).toBe(0);
  });

  it("uses local cancellation when the provider cannot cancel", async () => {
    const provider = new CountingBillableProvider();
    provider.descriptor.supportsCancellation = false;
    const { registry, store } = setup(provider);
    const coordinator = new GenerationCoordinator(registry, { idempotencyStore: store });
    const request = approvedRequest();
    const context = authFor(request);
    const job = await coordinator.submitAuthorized(request, context);
    const cancelled = await coordinator.cancelAuthorized(job.jobId, context);
    expect(cancelled.status).toBe("cancelled");
    provider.getJob = async (lateJob) => ({
      ...lateJob,
      status: "completed",
      result: {
        resultId: "late-result",
        jobId: lateJob.jobId,
        provider: lateJob.provider,
        capability: lateJob.capability,
        channelId: lateJob.channelId,
        projectId: lateJob.projectId,
        mediaType: "image",
        sourceReference: "https://example.invalid/late.png",
        mimeType: "image/png",
        metadata: {},
        completedAt: NOW,
      },
    });
    await expect(coordinator.getJobAuthorized(job.jobId, context))
      .resolves.toMatchObject({ status: "cancelled" });
  });

  it("aborts an operation while it is processing", async () => {
    const controller = new AbortController();
    const running = runWithOperationTimeout(
      (signal) => new Promise<void>((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error("raw abort")), { once: true });
      }),
      1000,
      { signal: controller.signal },
    );
    controller.abort();
    await expect(running).rejects.toMatchObject({ code: "OPERATION_CANCELLED" });
  });
});

describe("server authorization", () => {
  it("allows the authenticated project request", async () => {
    const { registry, store } = setup();
    const request = approvedRequest();
    await expect(new GenerationCoordinator(registry, { idempotencyStore: store })
      .submitAuthorized(request, authFor(request))).resolves.toMatchObject({ projectId: "project-a" });
  });

  it("blocks missing auth context before a billable provider call", async () => {
    const { provider, registry, store } = setup();
    await expect(new GenerationCoordinator(registry, { idempotencyStore: store }).submit(approvedRequest()))
      .rejects.toMatchObject({ code: "AUTH_CONTEXT_REQUIRED" });
    expect(provider.submits).toBe(0);
  });

  it("blocks forged project and channel ownership before provider submission", async () => {
    const { provider, registry, store } = setup();
    const request = approvedRequest();
    const forged = { ...authFor(request), ownership: { channelId: "other", projectId: "other" } };
    await expect(new GenerationCoordinator(registry, { idempotencyStore: store })
      .submitAuthorized(request, forged)).rejects.toMatchObject({ code: "AUTHORIZATION_FAILED" });
    expect(provider.submits).toBe(0);
  });

  it("rejects cross-tenant getJob and cancel", async () => {
    const { registry, store } = setup();
    const request = approvedRequest();
    const coordinator = new GenerationCoordinator(registry, { idempotencyStore: store });
    const job = await coordinator.submitAuthorized(request, authFor(request));
    const foreign = { ...authFor(request), ownership: { channelId: "channel-a", projectId: "project-b" } };
    await expect(coordinator.getJobAuthorized(job.jobId, foreign))
      .rejects.toMatchObject({ code: "INVALID_OWNERSHIP" });
    await expect(coordinator.cancelAuthorized(job.jobId, foreign))
      .rejects.toMatchObject({ code: "INVALID_OWNERSHIP" });
  });
});

describe("asset download security", () => {
  const baseResult = (sourceReference = "https://cdn.example.com/output.png"): GenerationResult => ({
    resultId: "result-1",
    jobId: "job-1",
    provider: "fixture",
    capability: "image-generation",
    channelId: "channel-a",
    projectId: "project-a",
    mediaType: "image",
    sourceReference,
    mimeType: "image/png",
    metadata: {},
    completedAt: NOW,
    sourceExpiresAt: "2026-08-12T12:00:00.000Z",
  });
  const policy = {
    maxBytes: 1024,
    timeoutMs: 100,
    maxRedirects: 2,
    allowedMimeTypes: ["image/png", "video/mp4", "audio/mpeg"],
  };
  const resolver = { resolve: async () => ["203.0.113.10"] };
  const okResponse = {
    status: 200,
    headers: { "content-type": "image/png", "content-length": "4" },
    bytes: async () => new Uint8Array([137, 80, 78, 71]),
  };

  it.each([
    "http://cdn.example.com/output.png",
    "https://localhost/output.png",
    "https://127.0.0.1/output.png",
    "https://10.1.2.3/output.png",
    "https://172.16.1.2/output.png",
    "https://192.168.1.2/output.png",
    "https://169.254.169.254/latest/meta-data",
  ])("blocks unsafe source %s", async (sourceReference) => {
    await expect(downloadProviderAsset(baseResult(sourceReference), {
      policy, resolver, fetch: async () => okResponse,
    })).rejects.toMatchObject({ code: "ASSET_URL_BLOCKED" });
  });

  it("revalidates a redirect target and blocks private destinations", async () => {
    await expect(downloadProviderAsset(baseResult(), {
      policy,
      resolver,
      fetch: async () => ({ status: 302, headers: { location: "https://127.0.0.1/private" }, bytes: async () => new Uint8Array() }),
    })).rejects.toMatchObject({ code: "ASSET_URL_BLOCKED" });
  });

  it("blocks declared and actual oversized assets", async () => {
    await expect(downloadProviderAsset(baseResult(), {
      policy,
      resolver,
      fetch: async () => ({ ...okResponse, headers: { ...okResponse.headers, "content-length": "2048" } }),
    })).rejects.toMatchObject({ code: "ASSET_TOO_LARGE" });
    await expect(downloadProviderAsset(baseResult(), {
      policy: { ...policy, maxBytes: 2 }, resolver, fetch: async () => okResponse,
    })).rejects.toMatchObject({ code: "ASSET_TOO_LARGE" });
  });

  it("blocks MIME mismatch and failed magic validation", async () => {
    await expect(downloadProviderAsset(baseResult(), {
      policy,
      resolver,
      fetch: async () => ({ ...okResponse, headers: { ...okResponse.headers, "content-type": "video/mp4" } }),
    })).rejects.toMatchObject({ code: "ASSET_MIME_MISMATCH" });
    await expect(downloadProviderAsset(baseResult(), {
      policy, resolver, fetch: async () => okResponse,
      magicValidator: { validate: async () => false },
    })).rejects.toMatchObject({ code: "ASSET_MIME_MISMATCH" });
  });

  it("accepts a valid public HTTPS asset candidate", async () => {
    await expect(downloadProviderAsset(baseResult(), {
      policy, resolver, fetch: async () => okResponse,
      magicValidator: { validate: async (bytes) => bytes[0] === 137 },
    })).resolves.toMatchObject({ mimeType: "image/png", sourceExpiresAt: "2026-08-12T12:00:00.000Z" });
  });
});

describe("approval fingerprint", () => {
  const provider = new CountingBillableProvider();

  it("accepts the exact server-approved request", () => {
    expect(() => assertGenerationApproved(provider, approvedRequest())).not.toThrow();
  });

  it.each([
    ["prompt", (request: GenerationRequest) => ({ ...request, input: { prompt: "changed" } })],
    ["project", (request: GenerationRequest) => ({ ...request, projectId: "forged" })],
    ["settings", (request: GenerationRequest) => ({ ...request, input: { prompt: "a calm moon", width: 512 } })],
  ])("rejects a changed %s", (_label, mutate) => {
    expect(() => assertGenerationApproved(provider, mutate(approvedRequest()) as GenerationRequest))
      .toThrowError(expect.objectContaining({ code: "APPROVAL_INVALID" }));
  });

  it("is deterministic across object key ordering", () => {
    const left = approvedRequest({ costScope: { currency: "USD", estimate: 2 } });
    const right = approvedRequest({ costScope: { estimate: 2, currency: "USD" } });
    expect(createGenerationRequestFingerprint(left)).toBe(createGenerationRequestFingerprint(right));
  });

  it("rejects a changed voice id and output format", () => {
    const draft = approvedRequest({
      capability: "voice-generation",
      input: { text: "sleep well", voiceId: "voice-a", outputFormat: "mp3" },
    } as Partial<GenerationRequest>);
    const changed = {
      ...draft,
      input: { text: "sleep well", voiceId: "voice-b", outputFormat: "wav" },
    } as GenerationRequest;
    expect(() => assertGenerationApproved(provider, changed))
      .toThrowError(expect.objectContaining({ code: "APPROVAL_INVALID" }));
  });

  it("rejects a self-asserted approval", () => {
    const request = approvedRequest();
    request.approval.authority = undefined;
    expect(() => assertGenerationApproved(provider, request))
      .toThrowError(expect.objectContaining({ code: "APPROVAL_INVALID" }));
  });
});
