import { describe, expect, it, vi } from "vitest";
import { ProviderError, type RetryScheduler } from "@olmira/core-provider-connectors/server";
import { PexelsStockMediaProvider } from "./adapters/pexels.js";
import { PixabayStockMediaProvider } from "./adapters/pixabay.js";
import { CoverrStockMediaProvider } from "./adapters/coverr.js";
import { deriveOrderedSearchTerms } from "./ordered-search-terms.js";
import { downloadStockMediaCandidate } from "./download.js";
import { executeStockMediaSearch } from "./search.js";
import type { StockMediaCandidate, StockMediaSearchRequest } from "./contracts.js";
import type { StockMediaProvider, StockProviderFetch } from "./provider.js";

const request = (overrides: Partial<StockMediaSearchRequest> = {}): StockMediaSearchRequest => ({
  requestId: "req-1", channelId: "channel-a", projectId: "project-a", sceneId: "scene-1",
  sceneOrder: 0, query: "sleeping puppy", searchTermOrder: 0, mediaType: "video", limit: 3,
  ...overrides,
});
const jsonFetch = (body: unknown, status = 200): StockProviderFetch => vi.fn(async () => ({
  status, json: async () => body,
}));

const candidate = (overrides: Partial<StockMediaCandidate> = {}): StockMediaCandidate => ({
  id: "pexels:1", provider: "pexels", sourceId: "1", sourceReference: "https://cdn.example.com/a.mp4",
  sourcePageUrl: "https://pexels.com/video/1", mediaType: "video", mimeType: "video/mp4",
  width: 1920, height: 1080, durationSeconds: 8, thumbnailReference: "https://cdn.example.com/a.jpg",
  creatorName: "Creator", license: { licenseName: "Pexels License", attributionRequired: false },
  query: "puppy", rank: 0, sceneId: "scene-1", sceneOrder: 0, searchTermOrder: 0,
  channelId: "channel-a", projectId: "project-a", ...overrides,
});

describe("provider normalization", () => {
  it("normalizes Pexels without leaking its response shape", async () => {
    const provider = new PexelsStockMediaProvider("secret", jsonFetch({ videos: [{
      id: 7, url: "https://pexels.com/video/7", width: 1920, height: 1080, duration: 9,
      image: "https://img.example/7.jpg", user: { name: "Ada", url: "https://pexels.com/@ada" },
      video_files: [{ link: "https://cdn.example/low.mp4", width: 640, height: 360, file_type: "video/mp4" },
        { link: "https://cdn.example/high.mp4", width: 1920, height: 1080, file_type: "video/mp4" }],
    }] }));
    const [result] = await provider.search(request());
    expect(result).toMatchObject({ id: "pexels:7", sourceReference: "https://cdn.example/high.mp4", creatorName: "Ada", channelId: "channel-a" });
    expect(result).not.toHaveProperty("video_files");
  });

  it("normalizes Pixabay", async () => {
    const provider = new PixabayStockMediaProvider("secret", jsonFetch({ hits: [{
      id: 8, pageURL: "https://pixabay.com/videos/id-8", duration: 5, user: "Lin", user_id: 4,
      videos: { large: { url: "https://cdn.example/8.mp4", width: 1280, height: 720 } },
    }] }));
    expect((await provider.search(request()))[0]).toMatchObject({ id: "pixabay:8", width: 1280, creatorName: "Lin" });
  });

  it("normalizes Coverr", async () => {
    const provider = new CoverrStockMediaProvider("secret", jsonFetch({ hits: [{
      id: "night", url: "https://coverr.co/videos/night", width: 1920, height: 1080, duration: 11,
      urls: { mp4_download: "https://cdn.example/night.mp4" }, user: { name: "Mira" },
    }] }));
    expect((await provider.search(request()))[0]).toMatchObject({ id: "coverr:night", durationSeconds: 11, creatorName: "Mira" });
  });
});

describe("ordered search and orchestration", () => {
  it("is deterministic and preserves scene order", () => {
    const scenes = [
      { sceneId: "later", order: 2, text: "Golden moon over calm clouds" },
      { sceneId: "first", order: 1, text: "Sleeping puppy", explicitSearchTerms: ["quiet puppy", "night"] },
    ];
    const first = deriveOrderedSearchTerms(scenes);
    expect(deriveOrderedSearchTerms(scenes)).toEqual(first);
    expect(first.map((term) => term.sceneId)).toEqual(["first", "first", "first", "later", "later", "later"]);
    expect(first[0]?.term).toBe("quiet puppy");
  });

  it("uses bounded retry, preserves ownership and does not duplicate a candidate", async () => {
    let calls = 0;
    const provider: StockMediaProvider = { name: "pexels", search: async () => {
      calls += 1;
      if (calls === 1) throw new ProviderError("RATE_LIMITED", { retryable: true });
      return [candidate(), candidate()];
    } };
    const scheduler: RetryScheduler = { random: () => 0.5, sleep: vi.fn(async () => undefined) };
    const result = await executeStockMediaSearch(provider, {
      requestId: "r", channelId: "channel-a", projectId: "project-a", mediaType: "video",
      terms: [{ sceneId: "scene-1", sceneOrder: 0, term: "puppy", termOrder: 0 }], limitPerTerm: 2,
    }, { retryPolicy: { maxAttempts: 2, baseDelayMs: 1, maxDelayMs: 1, jitterRatio: 0 }, retryScheduler: scheduler });
    expect(calls).toBe(2); expect(result).toHaveLength(1); expect(result[0]).toMatchObject({ channelId: "channel-a", projectId: "project-a" });
  });

  it("does not retry a non-retryable error", async () => {
    const search = vi.fn(async () => { throw new ProviderError("INVALID_REQUEST"); });
    await expect(executeStockMediaSearch({ name: "pexels", search }, {
      requestId: "r", channelId: "channel-a", projectId: "project-a", mediaType: "video",
      terms: [{ sceneId: "s", sceneOrder: 0, term: "x", termOrder: 0 }], limitPerTerm: 1,
    })).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(search).toHaveBeenCalledOnce();
  });

  it("rejects a cross-project provider response", async () => {
    const provider: StockMediaProvider = { name: "pexels", search: async () => [candidate({ projectId: "forged" })] };
    await expect(executeStockMediaSearch(provider, {
      requestId: "r", channelId: "channel-a", projectId: "project-a", mediaType: "video",
      terms: [{ sceneId: "s", sceneOrder: 0, term: "x", termOrder: 0 }], limitPerTerm: 1,
    })).rejects.toMatchObject({ code: "INVALID_OWNERSHIP" });
  });

  it("stops before work when cancelled", async () => {
    const controller = new AbortController(); controller.abort();
    const search = vi.fn();
    await expect(executeStockMediaSearch({ name: "pexels", search }, {
      requestId: "r", channelId: "channel-a", projectId: "project-a", mediaType: "video", terms: [], limitPerTerm: 1,
    }, undefined, { signal: controller.signal })).rejects.toMatchObject({ code: "OPERATION_CANCELLED" });
    expect(search).not.toHaveBeenCalled();
  });
});

describe("secure Asset Library handoff", () => {
  const context = { actorId: "user", ownership: { channelId: "channel-a", projectId: "project-a" }, authenticatedAt: "2026-08-24T00:00:00.000Z", source: "server-session" as const };
  const dependencies = (overrides: Record<string, unknown> = {}) => ({
    policy: { maxBytes: 8, timeoutMs: 100, maxRedirects: 1, allowedMimeTypes: ["video/mp4"] },
    resolver: { resolve: async () => ["203.0.113.10"] },
    fetch: async () => ({ status: 200, headers: { "content-type": "video/mp4", "content-length": "4" }, bytes: async () => new Uint8Array([0, 1, 2, 3]) }),
    magicValidator: { validate: async () => true }, now: () => "2026-08-24T01:00:00.000Z", ...overrides,
  });

  it("preserves ownership and provenance after secure download", async () => {
    const result = await downloadStockMediaCandidate(candidate(), context, dependencies());
    expect(result).toMatchObject({ channelId: "channel-a", projectId: "project-a", acquiredAt: "2026-08-24T01:00:00.000Z",
      provenance: { provider: "pexels", sourceId: "1", sourcePageUrl: "https://pexels.com/video/1" } });
  });

  it("rejects cross-project access", async () => {
    await expect(downloadStockMediaCandidate(candidate({ projectId: "other" }), context, dependencies())).rejects.toMatchObject({ code: "AUTHORIZATION_FAILED" });
  });

  it.each([
    ["http URL", "http://example.com/a.mp4"],
    ["localhost", "https://localhost/a.mp4"],
    ["private address", "https://10.0.0.2/a.mp4"],
  ])("rejects %s", async (_label, sourceReference) => {
    await expect(downloadStockMediaCandidate(candidate({ sourceReference }), context, dependencies())).rejects.toMatchObject({ code: "ASSET_URL_BLOCKED" });
  });

  it("rejects unsupported MIME", async () => {
    await expect(downloadStockMediaCandidate(candidate(), context, dependencies({
      fetch: async () => ({ status: 200, headers: { "content-type": "text/html" }, bytes: async () => new Uint8Array() }),
    }))).rejects.toMatchObject({ code: "ASSET_MIME_MISMATCH" });
  });

  it("rejects oversized assets", async () => {
    await expect(downloadStockMediaCandidate(candidate(), context, dependencies({
      fetch: async () => ({ status: 200, headers: { "content-type": "video/mp4", "content-length": "99" }, bytes: async () => new Uint8Array() }),
    }))).rejects.toMatchObject({ code: "ASSET_TOO_LARGE" });
  });

  it("revalidates a redirect target and rejects a private host", async () => {
    await expect(downloadStockMediaCandidate(candidate(), context, dependencies({
      fetch: async () => ({ status: 302, headers: { location: "https://192.168.1.20/a.mp4" }, bytes: async () => new Uint8Array() }),
    }))).rejects.toMatchObject({ code: "ASSET_URL_BLOCKED" });
  });

  it("rejects content that fails magic-byte validation", async () => {
    await expect(downloadStockMediaCandidate(candidate(), context, dependencies({
      magicValidator: { validate: async () => false },
    }))).rejects.toMatchObject({ code: "ASSET_MIME_MISMATCH" });
  });
});

describe("server boundary", () => {
  it("keeps provider adapters and secret environment names out of client source", async () => {
    const client = await import("./client.js");
    expect(client).not.toHaveProperty("PexelsStockMediaProvider");
    expect(JSON.stringify(client)).not.toMatch(/PEXELS_API_KEY|PIXABAY_API_KEY|COVERR_API_KEY/);
  });
});
