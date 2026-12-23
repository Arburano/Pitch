import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PUSH_DELAY_MS, RESUME_GAP_MS, startAutoSync } from "./autoSync";
import type { SyncController } from "./controller";

describe("startAutoSync", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const fake = () => {
    const state = { pending: 1, syncing: false };
    const syncNow = vi.fn(async () => null);
    const sync = { syncNow, getState: () => state, refreshPending: async () => {} };
    return { state, syncNow, auto: startAutoSync(sync as unknown as SyncController) };
  };

  it("syncs at the start, a minute after the last change and hourly", async () => {
    const { state, syncNow, auto } = fake();
    expect(syncNow).toHaveBeenCalledTimes(1);
    auto.changed();
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS - 1);
    auto.changed();
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS - 1);
    expect(syncNow).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(syncNow).toHaveBeenCalledTimes(2);
    // Чужі зміни теж перечитують екрани, але відправляти нічого.
    state.pending = 0;
    auto.changed();
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS * 2);
    expect(syncNow).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(syncNow).toHaveBeenCalledTimes(3);
    auto.stop();
    await vi.advanceTimersByTimeAsync(3 * 60 * 60_000);
    expect(syncNow).toHaveBeenCalledTimes(3);
  });

  it("a change made during a session waits for the next one; returning is not too often", async () => {
    const { state, syncNow, auto } = fake();
    state.syncing = true;
    auto.changed();
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS);
    expect(syncNow).toHaveBeenCalledTimes(1);
    state.syncing = false;
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS);
    expect(syncNow).toHaveBeenCalledTimes(2);
    auto.resumed();
    expect(syncNow).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(RESUME_GAP_MS);
    auto.resumed();
    expect(syncNow).toHaveBeenCalledTimes(3);
    auto.stop();
  });
});
