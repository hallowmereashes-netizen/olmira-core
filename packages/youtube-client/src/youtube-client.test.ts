import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { RetryScheduler } from "@olmira/core-provider-connectors/server";
import {
  classifyRadarVideoFormat,
  parseIsoDurationSeconds,
  toLegacyCompetitorChannel,
  toLegacyCompetitorVideo,
} from "./index.js";
import {
  GoogleYouTubeIntelligenceProvider,
  InMemoryRadarQuotaStore,
  InMemoryRadarResponseCache,
  type YouTubeApiTransport,
} from "./server.js";

const channel = {
  id: "UC_ONE",
  etag: "channel-etag",
  snippet: {
    title: "Signal Channel",
    description: "Competitive intelligence",
    publishedAt: "2020-01-01T00:00:00Z",
    customUrl: "@signal",
    country: "TR",
    thumbnails: { high: { url: "https://img.youtube.com/channel.jpg", width: 800, height: 800 } },
  },
  statistics: { subscriberCount: "25000", videoCount: "42", viewCount: "5000000" },
  contentDetails: { relatedPlaylists: { uploads: "UU_ONE" } },
  topicDetails: { topicIds: ["/m/topic"] },
};

const shortVideo = {
  id: "short-1",
  etag: "short-etag",
  snippet: {
    channelId: "UC_ONE",
    title: "Fast signal",
    description: "Short description",
    publishedAt: "2026-08-20T00:00:00Z",
    tags: ["signal"],
    thumbnails: { medium: { url: "https://img.youtube.com/short.jpg" } },
  },
  statistics: { viewCount: "90000", likeCount: "4500", commentCount: "250" },
  contentDetails: { duration: "PT59S" },
  topicDetails: { topicIds: ["/m/topic"] },
};

const longVideo = {
  id: "long-1",
  snippet: {
    channelId: "UC_ONE",
    title: "Long signal",
    publishedAt: "2026-08-19T00:00:00Z",
    thumbnails: {},
  },
  statistics: { viewCount: "120000" },
  contentDetails: { duration: "PT12M30S" },
};

const makeTransport = (): YouTubeApiTransport => ({
  searchChannels: vi.fn(async () => ({ items: ["UC_ONE", "UC_ONE"], etag: "search-etag" })),
  listChannels: vi.fn(async () => ({ items: [channel], etag: "channels-etag" })),
  listPlaylistItems: vi.fn(async () => ({ items: ["short-1", "short-1", "long-1"], nextPageToken: "next" })),
  listVideos: vi.fn(async () => ({ items: [shortVideo, longVideo] })),
});

const noWait: RetryScheduler = { random: () => 0.5, sleep: async () => undefined };
const ownership = { channelId: "owned-channel", projectId: "owned-project" };

const makeProvider = (transport = makeTransport(), units = 500) => ({
  provider: new GoogleYouTubeIntelligenceProvider(transport, {
    quotaStore: new InMemoryRadarQuotaStore(units),
    cache: new InMemoryRadarResponseCache(),
    retryPolicy: { maxAttempts: 3, baseDelayMs: 1, maxDelayMs: 2, jitterRatio: 0 },
    retryScheduler: noWait,
    now: () => "2026-08-24T12:00:00.000Z",
  }),
  transport,
});

describe("YouTube intelligence contracts", () => {
  it("parses ISO durations and classifies format deterministically", () => {
    expect(parseIsoDurationSeconds("PT1H2M3S")).toBe(3723);
    expect(parseIsoDurationSeconds("invalid")).toBeUndefined();
    expect(classifyRadarVideoFormat(180)).toBe("short-form-candidate");
    expect(classifyRadarVideoFormat(181)).toBe("long-form");
    expect(classifyRadarVideoFormat(undefined)).toBe("unknown");
  });

  it("discovers and normalizes channels without duplicate hydration", async () => {
    const { provider, transport } = makeProvider();
    const result = await provider.discoverChannels({ ...ownership, query: " Signal ", maxResults: 10 });
    expect(result.quotaUnitsUsed).toBe(101);
    expect(result.channels).toEqual([expect.objectContaining({
      id: "youtube-channel:UC_ONE",
      providerChannelId: "UC_ONE",
      channelId: ownership.channelId,
      projectId: ownership.projectId,
      subscriberCount: 25000,
      uploadsPlaylistId: "UU_ONE",
    })]);
    expect(transport.listChannels).toHaveBeenCalledWith(expect.objectContaining({ ids: ["UC_ONE"] }));
  });

  it("scans uploads, deduplicates IDs, preserves ownership and emits a cursor", async () => {
    const { provider, transport } = makeProvider();
    const result = await provider.scanChannel({ ...ownership, providerChannelId: "UC_ONE" });
    expect(result.quotaUnitsUsed).toBe(3);
    expect(result.videos.map((video) => video.format)).toEqual(["short-form-candidate", "long-form"]);
    expect(result.videos.every((video) => video.channelId === ownership.channelId && video.projectId === ownership.projectId)).toBe(true);
    expect(result.cursor).toEqual({ providerChannelId: "UC_ONE", uploadsPlaylistId: "UU_ONE", nextPageToken: "next" });
    expect(transport.listVideos).toHaveBeenCalledWith(expect.objectContaining({ ids: ["short-1", "long-1"] }));
  });

  it("maps normalized records to the existing YouTube intelligence model", async () => {
    const { provider } = makeProvider();
    const result = await provider.scanChannel({ ...ownership, providerChannelId: "UC_ONE" });
    const normalizedChannel = result.channels[0];
    const normalizedVideo = result.videos[0];
    expect(normalizedChannel).toBeDefined();
    expect(normalizedVideo).toBeDefined();
    expect(toLegacyCompetitorChannel(normalizedChannel!, "now")).toEqual(expect.objectContaining({ name: "Signal Channel", subscriberCount: 25000 }));
    expect(toLegacyCompetitorVideo(normalizedVideo!, normalizedChannel!.id, "now")).toEqual(expect.objectContaining({ competitorId: normalizedChannel!.id, viewCount: 90000 }));
  });
});

describe("quota, cache, retry and cancellation", () => {
  it("fails closed before dispatch when quota cannot be reserved", async () => {
    const transport = makeTransport();
    const { provider } = makeProvider(transport, 0);
    await expect(provider.discoverChannels({ ...ownership, query: "signal" })).rejects.toMatchObject({ code: "RATE_LIMITED" });
    expect(transport.searchChannels).not.toHaveBeenCalled();
  });

  it("retries transient errors with a bounded policy and keeps one logical result", async () => {
    const transport = makeTransport();
    vi.mocked(transport.searchChannels)
      .mockRejectedValueOnce({ response: { status: 503 } })
      .mockResolvedValueOnce({ items: ["UC_ONE"] });
    const { provider } = makeProvider(transport);
    const result = await provider.discoverChannels({ ...ownership, query: "signal" });
    expect(transport.searchChannels).toHaveBeenCalledTimes(2);
    expect(result.channels).toHaveLength(1);
    expect(result.quotaUnitsUsed).toBe(201);
  });

  it("does not retry non-retryable authentication failures", async () => {
    const transport = makeTransport();
    vi.mocked(transport.searchChannels).mockRejectedValue({ response: { status: 401 } });
    const { provider } = makeProvider(transport);
    await expect(provider.discoverChannels({ ...ownership, query: "signal" })).rejects.toMatchObject({ code: "AUTH_FAILED" });
    expect(transport.searchChannels).toHaveBeenCalledTimes(1);
  });

  it("stops an already-cancelled request before transport dispatch", async () => {
    const transport = makeTransport();
    const quota = new InMemoryRadarQuotaStore(5);
    const provider = new GoogleYouTubeIntelligenceProvider(transport, { quotaStore: quota, cache: new InMemoryRadarResponseCache() });
    const controller = new AbortController();
    controller.abort();
    await expect(provider.discoverChannels({ ...ownership, query: "signal" }, { signal: controller.signal })).rejects.toMatchObject({ code: "OPERATION_CANCELLED" });
    expect(transport.searchChannels).not.toHaveBeenCalled();
    expect(await quota.remaining()).toBe(5);
  });

  it("reuses an ETag cache entry on a not-modified response", async () => {
    const transport = makeTransport();
    const setup = makeProvider(transport);
    const first = await setup.provider.discoverChannels({ ...ownership, query: "signal" });
    vi.mocked(transport.searchChannels).mockResolvedValue({ items: [], notModified: true });
    vi.mocked(transport.listChannels).mockResolvedValue({ items: [], notModified: true });
    const second = await setup.provider.discoverChannels({ ...ownership, query: "signal" });
    expect(second.channels).toEqual(first.channels);
    expect(transport.searchChannels).toHaveBeenLastCalledWith(expect.objectContaining({ ifNoneMatch: "search-etag" }));
  });
});

describe("server-only boundary", () => {
  it("keeps Google adapters and secret names out of the client entry", () => {
    const clientEntry = readFileSync(new URL("./index.ts", import.meta.url), "utf8");
    expect(clientEntry).not.toContain("googleapis");
    expect(clientEntry).not.toContain("YOUTUBE_API_KEY");
    expect(clientEntry).not.toContain("GoogleYouTubeIntelligenceProvider");
  });

  it("rejects missing ownership before provider work", async () => {
    const transport = makeTransport();
    const { provider } = makeProvider(transport);
    await expect(provider.discoverChannels({ channelId: "", projectId: "project", query: "signal" })).rejects.toMatchObject({ code: "INVALID_OWNERSHIP" });
    expect(transport.searchChannels).not.toHaveBeenCalled();
  });
});
