import type { FolderNode, NoteSort, NoteSummary } from "@study/notes-module";
import { cn, Icon, Skeleton } from "@study/ui";
import { type ReactNode, useId } from "react";
import { useI18n } from "../../i18n";
import { useCommand } from "../../shared/data";
import { NoteRow, useNotesActions } from "../../shared/notes";
import { findFolder } from "../../shared/notesFormat";
import { ActionButton, Empty, ErrorCard, SectionTitle } from "../../shared/ui";

export const NOTE_SORTS: NoteSort[] = ["updated", "title", "created"];

/** «Сортування · Змінено» — вибір порядку нотаток теки. */
export function SortSelect({ value, onChange }: { value: NoteSort; onChange(s: NoteSort): void }) {
  const { t } = useI18n();
  const id = useId();
  return (
    <label htmlFor={id} className="t-meta flex items-center gap-1.5 text-on-surface-muted">
      <Icon name="swap_vert" size={16} />
      {t("sort.label")} ·
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value as NoteSort)}
        className="t-meta cursor-pointer rounded-md bg-transparent font-semibold text-on-surface outline-none touch:h-11"
      >
        {NOTE_SORTS.map((s) => (
          <option key={s} value={s} className="bg-surface">
            {t(`notes.sort.${s}`)}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Рядки підпапок: шеврон, тека, назва, лічильник. */
export function SubfolderList({ nodes }: { nodes: FolderNode[] }) {
  const actions = useNotesActions();
  return (
    <ul className="-mx-3 flex flex-col">
      {nodes.map((n) => (
        <li key={n.path}>
          <button
            type="button"
            onClick={() => actions.openFolder(n.path)}
            className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-1.5 text-left transition-state hover:bg-surface"
          >
            <Icon name="chevron_right" size={18} className="text-on-surface-muted" />
            <Icon name="folder" size={20} className="text-on-surface-variant" />
            <span className="t-task min-w-0 flex-1 truncate">{n.name}</span>
            <span className="t-meta font-normal text-on-surface-muted tabular-nums">{n.total}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * Вміст теки: підпапки й нотатки (прев'ю, дата). Телефон — спершу підпапки (макет 7),
 * ПК — спершу нотатки (D3). Порожня тека — «Нова нотатка».
 */
export function FolderContents({
  folder,
  sort,
  selected,
  notesFirst,
  emptyAction,
}: {
  folder: string;
  sort: NoteSort;
  selected?: string | null;
  notesFirst?: boolean;
  emptyAction?: ReactNode;
}) {
  const { t } = useI18n();
  const actions = useNotesActions();
  const list = useCommand<NoteSummary[]>("notes.list", { folder, sort });
  const tree = useCommand<FolderNode>("notes.folder.list", {});
  const node = tree.data ? findFolder(tree.data, folder) : null;
  const subfolders = node?.children ?? [];

  if (list.status === "error") {
    return <ErrorCard title={t("notes.listError")} message={list.message} onRetry={list.retry} />;
  }
  if (!list.data) {
    return (
      <div className="flex flex-col gap-3" aria-busy>
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-16" />
        ))}
      </div>
    );
  }
  const notes = list.data;
  const subs =
    subfolders.length > 0 ? (
      <section aria-label={t("notes.subfolders")}>
        <SectionTitle title={t("notes.subfolders")} count={subfolders.length} />
        <SubfolderList nodes={subfolders} />
      </section>
    ) : null;
  const rows =
    notes.length > 0 ? (
      <section aria-label={t("notes.notes")}>
        <SectionTitle
          title={t("notes.notes")}
          count={notes.length}
          className={cn(notesFirst && "pt-1")}
        />
        <ul className="-mx-3 flex flex-col">
          {notes.map((n) => (
            <NoteRow key={n.path} note={n} selected={n.path === selected} />
          ))}
        </ul>
      </section>
    ) : null;
  if (!subs && !rows) {
    return (
      <Empty
        icon="note_stack"
        title={t("notes.folderEmpty")}
        text={t("notes.folderEmptyText")}
        action={
          emptyAction ?? (
            <ActionButton tone="accent" icon="add" onClick={() => actions.newNote(folder)}>
              {t("notes.new")}
            </ActionButton>
          )
        }
      />
    );
  }
  return (
    <div className="flex flex-col">
      {notesFirst ? (
        <>
          {rows}
          {subs}
        </>
      ) : (
        <>
          {subs}
          {rows}
        </>
      )}
    </div>
  );
}
