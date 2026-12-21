import { Icon } from "@study/ui";
import {
  APP_CATEGORIES,
  type AppCategory,
  addDays,
  defaultCategory,
  type UsageDay,
  type UsageSettingsView,
} from "@study/workspace-module";
import { useEffect, useId, useState } from "react";
import { useI18n } from "../../i18n";
import { errorMessage, ReadOnlyError, useCommand, useWorkspace } from "../../shared/data";
import { todayLocal } from "../../shared/format";
import { formatDuration } from "../../shared/timer";
import { ActionButton } from "../../shared/ui";
import { UsageAccess, useUsageState } from "../../shared/usageUi";
import { Toggle } from "./NotifySection";

const RETENTION = [30, 90, 180, 365];
/** Скільки застосунків показати до «Показати всі». */
const SHOWN = 8;
const DAYS = 7;

/**
 * Налаштування «Використання застосунків» (W8j): доступ, чи бачить їх агент, термін зберігання,
 * категорії. Усе — лише на цьому пристрої. На ПК — пояснення: дані збирає тільки Android.
 */
export function UsageSection() {
  const { t } = useI18n();
  const { usage } = useWorkspace();
  const { access, error, syncing } = useUsageState();
  useEffect(() => {
    void usage.sync();
  }, [usage]);
  return (
    <section className="flex flex-col gap-3">
      <h3 className="t-section text-on-surface-muted">{t("usage.title")}</h3>
      <div className="flex flex-col gap-4 rounded-2xl bg-surface p-4">
        {access === "unsupported" ? (
          <p className="t-body text-on-surface-variant">{t("usage.pc")}</p>
        ) : (
          <>
            <p className="t-meta flex items-center gap-2 text-on-surface-variant">
              <Icon
                name={access === "granted" ? "check_circle" : "smartphone"}
                size={18}
                className={access === "granted" ? "text-accent" : "text-on-surface-muted"}
              />
              {t(
                access === "granted"
                  ? syncing
                    ? "usage.syncing"
                    : "usage.granted"
                  : access === "denied"
                    ? "usage.denied"
                    : "usage.checking",
              )}
            </p>
            {access === "denied" && <UsageAccess />}
            {error !== null && (
              <div role="alert" className="flex flex-col items-start gap-2">
                <p className="t-body">
                  {t("usage.failed")}: {error}
                </p>
                <ActionButton icon="refresh" onClick={() => void usage.sync()}>
                  {t("common.retry")}
                </ActionButton>
              </div>
            )}
            <Options />
          </>
        )}
      </div>
    </section>
  );
}

function Options() {
  const { t } = useI18n();
  const { mutate, usage } = useWorkspace();
  const ids = useId();
  const q = useCommand<UsageSettingsView>("ws.usage.settings.get", {});
  const [message, setMessage] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setMessage(null);
    try {
      await fn();
    } catch (e) {
      console.error("workspace: saving the app usage settings failed", e);
      setMessage(
        e instanceof ReadOnlyError
          ? t("readonly.error")
          : t("usage.categoryFailed", { message: errorMessage(e) }),
      );
    }
  };
  if (q.status === "error") {
    return (
      <p role="alert" className="t-body">
        {q.message}
      </p>
    );
  }
  const s = q.data;
  if (!s) return null;
  const days = [...new Set([...RETENTION, s.retentionDays])].sort((a, b) => a - b);
  return (
    <>
      <Toggle
        checked={s.showToAgent}
        onChange={(showToAgent) => void run(() => mutate("ws.usage.settings.set", { showToAgent }))}
        note={t("usage.toAgentNote")}
      >
        {t("usage.toAgent")}
      </Toggle>
      <div className="flex flex-col gap-1">
        <label
          htmlFor={`${ids}-keep`}
          className="t-body flex min-h-11 items-center justify-between gap-3"
        >
          {t("usage.retention")}
          <select
            id={`${ids}-keep`}
            value={s.retentionDays}
            aria-describedby={`${ids}-keep-note`}
            onChange={(e) => {
              const retentionDays = Number(e.target.value);
              void run(async () => {
                await mutate("ws.usage.settings.set", { retentionDays });
                await usage.prune();
              });
            }}
            className={select}
          >
            {days.map((n) => (
              <option key={n} value={n} className="bg-surface">
                {n === 365 ? t("usage.retentionYear") : t("usage.retentionDays", { n })}
              </option>
            ))}
          </select>
        </label>
        <p id={`${ids}-keep-note`} className="t-meta text-on-surface-muted">
          {t("usage.retentionNote")}
        </p>
      </div>
      {message && (
        <p role="alert" className="t-meta text-on-surface">
          {message}
        </p>
      )}
      <Categories
        overrides={s.categories}
        onChange={(pkg, category) =>
          void run(() => mutate("ws.usage.category.set", { pkg, category }))
        }
      />
    </>
  );
}

const select =
  "t-label h-10 max-w-48 cursor-pointer rounded-xl bg-surface-high px-3 outline-none focus:ring-accent touch:h-11";

interface AppRow {
  pkg: string;
  label: string;
  ms: number;
}

function Categories({
  overrides,
  onChange,
}: {
  overrides: Record<string, AppCategory>;
  onChange(pkg: string, category: AppCategory | null): void;
}) {
  const { t } = useI18n();
  const { invoke } = useWorkspace();
  const { imports } = useUsageState();
  const [apps, setApps] = useState<AppRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: imports — тригер перечитування
  useEffect(() => {
    let alive = true;
    const today = todayLocal();
    Promise.all(
      Array.from({ length: DAYS }, (_, i) =>
        invoke<UsageDay>("ws.usage.day", { date: addDays(today, -i) }),
      ),
    ).then(
      (days) => {
        if (!alive) return;
        const by = new Map<string, AppRow>();
        for (const a of days.flatMap((d) => d.apps)) {
          const row = by.get(a.pkg);
          if (row) row.ms += a.ms;
          else by.set(a.pkg, { pkg: a.pkg, label: a.label, ms: a.ms });
        }
        setError(null);
        setApps([...by.values()].sort((a, b) => b.ms - a.ms));
      },
      (e: unknown) => {
        console.error("workspace: reading app usage failed", e);
        if (alive) setError(errorMessage(e));
      },
    );
    return () => {
      alive = false;
    };
  }, [invoke, imports]);
  // Змінені раніше, але не вживані цього тижня — теж у списку, щоб вибір можна було скинути.
  const rows = [
    ...(apps ?? []),
    ...Object.keys(overrides)
      .filter((pkg) => !apps?.some((a) => a.pkg === pkg))
      .map((pkg) => ({ pkg, label: pkg, ms: 0 })),
  ];
  return (
    <div className="flex flex-col gap-2">
      <p className="t-body">{t("usage.categories")}</p>
      <p className="t-meta text-on-surface-muted">{t("usage.categoriesNote")}</p>
      {error ? (
        <p role="alert" className="t-meta">
          {error}
        </p>
      ) : (
        apps && rows.length === 0 && <p className="t-meta">{t("usage.categoriesEmpty")}</p>
      )}
      <ul className="flex flex-col">
        {(all ? rows : rows.slice(0, SHOWN)).map((a) => (
          <li key={a.pkg} className="flex items-center justify-between gap-3 py-1.5">
            <span className="flex min-w-0 flex-col">
              <span className="t-label truncate">{a.label}</span>
              {a.ms > 0 && (
                <span className="t-caption text-on-surface-muted">{formatDuration(a.ms, t)}</span>
              )}
            </span>
            <select
              aria-label={t("usage.category", { app: a.label })}
              value={overrides[a.pkg] ?? ""}
              onChange={(e) => onChange(a.pkg, (e.target.value || null) as AppCategory | null)}
              className={select}
            >
              <option value="" className="bg-surface">
                {t("usage.default", { category: t(`usage.cat.${defaultCategory(a.pkg)}`) })}
              </option>
              {APP_CATEGORIES.map((c) => (
                <option key={c} value={c} className="bg-surface">
                  {t(`usage.cat.${c}`)}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
      {!all && rows.length > SHOWN && (
        <ActionButton tone="outline" className="self-start" onClick={() => setAll(true)}>
          {t("usage.showAll", { n: rows.length })}
        </ActionButton>
      )}
    </div>
  );
}
