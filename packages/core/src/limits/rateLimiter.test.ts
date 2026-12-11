import { beforeEach, describe, expect, it } from "vitest";
import { MemoryCounterStore, RateLimiter } from "./rateLimiter";

const utc = (...a: [number, number, number, number?, number?, number?]) =>
  new Date(Date.UTC(a[0], a[1] - 1, a[2], a[3] ?? 0, a[4] ?? 0, a[5] ?? 0));

describe("RateLimiter", () => {
  let now: Date;
  let limiter: RateLimiter;

  beforeEach(() => {
    now = utc(2026, 12, 6, 12);
    limiter = new RateLimiter({ g: { perMinute: 2, perDay: 3 } }, undefined, () => now);
  });

  it("allows up to the per-minute budget, then names the wait", () => {
    expect(limiter.tryAcquire("g")).toBeNull();
    now = new Date(now.getTime() + 10_000);
    expect(limiter.tryAcquire("g")).toBeNull();
    expect(limiter.tryAcquire("g")).toEqual(utc(2026, 12, 6, 12, 1));
    now = utc(2026, 12, 6, 12, 1);
    expect(limiter.tryAcquire("g")).toBeNull();
  });

  it("stops at the daily budget until midnight Pacific (08:00 UTC)", () => {
    for (let i = 0; i < 3; i++) {
      expect(limiter.tryAcquire("g")).toBeNull();
      now = new Date(now.getTime() + 5 * 60_000);
    }
    expect(limiter.usedToday("g")).toBe(3);
    expect(limiter.tryAcquire("g")).toEqual(utc(2026, 12, 7, 8));
    now = utc(2026, 12, 7, 8);
    expect(limiter.usedToday("g")).toBe(0);
    expect(limiter.tryAcquire("g")).toBeNull();
  });

  it("keeps daily counts across limiters sharing a store", () => {
    const store = new MemoryCounterStore();
    const limits = { g: { perMinute: 10, perDay: 10 } };
    const a = new RateLimiter(limits, store, () => now);
    a.tryAcquire("g");
    a.tryAcquire("g");
    expect(new RateLimiter(limits, store, () => now).usedToday("g")).toBe(2);
  });

  it("holds requests after a provider 429", () => {
    const until = new Date(now.getTime() + 34_000);
    limiter.blockUntil("g", until);
    expect(limiter.tryAcquire("g")).toEqual(until);
    now = until;
    expect(limiter.tryAcquire("g")).toBeNull();
  });

  it("finds the next quota day across month ends", () => {
    expect(RateLimiter.nextDayStart(utc(2026, 12, 31, 20))).toEqual(utc(2027, 1, 1, 8));
    expect(RateLimiter.nextDayStart(utc(2026, 12, 6, 7, 59))).toEqual(utc(2026, 12, 6, 8));
  });

  it("rejects unknown keys", () => {
    expect(() => limiter.tryAcquire("x")).toThrow(/No rate limit/);
  });
});
