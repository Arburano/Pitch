import { isValidSyncUrl } from "@study/sync";
import { DEMO_SYNC_KEY } from "@study/sync/demo";
import { Icon } from "@study/ui";
import { type FormEvent, useId, useState } from "react";
import { useI18n } from "../../i18n";
import { useWorkspace } from "../../shared/data";
import { syncStatus, useSyncState } from "../../shared/syncUi";
import { ActionButton } from "../../shared/ui";

const FIELD =
  "t-body h-12 rounded-xl bg-bg px-4 outline-none placeholder:text-on-surface-muted focus:ring-accent";

/**
 * Синхронізація ПК ↔ телефон через власний конектор Google Apps Script
 * (services/gas-connector): адреса — на цьому пристрої, ключ — у системному сховищі.
 */
export function SyncSection() {
  const { t, locale } = useI18n();
  const { sync, mock, readOnly } = useWorkspace();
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
      console.error("workspace: saving sync settings failed", err instanceof Error ? err.name : "");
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
    <section className="flex flex-col gap-3" aria-labelledby={`${ids}-h`}>
      <h3 id={`${ids}-h`} className="t-section text-on-surface-muted">
        {t("sync.title")}
      </h3>
      <div className="flex flex-col gap-3 rounded-2xl bg-surface p-4">
        <p className="t-label flex items-start gap-2" role="status">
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
          <p className="t-meta text-on-surface-variant">
            {t("sync.pending", { count: state.pending })}
          </p>
        )}
        <p className="t-meta text-on-surface-muted">{t("sync.note")}</p>
        {configured && (
          <div className="flex flex-wrap gap-2">
            <ActionButton
              tone="accent"
              icon="sync"
              disabled={state.syncing || readOnly}
              onClick={() => void syncNow()}
            >
              {t("sync.now")}
            </ActionButton>
            {!editing && (
              <ActionButton
                tone="outline"
                disabled={readOnly}
                onClick={() => {
                  setUrl(state.url);
                  setEditing(true);
                }}
              >
                {t("sync.change")}
              </ActionButton>
            )}
            <ActionButton tone="outline" disabled={readOnly} onClick={() => void disconnect()}>
              {t("sync.disconnect")}
            </ActionButton>
          </div>
        )}
        {form && (
          <form onSubmit={(e) => void save(e)} className="flex flex-col gap-3">
            <label htmlFor={`${ids}-url`} className="t-label">
              {t("sync.url")}
            </label>
            <input
              id={`${ids}-url`}
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              placeholder="https://script.google.com/macros/s/…/exec"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className={FIELD}
            />
            <label htmlFor={`${ids}-key`} className="t-label">
              {t("sync.key")}
            </label>
            <input
              id={`${ids}-key`}
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder={state.hasKey ? t("sync.keySaved") : ""}
              value={key}
              onChange={(e) => setKey(e.target.value)}
              aria-describedby={`${ids}-hint`}
              className={FIELD}
            />
            <p id={`${ids}-hint`} className="t-meta text-on-surface-muted">
              {mock ? t("sync.keyDemo", { key: DEMO_SYNC_KEY }) : t("sync.keyHint")}
            </p>
            <div className="flex flex-wrap gap-2">
              <ActionButton
                type="submit"
                tone="accent"
                disabled={saving || state.syncing || readOnly}
              >
                {t("sync.save")}
              </ActionButton>
              {editing && (
                <ActionButton tone="outline" onClick={() => setEditing(false)}>
                  {t("common.cancel")}
                </ActionButton>
              )}
            </div>
          </form>
        )}
        {state.keyInMemory && !mock && <p className="t-meta text-danger">{t("sync.keyMemory")}</p>}
        {message && !failed && (
          <p role="status" className="t-meta text-on-surface-variant">
            {message}
          </p>
        )}
      </div>
    </section>
  );
}
