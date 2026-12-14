import { Icon, Sheet } from "@study/ui";
import { type FormEvent, useId, useState, useSyncExternalStore } from "react";
import { useI18n } from "../../i18n";
import { geminiKeyStore } from "../../shared/agentHost";
import { useWorkspace } from "../../shared/data";
import { LanguageToggle } from "../../shared/LanguageToggle";
import { ActionButton } from "../../shared/ui";

/**
 * Налаштування (шестерня в шапці «Сьогодні»): ключ Gemini і мова. Ключ — лише в пам'яті вкладки
 * (`geminiKeyStore`): поле не має `name`/автозаповнення, значення не пишеться ні в сховище, ні в URL.
 */
export function SettingsSheet({ open, onClose }: { open: boolean; onClose(): void }) {
  const { t } = useI18n();
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t("settings.title")}
      closeLabel={t("common.close")}
    >
      {open && <SettingsBody />}
    </Sheet>
  );
}

function SettingsBody() {
  const { t } = useI18n();
  const { mock } = useWorkspace();
  const ids = useId();
  const hasKey = useSyncExternalStore(geminiKeyStore.subscribe, geminiKeyStore.has);
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    geminiKeyStore.set(draft);
    setDraft("");
    setStatus(t("settings.keySaved"));
  };
  return (
    <div className="flex flex-col gap-5 px-1 pb-6">
      <section className="flex flex-col gap-3">
        <h3 className="t-section text-on-surface-muted">{t("settings.agent")}</h3>
        <form onSubmit={save} className="flex flex-col gap-3 rounded-2xl bg-surface p-4">
          <label htmlFor={`${ids}-key`} className="t-label">
            {t("settings.key")}
          </label>
          <p className="t-meta flex items-center gap-2 text-on-surface-variant">
            <Icon
              name={hasKey ? "key" : "key_off"}
              size={18}
              className={hasKey ? "text-accent" : "text-on-surface-muted"}
            />
            {hasKey
              ? t("settings.keySet")
              : mock
                ? t("settings.keyNone")
                : t("settings.keyNoneDevice")}
          </p>
          <input
            id={`${ids}-key`}
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={t("settings.keyPlaceholder")}
            aria-describedby={`${ids}-note`}
            className="t-body h-12 rounded-xl bg-bg px-4 outline-none placeholder:text-on-surface-muted focus:ring-accent"
          />
          <div className="flex flex-wrap gap-2">
            <ActionButton tone="accent" type="submit" disabled={!draft.trim()}>
              {t("settings.keySave")}
            </ActionButton>
            {hasKey && (
              <ActionButton
                tone="outline"
                onClick={() => {
                  geminiKeyStore.set(null);
                  setStatus(t("settings.keyForgotten"));
                }}
              >
                {t("settings.keyClear")}
              </ActionButton>
            )}
          </div>
          {status && (
            <p role="status" className="t-meta text-on-surface-variant">
              {status}
            </p>
          )}
          <p id={`${ids}-note`} className="t-meta text-on-surface-muted">
            {t("settings.keyNote")}
          </p>
          <p className="t-meta text-on-surface-muted">{t("settings.free")}</p>
        </form>
      </section>
      <section className="flex flex-col gap-3">
        <h3 className="t-section text-on-surface-muted">{t("settings.language")}</h3>
        <LanguageToggle />
      </section>
    </div>
  );
}
