import { assertGenerationApproved } from "./approval.js";
import { assertAuthenticatedOwnership } from "./authorization.js";
import type { AuthenticatedGenerationContext, GenerationJob, GenerationOwnership, GenerationRequest, ProviderOperationOptions } from "./contracts.js";
import { ProviderError } from "./errors.js";
import { createIdempotencyIdentity } from "./fingerprint.js";
import { ProcessLocalIdempotencyStore, type IdempotencyStore } from "./idempotency.js";
import { DEFAULT_TIMEOUT_POLICY, runWithOperationTimeout, type ProviderTimeoutPolicy } from "./operation-policy.js";
import { DEFAULT_RETRY_POLICY, defaultRetryScheduler, runWithRetry, type RetryPolicy, type RetryScheduler } from "./retry.js";
import { ProviderRegistry } from "./registry.js";
import { assertGenerationJobInvariant, isTerminalGenerationStatus, transitionGenerationJob } from "./state-machine.js";

export interface GenerationCoordinatorOptions {
  idempotencyStore?: IdempotencyStore;
  now?: () => string;
  staleReservationMs?: number;
  retryPolicy?: RetryPolicy;
  retryScheduler?: RetryScheduler;
  timeoutPolicy?: ProviderTimeoutPolicy;
}

export class GenerationCoordinator {
  private readonly jobsByRequest = new Map<string, GenerationJob>();
  private readonly jobsById = new Map<string, GenerationJob>();
  private readonly inFlightSubmissions = new Map<string, Promise<GenerationJob>>();
  private readonly idempotencyStore: IdempotencyStore;
  private readonly now: () => string;
  private readonly staleReservationMs: number;
  private readonly retryPolicy: RetryPolicy;
  private readonly retryScheduler: RetryScheduler;
  private readonly timeoutPolicy: ProviderTimeoutPolicy;

  constructor(private readonly registry: ProviderRegistry, options: GenerationCoordinatorOptions = {}) {
    this.idempotencyStore = options.idempotencyStore ?? new ProcessLocalIdempotencyStore();
    this.now = options.now ?? (() => new Date().toISOString());
    this.staleReservationMs = options.staleReservationMs ?? 15 * 60_000;
    this.retryPolicy = options.retryPolicy ?? DEFAULT_RETRY_POLICY;
    this.retryScheduler = options.retryScheduler ?? defaultRetryScheduler;
    this.timeoutPolicy = options.timeoutPolicy ?? DEFAULT_TIMEOUT_POLICY;
  }

  async submit(
    request: GenerationRequest,
    expectedOwnership: GenerationOwnership = request,
    operationOptions: ProviderOperationOptions = {},
    authenticatedContext?: AuthenticatedGenerationContext,
  ): Promise<GenerationJob> {
    if (authenticatedContext) assertAuthenticatedOwnership(authenticatedContext, request);
    this.assertValidOwnership(request, expectedOwnership);
    const key = createIdempotencyIdentity(request);
    const existing = this.jobsByRequest.get(key);
    if (existing) return existing;
    const inFlight = this.inFlightSubmissions.get(key);
    if (inFlight) return inFlight;

    const submission = this.submitCanonical(request, key, operationOptions, authenticatedContext);
    this.inFlightSubmissions.set(key, submission);
    try {
      return await submission;
    } finally {
      if (this.inFlightSubmissions.get(key) === submission) {
        this.inFlightSubmissions.delete(key);
      }
    }
  }

  async getJob(
    jobId: string,
    caller: GenerationOwnership,
    operationOptions: ProviderOperationOptions = {},
    authenticatedContext?: AuthenticatedGenerationContext,
  ): Promise<GenerationJob> {
    const stored = this.getOwnedStoredJob(jobId, caller);
    const provider = this.registry.getProviderForCapability(stored.capability, stored.provider);
    if (provider.descriptor.billable) assertAuthenticatedOwnership(authenticatedContext, stored);
    const response = await runWithRetry(
      () => runWithOperationTimeout(
        (signal) => provider.getJob(stored, { ...operationOptions, signal }),
        this.timeoutPolicy.getJobMs,
        operationOptions,
      ),
      provider.descriptor.billable ? this.retryPolicy : { ...this.retryPolicy, maxAttempts: 1 },
      this.retryScheduler,
      operationOptions.signal,
    );
    const refreshed = this.acceptProviderUpdate(stored, response);
    this.storeCanonical(refreshed);
    return refreshed;
  }

  async getJobAuthorized(
    jobId: string,
    context: AuthenticatedGenerationContext,
    operationOptions: ProviderOperationOptions = {},
  ): Promise<GenerationJob> {
    return this.getJob(jobId, context.ownership, operationOptions, context);
  }

  async cancel(
    jobId: string,
    caller: GenerationOwnership,
    operationOptions: ProviderOperationOptions = {},
    authenticatedContext?: AuthenticatedGenerationContext,
  ): Promise<GenerationJob> {
    const stored = this.getOwnedStoredJob(jobId, caller);
    const provider = this.registry.getProviderForCapability(stored.capability, stored.provider);
    if (provider.descriptor.billable) assertAuthenticatedOwnership(authenticatedContext, stored);
    if (provider.descriptor.supportsCancellation === false) {
      const locallyCancelled = transitionGenerationJob(stored, {
        status: "cancelled",
        updatedAt: this.now(),
      });
      this.storeCanonical(locallyCancelled);
      return locallyCancelled;
    }
    const response = await runWithRetry(
      () => runWithOperationTimeout(
        (signal) => provider.cancel(stored, { ...operationOptions, signal }),
        this.timeoutPolicy.cancelMs,
        operationOptions,
      ),
      provider.descriptor.billable ? this.retryPolicy : { ...this.retryPolicy, maxAttempts: 1 },
      this.retryScheduler,
      operationOptions.signal,
    );
    if (response.status !== "cancelled") {
      throw new ProviderError("PROVIDER_RESPONSE_INVALID");
    }
    const cancelled = this.acceptProviderUpdate(stored, response);
    this.storeCanonical(cancelled);
    return cancelled;
  }

  async cancelAuthorized(
    jobId: string,
    context: AuthenticatedGenerationContext,
    operationOptions: ProviderOperationOptions = {},
  ): Promise<GenerationJob> {
    return this.cancel(jobId, context.ownership, operationOptions, context);
  }

  private async submitCanonical(
    request: GenerationRequest,
    key: string,
    operationOptions: ProviderOperationOptions,
    authenticatedContext?: AuthenticatedGenerationContext,
  ): Promise<GenerationJob> {
    const provider = this.registry.getProviderForCapability(request.capability, request.provider);
    assertGenerationApproved(provider, request);
    if (provider.descriptor.billable) assertAuthenticatedOwnership(authenticatedContext, request);
    if (provider.descriptor.billable && !this.idempotencyStore.persistent) {
      throw new ProviderError("IDEMPOTENCY_STORE_REQUIRED");
    }
    const token = `${request.requestId}:${this.now()}`;
    const reservation = await this.idempotencyStore.reserve(
      key, token, this.now(), this.staleReservationMs,
    );
    if (!reservation.acquired) {
      if (reservation.record.state === "completed") {
        this.storeCanonical(reservation.record.job, key);
        return reservation.record.job;
      }
      throw new ProviderError("IDEMPOTENCY_IN_PROGRESS", { retryable: true });
    }
    try {
      const job = await runWithRetry(
        () => runWithOperationTimeout(
          (signal) => provider.submit(request, { ...operationOptions, signal }),
          this.timeoutPolicy.submitMs,
          operationOptions,
        ),
        provider.descriptor.billable ? this.retryPolicy : { ...this.retryPolicy, maxAttempts: 1 },
        this.retryScheduler,
        operationOptions.signal,
      );
      this.assertProviderResponse(request, job);
      assertGenerationJobInvariant(job);
      await this.idempotencyStore.complete(key, token, job, this.now());
      this.storeCanonical(job, key);
      return job;
    } catch (error) {
      const normalized = error instanceof ProviderError
        ? error.toNormalized()
        : new ProviderError("JOB_FAILED").toNormalized();
      await this.idempotencyStore.fail(key, token, normalized, this.now());
      throw error;
    }
  }

  private assertValidOwnership(
    request: GenerationOwnership,
    expected: GenerationOwnership,
  ): void {
    if (!request.channelId.trim() || !request.projectId.trim()) {
      throw new ProviderError("INVALID_OWNERSHIP");
    }
    if (request.channelId !== expected.channelId || request.projectId !== expected.projectId) {
      throw new ProviderError("INVALID_OWNERSHIP");
    }
  }

  private assertProviderResponse(
    expected: GenerationOwnership,
    job: GenerationJob,
  ): void {
    if (expected.channelId !== job.channelId || expected.projectId !== job.projectId) {
      throw new ProviderError("PROVIDER_RESPONSE_INVALID");
    }
  }

  private acceptProviderUpdate(stored: GenerationJob, response: GenerationJob): GenerationJob {
    this.assertProviderResponse(stored, response);
    if (
      stored.jobId !== response.jobId ||
      stored.requestId !== response.requestId ||
      stored.idempotencyKey !== response.idempotencyKey ||
      stored.provider !== response.provider ||
      stored.capability !== response.capability
    ) {
      throw new ProviderError("PROVIDER_RESPONSE_INVALID");
    }
    assertGenerationJobInvariant(response);
    if (isTerminalGenerationStatus(stored.status)) return stored;
    if (stored.status === response.status) return stored;
    return transitionGenerationJob(stored, {
      status: response.status,
      updatedAt: response.updatedAt,
      result: response.result,
      error: response.error,
    });
  }

  private getOwnedStoredJob(jobId: string, caller: GenerationOwnership): GenerationJob {
    const stored = this.jobsById.get(jobId);
    if (!stored) throw new ProviderError("JOB_FAILED");
    this.assertValidOwnership(caller, stored);
    return stored;
  }

  private storeCanonical(job: GenerationJob, requestKey?: string): void {
    this.jobsById.set(job.jobId, job);
    if (requestKey) this.jobsByRequest.set(requestKey, job);
  }

  async submitAuthorized(
    request: GenerationRequest,
    context: AuthenticatedGenerationContext,
    operationOptions: ProviderOperationOptions = {},
  ): Promise<GenerationJob> {
    return this.submit(request, context.ownership, operationOptions, context);
  }
}
