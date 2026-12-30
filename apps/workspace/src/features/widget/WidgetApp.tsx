import { Registry } from "@study/commands";
import { openStore } from "@study/db";
import { type RoutineItem, workspaceCommands } from "@study/workspace-module";
import { useEffect, useState } from "react";
import { I18nProvider, useI18n } from "../../i18n";
import { getPlatform } from "../../platform";
import { useMinute } from "../../shared/minute";
import { RoutineList } from "../../shared/routine";

/**
 * Окреме вікно-віджет на ПК: лише читає базу командою `ws.routine.next`. Решту Pitch (агент,
 * синхронізація, дзеркало задач) тут не запускаємо — нею займається головне вікно.
 */
type Read = () => Promise<RoutineItem[]>;

async function reader(): Promise<{ read: Read; showMain: (() => Promise<void>) | null }> {
  const platform = await getPlatform();
  const sql = await platform.openSql();
  const store = await openStore(sql.executor, { deviceKind: platform.deviceKind });
  const registry = new Registry(workspaceCommands);
  return {
    showMain: platform.desktopWidget?.showMain ?? null,
    async read() {
      const r = await registry.invoke(
        "ws.routine.next",
        { limit: 6 },
        { store, now: () => new Date() },
        { caller: "user" },
      );
      if (r.status !== "done") throw new Error("ws.routine.next was not applied");
      return r.output as RoutineItem[];
    },
  };
}

function Widget() {
  const { t } = useI18n();
  const minute = useMinute();
  const [host, setHost] = useState<Awaited<ReturnType<typeof reader>> | null>(null);
  const [items, setItems] = useState<RoutineItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    reader().then(setHost, (e: unknown) => {
      console.error("workspace: the widget could not open the database", e);
      setFailed(true);
    });
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `minute` — тригер перечитування
  useEffect(() => {
    host?.read().then(
      (x) => {
        setItems(x);
        setFailed(false);
      },
      (e: unknown) => {
        console.error("workspace: the widget could not read the routine", e);
        setFailed(true);
      },
    );
  }, [host, minute]);
  return (
    <main className="flex min-h-dvh flex-col gap-3 bg-surface p-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="t-label text-on-surface-muted">{t("routine.title")}</h1>
        {host?.showMain && (
          <button
            type="button"
            onClick={() => void host.showMain?.()}
            className="t-meta text-(--c-accent-text)"
          >
            {t("routine.openApp")}
          </button>
        )}
      </div>
      {failed && <p className="t-body text-danger">{t("routine.error")}</p>}
      {items && items.length === 0 && (
        <p className="t-body text-on-surface-muted">{t("routine.empty")}</p>
      )}
      {items && <RoutineList items={items} />}
    </main>
  );
}

export function WidgetApp() {
  return (
    <I18nProvider>
      <Widget />
    </I18nProvider>
  );
}
