import { ArrowUUpLeft, Trash, X } from "@phosphor-icons/react";
import { Sheet, Skeleton } from "@study/ui";
import type { ItemEntry } from "@study/vault";
import { useCallback, useEffect, useState } from "react";
import { back } from "../../app/route";
import { useI18n } from "../../i18n";
import { errorText, useArchive } from "../../shared/data";
import { dateLabel } from "../../shared/feed";
import { kindIcon } from "../../shared/icons";
import { Empty, IconAction, ScreenTitle } from "../../shared/ui";

/** Дата видалення з `item.json.deletedAt`, якщо вона читається. */
function deletedDate(e: ItemEntry): Date | null {
  const raw = e.item.json.deletedAt;
  const d = typeof raw === "string" ? new Date(raw) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
}

type Load = { status: "loading" } | { status: "error"; message: string } | { status: "ready" };

/** Кошик: відновити, видалити назавжди (з підтвердженням), очистити. Записи живуть тут 30 днів. */
export function TrashScreen() {
  const { t, locale } = useI18n();
  const { state, reload } = useArchive();
  const vault = state.status === "ready" ? state.vault : null;
  const [entries, setEntries] = useState<ItemEntry[]>([]);
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [notice, setNotice] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"all" | ItemEntry | null>(null);

  const refresh = useCallback(async () => {
    if (!vault) return;
    try {
      setEntries(await vault.listTrash());
      setLoad({ status: "ready" });
    } catch (e) {
      setLoad({ status: "error", message: errorText(t, e) });
    }
  }, [vault, t]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: перечитати, коли з'явився vault
  useEffect(() => {
    void refresh();
  }, [vault]);

  const act = async (work: () => Promise<void>, done?: string) => {
    setNotice(null);
    try {
      await work();
      if (done) setNotice(done);
    } catch (e) {
      setNotice(t("trash.actionFailed", { error: errorText(t, e) }));
    }
    await refresh();
    await reload();
  };

  const now = new Date();
  const title = (
    <ScreenTitle
      title={t("trash.title")}
      size="small"
      onBack={back}
      backLabel={t("common.back")}
      actions={
        entries.length > 0 ? (
          <button
            type="button"
            onClick={() => setConfirm("all")}
            className="t-label min-h-11 rounded-full px-4 text-error transition-state hover:bg-surface-high"
          >
            {t("trash.emptyAction")}
          </button>
        ) : undefined
      }
    />
  );

  if (!vault || load.status === "loading") {
    return (
      <>
        {title}
        <div className="flex flex-col gap-3 px-page pt-4">
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      </>
    );
  }
  if (load.status === "error") {
    return (
      <>
        {title}
        <p className="t-preview px-page pt-4 text-error">
          {t("trash.error", { error: load.message })}
        </p>
      </>
    );
  }

  return (
    <>
      {title}
      {notice && (
        <p role="status" className="t-preview px-page pt-2 text-on-surface-variant">
          {notice}
        </p>
      )}
      {entries.length === 0 ? (
        <Empty icon={Trash} title={t("trash.empty.title")} description={t("trash.empty.body")} />
      ) : (
        <ul className="flex flex-col pt-2 pb-32">
          {entries.map((e) => {
            const Glyph = kindIcon(e.item);
            const date = deletedDate(e);
            const heading = e.title ?? e.preview.split("\n")[0] ?? "";
            return (
              <li key={e.item.id} className="flex items-center gap-2 px-page py-2">
                <Glyph size={20} weight="light" className="shrink-0 text-on-surface" aria-hidden />
                <div className="flex min-w-0 flex-1 flex-col">
                  <p className="t-title line-clamp-2 text-on-surface">{heading}</p>
                  {date && (
                    <p className="t-preview text-on-surface-variant">
                      {t("trash.deletedOn", { date: dateLabel(date, now, locale) })}
                    </p>
                  )}
                </div>
                <IconAction
                  icon={ArrowUUpLeft}
                  label={t("trash.restore")}
                  onClick={() => void act(() => vault.restoreItem(e.item.id), t("trash.restored"))}
                />
                <IconAction
                  icon={X}
                  label={t("trash.deleteForever")}
                  className="text-error"
                  onClick={() => setConfirm(e)}
                />
              </li>
            );
          })}
        </ul>
      )}
      <Sheet
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm === "all" ? t("trash.emptyTitle") : t("trash.deleteOneTitle")}
        description={confirm === "all" ? t("trash.emptyBody") : t("trash.deleteOneBody")}
        closeLabel={t("common.close")}
      >
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setConfirm(null)}
            className="t-label min-h-12 flex-1 rounded-full border border-outline text-on-surface transition-state hover:bg-surface-high"
          >
            {t("trash.cancel")}
          </button>
          <button
            type="button"
            onClick={() => {
              const target = confirm;
              setConfirm(null);
              if (target === "all") void act(async () => void (await vault.emptyTrash()));
              else if (target) void act(() => vault.purgeItem(target.item.id));
            }}
            className="t-label min-h-12 flex-1 rounded-full bg-primary text-on-primary transition-state hover:opacity-90"
          >
            {confirm === "all" ? t("trash.emptyAction") : t("trash.deleteForever")}
          </button>
        </div>
      </Sheet>
    </>
  );
}
