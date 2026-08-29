import type {
  GenerationJob,
  GenerationResult,
  GenerationStatus,
  NormalizedProviderError,
} from "./contracts.js";
import { ProviderError } from "./errors.js";

const TERMINAL_STATUSES = new Set<GenerationStatus>(["completed", "failed", "cancelled"]);

const ALLOWED_TRANSITIONS: Readonly<Record<GenerationStatus, readonly GenerationStatus[]>> = {
  pending: ["submitted", "failed", "cancelled"],
  submitted: ["processing", "failed", "cancelled"],
  processing: ["completed", "failed", "cancelled"],
  completed: [],
  failed: [],
  cancelled: [],
};

export interface GenerationTransition {
  status: GenerationStatus;
  updatedAt: string;
  result?: GenerationResult;
  error?: NormalizedProviderError;
}

export const isTerminalGenerationStatus = (status: GenerationStatus): boolean =>
  TERMINAL_STATUSES.has(status);

export const canTransitionGenerationStatus = (
  current: GenerationStatus,
  next: GenerationStatus,
): boolean => ALLOWED_TRANSITIONS[current].includes(next);

export const assertGenerationJobInvariant = (job: GenerationJob): GenerationJob => {
  if (job.status === "completed" && !job.result) {
    throw new ProviderError("PROVIDER_RESPONSE_INVALID");
  }
  if (job.status !== "completed" && job.result) {
    throw new ProviderError("PROVIDER_RESPONSE_INVALID");
  }
  if (job.status === "completed" && job.error) {
    throw new ProviderError("PROVIDER_RESPONSE_INVALID");
  }
  return job;
};

export const transitionGenerationJob = (
  job: GenerationJob,
  transition: GenerationTransition,
): GenerationJob => {
  if (!canTransitionGenerationStatus(job.status, transition.status)) {
    throw new ProviderError("INVALID_STATE_TRANSITION");
  }

  if (transition.status === "completed" && !transition.result) {
    throw new ProviderError("INVALID_STATE_TRANSITION");
  }

  if (transition.status === "completed") {
    return assertGenerationJobInvariant({
      ...job,
      status: transition.status,
      updatedAt: transition.updatedAt,
      result: transition.result,
      error: undefined,
    });
  }

  return assertGenerationJobInvariant({
    ...job,
    status: transition.status,
    updatedAt: transition.updatedAt,
    result: undefined,
    error: transition.status === "failed" ? transition.error : undefined,
  });
};
