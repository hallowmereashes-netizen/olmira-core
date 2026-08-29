import { ProviderError } from "@olmira/core-provider-connectors/server";
import {
  GoogleYouTubeIntelligenceProvider,
  type YouTubeApiChannel,
  type YouTubeApiTransport,
  type YouTubeApiVideo,
  type YouTubeProviderOptions,
} from "./server.js";

interface ApiPage<T> {
  items: readonly T[];
  etag?: string;
  nextPageToken?: string;
  notModified?: boolean;
}

interface GoogleListResponse<T> {
  data: {
    items?: T[] | null;
    etag?: string | null;
    nextPageToken?: string | null;
  };
}

interface GoogleYouTubeClient {
  search: { list(input: unknown, options: unknown): Promise<GoogleListResponse<{ id?: { channelId?: string | null } | null }>> };
  channels: { list(input: unknown, options: unknown): Promise<GoogleListResponse<YouTubeApiChannel>> };
  playlistItems: { list(input: unknown, options: unknown): Promise<GoogleListResponse<{ contentDetails?: { videoId?: string | null } | null }>> };
  videos: { list(input: unknown, options: unknown): Promise<GoogleListResponse<YouTubeApiVideo>> };
}

const responseStatus = (error: unknown): number | undefined => {
  if (typeof error !== "object" || error === null || !("response" in error)) return undefined;
  const response = error.response;
  if (typeof response !== "object" || response === null || !("status" in response)) return undefined;
  const status = Number(response.status);
  return Number.isFinite(status) ? status : undefined;
};

const responsePage = <T>(response: { data: { items?: T[] | null; etag?: string | null; nextPageToken?: string | null } }): ApiPage<T> => ({
  items: response.data.items ?? [],
  ...(response.data.etag ? { etag: response.data.etag } : {}),
  ...(response.data.nextPageToken ? { nextPageToken: response.data.nextPageToken } : {}),
});

export class GoogleYouTubeApiTransport implements YouTubeApiTransport {
  readonly #client: GoogleYouTubeClient;
  constructor(client: GoogleYouTubeClient) { this.#client = client; }

  async searchChannels(input: { query: string; maxResults: number; pageToken?: string; ifNoneMatch?: string; signal?: AbortSignal }): Promise<ApiPage<string>> {
    try {
      const response = await this.#client.search.list({
        part: ["snippet"], type: ["channel"], q: input.query, maxResults: input.maxResults,
        ...(input.pageToken ? { pageToken: input.pageToken } : {}),
      }, { headers: input.ifNoneMatch ? { "If-None-Match": input.ifNoneMatch } : undefined, signal: input.signal });
      return {
        items: (response.data.items ?? []).map((item) => item.id?.channelId).filter((id): id is string => Boolean(id)),
        ...(response.data.etag ? { etag: response.data.etag } : {}),
        ...(response.data.nextPageToken ? { nextPageToken: response.data.nextPageToken } : {}),
      };
    } catch (error) {
      if (responseStatus(error) === 304) return { items: [], notModified: true };
      throw error;
    }
  }

  async listChannels(input: { ids: readonly string[]; ifNoneMatch?: string; signal?: AbortSignal }): Promise<ApiPage<YouTubeApiChannel>> {
    try {
      return responsePage(await this.#client.channels.list({
        part: ["snippet", "statistics", "contentDetails", "topicDetails"], id: [...input.ids], maxResults: input.ids.length,
      }, { headers: input.ifNoneMatch ? { "If-None-Match": input.ifNoneMatch } : undefined, signal: input.signal }));
    } catch (error) {
      if (responseStatus(error) === 304) return { items: [], notModified: true };
      throw error;
    }
  }

  async listPlaylistItems(input: { playlistId: string; maxResults: number; pageToken?: string; ifNoneMatch?: string; signal?: AbortSignal }): Promise<ApiPage<string>> {
    try {
      const response = await this.#client.playlistItems.list({
        part: ["contentDetails"], playlistId: input.playlistId, maxResults: input.maxResults,
        ...(input.pageToken ? { pageToken: input.pageToken } : {}),
      }, { headers: input.ifNoneMatch ? { "If-None-Match": input.ifNoneMatch } : undefined, signal: input.signal });
      return {
        items: (response.data.items ?? []).map((item) => item.contentDetails?.videoId).filter((id): id is string => Boolean(id)),
        ...(response.data.etag ? { etag: response.data.etag } : {}),
        ...(response.data.nextPageToken ? { nextPageToken: response.data.nextPageToken } : {}),
      };
    } catch (error) {
      if (responseStatus(error) === 304) return { items: [], notModified: true };
      throw error;
    }
  }

  async listVideos(input: { ids: readonly string[]; ifNoneMatch?: string; signal?: AbortSignal }): Promise<ApiPage<YouTubeApiVideo>> {
    try {
      return responsePage(await this.#client.videos.list({
        part: ["snippet", "statistics", "contentDetails", "topicDetails"], id: [...input.ids], maxResults: input.ids.length,
      }, { headers: input.ifNoneMatch ? { "If-None-Match": input.ifNoneMatch } : undefined, signal: input.signal }));
    } catch (error) {
      if (responseStatus(error) === 304) return { items: [], notModified: true };
      throw error;
    }
  }
}

export const createGoogleYouTubeIntelligenceProviderFromEnv = async (
  options: YouTubeProviderOptions & { env?: NodeJS.ProcessEnv },
): Promise<GoogleYouTubeIntelligenceProvider> => {
  const apiKey = (options.env ?? process.env).YOUTUBE_API_KEY;
  if (!apiKey) throw new ProviderError("NOT_CONFIGURED");
  // Keep the very large googleapis type surface out of the core build and test
  // graph while still loading the official server-only client at runtime.
  const moduleName = "googleapis";
  const loaded = await import(moduleName) as { google: { youtube(input: { version: "v3"; auth: string }): GoogleYouTubeClient } };
  const client = loaded.google.youtube({ version: "v3", auth: apiKey });
  return new GoogleYouTubeIntelligenceProvider(new GoogleYouTubeApiTransport(client), options);
};
