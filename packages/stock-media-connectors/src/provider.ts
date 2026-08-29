import type { ProviderOperationOptions } from "@olmira/core-provider-connectors/contracts";
import type { StockMediaCandidate, StockMediaProviderName, StockMediaSearchRequest } from "./contracts.js";

export interface StockMediaProvider {
  readonly name: StockMediaProviderName;
  search(request: StockMediaSearchRequest, options?: ProviderOperationOptions): Promise<readonly StockMediaCandidate[]>;
}

export interface StockProviderHttpResponse {
  status: number;
  json(): Promise<unknown>;
}

export type StockProviderFetch = (
  url: string,
  options: { headers: Readonly<Record<string, string>>; signal?: AbortSignal },
) => Promise<StockProviderHttpResponse>;
