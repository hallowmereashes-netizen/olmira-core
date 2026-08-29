import type {
  GenerationJob,
  GenerationRequest,
  Provider,
  ProviderConnectionStatus,
  ProviderDescriptor,
  ProviderOperationOptions,
} from "../contracts.js";
import { ProviderError } from "../errors.js";

export abstract class ServerSideProviderSkeleton implements Provider {
  abstract readonly descriptor: ProviderDescriptor;

  protected constructor(private readonly apiKey?: string) {}

  async getConnectionStatus(): Promise<ProviderConnectionStatus> {
    return this.apiKey ? "configured" : "not-configured";
  }

  async submit(request: GenerationRequest, options: ProviderOperationOptions = {}): Promise<GenerationJob> {
    void request;
    if (options.signal?.aborted) throw new ProviderError("OPERATION_CANCELLED");
    if (!this.apiKey) throw new ProviderError("NOT_CONFIGURED");
    throw new ProviderError("PROVIDER_UNAVAILABLE", { retryable: true });
  }

  async getJob(job: GenerationJob, options: ProviderOperationOptions = {}): Promise<GenerationJob> {
    void job;
    if (options.signal?.aborted) throw new ProviderError("OPERATION_CANCELLED");
    if (!this.apiKey) throw new ProviderError("NOT_CONFIGURED");
    throw new ProviderError("PROVIDER_UNAVAILABLE", { retryable: true });
  }

  async cancel(job: GenerationJob, options: ProviderOperationOptions = {}): Promise<GenerationJob> {
    void job;
    if (options.signal?.aborted) throw new ProviderError("OPERATION_CANCELLED");
    if (!this.apiKey) throw new ProviderError("NOT_CONFIGURED");
    throw new ProviderError("PROVIDER_UNAVAILABLE", { retryable: true });
  }
}
