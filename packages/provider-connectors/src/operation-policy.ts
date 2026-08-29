import type { ProviderOperationOptions } from "./contracts.js";
import { ProviderError } from "./errors.js";

export interface ProviderTimeoutPolicy {
  submitMs: number;
  getJobMs: number;
  cancelMs: number;
}

export const DEFAULT_TIMEOUT_POLICY: ProviderTimeoutPolicy = {
  submitMs: 30_000,
  getJobMs: 15_000,
  cancelMs: 15_000,
};

export const assertOperationActive = (options: ProviderOperationOptions = {}): void => {
  if (options.signal?.aborted) throw new ProviderError("OPERATION_CANCELLED");
  if (options.deadlineAt && Date.parse(options.deadlineAt) <= Date.now()) {
    throw new ProviderError("JOB_TIMEOUT", { retryable: true });
  }
};

export const runWithOperationTimeout = async <T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  options: ProviderOperationOptions = {},
): Promise<T> => {
  assertOperationActive(options);
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort(options.signal?.reason);
  options.signal?.addEventListener("abort", abortFromCaller, { once: true });
  const deadlineDelay = options.deadlineAt ? Date.parse(options.deadlineAt) - Date.now() : timeoutMs;
  const effectiveTimeout = Math.max(0, Math.min(timeoutMs, deadlineDelay));
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, effectiveTimeout);
  try {
    return await operation(controller.signal);
  } catch (error) {
    if (options.signal?.aborted) throw new ProviderError("OPERATION_CANCELLED");
    if (timedOut) throw new ProviderError("JOB_TIMEOUT", { retryable: true });
    throw error;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", abortFromCaller);
  }
};
