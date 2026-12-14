import type { Thread } from "@study/agent-module";
import { cn, Icon, IconButton, Skeleton } from "@study/ui";
import { type FormEvent, useState } from "react";
import { useI18n } from "../../i18n";
import { useAgentUi } from "../../shared/agent";
import { errorMessage, ReadOnlyError, useCommand, useWorkspace } from "../../shared/data";
import { noteDate } from "../../shared/notesFormat";
import { ErrorCard } from "../../shared/ui";

/** Список розмов: нова, вибір, перейменувати, видалити (з підтвердженням). */
export function ThreadList({
  selected,
  onSelect,
}: {
  selected: string | null;
  onSelect(id: string | null): void;
}) {
  const { t, locale } = useI18n();
  const { mutate, readOnly } = useWorkspace();
  const agent = useAgentUi();
  const list = useCommand<Thread[]>("agent.thread.list", { limit: 100 });
  const [editing, setEditing] = useState<{ id: string; title: string } | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

  const fail = (e: unknown) => {
    console.error("workspace: thread action failed", e);
    agent.notice(e instanceof ReadOnlyError ? t("readonly.error") : errorMessage(e));
  };
  const rename = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing?.title.trim()) return;
    try {
      await mutate("agent.thread.rename", { id: editing.id, title: editing.title.trim() });
      setEditing(null);
    } catch (err) {
      fail(err);
    }
  };
  const remove = async (id: string) => {
    try {
      await mutate("agent.thread.delete", { id });
      setConfirm(null);
      agent.notice(t("agent.deleted"));
      if (id === selected) onSelect(null);
    } catch (err) {
      fail(err);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        disabled={readOnly}
        onClick={() => onSelect(null)}
        className="t-label flex h-11 items-center gap-2.5 rounded-xl bg-accent-container px-3.5 text-accent transition-state hover:brightness-125 disabled:opacity-50"
      >
        <Icon name="add_comment" size={20} />
        {t("agent.newThread")}
      </button>
      {list.status === "error" ? (
        <ErrorCard title={t("agent.listError")} message={list.message} onRetry={list.retry} />
      ) : !list.data ? (
        <div className="flex flex-col gap-2" aria-busy>
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      ) : list.data.length === 0 ? (
        <p className="t-meta px-2 py-3 text-on-surface-muted">{t("agent.threadsEmpty")}</p>
      ) : (
        <ul aria-label={t("agent.threads")} className="flex flex-col">
          {list.data.map((th) => (
            <li key={th.id} className="flex flex-col">
              {editing?.id === th.id ? (
                <form onSubmit={rename} className="flex items-center gap-1 py-1">
                  <input
                    // biome-ignore lint/a11y/noAutofocus: перейменування починається з поля
                    autoFocus
                    aria-label={t("agent.renameLabel")}
                    value={editing.title}
                    onChange={(e) => setEditing({ id: th.id, title: e.target.value })}
                    onKeyDown={(e) => e.key === "Escape" && setEditing(null)}
                    className="t-label h-10 min-w-0 flex-1 rounded-lg bg-bg px-3 outline-none focus:ring-accent touch:h-11"
                  />
                  <IconButton icon="check" label={t("common.save")} type="submit" />
                  <IconButton
                    icon="close"
                    label={t("common.cancel")}
                    onClick={() => setEditing(null)}
                  />
                </form>
              ) : (
                <div
                  className={cn(
                    "group flex items-center gap-1 rounded-xl transition-state",
                    th.id === selected ? "bg-surface-high" : "hover:bg-surface",
                  )}
                >
                  <button
                    type="button"
                    aria-current={th.id === selected ? "true" : undefined}
                    onClick={() => onSelect(th.id)}
                    className="flex min-h-12 min-w-0 flex-1 flex-col justify-center py-1.5 pl-3 text-left"
                  >
                    <span className="t-label truncate">{th.title}</span>
                    <span className="t-caption text-on-surface-muted">
                      {noteDate(new Date(th.updatedAt).toISOString(), locale, t)}
                    </span>
                  </button>
                  {!readOnly && (
                    <>
                      <IconButton
                        icon="edit"
                        label={`${t("agent.rename")}: ${th.title}`}
                        onClick={() => setEditing({ id: th.id, title: th.title })}
                        className="text-on-surface-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100 touch:opacity-100"
                      />
                      <IconButton
                        icon="delete"
                        label={`${t("agent.delete")}: ${th.title}`}
                        onClick={() => setConfirm(confirm === th.id ? null : th.id)}
                        className="text-on-surface-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100 touch:opacity-100"
                      />
                    </>
                  )}
                </div>
              )}
              {confirm === th.id && (
                <div
                  role="alert"
                  className="mx-1 mb-2 flex flex-col gap-2 rounded-xl bg-surface p-3"
                >
                  <p className="t-meta text-on-surface-variant">{t("agent.deleteText")}</p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void remove(th.id)}
                      className="t-label h-10 rounded-full border border-danger px-4 text-danger touch:h-11"
                    >
                      {t("agent.deleteConfirm")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirm(null)}
                      className="t-label h-10 rounded-full px-3 text-on-surface-variant touch:h-11"
                    >
                      {t("common.cancel")}
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
