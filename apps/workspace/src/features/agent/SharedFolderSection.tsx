import { Icon } from "@study/ui";
import { useEffect, useState } from "react";
import { useI18n } from "../../i18n";
import type { MigrationReport, SharedFolderHost, SharedTree } from "../../platform";
import { errorMessage, type NotesFolder, useWorkspace } from "../../shared/data";
import { ActionButton } from "../../shared/ui";
import { Confirm } from "./MirrorSection";

/** Підсумок перенесення нотаток для людини. */
export function migrationText(r: MigrationReport, t: ReturnType<typeof useI18n>["t"]): string {
  return t("shared.migrated", {
    copied: r.copied,
    same: r.same,
    conflicts: r.conflicts.length,
    failed: r.failed.length,
  });
}

/**
 * Android: «Тека LifeOS» (W8c2) — спільна тека (SAF), що переживає видалення застосунку. Вибір →
 * одноразове копіювання нотаток з приватної теки (перевірене читанням); стара копія лишається,
 * доки користувач не підтвердить «Видалити стару копію».
 */
export function SharedFolderSection({
  folder,
  shared,
}: {
  folder: NotesFolder;
  shared: SharedFolderHost;
}) {
  const { t } = useI18n();
  const { refresh, readOnly } = useWorkspace();
  const [tree, setTree] = useState<SharedTree | null | undefined>(undefined);
  const [report, setReport] = useState<MigrationReport | null>(shared.migration());
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    shared.current().then(
      (tr) => alive && setTree(tr),
      (e: unknown) => alive && setStatus(errorMessage(e)),
    );
    return () => {
      alive = false;
    };
  }, [shared]);

  const choose = async () => {
    setBusy(true);
    try {
      const out = await folder.chooseShared();
      if (out) {
        setTree(out.tree);
        setReport(out.report);
        setStatus(`${t("shared.chosen")}. ${migrationText(out.report, t)}`);
        refresh();
      }
    } catch (e) {
      setStatus(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const cleanup = async () => {
    setAsk(false);
    setBusy(true);
    try {
      const r = await shared.cleanup();
      setStatus(t("shared.cleaned", { removed: r.removed, kept: r.kept.length }));
      setReport(shared.migration());
    } catch (e) {
      setStatus(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const lost = tree === null && shared.lost();

  return (
    <section className="flex flex-col gap-3">
      <h3 className="t-section text-on-surface-muted">{t("shared.title")}</h3>
      <div className="flex flex-col gap-3 rounded-2xl bg-surface p-4">
        <p className="t-meta flex items-start gap-2 text-on-surface-variant">
          <Icon
            name={tree ? "folder_shared" : "folder_off"}
            size={18}
            className={
              tree ? "mt-0.5 shrink-0 text-accent" : "mt-0.5 shrink-0 text-on-surface-muted"
            }
          />
          <span className="min-w-0 break-all">
            {tree === undefined
              ? "…"
              : tree
                ? `${tree.name}/Notes`
                : lost
                  ? t("shared.lost")
                  : t("shared.none")}
          </span>
        </p>
        <div className="flex flex-wrap gap-2">
          <ActionButton
            tone={tree ? "secondary" : "accent"}
            icon="create_new_folder"
            disabled={busy || readOnly}
            onClick={() => void choose()}
          >
            {tree ? t("shared.change") : t("shared.choose")}
          </ActionButton>
        </div>
        <p className="t-meta text-on-surface-muted">{t("shared.hint")}</p>
        {report && tree && (
          <div className="flex flex-col gap-2 rounded-xl bg-surface-high p-3">
            <p className="t-meta text-on-surface-variant">{migrationText(report, t)}</p>
            {report.failed.length > 0 ? (
              <p className="t-meta text-on-surface">{t("shared.failedKeep")}</p>
            ) : (
              <>
                <p className="t-meta text-on-surface-muted">{t("shared.oldCopy")}</p>
                <div className="flex flex-wrap gap-2">
                  <ActionButton
                    tone="outline"
                    icon="delete"
                    disabled={busy}
                    onClick={() => setAsk(true)}
                  >
                    {t("shared.cleanup")}
                  </ActionButton>
                </div>
              </>
            )}
            {ask && (
              <Confirm
                text={t("shared.cleanupConfirm")}
                yes={t("shared.cleanupYes")}
                onYes={() => void cleanup()}
                onNo={() => setAsk(false)}
              />
            )}
          </div>
        )}
        {status && (
          <p role="status" className="t-meta text-on-surface-variant">
            {status}
          </p>
        )}
      </div>
    </section>
  );
}
