import type { ModelsList } from "@study/agent-module";
import { Icon, Sheet } from "@study/ui";
import type { DayTemplateView } from "@study/workspace-module";
import { type FormEvent, useEffect, useId, useState, useSyncExternalStore } from "react";
import { go } from "../../app/route";
import { useI18n } from "../../i18n";
import { geminiKeyStore } from "../../shared/agentHost";
import { errorMessage, type NotesFolder, useCommand, useWorkspace } from "../../shared/data";
import { LanguageToggle } from "../../shared/LanguageToggle";
import { ActionButton } from "../../shared/ui";
import { EveningSection } from "./EveningSection";
import { FilesSection } from "./FilesSection";
import { FocusSection } from "./FocusSection";
import { MirrorSection } from "./MirrorSection";
import { ModelSettings } from "./ModelSettings";
import { NotifySection } from "./NotifySection";
import { SharedFolderSection } from "./SharedFolderSection";
import { SyncSection } from "./SyncSection";
import { UpdateSection } from "./UpdateSection";
import { UsageSection } from "./UsageSection";

/**
 * Налаштування (шестерня в шапці «Сьогодні»): ключ Gemini, тека нотаток (ПК) або спільна тека
 * LifeOS (Android, W8c2), задачі як markdown (W8c2), синхронізація пристроїв, сповіщення (Android, W7), використання
 * застосунків (W8j), план поверх застосунків (W8k) і мова.
 * Ключ (`geminiKeyStore`): у браузері — лише в пам'яті вкладки, на пристрої — ще й у системному
 * сховищі ключів. Поле не має `name`/автозаповнення, значення не пишеться в URL, базу чи логи.
 */
export function SettingsSheet({
  open,
  view = "main",
  onView,
  onClose,
}: {
  open: boolean;
  /** `model` — екран «Модель агента» (W8a) усередині тієї ж шторки. */
  view?: "main" | "model";
  onView?(view: "main" | "model"): void;
  onClose(): void;
}) {
  const { t } = useI18n();
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={view === "model" ? t("models.title") : t("settings.title")}
      closeLabel={t("common.close")}
    >
      {open &&
        (view === "model" ? (
          <ModelSettings onBack={() => onView?.("main")} />
        ) : (
          <SettingsBody onModels={() => onView?.("model")} onClose={onClose} />
        ))}
    </Sheet>
  );
}

/** Рядок «Модель агента · Gemini Flash ›» — відкриває екран вибору моделі. */
function ModelsRow({ onOpen }: { onOpen(): void }) {
  const { t } = useI18n();
  const q = useCommand<ModelsList>("agent.models.list", { refresh: false });
  const current =
    q.status === "ready" ? q.data.models.find((m) => m.ref === q.data.chatModel)?.label : null;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex min-h-14 w-full items-center gap-3 rounded-2xl bg-surface-high px-4 py-3 text-left transition-state hover:bg-surface-highest"
    >
      <Icon name="neurology" size={20} className="shrink-0 text-on-surface-muted" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="t-body">{t("models.open")}</span>
        <span className="t-meta text-on-surface-muted">{t("models.subtitle")}</span>
      </span>
      {current && <span className="t-label shrink-0 text-on-surface-variant">{current}</span>}
      <Icon name="chevron_right" size={20} className="shrink-0 text-on-surface-muted" />
    </button>
  );
}

function SettingsBody({ onModels, onClose }: { onModels(): void; onClose(): void }) {
  const { t } = useI18n();
  const { notesFolder, notify, updater } = useWorkspace();
  const ids = useId();
  const hasKey = useSyncExternalStore(geminiKeyStore.subscribe, geminiKeyStore.has);
  const device = geminiKeyStore.persistent();
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  /** Ключ у пам'яті змінено одразу; помилка системного сховища — лише повідомлення (без значення). */
  const store = async (key: string | null, done: string) => {
    try {
      await geminiKeyStore.save(key);
      setStatus(done);
    } catch (err) {
      console.warn("workspace: could not update the system keychain", errorMessage(err));
      setStatus(t("settings.keyStoreFailed"));
    }
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    const key = draft;
    setDraft("");
    void store(key, device ? t("settings.keySavedDevice") : t("settings.keySaved"));
  };
  return (
    <div className="flex flex-col gap-5 px-1 pb-6">
      <section className="flex flex-col gap-3">
        <h3 className="t-section text-on-surface">{t("settings.agent")}</h3>
        <ModelsRow onOpen={onModels} />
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
              ? device
                ? t("settings.keySetDevice")
                : t("settings.keySet")
              : t("settings.keyNone")}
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
                onClick={() => void store(null, t("settings.keyForgotten"))}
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
            {device ? t("settings.keyNoteDevice") : t("settings.keyNote")}
          </p>
          <p className="t-meta text-on-surface-muted">{t("settings.free")}</p>
        </form>
      </section>
      {updater && <UpdateSection updater={updater} />}
      <FilesSection onClose={onClose} />
      <SyncSection />
      {notesFolder?.host.shared ? (
        <SharedFolderSection folder={notesFolder} shared={notesFolder.host.shared} />
      ) : (
        notesFolder && <NotesFolderSection folder={notesFolder} />
      )}
      <DayPlanSection onClose={onClose} />
      <MirrorSection />
      <EveningSection />
      {notify && <NotifySection host={notify} />}
      <UsageSection />
      <FocusSection />
      <section className="flex flex-col gap-3">
        <h3 className="t-section text-on-surface">{t("settings.language")}</h3>
        <LanguageToggle />
      </section>
    </div>
  );
}

/**
 * План дня (W8e): шаблон дня і правила підказок (відповідь власника 2: пауза 20 хв між
 * підказками, ліміту на день немає). Самі підказки — W8f.
 */
function DayPlanSection({ onClose }: { onClose(): void }) {
  const { t } = useI18n();
  const q = useCommand<DayTemplateView | null>("ws.day.template.get", {});
  const nudge = q.data?.nudge;
  return (
    <section className="flex flex-col gap-3">
      <h3 className="t-section text-on-surface">{t("settings.dayPlan")}</h3>
      <button
        type="button"
        onClick={() => {
          onClose();
          go({ tab: "today", view: "template" });
        }}
        className="flex min-h-14 w-full items-center gap-3 rounded-2xl bg-surface-high px-4 py-3 text-left transition-state hover:bg-surface-highest"
      >
        <Icon name="view_timeline" size={20} className="shrink-0 text-on-surface-muted" />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="t-body">{t("template.title")}</span>
          <span className="t-meta text-on-surface-muted">
            {q.data
              ? `${q.data.name} · ${q.data.wakeTime}–${q.data.sleepTime}`
              : t("settings.dayPlanNone")}
          </span>
        </span>
        <Icon name="chevron_right" size={20} className="shrink-0 text-on-surface-muted" />
      </button>
      <p className="t-meta text-on-surface-muted">
        {nudge?.maxPerDay
          ? t("plan.notify.rulesMax", { min: nudge.cooldownMin, n: nudge.maxPerDay })
          : t("plan.notify.rules", { min: nudge?.cooldownMin ?? 20 })}{" "}
        {t("settings.dayPlanNudges")}
      </p>
    </section>
  );
}

/** Тека нотаток на пристрої: шлях, вибір іншої (ПК) і повернення до типової. */
function NotesFolderSection({ folder }: { folder: NotesFolder }) {
  const { t } = useI18n();
  const { refresh } = useWorkspace();
  const [path, setPath] = useState<string | null>(null);
  const [isDefault, setIsDefault] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    folder.host.path().then(
      (p) => {
        if (!alive) return;
        setPath(p);
        setIsDefault(folder.host.isDefault());
      },
      (err: unknown) => alive && setStatus(errorMessage(err)),
    );
    return () => {
      alive = false;
    };
  }, [folder]);
  const change = async (next: string | null) => {
    setBusy(true);
    try {
      const p = await folder.change(next);
      setPath(p);
      setIsDefault(folder.host.isDefault());
      setStatus(t("settings.notesFolderChanged"));
      refresh();
    } catch (err) {
      setStatus(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const pick = folder.host.pick;
  const choose = async () => {
    if (!pick) return;
    try {
      const chosen = await pick();
      if (chosen) await change(chosen);
    } catch (err) {
      setStatus(errorMessage(err));
    }
  };
  return (
    <section className="flex flex-col gap-3">
      <h3 className="t-section text-on-surface">{t("settings.notes")}</h3>
      <div className="flex flex-col gap-3 rounded-2xl bg-surface p-4">
        <p className="t-label">{t("settings.notesFolder")}</p>
        <p className="t-meta flex items-center gap-2 text-on-surface-variant">
          <Icon name="folder" size={18} className="shrink-0 text-on-surface-muted" />
          <span className="min-w-0 break-all">
            {path ?? "…"}
            {path && (
              <span className="text-on-surface-muted">
                {" · "}
                {isDefault ? t("settings.notesFolderDefault") : t("settings.notesFolderChosen")}
              </span>
            )}
          </span>
        </p>
        {pick && (
          <div className="flex flex-wrap gap-2">
            <ActionButton tone="secondary" icon="folder_open" disabled={busy} onClick={choose}>
              {t("settings.notesFolderChange")}
            </ActionButton>
            {!isDefault && (
              <ActionButton tone="outline" disabled={busy} onClick={() => void change(null)}>
                {t("settings.notesFolderReset")}
              </ActionButton>
            )}
          </div>
        )}
        {status && (
          <p role="status" className="t-meta text-on-surface-variant">
            {status}
          </p>
        )}
        <p className="t-meta text-on-surface-muted">
          {pick ? t("settings.notesFolderNote") : t("settings.notesFolderPhone")}
        </p>
      </div>
    </section>
  );
}
