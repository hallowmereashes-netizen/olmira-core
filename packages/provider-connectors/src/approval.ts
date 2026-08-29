import type { GenerationRequest, Provider } from "./contracts.js";
import { ProviderError } from "./errors.js";
import { createGenerationRequestFingerprint } from "./fingerprint.js";

export const assertGenerationApproved = (
  provider: Provider,
  request: GenerationRequest,
): void => {
  if (!provider.descriptor.billable) return;
  if (!request.approval.required || request.approval.state !== "approved") {
    throw new ProviderError("APPROVAL_REQUIRED");
  }
  const approvedAt = Date.parse(request.approval.approvedAt ?? "");
  if (
    request.approval.authority !== "server" ||
    !request.approval.approvedBy?.trim() ||
    !Number.isFinite(approvedAt) ||
    approvedAt > Date.now() + 60_000 ||
    request.approval.requestFingerprint !== createGenerationRequestFingerprint(request)
  ) {
    throw new ProviderError("APPROVAL_INVALID");
  }
};
