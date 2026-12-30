/**
 * Ліміти запитів безкоштовних тарифів провайдерів (Share-Archive docs/providers.md).
 * Ковзна хвилина + добовий бюджет; доба квоти починається опівночі за тихоокеанським часом (≈ UTC−8).
 */

export interface RateLimit {
  perMinute: number;
  perDay: number;
}

/** Невеликі лічильники цього пристрою (кількість запитів); ніколи не в `Inbox/`. */
export interface CounterStore {
  read(key: string): number;
  write(key: string, value: number): void;
}

export class MemoryCounterStore implements CounterStore {
  private readonly values = new Map<string, number>();
  read(key: string): number {
    return this.values.get(key) ?? 0;
  }
  write(key: string, value: number): void {
    this.values.set(key, value);
  }
}

const MINUTE = 60_000;
const DAY_OFFSET = -8 * 3_600_000;

export class RateLimiter {
  private readonly recent = new Map<string, number[]>();
  private readonly blockedUntil = new Map<string, number>();

  constructor(
    private readonly limits: Record<string, RateLimit>,
    private readonly store: CounterStore = new MemoryCounterStore(),
    private readonly clock: () => Date = () => new Date(),
  ) {}

  /** Резервує один запит. `null` — можна йти зараз, інакше — найраніший час наступної спроби. */
  tryAcquire(key: string): Date | null {
    const limit = this.limits[key];
    if (!limit) throw new Error(`No rate limit for ${key}`);
    const now = this.clock().getTime();

    const blocked = this.blockedUntil.get(key);
    if (blocked !== undefined) {
      if (now < blocked) return new Date(blocked);
      this.blockedUntil.delete(key);
    }

    if (this.usedToday(key) >= limit.perDay) return RateLimiter.nextDayStart(new Date(now));

    const recent = (this.recent.get(key) ?? []).filter((t) => now - t < MINUTE);
    this.recent.set(key, recent);
    if (recent.length >= limit.perMinute) return new Date((recent[0] ?? now) + MINUTE);

    recent.push(now);
    this.store.write(dayKey(key, now), this.usedToday(key) + 1);
    return null;
  }

  /** Провайдер відмовив через квоту (429): чекати до `until`. */
  blockUntil(key: string, until: Date): void {
    const current = this.blockedUntil.get(key);
    if (current === undefined || until.getTime() > current) {
      this.blockedUntil.set(key, until.getTime());
    }
  }

  /** Запити для `key` у поточній добі квоти. */
  usedToday(key: string): number {
    return this.store.read(dayKey(key, this.clock().getTime()));
  }

  /** Запити за останню хвилину (лише за час роботи застосунку). */
  usedLastMinute(key: string): number {
    const now = this.clock().getTime();
    return (this.recent.get(key) ?? []).filter((t) => now - t < MINUTE).length;
  }

  /** Запити в добі квоти, якій належить момент `at`. */
  usedOn(key: string, at: Date): number {
    return this.store.read(dayKey(key, at.getTime()));
  }

  /** Початок наступної доби квоти після `now`. */
  static nextDayStart(now: Date): Date {
    const shifted = new Date(now.getTime() + DAY_OFFSET);
    const next = Date.UTC(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth(),
      shifted.getUTCDate() + 1,
    );
    return new Date(next - DAY_OFFSET);
  }
}

function dayKey(key: string, now: number): string {
  const d = new Date(now + DAY_OFFSET);
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `usage.${key}.${d.getUTCFullYear()}-${m}-${day}`;
}
