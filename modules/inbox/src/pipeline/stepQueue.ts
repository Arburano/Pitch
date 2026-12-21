import { type CounterStore, MemoryCounterStore } from "@study/core";
import {
  InvalidKey,
  MissingKey,
  NetworkError,
  ProviderError,
  QuotaExceeded,
} from "@study/providers";
import type { ItemEntry, StepState, Vault } from "@study/vault";

/** Чим закінчився прохід черги. */
export type QueueOutcome =
  | { kind: "done"; processed: number; nextRetryAt?: Date }
  | { kind: "waiting_quota"; processed: number; retryAt: Date }
  | { kind: "needs_key"; processed: number }
  | { kind: "key_rejected"; processed: number; message: string }
  | { kind: "offline"; processed: number; message: string };

/** Що робити з записом зараз. */
export type StepPlan =
  | { kind: "run" }
  | { kind: "skip"; reason?: string }
  /** Ще ні (чекаємо інший крок, Wi-Fi…); подивитися знову `until`. */
  | { kind: "wait"; until?: Date };

/** Мережа платна (мобільні дані): відео чекає Wi-Fi. */
export class MeteredNetwork extends Error {}

/** Текст у `errors.<step>` скасованого кроку; UI порівнює з ним. */
export const STEP_CANCELLED = "Cancelled";

/** Користувач скасував крок: запис лишається `failed` без автоповтору, до ручного «Повторити». */
export class StepCancelled extends Error {
  constructor() {
    super(STEP_CANCELLED);
    this.name = "StepCancelled";
  }
}

/** Один крок конвеєра. Пише результат через vault сам (ставлячи крок `done`); помилки — `ProviderError`. */
export interface StepRunner {
  /** `fetch`, `transcribe`, `enrich`… */
  readonly step: string;
  /** Записи приватних тем — `skipped` (нічого не йде в AI API). */
  readonly skipsPrivate: boolean;
  /** Показувати крок як `running` у `item.json`, поки він працює (довгі кроки). */
  readonly marksRunning?: boolean;
  prepare?(): Promise<void>;
  plan(entry: ItemEntry): StepPlan;
  run(entry: ItemEntry): Promise<void>;
}

/** Пауза перед автоповтором 1, 2, …; після останньої запис лишається `failed` до ручного «Повторити». */
export const RETRY_DELAYS_MS = [2 * 60_000, 10 * 60_000, 3_600_000, 6 * 3_600_000, 24 * 3_600_000];

export const retryKey = (step: string, id: string) => `retry.${step}.${id}`;

const WAITING = new Set(["pending", "waiting_quota", "running"]);

/**
 * Проганяє один крок по всіх записах, що його чекають, найновіші першими.
 * Стан живе лише в `item.json` (`status.<step>`, `errors.<step>`), тож чергу завжди можна відновити з файлів.
 * Лічильник спроб — локальний стан пристрою в `retries`.
 */
export class StepQueue {
  readonly retries: CounterStore;
  private readonly clock: () => Date;

  constructor(
    private readonly opts: {
      vault: Vault;
      runner: StepRunner;
      retries?: CounterStore;
      clock?: () => Date;
      onItemDone?: (id: string) => void;
      onItemStart?: (id: string) => void;
    },
  ) {
    this.retries = opts.retries ?? new MemoryCounterStore();
    this.clock = opts.clock ?? (() => new Date());
  }

  get step(): string {
    return this.opts.runner.step;
  }

  async run(): Promise<QueueOutcome> {
    const { vault, runner } = this.opts;
    const step = runner.step;
    await runner.prepare?.();
    const localOnly = new Set(
      (await vault.listProjects()).filter((p) => p.localOnly).map((p) => p.id),
    );
    const now = this.clock().getTime();
    let nextRetry: number | undefined;
    const noteRetry = (at: number) => {
      if (nextRetry === undefined || at < nextRetry) nextRetry = at;
    };
    const done = (id: string) => this.opts.onItemDone?.(id);
    const set = (id: string, state: StepState, error?: string) =>
      vault.setStep(id, step, state, error === undefined ? {} : { error });

    let processed = 0;
    for (const entry of await vault.listItems()) {
      const item = entry.item;
      const state = (item.status as Record<string, string | undefined>)[step] ?? "pending";
      const isPrivate = runner.skipsPrivate && item.projectIds.some((p) => localOnly.has(p));

      if (state === "failed") {
        const due = this.retryDue(item.id, item.json);
        if (due === null) continue;
        if (now < due) {
          noteRetry(due);
          continue;
        }
      } else if (state === "skipped") {
        // Пропущено з причини, якої вже може не бути (приватність, ключ).
        if (isPrivate) continue;
      } else if (!WAITING.has(state)) {
        continue;
      }

      if (isPrivate) {
        await set(item.id, "skipped");
        processed++;
        done(item.id);
        continue;
      }
      const plan = runner.plan(entry);
      if (plan.kind === "wait") {
        if (plan.until) noteRetry(plan.until.getTime());
        continue;
      }
      if (plan.kind === "skip") {
        if (state === "skipped" && item.errors[step] === plan.reason) continue;
        await set(item.id, "skipped", plan.reason);
        processed++;
        done(item.id);
        continue;
      }

      try {
        this.opts.onItemStart?.(item.id);
        if (runner.marksRunning && state !== "running") await set(item.id, "running");
        await runner.run(entry);
        this.retries.write(retryKey(step, item.id), 0);
      } catch (e) {
        if (e instanceof QuotaExceeded) {
          if (state !== "failed") {
            await set(item.id, "waiting_quota");
            done(item.id);
          }
          return { kind: "waiting_quota", processed, retryAt: e.retryAt };
        }
        if (e instanceof MeteredNetwork) {
          await set(item.id, "pending");
          noteRetry(now + 15 * 60_000);
          done(item.id);
          continue;
        }
        if (e instanceof StepCancelled) {
          this.retries.write(retryKey(step, item.id), RETRY_DELAYS_MS.length + 1);
          await set(item.id, "failed", STEP_CANCELLED);
          processed++;
          done(item.id);
          continue;
        }
        if (e instanceof MissingKey || e instanceof InvalidKey || e instanceof NetworkError) {
          if (runner.marksRunning) await set(item.id, "pending");
          if (e instanceof MissingKey) return { kind: "needs_key", processed };
          if (e instanceof InvalidKey)
            return { kind: "key_rejected", processed, message: e.message };
          return { kind: "offline", processed, message: e.message };
        }
        // Заблокований вміст, зламана сторінка, непідтримуване посилання чи баг: цей запис падає
        // з видимою причиною, решта йдуть далі.
        const message = e instanceof ProviderError || e instanceof Error ? e.message : String(e);
        const key = retryKey(step, item.id);
        const attempts = this.retries.read(key) + 1;
        this.retries.write(key, attempts);
        await set(item.id, "failed", message);
        const delay = RETRY_DELAYS_MS[attempts - 1];
        if (delay !== undefined) noteRetry(now + delay);
      }
      processed++;
      done(item.id);
    }
    return nextRetry === undefined
      ? { kind: "done", processed }
      : { kind: "done", processed, nextRetryAt: new Date(nextRetry) };
  }

  /** Коли упалий запис можна знову запускати; `null`, якщо спроби вичерпано. */
  private retryDue(id: string, json: Record<string, unknown>): number | null {
    // Падіння, записані до автоповторів, рахуються як одна спроба.
    const attempts = Math.max(1, this.retries.read(retryKey(this.step, id)));
    const delay = RETRY_DELAYS_MS[attempts - 1];
    if (delay === undefined) return null;
    const fields = json.fields as Record<string, unknown> | undefined;
    const stamp = typeof fields?.status === "string" ? Date.parse(fields.status) : Number.NaN;
    return Number.isNaN(stamp) ? this.clock().getTime() : stamp + delay;
  }
}
