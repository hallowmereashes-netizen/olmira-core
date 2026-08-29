import { ProviderError } from "@olmira/core-provider-connectors/server";
import type { StockMediaSearchRequest } from "./contracts.js";

export const assertRequest = (request: StockMediaSearchRequest): void => {
  if (!request.channelId.trim() || !request.projectId.trim() || !request.query.trim() ||
    !request.sceneId.trim() || !Number.isInteger(request.limit) || request.limit < 1) {
    throw new ProviderError("INVALID_REQUEST");
  }
};

export const mapHttpError = (status: number): never => {
  if (status === 401 || status === 403) throw new ProviderError("AUTH_FAILED");
  if (status === 429) throw new ProviderError("RATE_LIMITED", { retryable: true });
  if (status >= 500) throw new ProviderError("PROVIDER_UNAVAILABLE", { retryable: true });
  throw new ProviderError("INVALID_REQUEST");
};

export const asRecord = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ProviderError("PROVIDER_RESPONSE_INVALID");
  return value as Record<string, unknown>;
};

export const stringValue = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value : undefined;
export const numberValue = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;
