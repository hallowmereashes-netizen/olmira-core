export type YouTubeIntelligenceSource =
  | "youtube-data-api"
  | "youtube-innertube-local"
  | "youtube-yt-dlp-local";

export type RadarVideoFormat = "short-form-candidate" | "long-form" | "unknown";

export interface RadarOwnership { channelId: string; projectId: string }

export interface RadarThumbnail { url: string; width?: number; height?: number }

export interface RadarChannel extends RadarOwnership {
  id: string;
  providerChannelId: string;
  source: YouTubeIntelligenceSource;
  title: string;
  description?: string;
  customUrl?: string;
  publishedAt?: string;
  country?: string;
  subscriberCount?: number;
  videoCount?: number;
  viewCount?: number;
  uploadsPlaylistId?: string;
  topicIds: readonly string[];
  thumbnails: readonly RadarThumbnail[];
  etag?: string;
}

export interface RadarVideo extends RadarOwnership {
  id: string;
  providerVideoId: string;
  providerChannelId: string;
  source: YouTubeIntelligenceSource;
  title: string;
  description?: string;
  publishedAt: string;
  durationSeconds?: number;
  viewCount: number;
  likeCount?: number;
  commentCount?: number;
  format: RadarVideoFormat;
  tags: readonly string[];
  topicIds: readonly string[];
  thumbnails: readonly RadarThumbnail[];
  etag?: string;
}

export interface ChannelSnapshot extends RadarOwnership {
  id: string;
  providerChannelId: string;
  source: YouTubeIntelligenceSource;
  observedAt: string;
  subscriberCount?: number;
  videoCount?: number;
  viewCount?: number;
}

export interface VideoSnapshot extends RadarOwnership {
  id: string;
  providerVideoId: string;
  source: YouTubeIntelligenceSource;
  observedAt: string;
  viewCount: number;
  likeCount?: number;
  commentCount?: number;
}

export interface RadarWatchlist extends RadarOwnership {
  id: string;
  providerChannelIds: readonly string[];
  keywords: readonly string[];
  enabled: boolean;
  scanIntervalMinutes: number;
  createdAt: string;
  updatedAt: string;
}

export interface RadarScanCursor {
  providerChannelId: string;
  uploadsPlaylistId: string;
  nextPageToken?: string;
}

export interface RadarScanResult {
  channels: readonly RadarChannel[];
  videos: readonly RadarVideo[];
  cursor?: RadarScanCursor;
  quotaUnitsUsed: number;
  notModified: boolean;
}

export interface DiscoverChannelsRequest extends RadarOwnership {
  query: string;
  maxResults?: number;
  pageToken?: string;
  etag?: string;
}

export interface ScanChannelRequest extends RadarOwnership {
  providerChannelId: string;
  maxVideos?: number;
  cursor?: RadarScanCursor;
  etag?: string;
}

export interface RadarOperationOptions { signal?: AbortSignal; deadlineAt?: string }

export interface YouTubeIntelligenceProvider {
  readonly source: YouTubeIntelligenceSource;
  discoverChannels(request: DiscoverChannelsRequest, options?: RadarOperationOptions): Promise<RadarScanResult>;
  scanChannel(request: ScanChannelRequest, options?: RadarOperationOptions): Promise<RadarScanResult>;
}

export type RadarQuotaOperation = "search.list" | "channels.list" | "playlistItems.list" | "videos.list";

export interface RadarQuotaReservation {
  id: string;
  key: string;
  operation: RadarQuotaOperation;
  units: number;
  state: "reserved" | "committed" | "released";
}

export interface RadarQuotaStore {
  reserve(input: { key: string; operation: RadarQuotaOperation; units: number }): Promise<RadarQuotaReservation | undefined>;
  commit(reservationId: string): Promise<void>;
  release(reservationId: string): Promise<void>;
  remaining(): Promise<number>;
}

export interface RadarCacheEntry<T> { key: string; etag?: string; value: T; storedAt: string }
export interface RadarResponseCache {
  get<T>(key: string): Promise<RadarCacheEntry<T> | undefined>;
  set<T>(entry: RadarCacheEntry<T>): Promise<void>;
}

export interface LegacyCompetitorChannel {
  id: string; projectId: string; channelId: string; name: string; url?: string;
  subscriberCount?: number; createdAt: string; updatedAt: string;
}

export interface LegacyCompetitorVideo {
  id: string; projectId: string; channelId: string; competitorId: string; title: string;
  url: string; publishedAt: string; durationSeconds?: number; viewCount: number;
  likeCount?: number; commentCount?: number; format: RadarVideoFormat; createdAt: string;
}
