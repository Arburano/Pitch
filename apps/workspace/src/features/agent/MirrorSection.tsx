import { Icon } from "@study/ui";
import type { MirrorConflict } from "@study/workspace-module";
import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { type MessageKey, type TFunction, useI18n } from "../../i18n";
import { errorMessage, useWorkspace } from "../../shared/data";
import { ActionButton } from "../../shared/ui";

type Busy = null | "export" | "restore" | "rebuild";
type Ask = null | "restore" | "rebuild";

/** Підпис конфлікту: «Назва» · поле: лишилось з файлу / із застосунку. */
export function conflictLine(c: MirrorConflict, t: TFunction): string {
  return t("mirror.conflictLine", {
    title: c.title,
    field: t(`mirror.field.${c.field}` as MessageKey),
    side: c.kept === "file" ? t("mirror.sideFile") : t("mirror.sideApp"),
  });
}

/**
 * Налаштування → «Задачі як markdown» (W8c2): перемикач пристрою (типово увімкнено й на ПК, і на
 * Android — це резервна копія), тека, «Експортувати зараз», «Відновити задачі з файлів» і
 * обережний «Перезаписати файли з застосунку» — обидва з підтвердженням.
 */
export function MirrorSection() {
  const { t, locale } = useI18n();
  const { mirror, readOnly } = useWorkspace();
  const toggleId = useId();
  const sync = mirror.sync;
  const tick = useSyncExternalStore(
    (fn) => sync.subscribe(fn),
    () => sync.last?.at ?? 0,
  );
  const blocked = useSyncExternalStore(
    (fn) => sync.subscribe(fn),
    () => sync.blocked,
  );
  const [on, setOn] = useState(mirror.enabled());
  const [folder, setFolder] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [ask, setAsk] = useState<Ask>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<MirrorConflict[]>([]);

  useEffect(() => {
    let alive = true;
    mirror.folder().then(
      (f) => alive && setFolder(f),
      (e: unknown) => alive && setStatus(errorMessage(e)),
    );
    return () => {
      alive = false;
    };
  }, [mirror]);
  useEffect(
    () =>
      mirror.onEvent((e) => {
        if (e.kind === "imported" && e.conflicts.length) setConflicts(e.conflicts.slice(0, 5));
      }),
    [mirror],
  );

  const run = async (kind: Exclude<Busy, null>, fn: () => Promise<string>) => {
    setBusy(kind);
    setAsk(null);
    try {
      setStatus(await fn());
    } catch (e) {
      setStatus(t("mirror.error", { message: errorMessage(e) }));
    } finally {
      setBusy(null);
    }
  };
  const exportNow = () =>
    run("export", async () => {
      const s = await sync.exportNow();
      if (!s) throw new Error(t("state.error"));
      return t("mirror.exported", { written: s.written, unchanged: s.unchanged });
    });
  const restore = () =>
    run("restore", async () => {
      const r = await mirror.restore();
      return t("mirror.restored", {
        tasks: r.tasksRestored + r.tasksCreated,
        projects: r.projectsCreated.length,
      });
    });
  const rebuild = () =>
    run("rebuild", async () => t("mirror.rebuilt", { n: (await mirror.rebuild()).written }));
  const toggle = async (v: boolean) => {
    setOn(v);
    try {
      await mirror.setEnabled(v);
    } catch (e) {
      setOn(!v);
      setStatus(errorMessage(e));
    }
  };
  const last = sync.last && tick ? new Date(sync.last.at) : null;
  const disabled = readOnly || busy !== null;

  return (
    <section className="flex flex-col gap-3" aria-labelledby={`${toggleId}-h`}>
      <h3 id={`${toggleId}-h`} className="t-section text-on-surface-muted">
        {t("mirror.title")}
      </h3>
      <div className="flex flex-col gap-3 rounded-2xl bg-surface p-4">
        <label
          htmlFor={toggleId}
          className="t-body flex min-h-11 cursor-pointer items-center justify-between gap-3"
        >
          <span>{t("mirror.toggle")}</span>
          <input
            id={toggleId}
            type="checkbox"
            checked={on}
            disabled={readOnly}
            onChange={(e) => void toggle(e.target.checked)}
            aria-describedby={`${toggleId}-note`}
            className="h-5 w-5 shrink-0 accent-accent"
          />
        </label>
        <p id={`${toggleId}-note`} className="t-meta text-on-surface-muted">
          {t("mirror.note")}
        </p>
        <p className="t-meta flex items-center gap-2 text-on-surface-variant">
          <Icon name="folder" size={18} className="shrink-0 text-on-surface-muted" />
          <span className="min-w-0 break-all">
            <span className="text-on-surface-muted">{t("mirror.folder")}: </span>
            {folder ?? "…"}
          </span>
        </p>
        <p className="t-meta text-on-surface-muted">
          {!on
            ? t("mirror.off")
            : last
              ? t("mirror.last", {
                  time: last.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }),
                })
              : t("mirror.never")}
        </p>
        {blocked.length > 0 && (
          <p
            role="alert"
            className="t-meta flex items-start gap-2 rounded-xl bg-surface-high p-3 text-on-surface"
          >
            <Icon name="warning" size={18} className="mt-0.5 shrink-0 text-accent" />
            <span>{t("mirror.blocked", { n: blocked.length })}</span>
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <ActionButton tone="secondary" icon="upload_file" disabled={disabled} onClick={exportNow}>
            {t("mirror.exportNow")}
          </ActionButton>
          <ActionButton
            tone={blocked.length ? "accent" : "outline"}
            icon="settings_backup_restore"
            disabled={disabled}
            onClick={() => setAsk("restore")}
          >
            {t("mirror.restore")}
          </ActionButton>
        </div>
        <p className="t-meta text-on-surface-muted">{t("mirror.restoreNote")}</p>
        {ask === "restore" && (
          <Confirm
            text={t("mirror.restoreConfirm")}
            yes={t("mirror.restoreYes")}
            onYes={restore}
            onNo={() => setAsk(null)}
          />
        )}
        <div className="flex flex-wrap gap-2">
          <ActionButton
            tone="outline"
            icon="sync_problem"
            disabled={disabled || blocked.length > 0}
            onClick={() => setAsk("rebuild")}
          >
            {t("mirror.rebuild")}
          </ActionButton>
        </div>
        {blocked.length > 0 && (
          <p className="t-meta text-on-surface-muted">{t("mirror.rebuildBlocked")}</p>
        )}
        {ask === "rebuild" && (
          <Confirm
            text={t("mirror.rebuildConfirm")}
            yes={t("mirror.rebuildYes")}
            onYes={rebuild}
            onNo={() => setAsk(null)}
          />
        )}
        {status && (
          <p role="status" className="t-meta text-on-surface-variant">
            {status}
          </p>
        )}
        {conflicts.length > 0 && (
          <div className="flex flex-col gap-1">
            <p className="t-label">{t("mirror.conflicts")}</p>
            <ul className="t-meta flex flex-col gap-1 text-on-surface-variant">
              {conflicts.map((c) => (
                <li key={`${c.taskId}:${c.field}`}>{conflictLine(c, t)}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

/** Підтвердження всередині розділу (без окремого діалогу поверх шторки). */
export function Confirm({
  text,
  yes,
  onYes,
  onNo,
}: {
  text: string;
  yes: string;
  onYes(): void;
  onNo(): void;
}) {
  const { t } = useI18n();
  return (
    <div role="alertdialog" aria-label={text} className="flex flex-col gap-3 rounded-xl bg-bg p-3">
      <p className="t-body">{text}</p>
      <div className="flex flex-wrap gap-2">
        <ActionButton tone="accent" onClick={onYes}>
          {yes}
        </ActionButton>
        <ActionButton tone="outline" onClick={onNo}>
          {t("common.cancel")}
        </ActionButton>
      </div>
    </div>
  );
}
