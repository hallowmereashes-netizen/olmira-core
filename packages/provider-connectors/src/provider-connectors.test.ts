import { describe, expect, it } from "vitest";
import {
  DeterministicMockProvider,
  ElevenLabsProvider,
  GenerationCoordinator,
  HiggsfieldProvider,
  ProviderError,
  ProviderRegistry,
  createSafeProviderLog,
  mapElevenLabsVoiceRequest,
  normalizeProviderError,
  toAssetLibraryCandidate,
  type GenerationRequest,
  type ProviderCapability,
} from "./index.js";

const requestFor = (
  capability: ProviderCapability,
  overrides: Partial<GenerationRequest> = {},
): GenerationRequest => {
  const common = {
    requestId: `request-${capability}`,
    idempotencyKey: `idem-${capability}`,
    provider: "mock",
    channelId: "channel-a",
    projectId: "project-a",
    approval: { required: false, state: "not-required" as const },
    createdAt: "2026-08-07T10:00:00.000Z",
    ...overrides,
  };
  if (capability === "image-generation") {
    return { ...common, capability, input: { prompt: "synthetic image" } } as GenerationRequest;
  }
  if (capability === "video-generation") {
    return { ...common, capability, input: { prompt: "synthetic video" } } as GenerationRequest;
  }
  return {
    ...common,
    capability,
    input: { text: "synthetic voice", voiceId: "voice-fixture", outputFormat: "mp3" },
  } as GenerationRequest;
};

describe("provider registry", () => {
  it("capability ve provider adına göre çözümler", () => {
    const registry = new ProviderRegistry();
    const mock = new DeterministicMockProvider();
    registry.register(mock);
    expect(registry.getProviderForCapability("video-generation", "mock")).toBe(mock);
  });

  it("eksik provider için normalize hata üretir", () => {
    const registry = new ProviderRegistry();
    expect(() => registry.getProviderForCapability("voice-generation", "missing"))
      .toThrowError(expect.objectContaining({ code: "CAPABILITY_NOT_SUPPORTED" }));
  });
});

describe("provider skeletons and secrets", () => {
  it("yapılandırılmamış provider yalnız güvenli durum döndürür", async () => {
    const provider = HiggsfieldProvider.fromServerEnvironment({});
    expect(await provider.getConnectionStatus()).toBe("not-configured");
    await expect(provider.submit(requestFor("image-generation", { provider: "higgsfield" })))
      .rejects.toMatchObject({ code: "NOT_CONFIGURED" });
  });

  it("connection status ve log API anahtarını açığa çıkarmaz", async () => {
    const secret = "secret-fixture-value";
    const provider = ElevenLabsProvider.fromServerEnvironment({ ELEVENLABS_API_KEY: secret });
    const payload = JSON.stringify({
      status: await provider.getConnectionStatus(),
      descriptor: provider.descriptor,
      log: createSafeProviderLog({ event: "provider.ready", provider: "elevenlabs" }),
    });
    expect(payload).not.toContain(secret);
    expect(payload).not.toContain("authorization");
  });

  it("ElevenLabs ortak voice request alanlarını adapter sınırında eşler", () => {
    expect(mapElevenLabsVoiceRequest({
      text: "Merhaba",
      voiceId: "voice-1",
      outputFormat: "mp3_44100_128",
      voiceSettings: { stability: 0.5 },
    })).toEqual({
      text: "Merhaba",
      voiceId: "voice-1",
      outputFormat: "mp3_44100_128",
      voiceSettings: { stability: 0.5 },
    });
  });

  it("ücretli provider açık onay olmadan coordinator tarafından engellenir", async () => {
    const registry = new ProviderRegistry();
    registry.register(HiggsfieldProvider.fromServerEnvironment({ HIGGSFIELD_API_KEY: "fixture" }));
    const coordinator = new GenerationCoordinator(registry);
    await expect(coordinator.submit(requestFor("video-generation", {
      provider: "higgsfield",
      approval: { required: true, state: "required" },
    }))).rejects.toMatchObject({ code: "APPROVAL_REQUIRED" });
  });
});

describe("deterministic mock provider", () => {
  it.each([
    ["image-generation", "image"],
    ["video-generation", "video"],
    ["voice-generation", "audio"],
  ] as const)("%s başarılı sonuç üretir", async (capability, mediaType) => {
    const job = await new DeterministicMockProvider().submit(requestFor(capability));
    expect(job.status).toBe("completed");
    expect(job.result?.mediaType).toBe(mediaType);
  });

  it("processing durumundan completed durumuna geçer", async () => {
    const provider = new DeterministicMockProvider("processing");
    const processing = await provider.submit(requestFor("video-generation"));
    expect(processing.status).toBe("processing");
    expect((await provider.getJob(processing)).status).toBe("completed");
  });

  it("failure durumunu normalize eder", async () => {
    const job = await new DeterministicMockProvider("failure").submit(requestFor("image-generation"));
    expect(job).toMatchObject({ status: "failed", error: { code: "JOB_FAILED" } });
  });

  it("timeout durumunu ayırt eder", async () => {
    const job = await new DeterministicMockProvider("timeout").submit(requestFor("voice-generation"));
    expect(job).toMatchObject({ status: "failed", error: { code: "JOB_TIMEOUT", retryable: true } });
  });

  it("aktif job iptal edilebilir", async () => {
    const provider = new DeterministicMockProvider("processing");
    const job = await provider.submit(requestFor("video-generation"));
    expect((await provider.cancel(job)).status).toBe("cancelled");
  });

  it("aynı ownership ve idempotency key için ikinci pahalı job üretmez", async () => {
    const registry = new ProviderRegistry();
    registry.register(new DeterministicMockProvider());
    const coordinator = new GenerationCoordinator(registry);
    const request = requestFor("image-generation");
    const first = await coordinator.submit(request);
    const second = await coordinator.submit({ ...request, requestId: "duplicate-request" });
    expect(second).toBe(first);
  });

  it("idempotency anahtarını proje ve kanal ownership sınırı içinde tutar", async () => {
    const registry = new ProviderRegistry();
    registry.register(new DeterministicMockProvider());
    const coordinator = new GenerationCoordinator(registry);
    const first = await coordinator.submit(requestFor("image-generation"));
    const otherProject = await coordinator.submit(requestFor("image-generation", {
      requestId: "request-other-project",
      projectId: "project-b",
    }));
    expect(otherProject.jobId).not.toBe(first.jobId);
    expect(otherProject.projectId).toBe("project-b");
  });

  it("completed sonucu ownership koruyan Asset Library adayına dönüştürür", async () => {
    const job = await new DeterministicMockProvider().submit(requestFor("video-generation"));
    const candidate = toAssetLibraryCandidate(job.result!);
    expect(candidate).toMatchObject({
      channelId: "channel-a",
      projectId: "project-a",
      mediaType: "video",
      provider: "mock",
    });
  });
});

describe("normalized errors", () => {
  it("ham provider ayrıntısını kullanıcı mesajına sızdırmaz", () => {
    const normalized = normalizeProviderError(new Error("Authorization: Bearer secret-fixture"));
    expect(normalized.code).toBe("JOB_FAILED");
    expect(normalized.message).not.toContain("secret-fixture");
  });

  it("kararlı error code korur", () => {
    expect(normalizeProviderError(new ProviderError("RATE_LIMITED", { retryable: true })))
      .toMatchObject({ code: "RATE_LIMITED", retryable: true });
  });
});
