import { createHash } from "node:crypto";
import type { GenerationRequest } from "./contracts.js";

const canonicalize = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, nested]) => nested !== undefined)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, nested]) => [key, canonicalize(nested)]),
    );
  }
  return value;
};

export const stableCanonicalJson = (value: unknown): string =>
  JSON.stringify(canonicalize(value));

export const getApprovalFingerprintPayload = (request: GenerationRequest): unknown => ({
  provider: request.provider,
  capability: request.capability,
  input: request.input,
  modelId: request.modelId,
  costScope: request.costScope,
  ownership: { channelId: request.channelId, projectId: request.projectId },
});

export const createGenerationRequestFingerprint = (request: GenerationRequest): string =>
  createHash("sha256")
    .update(stableCanonicalJson(getApprovalFingerprintPayload(request)))
    .digest("hex");

export const createIdempotencyIdentity = (request: GenerationRequest): string =>
  [request.channelId, request.projectId, request.provider, request.capability,
    createGenerationRequestFingerprint(request), request.idempotencyKey].join(":");
