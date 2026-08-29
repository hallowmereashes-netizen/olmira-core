import {
  ProviderError,
  runWithOperationTimeout,
  runWithRetry,
  type RetryPolicy,
  type RetryScheduler,
} from "@olmira/core-provider-connectors/server";
import type {
  DiscoverChannelsRequest, RadarChannel, RadarOperationOptions, RadarQuotaOperation,
  RadarQuotaStore, RadarResponseCache, RadarScanResult, RadarVideo, ScanChannelRequest,
  YouTubeIntelligenceProvider,
} from "./contracts.js";
import { classifyRadarVideoFormat, normalizeThumbnails, parseCount, parseIsoDurationSeconds } from "./normalization.js";
export * from "./quota.js";

const API_UNITS: Record<RadarQuotaOperation, number> = {
  "search.list": 100, "channels.list": 1, "playlistItems.list": 1, "videos.list": 1,
};

interface ApiPage<T> {
  items: readonly T[];
  etag?: string;
  nextPageToken?: string;
  notModified?: boolean;
}

export interface YouTubeApiChannel {
  id?: string | null;
  etag?: string | null;
  snippet?: {
    title?: string | null; description?: string | null; customUrl?: string | null;
    publishedAt?: string | null; country?: string | null;
    thumbnails?: Record<string, { url?: string | null; width?: number | null; height?: number | null }> | null;
  } | null;
  statistics?: { subscriberCount?: string | null; videoCount?: string | null; viewCount?: string | null } | null;
  contentDetails?: { relatedPlaylists?: { uploads?: string | null } | null } | null;
  topicDetails?: { topicIds?: string[] | null } | null;
}

export interface YouTubeApiVideo {
  id?: string | null;
  etag?: string | null;
  snippet?: {
    channelId?: string | null; title?: string | null; description?: string | null;
    publishedAt?: string | null; tags?: string[] | null;
    thumbnails?: Record<string, { url?: string | null; width?: number | null; height?: number | null }> | null;
  } | null;
  statistics?: { viewCount?: string | null; likeCount?: string | null; commentCount?: string | null } | null;
  contentDetails?: { duration?: string | null } | null;
  topicDetails?: { topicIds?: string[] | null } | null;
}

export interface YouTubeApiTransport {
  searchChannels(input: { query: string; maxResults: number; pageToken?: string; ifNoneMatch?: string; signal?: AbortSignal }): Promise<ApiPage<string>>;
  listChannels(input: { ids: readonly string[]; ifNoneMatch?: string; signal?: AbortSignal }): Promise<ApiPage<YouTubeApiChannel>>;
  listPlaylistItems(input: { playlistId: string; maxResults: number; pageToken?: string; ifNoneMatch?: string; signal?: AbortSignal }): Promise<ApiPage<string>>;
  listVideos(input: { ids: readonly string[]; ifNoneMatch?: string; signal?: AbortSignal }): Promise<ApiPage<YouTubeApiVideo>>;
}

const responseStatus = (error: unknown): number | undefined => {
  if (typeof error !== "object" || error === null || !("response" in error)) return undefined;
  const response = error.response;
  if (typeof response !== "object" || response === null || !("status" in response)) return undefined;
  const status = Number(response.status);
  return Number.isFinite(status) ? status : undefined;
};


export interface YouTubeProviderOptions {
  quotaStore: RadarQuotaStore;
  cache: RadarResponseCache;
  retryPolicy?: RetryPolicy;
  retryScheduler?: RetryScheduler;
  timeoutMs?: number;
  now?: () => string;
}

const normalizeApiError = (error: unknown): ProviderError => {
  if (error instanceof ProviderError) return error;
  const status = responseStatus(error);
  if (status === 401) return new ProviderError("AUTH_FAILED");
  if (status === 429 || status === 403) return new ProviderError("RATE_LIMITED", { retryable: true });
  if (status !== undefined && status >= 500) return new ProviderError("PROVIDER_UNAVAILABLE", { retryable: true });
  if (status !== undefined && status >= 400) return new ProviderError("INVALID_REQUEST");
  return new ProviderError("PROVIDER_UNAVAILABLE", { retryable: true });
};

const assertOwnership = (input: { channelId: string; projectId: string }): void => {
  if (!input.channelId.trim() || !input.projectId.trim()) throw new ProviderError("INVALID_OWNERSHIP");
};

export class GoogleYouTubeIntelligenceProvider implements YouTubeIntelligenceProvider {
  readonly source = "youtube-data-api" as const;
  readonly #transport: YouTubeApiTransport;
  readonly #options: YouTubeProviderOptions & { timeoutMs: number; now: () => string };
  #quotaUsed = 0;

  constructor(transport: YouTubeApiTransport, options: YouTubeProviderOptions) {
    this.#transport = transport;
    this.#options = { ...options, timeoutMs: options.timeoutMs ?? 15_000, now: options.now ?? (() => new Date().toISOString()) };
  }

  async #call<T>(operation: RadarQuotaOperation, key: string, etag: string | undefined, options: RadarOperationOptions, invoke: (signal: AbortSignal, ifNoneMatch?: string) => Promise<ApiPage<T>>): Promise<ApiPage<T>> {
    const cached = await this.#options.cache.get<ApiPage<T>>(key);
    let sequence = 0;
    return runWithRetry(async () => {
      const reservation = await this.#options.quotaStore.reserve({ key: `${key}:attempt:${++sequence}`, operation, units: API_UNITS[operation] });
      if (!reservation) throw new ProviderError("RATE_LIMITED");
      let dispatched = false;
      try {
        const page = await runWithOperationTimeout(async (signal) => {
          dispatched = true;
          return invoke(signal, etag ?? cached?.etag);
        }, this.#options.timeoutMs, options);
        await this.#options.quotaStore.commit(reservation.id);
        this.#quotaUsed += reservation.units;
        if (page.notModified && cached) return { ...cached.value, notModified: true };
        await this.#options.cache.set({ key, ...(page.etag ? { etag: page.etag } : {}), value: page, storedAt: this.#options.now() });
        return page;
      } catch (error) {
        if (dispatched) {
          await this.#options.quotaStore.commit(reservation.id);
          this.#quotaUsed += reservation.units;
        } else {
          await this.#options.quotaStore.release(reservation.id);
        }
        throw normalizeApiError(error);
      }
    }, this.#options.retryPolicy, this.#options.retryScheduler, options.signal);
  }

  #channel(item: YouTubeApiChannel, ownership: { channelId: string; projectId: string }): RadarChannel | undefined {
    if (!item.id || !item.snippet?.title) return undefined;
    const subscriberCount = parseCount(item.statistics?.subscriberCount);
    const videoCount = parseCount(item.statistics?.videoCount);
    const viewCount = parseCount(item.statistics?.viewCount);
    return {
      id: `youtube-channel:${item.id}`, providerChannelId: item.id, source: this.source, ...ownership, title: item.snippet.title,
      ...(item.snippet.description ? { description: item.snippet.description } : {}),
      ...(item.snippet.customUrl ? { customUrl: item.snippet.customUrl } : {}),
      ...(item.snippet.publishedAt ? { publishedAt: item.snippet.publishedAt } : {}),
      ...(item.snippet.country ? { country: item.snippet.country } : {}),
      ...(subscriberCount === undefined ? {} : { subscriberCount }),
      ...(videoCount === undefined ? {} : { videoCount }),
      ...(viewCount === undefined ? {} : { viewCount }),
      ...(item.contentDetails?.relatedPlaylists?.uploads ? { uploadsPlaylistId: item.contentDetails.relatedPlaylists.uploads } : {}),
      topicIds: item.topicDetails?.topicIds ?? [], thumbnails: normalizeThumbnails(item.snippet.thumbnails),
      ...(item.etag ? { etag: item.etag } : {}),
    };
  }

  #video(item: YouTubeApiVideo, ownership: { channelId: string; projectId: string }): RadarVideo | undefined {
    if (!item.id || !item.snippet?.channelId || !item.snippet.title || !item.snippet.publishedAt) return undefined;
    const viewCount = parseCount(item.statistics?.viewCount);
    if (viewCount === undefined) return undefined;
    const durationSeconds = parseIsoDurationSeconds(item.contentDetails?.duration);
    const likeCount = parseCount(item.statistics?.likeCount);
    const commentCount = parseCount(item.statistics?.commentCount);
    return {
      id: `youtube-video:${item.id}`, providerVideoId: item.id, providerChannelId: item.snippet.channelId,
      source: this.source, ...ownership, title: item.snippet.title,
      ...(item.snippet.description ? { description: item.snippet.description } : {}),
      publishedAt: item.snippet.publishedAt,
      ...(durationSeconds === undefined ? {} : { durationSeconds }), viewCount,
      ...(likeCount === undefined ? {} : { likeCount }),
      ...(commentCount === undefined ? {} : { commentCount }),
      format: classifyRadarVideoFormat(durationSeconds), tags: item.snippet.tags ?? [],
      topicIds: item.topicDetails?.topicIds ?? [], thumbnails: normalizeThumbnails(item.snippet.thumbnails),
      ...(item.etag ? { etag: item.etag } : {}),
    };
  }

  async discoverChannels(request: DiscoverChannelsRequest, options: RadarOperationOptions = {}): Promise<RadarScanResult> {
    assertOwnership(request);
    const query = request.query.trim();
    if (!query) throw new ProviderError("INVALID_REQUEST");
    const maxResults = Math.min(50, Math.max(1, request.maxResults ?? 10));
    const startedQuota = this.#quotaUsed;
    const searchKey = `search:${query.toLocaleLowerCase("en-US")}:${maxResults}:${request.pageToken ?? "first"}`;
    const search = await this.#call("search.list", searchKey, request.etag, options, (signal, ifNoneMatch) => this.#transport.searchChannels({ query, maxResults, ...(request.pageToken ? { pageToken: request.pageToken } : {}), ...(ifNoneMatch ? { ifNoneMatch } : {}), signal }));
    if (search.items.length === 0) return { channels: [], videos: [], quotaUnitsUsed: this.#quotaUsed - startedQuota, notModified: Boolean(search.notModified) };
    const channelIds = [...new Set(search.items)];
    const page = await this.#call("channels.list", `channels:${[...channelIds].sort().join(",")}`, undefined, options, (signal, ifNoneMatch) => this.#transport.listChannels({ ids: channelIds, ...(ifNoneMatch ? { ifNoneMatch } : {}), signal }));
    return {
      channels: page.items.map((item) => this.#channel(item, request)).filter((item): item is RadarChannel => Boolean(item)),
      videos: [], quotaUnitsUsed: this.#quotaUsed - startedQuota,
      notModified: Boolean(search.notModified && page.notModified),
    };
  }

  async scanChannel(request: ScanChannelRequest, options: RadarOperationOptions = {}): Promise<RadarScanResult> {
    assertOwnership(request);
    if (!request.providerChannelId.trim()) throw new ProviderError("INVALID_REQUEST");
    const maxVideos = Math.min(50, Math.max(1, request.maxVideos ?? 50));
    const startedQuota = this.#quotaUsed;
    const channelPage = await this.#call("channels.list", `channel:${request.providerChannelId}`, request.etag, options, (signal, ifNoneMatch) => this.#transport.listChannels({ ids: [request.providerChannelId], ...(ifNoneMatch ? { ifNoneMatch } : {}), signal }));
    const channel = channelPage.items.map((item) => this.#channel(item, request)).find(Boolean);
    const playlistId = request.cursor?.uploadsPlaylistId ?? channel?.uploadsPlaylistId;
    if (!playlistId) return { channels: channel ? [channel] : [], videos: [], quotaUnitsUsed: this.#quotaUsed - startedQuota, notModified: Boolean(channelPage.notModified) };
    const pageToken = request.cursor?.nextPageToken;
    const playlist = await this.#call("playlistItems.list", `playlist:${playlistId}:${maxVideos}:${pageToken ?? "first"}`, undefined, options, (signal, ifNoneMatch) => this.#transport.listPlaylistItems({ playlistId, maxResults: maxVideos, ...(pageToken ? { pageToken } : {}), ...(ifNoneMatch ? { ifNoneMatch } : {}), signal }));
    const videoIds = [...new Set(playlist.items)];
    const videosPage: ApiPage<YouTubeApiVideo> = videoIds.length === 0
      ? { items: [] }
      : await this.#call("videos.list", `videos:${[...videoIds].sort().join(",")}`, undefined, options, (signal, ifNoneMatch) => this.#transport.listVideos({ ids: videoIds, ...(ifNoneMatch ? { ifNoneMatch } : {}), signal }));
    return {
      channels: channel ? [channel] : [],
      videos: videosPage.items.map((item) => this.#video(item, request)).filter((item): item is RadarVideo => Boolean(item)),
      ...(playlist.nextPageToken ? { cursor: { providerChannelId: request.providerChannelId, uploadsPlaylistId: playlistId, nextPageToken: playlist.nextPageToken } } : {}),
      quotaUnitsUsed: this.#quotaUsed - startedQuota,
      notModified: Boolean(channelPage.notModified && playlist.notModified && videosPage.notModified),
    };
  }
}
