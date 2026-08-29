export type ProviderCapability =
  | "image-generation"
  | "video-generation"
  | "voice-generation";

export type GenerationStatus =
  | "pending"
  | "submitted"
  | "processing"
  | "completed"
  | "failed"
  | "cancelled";

export type ProviderConnectionStatus =
  | "configured"
  | "not-configured"
  | "unavailable"
  | "ready";

export type ProviderName = "higgsfield" | "elevenlabs" | "mock" | (string & {});

export interface GenerationOwnership {
  channelId: string;
  projectId: string;
}

export interface AuthenticatedGenerationContext {
  actorId: string;
  ownership: GenerationOwnership;
  authenticatedAt: string;
  source: "server-session";
}

export interface HumanApprovalGate {
  required: boolean;
  state: "not-required" | "required" | "approved";
  approvedAt?: string;
  approvedBy?: string;
  requestFingerprint?: string;
  authority?: "server";
}

export interface ImageGenerationInput {
  prompt: string;
  negativePrompt?: string;
  width?: number;
  height?: number;
}

export interface VideoGenerationInput {
  prompt: string;
  sourceImageReference?: string;
  durationSeconds?: number;
  width?: number;
  height?: number;
}

export interface VoiceGenerationInput {
  text: string;
  voiceId: string;
  outputFormat?: string;
  voiceSettings?: Readonly<Record<string, number | boolean>>;
}

export type GenerationInput =
  | { capability: "image-generation"; input: ImageGenerationInput }
  | { capability: "video-generation"; input: VideoGenerationInput }
  | { capability: "voice-generation"; input: VoiceGenerationInput };

export type GenerationRequest = GenerationOwnership &
  GenerationInput & {
    requestId: string;
    idempotencyKey: string;
    provider: ProviderName;
    approval: HumanApprovalGate;
    modelId?: string;
    costScope?: Readonly<Record<string, string | number | boolean>>;
    createdAt: string;
  };

export interface GenerationResult extends GenerationOwnership {
  resultId: string;
  jobId: string;
  provider: ProviderName;
  capability: ProviderCapability;
  mediaType: "image" | "video" | "audio";
  sourceReference: string;
  mimeType: string;
  durationSeconds?: number;
  width?: number;
  height?: number;
  metadata: Readonly<Record<string, string | number | boolean>>;
  completedAt: string;
  sourceExpiresAt?: string;
}

export interface GenerationJob extends GenerationOwnership {
  jobId: string;
  requestId: string;
  idempotencyKey: string;
  provider: ProviderName;
  providerJobId?: string;
  capability: ProviderCapability;
  status: GenerationStatus;
  createdAt: string;
  updatedAt: string;
  result?: GenerationResult;
  error?: NormalizedProviderError;
}

export type ProviderErrorCode =
  | "NOT_CONFIGURED"
  | "AUTH_FAILED"
  | "RATE_LIMITED"
  | "INVALID_REQUEST"
  | "PROVIDER_UNAVAILABLE"
  | "JOB_FAILED"
  | "JOB_TIMEOUT"
  | "DOWNLOAD_FAILED"
  | "APPROVAL_REQUIRED"
  | "CAPABILITY_NOT_SUPPORTED"
  | "INVALID_STATE_TRANSITION"
  | "PROVIDER_ALREADY_REGISTERED"
  | "INVALID_OWNERSHIP"
  | "PROVIDER_RESPONSE_INVALID"
  | "IDEMPOTENCY_STORE_REQUIRED"
  | "IDEMPOTENCY_IN_PROGRESS"
  | "APPROVAL_INVALID"
  | "OPERATION_CANCELLED"
  | "AUTH_CONTEXT_REQUIRED"
  | "AUTHORIZATION_FAILED"
  | "ASSET_URL_BLOCKED"
  | "ASSET_TOO_LARGE"
  | "ASSET_MIME_MISMATCH";

export interface NormalizedProviderError {
  code: ProviderErrorCode;
  message: string;
  retryable: boolean;
}

export interface ProviderDescriptor {
  name: ProviderName;
  capabilities: readonly ProviderCapability[];
  billable: boolean;
  supportsCancellation?: boolean;
}

export interface Provider {
  readonly descriptor: ProviderDescriptor;
  getConnectionStatus(): Promise<ProviderConnectionStatus>;
  submit(request: GenerationRequest, options?: ProviderOperationOptions): Promise<GenerationJob>;
  getJob(job: GenerationJob, options?: ProviderOperationOptions): Promise<GenerationJob>;
  cancel(job: GenerationJob, options?: ProviderOperationOptions): Promise<GenerationJob>;
}

export interface ProviderOperationOptions {
  signal?: AbortSignal;
  deadlineAt?: string;
}

export interface AssetLibraryCandidate extends GenerationOwnership {
  externalId: string;
  provider: ProviderName;
  mediaType: GenerationResult["mediaType"];
  sourceReference: string;
  mimeType: string;
  durationSeconds?: number;
  width?: number;
  height?: number;
  generationMetadata: GenerationResult["metadata"];
}
