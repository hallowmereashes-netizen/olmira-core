export interface SafeProviderLog {
  event: string;
  provider: string;
  jobId?: string;
  status?: string;
  errorCode?: string;
  attempt?: number;
}

export interface SafeProviderLogger {
  write(entry: SafeProviderLog): void;
}

const SENSITIVE_KEYS = /^(authorization|api[-_]?key|token|secret|prompt|text|body|request|response|cause)$/i;
const SENSITIVE_VALUE = /(bearer\s+[a-z0-9._~+/=-]+|(?:api[-_]?key|token|secret)\s*[:=]\s*\S+)/gi;

export const redactSensitiveData = (value: unknown): unknown => {
  if (typeof value === "string") return value.replace(SENSITIVE_VALUE, "[REDACTED]");
  if (Array.isArray(value)) return value.map(redactSensitiveData);
  if (value instanceof Error) {
    return { name: value.name, message: redactSensitiveData(value.message) };
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, nested]) => [
      key,
      SENSITIVE_KEYS.test(key) ? "[REDACTED]" : redactSensitiveData(nested),
    ]));
  }
  return value;
};

export const createSafeProviderLog = (entry: SafeProviderLog): SafeProviderLog => ({
  event: entry.event,
  provider: entry.provider,
  jobId: entry.jobId,
  status: entry.status,
  errorCode: entry.errorCode,
  attempt: entry.attempt,
});

export const createSafeProviderLogger = (
  sink: (entry: SafeProviderLog) => void,
): SafeProviderLogger => ({
  write: (entry) => sink(createSafeProviderLog(entry)),
});
