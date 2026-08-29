import type { AssetLibraryCandidate, GenerationResult } from "./contracts.js";

export const toAssetLibraryCandidate = (result: GenerationResult): AssetLibraryCandidate => ({
  channelId: result.channelId,
  projectId: result.projectId,
  externalId: result.resultId,
  provider: result.provider,
  mediaType: result.mediaType,
  sourceReference: result.sourceReference,
  mimeType: result.mimeType,
  durationSeconds: result.durationSeconds,
  width: result.width,
  height: result.height,
  generationMetadata: result.metadata,
});
