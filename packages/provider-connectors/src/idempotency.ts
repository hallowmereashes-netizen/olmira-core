import type { GenerationJob, NormalizedProviderError } from "./contracts.js";

export type IdempotencyRecord =
  | { state: "reserved"; key: string; token: string; reservedAt: string }
  | { state: "completed"; key: string; job: GenerationJob; completedAt: string }
  | { state: "failed"; key: string; error: NormalizedProviderError; failedAt: string };

export type IdempotencyReservation =
  | { acquired: true; token: string }
  | { acquired: false; record: IdempotencyRecord };

export interface IdempotencyStore {
  readonly persistent: boolean;
  get(key: string): Promise<IdempotencyRecord | undefined>;
  reserve(key: string, token: string, now: string, staleAfterMs: number): Promise<IdempotencyReservation>;
  complete(key: string, token: string, job: GenerationJob, now: string): Promise<void>;
  fail(key: string, token: string, error: NormalizedProviderError, now: string): Promise<void>;
  release(key: string, token: string): Promise<void>;
}

export class ProcessLocalIdempotencyStore implements IdempotencyStore {
  readonly persistent = false;
  private readonly records = new Map<string, IdempotencyRecord>();

  async get(key: string): Promise<IdempotencyRecord | undefined> { return this.records.get(key); }

  async reserve(key: string, token: string, now: string, staleAfterMs: number): Promise<IdempotencyReservation> {
    const current = this.records.get(key);
    if (current?.state === "completed") return { acquired: false, record: current };
    if (current?.state === "reserved") {
      const age = Date.parse(now) - Date.parse(current.reservedAt);
      if (!Number.isFinite(age) || age < staleAfterMs) return { acquired: false, record: current };
    }
    this.records.set(key, { state: "reserved", key, token, reservedAt: now });
    return { acquired: true, token };
  }

  async complete(key: string, token: string, job: GenerationJob, now: string): Promise<void> {
    this.assertToken(key, token);
    this.records.set(key, { state: "completed", key, job, completedAt: now });
  }

  async fail(key: string, token: string, error: NormalizedProviderError, now: string): Promise<void> {
    this.assertToken(key, token);
    this.records.set(key, { state: "failed", key, error, failedAt: now });
  }

  async release(key: string, token: string): Promise<void> {
    this.assertToken(key, token);
    this.records.delete(key);
  }

  private assertToken(key: string, token: string): void {
    const current = this.records.get(key);
    if (current?.state !== "reserved" || current.token !== token) {
      throw new Error("Idempotency reservation token mismatch");
    }
  }
}
