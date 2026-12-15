import { Button, Input, Skeleton } from "@study/ui";
import { type FormEvent, useId, useState } from "react";
import { useI18n } from "../../../i18n";
import { DEMO_SYNC_KEY } from "../../../platform/demoSync";
import { useFinance } from "../../../shared/data";
import { ErrorLine, Field } from "../../../shared/form";
import { isValidSyncUrl, type SyncErrorKind } from "../../../shared/sync";
import { useSyncState } from "../../../shared/useSync";
import { Row, SettingsSection } from "../list";
import { syncWhen } from "../text";

const ERROR_KEYS: Record<SyncErrorKind, `sync.error.${SyncErrorKind}`> = {
  unauthorized: "sync.error.unauthorized",
  bad_request: "sync.error.bad_request",
  busy: "sync.error.busy",
  version: "sync.error.version",
  server: "sync.error.server",
  network: "sync.error.network",
  protocol: "sync.error.protocol",
  unknown: "sync.error.unknown",
};

/**
 * Синхронізація через власний конектор Google Apps Script (services/gas-connector): адреса — на
 * цьому пристрої, ключ — у системному сховищі; лише таблиці `fin_*`; щогодини, поки відкрито.
 */
export function SyncSection({ onNotice }: { onNotice(text: string): void }) {
  const { t, locale } = useI18n();
  const { sync, mock, readOnly } = useFinance();
  const state = useSyncState();
  const ids = useId();
  const [url, setUrl] = useState(state.url);
  const [key, setKey] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  if (!state.loaded) {
    return (
      <div className="flex flex-col gap-3 p-4" aria-busy>
        <Skeleton className="h-14" />
        <Skeleton className="h-11" />
        <Skeleton className="h-11" />
      </div>
    );
  }
  const configured = Boolean(state.url && state.hasKey);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!isValidSyncUrl(url)) return setFormError(t("sync.url.invalid"));
    if (!state.hasKey && !key.trim()) return setFormError(t("sync.key.required"));
    setFormError(null);
    setSaving(true);
    try {
      // Порожнє поле ключа — лишити збережений.
      await sync.configure(url, key.trim() ? key : null);
      setKey("");
      const report = await sync.syncNow();
      // Помилку синхронізації видно в «Стан» — тост лише про успіх.
      if (report) onNotice(t("sync.done", { pushed: report.pushed, pulled: report.pulled }));
      else {
        const failed = sync.getState().error;
        // Помилка й біля форми: на landscape «Стан» уже за межами екрана.
        if (failed) setFormError(`${t("sync.lastError")} · ${t(ERROR_KEYS[failed])}`);
        else onNotice(t("sync.saved"));
      }
    } catch (err) {
      console.error("finance: saving sync settings failed", err instanceof Error ? err.name : "");
      setFormError(t("sync.saveFailed"));
    } finally {
      setSaving(false);
    }
  };
  const syncNow = async () => {
    const report = await sync.syncNow();
    if (report) onNotice(t("sync.done", { pushed: report.pushed, pulled: report.pulled }));
  };
  const status = !configured
    ? t("sync.notConfigured")
    : state.syncing
      ? t("sync.running")
      : state.error
        ? t("sync.lastError")
        : t("sync.last", { when: syncWhen(t, locale, state.lastSyncAt) });
  return (
    <div className="flex flex-col gap-4">
      <SettingsSection title={t("sync.status")} description={t("sync.description")}>
        <Row
          icon={state.error && configured ? "sync_problem" : "sync"}
          title={status}
          subtitle={
            state.error && configured
              ? t(ERROR_KEYS[state.error])
              : t("sync.pending", { count: state.pending })
          }
          danger={Boolean(state.error && configured && !state.syncing)}
        />
        <div className="flex flex-wrap gap-3 px-4 py-2">
          <Button
            variant="primary"
            icon="sync"
            onClick={() => void syncNow()}
            disabled={!configured || state.syncing || readOnly}
          >
            {state.error && configured ? t("common.retry") : t("sync.now")}
          </Button>
          {(state.url || state.hasKey) && (
            <Button variant="ghost" icon="link_off" onClick={() => void sync.disconnect()}>
              {t("sync.disconnect")}
            </Button>
          )}
        </div>
        {state.keyInMemory && <p className="t-body-md px-4 text-danger">{t("sync.key.memory")}</p>}
        {readOnly && (
          <p className="t-body-md px-4 text-on-surface-variant">{t("readonly.error")}</p>
        )}
      </SettingsSection>
      <SettingsSection title={t("sync.connector")} description={t("sync.connector.description")}>
        <form onSubmit={(e) => void save(e)} className="flex flex-col gap-4 px-4 pt-2">
          <Field id={`${ids}-url`} text={t("sync.url")}>
            <Input
              id={`${ids}-url`}
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              placeholder="https://script.google.com/macros/s/…/exec"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </Field>
          <Field id={`${ids}-key`} text={t("sync.key")}>
            <Input
              id={`${ids}-key`}
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder={state.hasKey ? t("sync.key.saved") : ""}
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
          </Field>
          <p className="t-body-md text-on-surface-variant">
            {mock ? t("sync.key.demo", { key: DEMO_SYNC_KEY }) : t("sync.key.hint")}
          </p>
          <ErrorLine text={formError} />
          <div>
            <Button type="submit" variant="secondary" icon="save" disabled={saving || readOnly}>
              {t("sync.save")}
            </Button>
          </div>
        </form>
      </SettingsSection>
    </div>
  );
}
