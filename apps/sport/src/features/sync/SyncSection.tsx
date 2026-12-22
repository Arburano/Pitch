import { isValidSyncUrl } from "@study/sync";
import { DEMO_SYNC_KEY } from "@study/sync/demo";
import { Button, Icon, Input } from "@study/ui";
import { type FormEvent, useId, useState } from "react";
import { useI18n } from "../../i18n";
import { useSport } from "../../shared/data";
import { syncStatus, useSyncState } from "../../shared/syncUi";
import { Section } from "../../shared/ui";

/**
 * Синхронізація ПК ↔ телефон через власний конектор Google Apps Script
 * (services/gas-connector): адреса — на цьому пристрої, ключ — у системному сховищі.
 */
export function SyncSection() {
  const { t, locale } = useI18n();
  const { sync, mock, readOnly } = useSport();
  const state = useSyncState();
  const ids = useId();
  const configured = Boolean(state.url && state.hasKey);
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState(state.url);
  const [key, setKey] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const form = editing || !configured;

  const syncNow = async () => {
    setMessage(null);
    const r = await sync.syncNow();
    if (r) setMessage(t("sync.done", { pushed: r.pushed, pulled: r.pulled }));
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!isValidSyncUrl(url)) return setMessage(t("sync.urlInvalid"));
    if (!state.hasKey && !key.trim()) return setMessage(t("sync.keyRequired"));
    setSaving(true);
    try {
      // Порожнє поле ключа — лишити збережений.
      await sync.configure(url, key.trim() ? key : null);
      setKey("");
      setEditing(false);
      await syncNow();
    } catch (err) {
      console.error("sport: saving sync settings failed", err instanceof Error ? err.name : "");
      setMessage(t("sync.saveFailed"));
    } finally {
      setSaving(false);
    }
  };
  const disconnect = async () => {
    await sync.disconnect();
    setUrl("");
    setKey("");
    setEditing(false);
    setMessage(null);
  };
  const failed = configured && state.error !== null && !state.syncing;
  return (
    <Section title={t("sync.title")}>
      <div className="flex flex-col gap-3 rounded-lg bg-surface p-4">
        <p className="t-title-md flex items-start gap-2" role="status">
          <Icon
            name={failed ? "sync_problem" : configured ? "sync" : "sync_disabled"}
            size={18}
            className={
              failed
                ? "shrink-0 text-danger"
                : configured
                  ? "shrink-0 text-accent"
                  : "shrink-0 text-on-surface-muted"
            }
          />
          <span className="min-w-0 tabular-nums">{syncStatus(t, locale, state)}</span>
        </p>
        {configured && state.pending > 0 && (
          <p className="t-body-md text-on-surface-variant">
            {t("sync.pending", { count: state.pending })}
          </p>
        )}
        <p className="t-body-md text-on-surface-muted">{t("sync.note")}</p>
        {configured && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              icon="sync"
              disabled={state.syncing || readOnly}
              onClick={() => void syncNow()}
            >
              {t("sync.now")}
            </Button>
            {!editing && (
              <Button
                variant="secondary"
                disabled={readOnly}
                onClick={() => {
                  setUrl(state.url);
                  setEditing(true);
                }}
              >
                {t("sync.change")}
              </Button>
            )}
            <Button variant="secondary" disabled={readOnly} onClick={() => void disconnect()}>
              {t("sync.disconnect")}
            </Button>
          </div>
        )}
        {form && (
          <form onSubmit={(e) => void save(e)} className="flex flex-col gap-3">
            <label htmlFor={`${ids}-url`} className="t-title-md">
              {t("sync.url")}
            </label>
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
            <label htmlFor={`${ids}-key`} className="t-title-md">
              {t("sync.key")}
            </label>
            <Input
              id={`${ids}-key`}
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder={state.hasKey ? t("sync.keySaved") : ""}
              value={key}
              onChange={(e) => setKey(e.target.value)}
              aria-describedby={`${ids}-hint`}
            />
            <p id={`${ids}-hint`} className="t-body-md text-on-surface-muted">
              {mock ? t("sync.keyDemo", { key: DEMO_SYNC_KEY }) : t("sync.keyHint")}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="submit"
                variant="primary"
                disabled={saving || state.syncing || readOnly}
              >
                {t("sync.save")}
              </Button>
              {editing && (
                <Button variant="secondary" onClick={() => setEditing(false)}>
                  {t("common.cancel")}
                </Button>
              )}
            </div>
          </form>
        )}
        {state.keyInMemory && !mock && (
          <p className="t-body-md text-danger">{t("sync.keyMemory")}</p>
        )}
        {message && !failed && (
          <p role="status" className="t-body-md text-on-surface-variant">
            {message}
          </p>
        )}
      </div>
    </Section>
  );
}
