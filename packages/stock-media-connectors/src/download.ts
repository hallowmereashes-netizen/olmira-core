import {
  assertAuthenticatedOwnership,
  downloadProviderAsset,
  type AssetDownloadPolicy,
  type AssetFetch,
  type AssetHostResolver,
  type AssetMagicValidator,
  type AuthenticatedGenerationContext,
} from "@olmira/core-provider-connectors/server";
import type { StockAssetLibraryHandoff, StockMediaCandidate } from "./contracts.js";

export interface StockDownloadDependencies {
  policy: AssetDownloadPolicy;
  resolver: AssetHostResolver;
  fetch: AssetFetch;
  magicValidator?: AssetMagicValidator;
  now?: () => string;
}

export const downloadStockMediaCandidate = async (
  candidate: StockMediaCandidate,
  context: AuthenticatedGenerationContext,
  dependencies: StockDownloadDependencies,
): Promise<StockAssetLibraryHandoff> => {
  assertAuthenticatedOwnership(context, candidate);
  const downloaded = await downloadProviderAsset(candidate, dependencies);
  return {
    externalId: candidate.id,
    channelId: candidate.channelId,
    projectId: candidate.projectId,
    mediaType: candidate.mediaType,
    mimeType: downloaded.mimeType,
    bytes: downloaded.bytes,
    width: candidate.width,
    height: candidate.height,
    durationSeconds: candidate.durationSeconds,
    acquiredAt: dependencies.now?.() ?? new Date().toISOString(),
    provenance: {
      provider: candidate.provider,
      sourceId: candidate.sourceId,
      sourcePageUrl: candidate.sourcePageUrl,
      downloadedFrom: downloaded.sourceUrl,
      query: candidate.query,
      creatorName: candidate.creatorName,
      creatorUrl: candidate.creatorUrl,
      license: candidate.license,
    },
  };
};
