import { ProviderError } from "@olmira/core-provider-connectors/server";
import { asRecord, assertRequest, mapHttpError, numberValue, stringValue } from "../adapter-utils.js";
import type { StockMediaCandidate, StockMediaSearchRequest } from "../contracts.js";
import type { StockMediaProvider, StockProviderFetch } from "../provider.js";

export class PexelsStockMediaProvider implements StockMediaProvider {
  readonly name = "pexels" as const;
  constructor(private readonly apiKey: string, private readonly fetcher: StockProviderFetch) {}

  async search(request: StockMediaSearchRequest, options?: { signal?: AbortSignal }): Promise<StockMediaCandidate[]> {
    assertRequest(request);
    if (!this.apiKey) throw new ProviderError("NOT_CONFIGURED");
    const path = request.mediaType === "video" ? "videos/search" : "v1/search";
    const url = new URL(`https://api.pexels.com/${path}`);
    url.searchParams.set("query", request.query);
    url.searchParams.set("per_page", String(request.limit));
    if (request.orientation) url.searchParams.set("orientation", request.orientation);
    const response = await this.fetcher(url.href, { headers: { Authorization: this.apiKey }, signal: options?.signal });
    if (response.status < 200 || response.status >= 300) mapHttpError(response.status);
    const body = asRecord(await response.json());
    const rows = body[request.mediaType === "video" ? "videos" : "photos"];
    if (!Array.isArray(rows)) throw new ProviderError("PROVIDER_RESPONSE_INVALID");
    return rows.slice(0, request.limit).map((raw, rank) => this.normalize(asRecord(raw), request, rank));
  }

  private normalize(raw: Record<string, unknown>, request: StockMediaSearchRequest, rank: number): StockMediaCandidate {
    const sourceId = String(raw.id ?? "");
    const user = raw.user ? asRecord(raw.user) : { name: raw.photographer, url: raw.photographer_url };
    let sourceReference: string | undefined;
    let mimeType = "image/jpeg";
    let width = numberValue(raw.width) ?? 0;
    let height = numberValue(raw.height) ?? 0;
    if (request.mediaType === "video") {
      const files = Array.isArray(raw.video_files) ? raw.video_files.map(asRecord) : [];
      const selected = [...files].sort((a, b) => (numberValue(b.width) ?? 0) - (numberValue(a.width) ?? 0))[0];
      sourceReference = selected && stringValue(selected.link);
      mimeType = selected && stringValue(selected.file_type) || "video/mp4";
      width = selected && numberValue(selected.width) || width;
      height = selected && numberValue(selected.height) || height;
    } else {
      sourceReference = stringValue(asRecord(raw.src).original);
    }
    const sourcePageUrl = stringValue(raw.url);
    if (!sourceId || !sourceReference || !sourcePageUrl || width < 1 || height < 1) {
      throw new ProviderError("PROVIDER_RESPONSE_INVALID");
    }
    return {
      id: `pexels:${sourceId}`, provider: "pexels", sourceId, sourceReference, sourcePageUrl,
      mediaType: request.mediaType, mimeType, width, height,
      durationSeconds: numberValue(raw.duration), thumbnailReference: stringValue(raw.image),
      creatorName: stringValue(user.name), creatorUrl: stringValue(user.url),
      license: { licenseName: "Pexels License", licenseUrl: "https://www.pexels.com/license/", attributionRequired: false },
      query: request.query, rank, sceneId: request.sceneId, sceneOrder: request.sceneOrder,
      searchTermOrder: request.searchTermOrder, channelId: request.channelId, projectId: request.projectId,
    };
  }
}
