import { Sheet } from "@study/ui";
import { useEffect, useState } from "react";
import { useI18n } from "../../i18n";
import type { MigrationReport, SharedFolderHost } from "../../platform";
import { errorMessage, type NotesFolder, useWorkspace } from "../../shared/data";
import type { MirrorEvent } from "../../shared/mirrorSync";
import { ActionButton, type NoticeAction } from "../../shared/ui";

/** Як часто перечитувати `Задачі.md`, поки застосунок на екрані (зміни з Obsidian / Syncthing). */
export const MIRROR_POLL_MS = 30_000;
/** Відмова від першого запиту теки LifeOS (лише цей пристрій). */
export const PROMPT_DISMISSED = "workspace.lifeosPromptDismissed";

/**
 * Дзеркало `Задачі.md` у застосунку (W8c2): тости імпорту (оновлено / конфлікт / знайдено
 * задачі, яких немає), синхронізація з файлами при поверненні в застосунок і кожні 30 с, поки
 * він видимий (ПК — замість файлового вотчера, Android — після Obsidian / Syncthing). На Android
 * ще й перший запит «Тека LifeOS».
 */
export function MirrorBridge({
  onNotice,
}: {
  onNotice(text: string, action?: NoticeAction, delay?: number): void;
}) {
  const { t } = useI18n();
  const { mirror, notesFolder } = useWorkspace();

  useEffect(
    () =>
      mirror.onEvent((e: MirrorEvent) => {
        if (e.kind === "error") onNotice(t("mirror.error", { message: e.message }), undefined, 0);
        else if (e.kind === "blocked") {
          onNotice(
            t("mirror.blockedToast"),
            {
              label: t("mirror.restoreAction"),
              ttl: 10_000,
              run: () => {
                mirror.restore().then(
                  (r) =>
                    onNotice(
                      t("mirror.restored", {
                        tasks: r.tasksRestored + r.tasksCreated,
                        projects: r.projectsCreated.length,
                      }),
                      undefined,
                      0,
                    ),
                  (err: unknown) =>
                    onNotice(t("mirror.error", { message: errorMessage(err) }), undefined, 0),
                );
              },
            },
            0,
          );
        } else if (e.conflicts.length === 1 && e.conflicts[0]) {
          const c = e.conflicts[0];
          onNotice(
            t("mirror.conflictToast", {
              title: c.title,
              side: c.kept === "file" ? t("mirror.sideFile") : t("mirror.sideApp"),
            }),
            { label: t("common.close"), ttl: 8000, run: () => {} },
            0,
          );
        } else if (e.conflicts.length > 1) {
          onNotice(
            t("mirror.conflictMany", { n: e.conflicts.length }),
            { label: t("common.close"), ttl: 8000, run: () => {} },
            0,
          );
        } else if (e.updated + e.created > 0) {
          onNotice(t("mirror.updatedToast", { n: e.updated + e.created }), undefined, 0);
        }
      }),
    [mirror, onNotice, t],
  );

  useEffect(() => {
    const sync = () => {
      if (document.visibilityState === "visible") void mirror.sync.syncFromFiles();
    };
    const hide = () => {
      if (document.visibilityState === "hidden") void mirror.sync.flush();
    };
    document.addEventListener("visibilitychange", sync);
    document.addEventListener("visibilitychange", hide);
    const poll = setInterval(sync, MIRROR_POLL_MS);
    return () => {
      document.removeEventListener("visibilitychange", sync);
      document.removeEventListener("visibilitychange", hide);
      clearInterval(poll);
    };
  }, [mirror]);

  const shared = notesFolder?.host.shared ?? null;
  return shared && notesFolder ? (
    <SharedPrompt folder={notesFolder} shared={shared} onNotice={onNotice} />
  ) : null;
}

/** Перший запуск на Android без спільної теки (або дозвіл втрачено): запропонувати її обрати. */
function SharedPrompt({
  folder,
  shared,
  onNotice,
}: {
  folder: NotesFolder;
  shared: SharedFolderHost;
  onNotice(text: string, action?: NoticeAction, delay?: number): void;
}) {
  const { t } = useI18n();
  const { refresh } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    shared.current().then((tree) => {
      if (!alive || tree) return;
      // Втрачений дозвіл питаємо завжди; перший вибір — доки не сказали «Пізніше».
      if (shared.lost() || !globalThis.localStorage?.getItem(PROMPT_DISMISSED)) setOpen(true);
    });
    return () => {
      alive = false;
    };
  }, [shared]);
  const later = () => {
    globalThis.localStorage?.setItem(PROMPT_DISMISSED, new Date().toISOString());
    setOpen(false);
  };
  const choose = async () => {
    setBusy(true);
    setError(null);
    try {
      const out: { report: MigrationReport } | null = await folder.chooseShared();
      if (!out) return;
      setOpen(false);
      refresh();
      onNotice(t("shared.chosen"));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && later()}
      title={t("shared.promptTitle")}
      closeLabel={t("common.close")}
      size="half"
    >
      <div className="flex flex-col gap-4 px-1 pb-6">
        <p className="t-body">{shared.lost() ? t("shared.lost") : t("shared.promptText")}</p>
        <p className="t-meta text-on-surface-muted">{t("shared.hint")}</p>
        {error && (
          <p role="alert" className="t-meta text-on-surface">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <ActionButton
            tone="accent"
            icon="create_new_folder"
            disabled={busy}
            onClick={() => void choose()}
          >
            {t("shared.choose")}
          </ActionButton>
          <ActionButton tone="outline" disabled={busy} onClick={later}>
            {t("shared.later")}
          </ActionButton>
        </div>
      </div>
    </Sheet>
  );
}
