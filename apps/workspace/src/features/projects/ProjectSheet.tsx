import { cn, Icon, SegmentedControl, Sheet, Skeleton } from "@study/ui";
import {
  PROJECT_STATUSES,
  type Project,
  type ProjectDeleteResult,
  type ProjectWithStats,
  WorkspaceError,
} from "@study/workspace-module";
import { type FormEvent, type ReactNode, useId, useRef, useState } from "react";
import { go, useRoute } from "../../app/route";
import { useI18n } from "../../i18n";
import { PROJECT_ICONS } from "../../shared/board";
import { errorMessage, ReadOnlyError, useCommand, useWorkspace } from "../../shared/data";
import { dateFieldLabel, todayLocal } from "../../shared/format";
import type { ProjectSheetState } from "../../shared/projectActions";
import { ActionButton, ErrorCard, type NoticeAction } from "../../shared/ui";

type Status = (typeof PROJECT_STATUSES)[number];

/** Скасування видалення проєкту живе 10 с (картка задачі). */
const UNDO_MS = 10_000;

/**
 * Шторка «Новий проєкт» / «Редагувати проєкт»: назва (обов'язкова, унікальна без регістру),
 * мета, дедлайн, іконка, статус; новий — «Створити теку нотаток»; редагування — перейменування
 * теки разом із назвою і «Видалити» з вибором долі задач та «Скасувати» в тості.
 */
export function ProjectSheet({
  state,
  onClose,
  onNotice,
}: {
  state: ProjectSheetState | null;
  onClose(): void;
  onNotice(text: string, action?: NoticeAction): void;
}) {
  const { t } = useI18n();
  const title = state?.mode === "edit" ? t("pform.editTitle") : t("pform.newTitle");
  return (
    <Sheet
      open={state !== null}
      onOpenChange={(open) => !open && onClose()}
      title={title}
      closeLabel={t("common.close")}
    >
      {state?.mode === "new" && (
        <ProjectForm initialName={state.name ?? ""} onClose={onClose} onNotice={onNotice} />
      )}
      {state?.mode === "edit" && (
        <EditProject
          key={state.id}
          id={state.id}
          remove={state.remove ?? false}
          onClose={onClose}
          onNotice={onNotice}
        />
      )}
    </Sheet>
  );
}

function EditProject({
  id,
  remove,
  onClose,
  onNotice,
}: {
  id: string;
  remove: boolean;
  onClose(): void;
  onNotice(text: string, action?: NoticeAction): void;
}) {
  const { t } = useI18n();
  const project = useCommand<ProjectWithStats>("ws.project.get", { id }, { once: true });
  if (project.status === "error") {
    return (
      <ErrorCard title={t("project.notFound")} message={project.message} onRetry={project.retry} />
    );
  }
  if (!project.data) {
    return (
      <div className="flex flex-col gap-4" aria-busy>
        <Skeleton className="h-12" />
        <Skeleton className="h-24" />
        <Skeleton className="h-12" />
      </div>
    );
  }
  return (
    <ProjectForm
      project={project.data}
      initialName={project.data.name}
      startDelete={remove}
      onClose={onClose}
      onNotice={onNotice}
    />
  );
}

const fieldClass =
  "t-task h-12 w-full rounded-xl bg-bg px-4 font-normal outline-none placeholder:text-on-surface-muted focus:ring-accent";

function Label({ htmlFor, children }: { htmlFor?: string; children: ReactNode }) {
  const cls = "t-caption block pt-4 pb-2 tracking-wide text-on-surface-muted uppercase";
  return htmlFor ? (
    <label htmlFor={htmlFor} className={cls}>
      {children}
    </label>
  ) : (
    <h3 className={cls}>{children}</h3>
  );
}

/** Галочка-рядок (тека нотаток): уся висота рядка — зона натиску. */
function CheckRow({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange(v: boolean): void;
  label: string;
  hint?: string;
}) {
  return (
    <label className="mt-3 flex min-h-11 cursor-pointer items-start gap-3 rounded-xl bg-bg px-4 py-3">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-5 shrink-0 accent-accent"
      />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="t-label">{label}</span>
        {hint && <span className="t-meta break-words text-on-surface-muted">{hint}</span>}
      </span>
    </label>
  );
}

function ProjectForm({
  project,
  initialName,
  startDelete = false,
  onClose,
  onNotice,
}: {
  project?: ProjectWithStats;
  initialName: string;
  startDelete?: boolean;
  onClose(): void;
  onNotice(text: string, action?: NoticeAction): void;
}) {
  const { t, locale } = useI18n();
  const { mutate } = useWorkspace();
  const route = useRoute();
  const ids = useId();
  const today = todayLocal();
  const [name, setName] = useState(initialName);
  const [goal, setGoal] = useState(project?.goal ?? "");
  const [dueDate, setDueDate] = useState<string | null>(project?.dueDate ?? null);
  const [icon, setIcon] = useState<string | null>(project?.icon ?? null);
  const [status, setStatus] = useState<Status>(project?.status ?? "active");
  const [makeFolder, setMakeFolder] = useState(true);
  const folder = project?.notesFolder ?? null;
  const folderBase = folder ? (folder.split("/").pop() ?? folder) : null;
  const [renameFolder, setRenameFolder] = useState(folderBase === project?.name);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(startDelete);
  const [taskMode, setTaskMode] = useState<"move" | "delete">("move");
  const dateRef = useRef<HTMLInputElement>(null);
  const trimmed = name.trim();
  const renamed = project !== undefined && trimmed !== "" && trimmed !== project.name;

  const fail = (e: unknown) => {
    // Зайнята назва — звичайна помилка вводу, не збій.
    if (e instanceof WorkspaceError && e.code === "duplicate")
      console.warn(`workspace: ${e.message}`);
    else console.error("workspace: saving the project failed", e);
    setError(
      e instanceof ReadOnlyError
        ? t("readonly.error")
        : e instanceof WorkspaceError && e.code === "duplicate"
          ? t("pform.duplicate", { name: trimmed })
          : t("pform.error", { message: errorMessage(e) }),
    );
    setBusy(false);
  };

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    if (!trimmed) {
      setError(t("pform.nameRequired"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (!project) {
        const created = await mutate<Project>("ws.project.add", {
          name: trimmed,
          status,
          ...(goal.trim() ? { goal: goal.trim() } : {}),
          ...(dueDate ? { dueDate } : {}),
          ...(icon ? { icon } : {}),
        });
        let note: string | null = null;
        if (makeFolder) {
          try {
            const r = await mutate<{ path: string }>("notes.folder.ensure", { path: trimmed });
            await mutate("ws.project.update", { id: created.id, notesFolder: r.path });
          } catch (err) {
            console.error("workspace: creating the project folder failed", err);
            note = t("pform.folderFailed", { message: errorMessage(err) });
          }
        }
        onClose();
        onNotice(note ?? t("pform.created", { name: created.name }));
        go({ tab: "projects", projectId: created.id });
        return;
      }
      await mutate("ws.project.update", {
        id: project.id,
        ...(renamed ? { name: trimmed } : {}),
        goal: goal.trim() ? goal.trim() : null,
        dueDate,
        icon,
        status,
      });
      let note: string | null = null;
      if (renamed && folder && renameFolder) {
        try {
          // Перейменування теки переписує й посилання задач (relink у data.tsx).
          const r = await mutate<{ path: string }>("notes.folder.rename", {
            path: folder,
            name: trimmed,
          });
          if (r.path !== folder) {
            await mutate("ws.project.update", { id: project.id, notesFolder: r.path });
          }
        } catch (err) {
          console.error("workspace: renaming the project folder failed", err);
          note = t("pform.folderFailed", { message: errorMessage(err) });
        }
      }
      onClose();
      onNotice(note ?? t("pform.saved"));
    } catch (err) {
      fail(err);
    }
  };

  const remove = async () => {
    if (!project || busy) return;
    setBusy(true);
    setError(null);
    // Спершу піти з екрана проєкту: інакше він перечитає вже видалений проєкт (not_found).
    const here = route.tab === "projects" && route.projectId === project.id;
    if (here) go({ tab: "projects" }, { replace: true });
    try {
      const out = await mutate<ProjectDeleteResult>("ws.project.delete", {
        id: project.id,
        tasks: taskMode,
      });
      onClose();
      onNotice(t("pform.deleted", { name: project.name }), {
        label: t("pform.undo"),
        ttl: UNDO_MS,
        run: () => {
          mutate("ws.project.restore", out).then(
            () => onNotice(t("pform.restored", { name: project.name })),
            (err: unknown) => {
              console.error("workspace: restoring the project failed", err);
              onNotice(t("pform.error", { message: errorMessage(err) }));
            },
          );
        },
      });
    } catch (err) {
      if (here) go({ tab: "projects", projectId: project.id }, { replace: true });
      fail(err);
    }
  };

  if (project && deleting) {
    const n = project.counts.total;
    return (
      <div className="flex flex-col gap-3 pb-2">
        <p className="t-title">{t("pform.deleteTitle", { name: project.name })}</p>
        <fieldset className="flex flex-col gap-2">
          <legend className="t-body pb-2 text-on-surface-variant">
            {t("pform.deleteChoice", { n })}
          </legend>
          {(["move", "delete"] as const).map((m) => (
            <label
              key={m}
              className={cn(
                "flex min-h-12 cursor-pointer items-center gap-3 rounded-xl px-4 transition-state",
                taskMode === m ? "bg-surface-high ring-accent" : "bg-bg",
              )}
            >
              <input
                type="radio"
                name={`${ids}-tasks`}
                checked={taskMode === m}
                onChange={() => setTaskMode(m)}
                className="size-5 accent-accent"
              />
              <span className="t-label">
                {t(m === "move" ? "pform.deleteMove" : "pform.deleteTasks")}
              </span>
            </label>
          ))}
        </fieldset>
        {folder && (
          <p className="t-meta flex items-start gap-2 text-on-surface-muted">
            <Icon name="folder" size={16} />
            {t("pform.deleteFolderKept", { folder })}
          </p>
        )}
        {error && (
          <p role="alert" className="t-body text-danger">
            {error}
          </p>
        )}
        <div className="flex gap-2.5 pt-2">
          <ActionButton
            tone="outline"
            size="lg"
            className="flex-1"
            onClick={() => (startDelete ? onClose() : setDeleting(false))}
          >
            {t("common.cancel")}
          </ActionButton>
          <ActionButton
            tone="danger"
            size="lg"
            className="flex-[1.5]"
            disabled={busy}
            onClick={remove}
          >
            {t("pform.deleteConfirm")}
          </ActionButton>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col pb-2" noValidate>
      <Label htmlFor={`${ids}-name`}>{t("pform.name")}</Label>
      <input
        id={`${ids}-name`}
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          setError(null);
        }}
        placeholder={t("pform.namePlaceholder")}
        maxLength={120}
        required
        aria-invalid={error !== null && !trimmed}
        // biome-ignore lint/a11y/noAutofocus: у шторці фокус одразу на назві
        autoFocus
        className={fieldClass}
      />

      <Label htmlFor={`${ids}-goal`}>{t("pform.goal")}</Label>
      <textarea
        id={`${ids}-goal`}
        value={goal}
        onChange={(e) => setGoal(e.target.value)}
        placeholder={t("pform.goalPlaceholder")}
        rows={2}
        maxLength={2000}
        className="t-body w-full resize-y rounded-xl bg-bg px-4 py-3 outline-none placeholder:text-on-surface-muted focus:ring-accent"
      />

      <Label>{t("pform.due")}</Label>
      <div className="relative flex h-12 items-center gap-2.5 rounded-xl bg-bg px-4">
        <Icon name="flag" size={18} className="text-on-surface-muted" />
        <button
          type="button"
          onClick={() => {
            try {
              dateRef.current?.showPicker();
            } catch {
              dateRef.current?.focus();
            }
          }}
          className="t-task min-w-0 flex-1 truncate text-left font-normal"
        >
          {dueDate ? dateFieldLabel(dueDate, today, locale, t) : t("pform.noDue")}
        </button>
        <input
          ref={dateRef}
          type="date"
          aria-label={t("pform.due")}
          value={dueDate ?? ""}
          onChange={(e) => setDueDate(e.target.value || null)}
          className="pointer-events-none absolute bottom-0 left-4 size-px opacity-0"
          tabIndex={-1}
        />
        {dueDate && (
          <button
            type="button"
            onClick={() => setDueDate(null)}
            aria-label={t("pform.clearDue")}
            title={t("pform.clearDue")}
            className="-mr-2 flex size-10 items-center justify-center rounded-full text-on-surface-muted hover:text-on-surface touch:size-11"
          >
            <Icon name="close" size={18} />
          </button>
        )}
      </div>

      <Label>{t("pform.icon")}</Label>
      <div
        role="radiogroup"
        aria-label={t("pform.icon")}
        className="grid grid-cols-[repeat(auto-fill,minmax(var(--s-12),1fr))] gap-1.5"
      >
        {[null, ...PROJECT_ICONS].map((name) => {
          const selected = icon === name;
          const label = name ? t(`icon.${name}`) : t("pform.noIcon");
          return (
            // biome-ignore lint/a11y/useSemanticElements: сітка іконок як радіогрупа, стан через aria-checked
            <button
              key={name ?? "none"}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={label}
              title={label}
              onClick={() => setIcon(name)}
              className={cn(
                "flex h-11 items-center justify-center rounded-lg transition-state",
                selected
                  ? "bg-on-surface text-bg"
                  : "bg-bg text-on-surface-variant hover:text-on-surface",
              )}
            >
              <Icon name={name ?? "block"} size={20} />
            </button>
          );
        })}
      </div>

      <Label>{t("pform.status")}</Label>
      <SegmentedControl
        block
        label={t("pform.status")}
        value={status}
        onChange={setStatus}
        options={PROJECT_STATUSES.map((s) => ({ value: s, label: t(`pstatus.${s}`) }))}
      />

      {!project && (
        <CheckRow
          checked={makeFolder}
          onChange={setMakeFolder}
          label={t("pform.folder")}
          hint={trimmed ? t("pform.folderHint", { name: trimmed }) : undefined}
        />
      )}
      {renamed && folder && (
        <CheckRow
          checked={renameFolder}
          onChange={setRenameFolder}
          label={t("pform.renameFolder")}
          hint={t("pform.renameFolderHint", {
            from: folder,
            to: [...folder.split("/").slice(0, -1), trimmed].join("/"),
          })}
        />
      )}

      {error && (
        <p role="alert" className="t-body pt-3 text-danger">
          {error}
        </p>
      )}

      {project && (
        <button
          type="button"
          onClick={() => setDeleting(true)}
          className="t-label mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-full border border-outline-variant text-on-surface-variant transition-state hover:border-danger hover:text-danger"
        >
          <Icon name="delete" size={18} />
          {t("pform.delete")}
        </button>
      )}

      <div className="mt-5 flex gap-2.5">
        <ActionButton tone="outline" size="lg" className="flex-1" onClick={onClose}>
          {t("common.cancel")}
        </ActionButton>
        <ActionButton tone="accent" size="lg" type="submit" disabled={busy} className="flex-[1.5]">
          {project ? t("common.save") : t("pform.create")}
        </ActionButton>
      </div>
    </form>
  );
}
