import type { RadarCacheEntry, RadarQuotaOperation, RadarQuotaReservation, RadarQuotaStore, RadarResponseCache } from "./contracts.js";

export class InMemoryRadarQuotaStore implements RadarQuotaStore {
  readonly #reservations = new Map<string, RadarQuotaReservation>();
  #available: number;
  #sequence = 0;

  constructor(dailyUnits: number) {
    if (!Number.isSafeInteger(dailyUnits) || dailyUnits < 0) throw new Error("Quota budget must be a non-negative integer.");
    this.#available = dailyUnits;
  }

  async reserve(input: { key: string; operation: RadarQuotaOperation; units: number }): Promise<RadarQuotaReservation | undefined> {
    if (!Number.isSafeInteger(input.units) || input.units <= 0) throw new Error("Quota units must be a positive integer.");
    if (input.units > this.#available) return undefined;
    this.#available -= input.units;
    const reservation: RadarQuotaReservation = { id: `radar-quota-${++this.#sequence}`, ...input, state: "reserved" };
    this.#reservations.set(reservation.id, reservation);
    return { ...reservation };
  }

  async commit(reservationId: string): Promise<void> {
    const reservation = this.#reservations.get(reservationId);
    if (!reservation || reservation.state !== "reserved") throw new Error("Quota reservation is not active.");
    this.#reservations.set(reservationId, { ...reservation, state: "committed" });
  }

  async release(reservationId: string): Promise<void> {
    const reservation = this.#reservations.get(reservationId);
    if (!reservation || reservation.state !== "reserved") throw new Error("Quota reservation is not active.");
    this.#available += reservation.units;
    this.#reservations.set(reservationId, { ...reservation, state: "released" });
  }

  async remaining(): Promise<number> { return this.#available; }
}

export class InMemoryRadarResponseCache implements RadarResponseCache {
  readonly #entries = new Map<string, RadarCacheEntry<unknown>>();
  async get<T>(key: string): Promise<RadarCacheEntry<T> | undefined> {
    const entry = this.#entries.get(key);
    return entry ? entry as RadarCacheEntry<T> : undefined;
  }
  async set<T>(entry: RadarCacheEntry<T>): Promise<void> {
    this.#entries.set(entry.key, entry as RadarCacheEntry<unknown>);
  }
}
