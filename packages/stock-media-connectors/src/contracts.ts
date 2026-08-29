export type StockMediaProviderName = "pexels" | "pixabay" | "coverr";
export type StockMediaType = "image" | "video";

export interface StockMediaOwnership {
  channelId: string;
  projectId: string;
}

export interface StockMediaLicense {
  licenseName: string;
  licenseUrl?: string;
  attributionRequired: boolean;
  attributionText?: string;
}

export interface StockMediaCandidate extends StockMediaOwnership {
  id: string;
  provider: StockMediaProviderName;
  sourceId: string;
  sourceReference: string;
  sourcePageUrl: string;
  mediaType: StockMediaType;
  mimeType: string;
  width: number;
  height: number;
  durationSeconds?: number;
  thumbnailReference?: string;
  creatorName?: string;
  creatorUrl?: string;
  license: StockMediaLicense;
  query: string;
  rank: number;
  score?: number;
  sceneId: string;
  sceneOrder: number;
  searchTermOrder: number;
  sourceExpiresAt?: string;
}

export interface StockMediaScene {
  sceneId: string;
  order: number;
  text: string;
  explicitSearchTerms?: readonly string[];
}

export interface OrderedSearchTerm {
  sceneId: string;
  sceneOrder: number;
  term: string;
  termOrder: number;
}

export interface StockMediaSearchRequest extends StockMediaOwnership {
  requestId: string;
  sceneId: string;
  sceneOrder: number;
  query: string;
  searchTermOrder: number;
  mediaType: StockMediaType;
  limit: number;
  orientation?: "landscape" | "portrait" | "square";
}

export interface StockAssetLibraryHandoff extends StockMediaOwnership {
  externalId: string;
  mediaType: StockMediaType;
  mimeType: string;
  bytes: Uint8Array;
  width: number;
  height: number;
  durationSeconds?: number;
  acquiredAt: string;
  provenance: {
    provider: StockMediaProviderName;
    sourceId: string;
    sourcePageUrl: string;
    downloadedFrom: string;
    query: string;
    creatorName?: string;
    creatorUrl?: string;
    license: StockMediaLicense;
  };
}
