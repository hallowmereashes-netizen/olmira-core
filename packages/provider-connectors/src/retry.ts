import type { ProviderErrorCode } from "./contracts.js";
import { ProviderError } from "./errors.js";

export interface RetryPolicy {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  jitterRatio: number;
}

export interface RetryScheduler {
  sleep(delayMs: number, signal?: AbortSignal): Promise<void>;
  random(): number;
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 3,
  baseDelayMs: 500,
  maxDelayMs: 5_000,
  jitterRatio: 0.2,
};

const RETRYABLE_CODES = new Set<ProviderErrorCode>([
  "RATE_LIMITED", "PROVIDER_UNAVAILABLE", "JOB_TIMEOUT",
]);

export const isRetryableProviderError = (error: unknown): boolean =>
  error instanceof ProviderError && (error.retryable || RETRYABLE_CODES.has(error.code));

export const calculateBackoffMs = (
  retryIndex: number,
  policy: RetryPolicy,
  random: number,
): number => {
  const exponential = Math.min(policy.maxDelayMs, policy.baseDelayMs * 2 ** retryIndex);
  const jitter = exponential * policy.jitterRatio * (random * 2 - 1);
  return Math.max(0, Math.round(exponential + jitter));
};

export const defaultRetryScheduler: RetryScheduler = {
  random: Math.random,
  sleep: (delayMs, signal) => new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new ProviderError("OPERATION_CANCELLED"));
    const timer = setTimeout(resolve, delayMs);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new ProviderError("OPERATION_CANCELLED"));
    }, { once: true });
  }),
};

export const runWithRetry = async <T>(
  operation: (attempt: number) => Promise<T>,
  policy: RetryPolicy = DEFAULT_RETRY_POLICY,
  scheduler: RetryScheduler = defaultRetryScheduler,
  signal?: AbortSignal,
): Promise<T> => {
  for (let attempt = 1; attempt <= policy.maxAttempts; attempt += 1) {
    if (signal?.aborted) throw new ProviderError("OPERATION_CANCELLED");
    try {
      return await operation(attempt);
    } catch (error) {
      if (!isRetryableProviderError(error) || attempt === policy.maxAttempts) throw error;
      await scheduler.sleep(calculateBackoffMs(attempt - 1, policy, scheduler.random()), signal);
    }
  }
  throw new ProviderError("JOB_FAILED");
};
