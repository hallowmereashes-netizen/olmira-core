import { ProviderError } from "@olmira/core-provider-connectors/server";
import { asRecord, assertRequest, mapHttpError, numberValue, stringValue } from "../adapter-utils.js";
import type { StockMediaCandidate, StockMediaSearchRequest } from "../contracts.js";
import type { StockMediaProvider, StockProviderFetch } from "../provider.js";

export class CoverrStockMediaProvider implements StockMediaProvider {
  readonly name = "coverr" as const;
  constructor(private readonly apiKey: string, private readonly fetcher: StockProviderFetch) {}
  async search(request: StockMediaSearchRequest, options?: { signal?: AbortSignal }): Promise<StockMediaCandidate[]> {
    assertRequest(request);
    if (!this.apiKey) throw new ProviderError("NOT_CONFIGURED");
    if (request.mediaType !== "video") throw new ProviderError("CAPABILITY_NOT_SUPPORTED");
    const url = new URL("https://api.coverr.co/videos");
    url.searchParams.set("query", request.query); url.searchParams.set("page_size", String(request.limit));
    const response = await this.fetcher(url.href, { headers: { Authorization: `Bearer ${this.apiKey}` }, signal: options?.signal });
    if (response.status < 200 || response.status >= 300) mapHttpError(response.status);
    const body = asRecord(await response.json());
    const rows = Array.isArray(body.hits) ? body.hits : body.videos;
    if (!Array.isArray(rows)) throw new ProviderError("PROVIDER_RESPONSE_INVALID");
    return rows.slice(0, request.limit).map((row, rank) => this.normalize(asRecord(row), request, rank));
  }
  private normalize(raw: Record<string, unknown>, request: StockMediaSearchRequest, rank: number): StockMediaCandidate {
    const sourceId = String(raw.id ?? raw.slug ?? "");
    const urls = asRecord(raw.urls);
    const sourceReference = stringValue(urls.mp4_download) ?? stringValue(urls.mp4);
    const sourcePageUrl = stringValue(raw.url) ?? `https://coverr.co/videos/${String(raw.slug ?? sourceId)}`;
    const width = numberValue(raw.width) ?? 1920; const height = numberValue(raw.height) ?? 1080;
    if (!sourceId || !sourceReference) throw new ProviderError("PROVIDER_RESPONSE_INVALID");
    return {
      id: `coverr:${sourceId}`, provider: "coverr", sourceId, sourceReference, sourcePageUrl,
      mediaType: "video", mimeType: "video/mp4", width, height, durationSeconds: numberValue(raw.duration),
      thumbnailReference: stringValue(raw.thumbnail), creatorName: stringValue(asRecord(raw.user).name),
      license: { licenseName: "Coverr License", licenseUrl: "https://coverr.co/license", attributionRequired: false },
      query: request.query, rank, sceneId: request.sceneId, sceneOrder: request.sceneOrder,
      searchTermOrder: request.searchTermOrder, channelId: request.channelId, projectId: request.projectId,
    };
  }
}
