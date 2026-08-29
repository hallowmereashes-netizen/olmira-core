import type { AuthenticatedGenerationContext, GenerationOwnership } from "./contracts.js";
import { ProviderError } from "./errors.js";

export const assertAuthenticatedOwnership = (
  context: AuthenticatedGenerationContext | undefined,
  expected: GenerationOwnership,
): AuthenticatedGenerationContext => {
  if (!context || context.source !== "server-session" || !context.actorId.trim() ||
    !Number.isFinite(Date.parse(context.authenticatedAt))) {
    throw new ProviderError("AUTH_CONTEXT_REQUIRED");
  }
  if (context.ownership.channelId !== expected.channelId ||
    context.ownership.projectId !== expected.projectId) {
    throw new ProviderError("AUTHORIZATION_FAILED");
  }
  return context;
};
