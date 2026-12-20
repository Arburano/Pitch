import { Icon, Sheet } from "@study/ui";
import {
  type Project,
  type ProjectWithStats,
  type QuickResult,
  type QuickToken,
  type TaskView,
  WorkspaceError,
} from "@study/workspace-module";
import { type FormEvent, type ReactNode, useState } from "react";
import { useI18n } from "../../i18n";
import { nameFromTag } from "../../shared/board";
import { errorMessage, ReadOnlyError, useCommand, useWorkspace } from "../../shared/data";
import { dueLabel, reminderLabel, repeatLabel, todayLocal } from "../../shared/format";
import { quickSegments, withQuickDate } from "../../shared/quickText";
import { ActionButton } from "../../shared/ui";

export interface QuickTarget {
  /** Проєкт за замовчуванням (екран проєкту), якщо у фразі немає #тегу. */
  projectId?: string;
  /** «План дня»: нова задача одразу в план цього дня (`plan_date`), термін не змінюється. */
  planDate?: string;
}

/** Швидке додавання (макет 2): одне поле природної мови, живі чипи «Розпізнано», «Додати задачу». */
export function QuickAddSheet({
  target,
  onClose,
  onNotice,
}: {
  target: QuickTarget | null;
  onClose(): void;
  onNotice(text: string): void;
}) {
  const { t } = useI18n();
  return (
    <Sheet
      open={target !== null}
      onOpenChange={(open) => !open && onClose()}
      title={t("quick.title")}
      description={target?.planDate ? t("quick.toPlan") : t("quick.smart")}
      closeLabel={t("common.close")}
    >
      {target && (
        <QuickForm
          target={target}
          onDone={(text) => {
            onNotice(text);
            onClose();
          }}
        />
      )}
    </Sheet>
  );
}

function Chip({ icon, children }: { icon: string; children: ReactNode }) {
  return (
    <span className="t-label inline-flex h-9 items-center gap-1.5 rounded-full bg-bg px-3.5 touch:h-11 font-medium whitespace-nowrap">
      <span className="inline-flex text-accent">
        <Icon name={icon} size={16} />
      </span>
      {children}
    </span>
  );
}

function QuickForm({ target, onDone }: { target: QuickTarget; onDone(text: string): void }) {
  const { t, locale } = useI18n();
  const { mutate } = useWorkspace();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const today = todayLocal();
  const trimmed = text.trim();
  const parsed = useCommand<QuickResult>(
    "ws.task.parse",
    { text: trimmed || "-" },
    { keepPrevious: true, skip: !trimmed },
  );
  const projects = useCommand<ProjectWithStats[]>("ws.project.list", { all: true });
  const result = trimmed ? parsed.data : undefined;
  const lead = text.length - text.trimStart().length;
  const tokens: QuickToken[] = (result?.tokens ?? [])
    .map((tk) => ({ ...tk, start: tk.start + lead, end: tk.end + lead }))
    // Поки розбір відстає від вводу — підсвічуємо лише ті фрагменти, що досі на місці.
    .filter((tk) => text.slice(tk.start, tk.end) === tk.text);
  const d = result?.draft;
  const projectId = d?.projectId ?? target.projectId ?? null;
  const projectName = projectId
    ? (projects.data?.find((p) => p.id === projectId)?.name ?? "…")
    : t("inbox");

  const newName = result?.unknownProject ? nameFromTag(result.unknownProject) : "";
  /** Невідомий #тег → створити проєкт (з текою нотаток); розбір перечитається й знайде його. */
  const createProject = async () => {
    if (!newName || busy) return;
    setBusy(true);
    setError(null);
    try {
      const p = await mutate<Project>("ws.project.add", { name: newName });
      try {
        const r = await mutate<{ path: string }>("notes.folder.ensure", { path: p.name });
        await mutate("ws.project.update", { id: p.id, notesFolder: r.path });
      } catch (err) {
        // Тека — не головне: проєкт уже є, задача піде в нього.
        console.error("workspace: creating the project folder failed", err);
      }
    } catch (err) {
      if (err instanceof WorkspaceError && err.code === "duplicate") {
        console.warn(`workspace: ${err.message}`);
      } else console.error("workspace: creating the project failed", err);
      setError(
        err instanceof WorkspaceError && err.code === "duplicate"
          ? t("pform.duplicate", { name: newName })
          : err instanceof ReadOnlyError
            ? t("readonly.error")
            : t("pform.error", { message: errorMessage(err) }),
      );
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    if (!trimmed || (d && !d.title)) {
      setError(t("quick.noTitle"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await mutate<{ task: TaskView }>("ws.task.quick", {
        text: trimmed,
        ...(target.projectId ? { projectId: target.projectId } : {}),
      });
      if (target.planDate && !r.task.planDate) {
        await mutate("ws.task.update", { id: r.task.id, planDate: target.planDate });
      }
      onDone(t("quick.added"));
    } catch (err) {
      console.error("workspace: quick add failed", err);
      setError(
        err instanceof ReadOnlyError
          ? t("readonly.error")
          : t("task.error", { message: errorMessage(err) }),
      );
      setBusy(false);
    }
  };

  const quickDates = [
    { key: "today", word: locale === "uk" ? "сьогодні" : "today" },
    { key: "tomorrow", word: locale === "uk" ? "завтра" : "tomorrow" },
    { key: "thisWeek", word: locale === "uk" ? "цієї неділі" : "this sunday" },
    { key: "noDate", word: null },
  ] as const;

  return (
    <form onSubmit={submit} className="flex flex-col gap-3.5 pb-2">
      <div className="relative rounded-2xl bg-bg ring-accent">
        <div
          aria-hidden="true"
          className="quick-mirror t-quick pointer-events-none min-h-24 px-4 py-3.5 break-words whitespace-pre-wrap"
        >
          {quickSegments(text, tokens).map((s, i) =>
            s.token ? (
              // biome-ignore lint/suspicious/noArrayIndexKey: сегменти — позиційні фрагменти рядка
              <mark key={i}>{s.text}</mark>
            ) : (
              // biome-ignore lint/suspicious/noArrayIndexKey: сегменти — позиційні фрагменти рядка
              <span key={i}>{s.text}</span>
            ),
          )}
          {"​"}
        </div>
        <textarea
          value={text}
          onChange={(e) => {
            setText(e.target.value.replace(/\n/g, " "));
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void submit();
            }
          }}
          aria-label={t("quick.input")}
          placeholder={t("quick.placeholder")}
          // biome-ignore lint/a11y/noAutofocus: швидке додавання — одразу друкувати (< 10 с на задачу)
          autoFocus
          className="t-quick absolute inset-0 resize-none bg-transparent px-4 py-3.5 text-transparent caret-accent outline-none placeholder:text-on-surface-muted"
        />
      </div>

      <section aria-live="polite" className="flex flex-col gap-2">
        <h3 className="t-caption tracking-wide text-on-surface-muted uppercase">
          {t("quick.recognized")}
        </h3>
        <div className="flex min-w-0 flex-wrap gap-2">
          <Chip icon="calendar_today">
            {d?.dueDate ? dueLabel(d.dueDate, d.dueTime, today, locale, t) : t("date.none")}
          </Chip>
          <Chip icon="folder">{projectName}</Chip>
          <Chip icon="flag">P{d?.priority ?? 4}</Chip>
          {(d?.reminders ?? []).map((m) => (
            <Chip key={m} icon="notifications">
              {reminderLabel(m, t)}
            </Chip>
          ))}
          <Chip icon="repeat">
            {d?.repeat ? repeatLabel(d.repeat, locale, t) : t("repeat.never")}
          </Chip>
        </div>
        {result?.unknownProject && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="t-meta text-on-surface-muted">
              {t("quick.unknownProject", { tag: result.unknownProject })}
            </p>
            {newName && (
              <button
                type="button"
                onClick={() => void createProject()}
                disabled={busy}
                className="t-label inline-flex min-h-9 items-center gap-1.5 font-medium text-accent disabled:opacity-50 touch:min-h-11"
              >
                <Icon name="create_new_folder" size={18} />
                {t("quick.createProject", { name: newName })}
              </button>
            )}
          </div>
        )}
      </section>

      <fieldset aria-label={t("quick.dates")} className="flex min-w-0 flex-wrap gap-2">
        {quickDates.map((q) => (
          <button
            key={q.key}
            type="button"
            onClick={() => setText(withQuickDate(text, tokens, q.word))}
            className="t-meta h-8 rounded-full bg-surface-high px-3 text-on-surface-variant transition-state hover:text-on-surface touch:h-11"
          >
            {t(`quick.${q.key}`)}
          </button>
        ))}
      </fieldset>

      {error && (
        <p role="alert" className="t-body text-danger">
          {error}
        </p>
      )}

      <div className="flex items-center gap-2.5">
        <button
          type="button"
          disabled
          aria-label={t("quick.voice")}
          title={t("quick.voice")}
          className="flex size-12 shrink-0 items-center justify-center rounded-full bg-surface-high text-on-surface disabled:opacity-60"
        >
          <Icon name="mic" size={20} />
        </button>
        <ActionButton
          tone="accent"
          size="lg"
          type="submit"
          disabled={busy || !trimmed}
          className="flex-1"
        >
          {t("quick.add")}
        </ActionButton>
      </div>
      <p className="t-caption text-center text-on-surface-muted">{t("quick.hint")}</p>
    </form>
  );
}
