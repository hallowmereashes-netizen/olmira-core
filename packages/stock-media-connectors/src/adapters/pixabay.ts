import { ProviderError } from "@olmira/core-provider-connectors/server";
import { asRecord, assertRequest, mapHttpError, numberValue, stringValue } from "../adapter-utils.js";
import type { StockMediaCandidate, StockMediaSearchRequest } from "../contracts.js";
import type { StockMediaProvider, StockProviderFetch } from "../provider.js";

export class PixabayStockMediaProvider implements StockMediaProvider {
  readonly name = "pixabay" as const;
  constructor(private readonly apiKey: string, private readonly fetcher: StockProviderFetch) {}
  async search(request: StockMediaSearchRequest, options?: { signal?: AbortSignal }): Promise<StockMediaCandidate[]> {
    assertRequest(request);
    if (!this.apiKey) throw new ProviderError("NOT_CONFIGURED");
    const url = new URL(request.mediaType === "video" ? "https://pixabay.com/api/videos/" : "https://pixabay.com/api/");
    url.searchParams.set("key", this.apiKey); url.searchParams.set("q", request.query); url.searchParams.set("per_page", String(request.limit));
    const response = await this.fetcher(url.href, { headers: {}, signal: options?.signal });
    if (response.status < 200 || response.status >= 300) mapHttpError(response.status);
    const rows = asRecord(await response.json()).hits;
    if (!Array.isArray(rows)) throw new ProviderError("PROVIDER_RESPONSE_INVALID");
    return rows.slice(0, request.limit).map((row, rank) => this.normalize(asRecord(row), request, rank));
  }
  private normalize(raw: Record<string, unknown>, request: StockMediaSearchRequest, rank: number): StockMediaCandidate {
    const sourceId = String(raw.id ?? "");
    const rendition = request.mediaType === "video" ? asRecord(asRecord(raw.videos).large ?? asRecord(raw.videos).medium) : raw;
    const sourceReference = request.mediaType === "video" ? stringValue(rendition.url) : stringValue(raw.largeImageURL);
    const sourcePageUrl = stringValue(raw.pageURL);
    const width = numberValue(request.mediaType === "video" ? rendition.width : raw.imageWidth) ?? 0;
    const height = numberValue(request.mediaType === "video" ? rendition.height : raw.imageHeight) ?? 0;
    if (!sourceId || !sourceReference || !sourcePageUrl || width < 1 || height < 1) throw new ProviderError("PROVIDER_RESPONSE_INVALID");
    return {
      id: `pixabay:${sourceId}`, provider: "pixabay", sourceId, sourceReference, sourcePageUrl,
      mediaType: request.mediaType, mimeType: request.mediaType === "video" ? "video/mp4" : "image/jpeg",
      width, height, durationSeconds: numberValue(raw.duration), thumbnailReference: stringValue(raw.previewURL),
      creatorName: stringValue(raw.user), creatorUrl: raw.user_id ? `https://pixabay.com/users/${raw.user_id}/` : undefined,
      license: { licenseName: "Pixabay Content License", licenseUrl: "https://pixabay.com/service/license-summary/", attributionRequired: false },
      query: request.query, rank, sceneId: request.sceneId, sceneOrder: request.sceneOrder,
      searchTermOrder: request.searchTermOrder, channelId: request.channelId, projectId: request.projectId,
    };
  }
}
