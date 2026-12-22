import { cn, Icon, Skeleton } from "@study/ui";
import {
  categoryOf,
  FOCUS_MODES,
  type FocusMode,
  isNeverBlocked,
  type UsageSettingsView,
} from "@study/workspace-module";
import { useCallback, useEffect, useId, useState } from "react";
import { useI18n } from "../../i18n";
import type { FocusApp, FocusSettingsPage } from "../../platform/focus";
import { errorMessage, ReadOnlyError, useWorkspace } from "../../shared/data";
import { useFocusState } from "../../shared/focusUi";
import { ActionButton } from "../../shared/ui";
import { CategoryMark } from "../../shared/usageUi";

/** Скільки застосунків показати до «Показати всі». */
const SHOWN = 6;

/**
 * Налаштування «План поверх застосунків» (W8k): режим, дозволи Android крок за кроком і список
 * застосунків, який діє лише після підтвердження. Усе — лише на цьому пристрої.
 */
export function FocusSection() {
  const { t } = useI18n();
  const { focus, readOnly } = useWorkspace();
  const { settings, service, error } = useFocusState();
  const id = useId();
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    void focus.refresh();
  }, [focus]);

  const save = async (patch: { mode?: FocusMode; apps?: string[] }): Promise<boolean> => {
    setMessage(null);
    try {
      if (readOnly) throw new ReadOnlyError();
      await focus.save(patch);
      return true;
    } catch (e) {
      console.error("workspace: saving the plan window settings failed", e);
      setMessage(
        e instanceof ReadOnlyError
          ? t("readonly.error")
          : t("block.failed", { message: errorMessage(e) }),
      );
      return false;
    }
  };

  const on = settings.mode !== "off";
  return (
    <section className="flex flex-col gap-3">
      <h3 className="t-section text-on-surface-muted">{t("block.title")}</h3>
      <div className="flex flex-col gap-4 rounded-2xl bg-surface p-4">
        {service === "unsupported" ? (
          <p className="t-body text-on-surface-variant">{t("block.pc")}</p>
        ) : (
          <>
            <p className="t-body text-on-surface-variant">{t("block.what")}</p>
            {/* Список, а не сегменти: бічна панель завузька для трьох слів у ряд. */}
            <div role="radiogroup" aria-label={t("block.mode")} className="flex flex-col">
              {FOCUS_MODES.map((mode) => (
                <label key={mode} className="flex min-h-12 cursor-pointer items-start gap-3 py-2">
                  <input
                    type="radio"
                    name={`${id}-mode`}
                    checked={settings.mode === mode}
                    onChange={() => void save({ mode })}
                    aria-label={t(`block.mode.${mode}`)}
                    aria-describedby={`${id}-${mode}`}
                    className="mt-0.5 h-5 w-5 shrink-0 accent-accent"
                  />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="t-body">{t(`block.mode.${mode}`)}</span>
                    <span id={`${id}-${mode}`} className="t-meta text-on-surface-muted">
                      {t(`block.note.${mode}`)}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            {message && (
              <p role="alert" className="t-meta">
                {message}
              </p>
            )}
            {error !== null && (
              <div role="alert" className="flex flex-col items-start gap-2">
                <p className="t-body">{t("block.error", { message: error })}</p>
                <ActionButton icon="refresh" onClick={() => void focus.refresh()}>
                  {t("common.retry")}
                </ActionButton>
              </div>
            )}
            {on && settings.mode === "remind" && <NotifyPermission />}
            {on && <Service />}
            {on && <Apps chosen={settings.apps} onSave={(apps) => save({ apps })} />}
          </>
        )}
      </div>
    </section>
  );
}

/** Без дозволу на сповіщення режим «Нагадувати» мовчить. */
function NotifyPermission() {
  const { t } = useI18n();
  const { notify } = useWorkspace();
  const [allowed, setAllowed] = useState(true);
  useEffect(() => {
    notify?.status().then(
      (s) => setAllowed(s.permission === "granted"),
      (e: unknown) => console.warn("workspace: notification permission is unknown", e),
    );
  }, [notify]);
  if (!notify || allowed) return null;
  const allow = async () => {
    try {
      const s = await notify.requestPermission();
      if (s.permission !== "granted") await notify.openSettings("notifications");
      setAllowed(s.permission === "granted");
    } catch (e) {
      console.warn("workspace: notification permission was not requested", e);
    }
  };
  return (
    <div className="flex flex-col items-start gap-2">
      <p className="t-body">{t("block.notify")}</p>
      <ActionButton icon="notifications" onClick={() => void allow()}>
        {t("block.notifyAllow")}
      </ActionButton>
    </div>
  );
}

/** Дозволи й стан. Перевіряє `FocusBridge` при поверненні з налаштувань Android. */
function Service() {
  const { t } = useI18n();
  const { focus } = useWorkspace();
  const { service, access, settings } = useFocusState();
  const [failed, setFailed] = useState(false);
  const open = async (kind: FocusSettingsPage) => {
    setFailed(false);
    try {
      setFailed(!(await focus.openSettings(kind)));
    } catch (e) {
      console.warn("workspace: system settings were not opened", e);
      setFailed(true);
    }
    await focus.refresh();
  };
  const bad = service === "denied" || service === "stuck";
  const good = service === "running" || service === "idle";
  const pages = [
    { kind: "usage", ok: access.usage },
    // «Нагадувати» шле лише сповіщення, вікна немає.
    ...(settings.mode === "plan" ? [{ kind: "overlay", ok: access.overlay } as const] : []),
    // Не обов'язковий: видно лише, поки не дозволений.
    ...(access.exact ? [] : [{ kind: "alarms", ok: false } as const]),
  ] as const;
  return (
    <div className="flex flex-col gap-3">
      <p role="status" className="t-body flex items-start gap-2">
        <Icon
          name={good ? "check_circle" : bad ? "warning" : "hourglass_empty"}
          size={20}
          className={cn(
            "mt-0.5 shrink-0",
            good ? "text-accent" : bad ? "text-danger" : "text-on-surface-muted",
          )}
        />
        {t(`block.service.${service}`)}
      </p>
      {service !== "unknown" && (
        <ul aria-label={t("block.access")} className="flex flex-col gap-4">
          {pages.map(({ kind, ok }) => (
            <li key={kind} className="flex gap-3">
              <Icon
                name={ok ? "check_circle" : "radio_button_unchecked"}
                size={20}
                className={cn("mt-0.5 shrink-0", ok ? "text-accent" : "text-on-surface-muted")}
              />
              <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
                <p className="t-body">
                  {t(`block.access.${kind}`)}
                  {ok && <span className="sr-only"> — {t("block.allowed")}</span>}
                </p>
                {!ok && (
                  <>
                    <p className="t-meta text-on-surface-variant">{t(`block.why.${kind}`)}</p>
                    <ActionButton
                      tone={kind === "alarms" ? "outline" : "accent"}
                      icon="open_in_new"
                      onClick={() => void open(kind)}
                    >
                      {t("block.allow")}
                    </ActionButton>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {service === "denied" && (
        <div className="flex flex-col items-start gap-2">
          <p className="t-meta text-on-surface-muted">{t("block.restricted")}</p>
          <ActionButton tone="outline" icon="open_in_new" onClick={() => void open("app")}>
            {t("block.appInfo")}
          </ActionButton>
        </div>
      )}
      {failed && (
        <p role="alert" className="t-meta">
          {t("block.openFailed")}
        </p>
      )}
      <p className="t-meta flex items-start gap-2 text-on-surface-muted">
        <Icon name="lock" size={16} className="mt-0.5 shrink-0" />
        {t("block.privacy")}
      </p>
    </div>
  );
}

interface Row extends FocusApp {
  distracting: boolean;
}

const sameSet = (a: ReadonlySet<string>, b: readonly string[]) =>
  a.size === b.length && b.every((x) => a.has(x));

/**
 * Застосунки телефона: «відволікає» (категорія з «Використання застосунків») вибрані наперед, але
 * нічого не діє, доки власник не натисне «Підтвердити».
 */
function Apps({
  chosen,
  onSave,
}: {
  chosen: string[] | null;
  onSave(apps: string[]): Promise<boolean>;
}) {
  const { t, locale } = useI18n();
  const { focus, invoke } = useWorkspace();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [draft, setDraft] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [apps, usage] = await Promise.all([
        focus.apps(),
        invoke<UsageSettingsView>("ws.usage.settings.get"),
      ]);
      const list: Row[] = apps
        .filter((a) => !a.locked && !isNeverBlocked(a.pkg))
        .map((a) => ({
          ...a,
          distracting: categoryOf(a.pkg, usage.categories) === "distracting",
        }));
      // Вибраний раніше, але видалений застосунок лишається в списку, щоб його можна було зняти.
      for (const pkg of chosen ?? []) {
        if (list.some((a) => a.pkg === pkg) || apps.some((a) => a.pkg === pkg)) continue;
        list.push({ pkg, label: pkg, locked: false, browser: false, distracting: false });
      }
      const start = new Set(
        chosen
          ? chosen.filter((pkg) => list.some((a) => a.pkg === pkg))
          : list.filter((a) => a.distracting).map((a) => a.pkg),
      );
      // Порядок рахується один раз: рядки не стрибають під пальцем.
      const rank = (a: Row) => (start.has(a.pkg) ? 0 : a.distracting ? 1 : 2);
      list.sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label, locale));
      setRows(list);
      setDraft(start);
    } catch (e) {
      console.warn("workspace: the list of apps is unavailable", e);
      setError(errorMessage(e));
    }
  }, [focus, invoke, chosen, locale]);
  useEffect(() => {
    void load();
  }, [load]);

  if (error !== null) {
    return (
      <div role="alert" className="flex flex-col items-start gap-2">
        <p className="t-body">
          {t("block.appsFailed")}: {error}
        </p>
        <ActionButton icon="refresh" onClick={() => void load()}>
          {t("common.retry")}
        </ActionButton>
      </div>
    );
  }
  if (!rows) {
    return (
      <div
        className="flex flex-col gap-2"
        aria-busy
        role="status"
        aria-label={t("block.appsLoading")}
      >
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-11 rounded-xl" />
        ))}
      </div>
    );
  }

  const query = q.trim().toLocaleLowerCase(locale);
  const found = query
    ? rows.filter((a) => `${a.label} ${a.pkg}`.toLocaleLowerCase(locale).includes(query))
    : rows;
  // Усі вибрані видно завжди: підтверджується те, що на екрані.
  const limit = Math.max(SHOWN, rows.filter((a) => draft.has(a.pkg)).length);
  const visible = query || all ? found : found.slice(0, limit);
  const dirty = chosen === null || !sameSet(draft, chosen);
  const toggle = (pkg: string) => {
    setSaved(false);
    const next = new Set(draft);
    if (!next.delete(pkg)) next.add(pkg);
    setDraft(next);
  };
  const confirm = async () => {
    setBusy(true);
    setSaved(await onSave([...draft]));
    setBusy(false);
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <p className="t-task font-semibold">{t("block.apps")}</p>
        <p className="t-meta text-on-surface-variant">
          {chosen === null ? t("block.appsNone") : t("block.appsChosen", { n: chosen.length })}
        </p>
      </div>
      <label className="flex h-11 items-center gap-2 rounded-xl bg-bg px-3 focus-within:ring-accent">
        <Icon name="search" size={18} className="shrink-0 text-on-surface-muted" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("block.search")}
          aria-label={t("block.search")}
          className="t-body min-w-0 flex-1 bg-transparent outline-none placeholder:text-on-surface-muted"
        />
      </label>
      {visible.length === 0 ? (
        <p className="t-body py-3 text-center text-on-surface-muted">
          {t("block.searchEmpty", { q: q.trim() })}
        </p>
      ) : (
        <ul className="flex flex-col">
          {visible.map((a) => (
            <li key={a.pkg}>
              <label className="flex min-h-12 cursor-pointer items-center justify-between gap-3 py-1">
                <span className="flex min-w-0 flex-col">
                  <span className="t-body truncate">{a.label}</span>
                  {a.distracting && <CategoryMark category="distracting" />}
                  {a.browser && (
                    <span className="t-caption text-on-surface-muted">{t("block.browser")}</span>
                  )}
                </span>
                <input
                  type="checkbox"
                  checked={draft.has(a.pkg)}
                  onChange={() => toggle(a.pkg)}
                  className="h-5 w-5 shrink-0 accent-accent"
                />
              </label>
            </li>
          ))}
        </ul>
      )}
      {!query && !all && rows.length > limit && (
        <ActionButton tone="outline" className="self-start" onClick={() => setAll(true)}>
          {t("block.showAll", { n: rows.length })}
        </ActionButton>
      )}
      <p className="t-meta text-on-surface-muted">{t("block.appsNever")}</p>
      {dirty ? (
        <ActionButton
          tone="accent"
          size="lg"
          icon="check"
          disabled={busy || (chosen === null && draft.size === 0)}
          onClick={() => void confirm()}
        >
          {t(chosen === null ? "block.confirm" : "block.save", { n: draft.size })}
        </ActionButton>
      ) : (
        saved && (
          <p role="status" className="t-meta text-accent">
            {t("block.saved")}
          </p>
        )
      )}
    </div>
  );
}
