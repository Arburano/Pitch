import type { Backlink, FolderNode, NoteSummary } from "@study/notes-module";
import { cn, Icon, Sheet, Skeleton } from "@study/ui";
import { type FormEvent, type ReactNode, useCallback, useMemo, useRef, useState } from "react";
import { goNotes, parseRoute } from "../../app/route";
import { useI18n } from "../../i18n";
import { errorMessage, ReadOnlyError, useCommand, useWorkspace } from "../../shared/data";
import { activeElement, returnFocus } from "../../shared/focus";
import {
  createPendingSaves,
  FolderTree,
  type NoteRef,
  type NotesActions,
  NotesActionsContext,
  PendingSavesContext,
} from "../../shared/notes";
import { flattenFolders, folderOf } from "../../shared/notesFormat";
import { ActionButton, ErrorCard, type NoticeAction } from "../../shared/ui";

/** Тека нових нотаток за замовчуванням (макет: «Вхідні»). */
export const INBOX_FOLDER = "Вхідні";

type SheetState =
  | { kind: "new"; folder: string; title: string }
  | { kind: "folder"; parent: string }
  | { kind: "move"; note: NoteRef }
  | { kind: "rename"; note: NoteRef }
  | null;

/** Шлях відкритої нотатки (щоб після переміщення / видалення оновити маршрут). */
const openNotePath = () => {
  const r = parseRoute(location.hash);
  return r.tab === "notes" && r.notes?.view === "note" ? r.notes.path : null;
};

/** Нотатку перейменовано / переміщено: відкритий екран іде за нею (і лишається в редакторі). */
const followNote = (from: string, to: string) => {
  const r = parseRoute(location.hash);
  if (r.tab !== "notes" || r.notes?.view !== "note" || r.notes.path !== from) return;
  goNotes(r.notes.edit ? { view: "note", path: to, edit: true } : { view: "note", path: to }, {
    replace: true,
  });
};

/**
 * Дії з нотатками для всього застосунку (вкладка «Нотатки», проєкт, задача) і їхні шторки:
 * нова нотатка, нова тека, перемістити, перейменувати. Видалення — одразу в кошик із тостом
 * «Скасувати»; фокус після шторки повертається на кнопку, що її відкрила.
 */
export function NotesProvider({
  children,
  onNotice,
}: {
  children: ReactNode;
  onNotice(text: string, action?: NoticeAction, delay?: number): void;
}) {
  const { t } = useI18n();
  const { mutate } = useWorkspace();
  const [sheet, setSheet] = useState<SheetState>(null);
  const [pending] = useState(createPendingSaves);
  const opener = useRef<HTMLElement | null>(null);
  const openSheet = useCallback((s: SheetState, from: HTMLElement | null = activeElement()) => {
    opener.current = from;
    setSheet(s);
  }, []);
  const close = useCallback(() => {
    setSheet(null);
    returnFocus(opener.current);
  }, []);
  const fail = useCallback(
    (e: unknown) => {
      console.error("workspace: note action failed", e);
      onNotice(
        e instanceof ReadOnlyError
          ? t("readonly.error")
          : t("notes.error", { message: errorMessage(e) }),
        undefined,
        0,
      );
    },
    [onNotice, t],
  );

  /**
   * Дія зі шляхом нотатки — лише після запису відкритого редактора (інакше незбережений текст
   * пішов би на старий шлях). Запис не вдався — тост із «Повторити», дія не виконується.
   */
  const afterSave = useCallback(
    (path: string, run: (from: HTMLElement | null) => void, retry: () => void) => {
      const from = activeElement();
      pending.flush(path).then((ok) => {
        if (ok) run(from);
        else onNotice(t("notes.saveFirst"), { label: t("common.retry"), run: retry }, 0);
      }, fail);
    },
    [pending, onNotice, t, fail],
  );

  const removeNow = useCallback(
    (note: NoteRef) => {
      mutate<{ trashPath: string; brokenLinks: string[] }>("notes.delete", {
        path: note.path,
      }).then((r) => {
        if (openNotePath() === note.path) {
          const folder = folderOf(note.path);
          goNotes(folder ? { view: "folder", folder } : undefined, { replace: true });
        }
        onNotice(
          r.brokenLinks.length
            ? t("notes.deletedLinks", { title: note.title, n: r.brokenLinks.length })
            : t("notes.deleted", { title: note.title }),
          {
            label: t("notes.undo"),
            run: () => {
              mutate<NoteSummary>("notes.restore", { trashPath: r.trashPath }).then(
                (n) => onNotice(t("notes.restored", { title: n.title }), undefined, 0),
                fail,
              );
            },
          },
          0,
        );
      }, fail);
    },
    [mutate, onNotice, t, fail],
  );

  const actions = useMemo<NotesActions>(() => {
    const self: NotesActions = {
      openNote: (path, opts) =>
        goNotes(opts?.edit ? { view: "note", path, edit: true } : { view: "note", path }),
      openFolder: (folder) => goNotes(folder ? { view: "folder", folder } : undefined),
      search: (opts) => goNotes({ view: "search", ...opts }),
      newNote: (folder = INBOX_FOLDER, title = "") => openSheet({ kind: "new", folder, title }),
      newFolder: (parent) => openSheet({ kind: "folder", parent }),
      move: (note) =>
        afterSave(
          note.path,
          (from) => openSheet({ kind: "move", note }, from),
          () => self.move(note),
        ),
      rename: (note) =>
        afterSave(
          note.path,
          (from) => openSheet({ kind: "rename", note }, from),
          () => self.rename(note),
        ),
      remove: (note) =>
        afterSave(
          note.path,
          () => removeNow(note),
          () => self.remove(note),
        ),
      togglePin: (note) => {
        mutate(note.pinned ? "notes.unpin" : "notes.pin", { path: note.path }).then(
          () => onNotice(t(note.pinned ? "notes.unpinned" : "notes.pinnedDone"), undefined, 0),
          fail,
        );
      },
      copyLink: (note) => {
        const link = `[[${note.title}]]`;
        (navigator.clipboard?.writeText(link) ?? Promise.reject(new Error("no clipboard"))).then(
          () => onNotice(t("notes.linkCopied", { link }), undefined, 0),
          (e: unknown) => {
            console.warn("workspace: clipboard is not available", e);
            onNotice(t("notes.linkCopyFailed", { link }), undefined, 0);
          },
        );
      },
    };
    return self;
  }, [mutate, onNotice, openSheet, afterSave, removeNow, t, fail]);

  const title =
    sheet?.kind === "new"
      ? t("notes.newTitle")
      : sheet?.kind === "folder"
        ? t("notes.newFolderTitle")
        : sheet?.kind === "move"
          ? t("notes.moveTitle")
          : sheet?.kind === "rename"
            ? t("notes.renameTitle")
            : "";
  const description =
    sheet?.kind === "move" || sheet?.kind === "rename"
      ? t("notes.currentlyIn", {
          name: `${sheet.note.title}.md`,
          folder: folderOf(sheet.note.path) || t("notes.vault"),
        })
      : undefined;

  return (
    <PendingSavesContext.Provider value={pending}>
      <NotesActionsContext.Provider value={actions}>
        {children}
        <Sheet
          open={sheet !== null}
          onOpenChange={(open) => !open && close()}
          title={title}
          description={description}
          closeLabel={t("common.close")}
        >
          {sheet?.kind === "new" && (
            <NewNoteForm
              initial={sheet}
              onDone={(path) => {
                setSheet(null);
                actions.openNote(path, { edit: true });
              }}
              onFail={fail}
            />
          )}
          {sheet?.kind === "folder" && (
            <NewFolderForm
              parent={sheet.parent}
              onDone={(path) => {
                setSheet(null);
                actions.openFolder(path);
              }}
              onFail={fail}
            />
          )}
          {sheet?.kind === "move" && (
            <MoveForm
              note={sheet.note}
              onCancel={close}
              onDone={(path, folder, updated) => {
                close();
                followNote(sheet.note.path, path);
                onNotice(
                  updated
                    ? t("notes.movedLinks", { folder: folder || t("notes.vault"), n: updated })
                    : t("notes.moved", { folder: folder || t("notes.vault") }),
                );
              }}
              onFail={fail}
            />
          )}
          {sheet?.kind === "rename" && (
            <RenameForm
              note={sheet.note}
              onCancel={close}
              onDone={(path, updated) => {
                close();
                followNote(sheet.note.path, path);
                onNotice(updated ? t("notes.renamedLinks", { n: updated }) : t("notes.renamed"));
              }}
              onFail={fail}
            />
          )}
        </Sheet>
      </NotesActionsContext.Provider>
    </PendingSavesContext.Provider>
  );
}

const fieldClass =
  "t-task h-12 w-full rounded-xl bg-bg px-4 font-normal outline-none placeholder:text-on-surface-muted focus:ring-accent";

function FieldLabel({ htmlFor, children }: { htmlFor: string; children: ReactNode }) {
  return (
    <label
      htmlFor={htmlFor}
      className="t-caption block pt-2 pb-2 tracking-wide text-on-surface-muted uppercase"
    >
      {children}
    </label>
  );
}

/** Вибір теки списком (нова нотатка): корінь + усі теки з відступом за глибиною. */
function FolderSelect({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange(v: string): void;
}) {
  const { t } = useI18n();
  const tree = useCommand<FolderNode>("notes.folder.list", {});
  const options = tree.data ? flattenFolders(tree.data) : [];
  const known = value === "" || options.some((o) => o.node.path === value);
  return (
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cn(fieldClass, "cursor-pointer")}
    >
      <option value="" className="bg-surface">
        {t("notes.vaultRoot")}
      </option>
      {!known && (
        <option value={value} className="bg-surface">
          {value}
        </option>
      )}
      {options.map(({ node, depth }) => (
        <option key={node.path} value={node.path} className="bg-surface">
          {`${"   ".repeat(depth)}${node.name}`}
        </option>
      ))}
    </select>
  );
}

function NewNoteForm({
  initial,
  onDone,
  onFail,
}: {
  initial: { folder: string; title: string };
  onDone(path: string): void;
  onFail(e: unknown): void;
}) {
  const { t } = useI18n();
  const { mutate } = useWorkspace();
  const [title, setTitle] = useState(initial.title);
  const [folder, setFolder] = useState(initial.folder);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const note = await mutate<NoteSummary>("notes.create", {
        folder,
        title: title.trim() || t("notes.untitled"),
      });
      onDone(note.path);
    } catch (err) {
      setBusy(false);
      onFail(err);
    }
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3 pb-2">
      <FieldLabel htmlFor="new-note-title">{t("notes.titleField")}</FieldLabel>
      <input
        id="new-note-title"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={t("notes.untitled")}
        // biome-ignore lint/a11y/noAutofocus: у шторці фокус одразу на назві, як у задачі
        autoFocus
        maxLength={180}
        className={fieldClass}
      />
      <FieldLabel htmlFor="new-note-folder">{t("notes.folderField")}</FieldLabel>
      <FolderSelect id="new-note-folder" value={folder} onChange={setFolder} />
      <ActionButton tone="accent" size="lg" type="submit" disabled={busy} className="mt-3">
        {t("notes.create")}
      </ActionButton>
    </form>
  );
}

function NewFolderForm({
  parent,
  onDone,
  onFail,
}: {
  parent: string;
  onDone(path: string): void;
  onFail(e: unknown): void;
}) {
  const { t } = useI18n();
  const { mutate } = useWorkspace();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    if (busy || !n) return;
    setBusy(true);
    try {
      const r = await mutate<{ path: string }>("notes.folder.create", {
        path: parent ? `${parent}/${n}` : n,
      });
      onDone(r.path);
    } catch (err) {
      setBusy(false);
      onFail(err);
    }
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3 pb-2">
      <p className="t-meta text-on-surface-muted">
        {t("notes.newFolderIn", { folder: parent || t("notes.vault") })}
      </p>
      <FieldLabel htmlFor="new-folder-name">{t("notes.folderName")}</FieldLabel>
      <input
        id="new-folder-name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        // biome-ignore lint/a11y/noAutofocus: у шторці фокус одразу на назві
        autoFocus
        maxLength={180}
        className={fieldClass}
      />
      <ActionButton
        tone="accent"
        size="lg"
        type="submit"
        disabled={busy || !name.trim()}
        className="mt-3"
      >
        {t("notes.createFolder")}
      </ActionButton>
    </form>
  );
}

function LinksHint({ note, children }: { note: NoteRef; children(n: number): string }) {
  const back = useCommand<Backlink[]>("notes.backlinks", { path: note.path }, { once: true });
  const n = back.data ? new Set(back.data.map((b) => b.path)).size : 0;
  if (!n) return null;
  return (
    <p className="t-meta flex items-start gap-2 pt-3 text-on-surface-variant">
      <span className="inline-flex pt-0.5 text-accent">
        <Icon name="link" size={16} />
      </span>
      {children(n)}
    </p>
  );
}

function MoveForm({
  note,
  onCancel,
  onDone,
  onFail,
}: {
  note: NoteRef;
  onCancel(): void;
  onDone(path: string, folder: string, updatedNotes: number): void;
  onFail(e: unknown): void;
}) {
  const { t } = useI18n();
  const { mutate } = useWorkspace();
  const tree = useCommand<FolderNode>("notes.folder.list", {});
  const current = folderOf(note.path);
  const [target, setTarget] = useState(current);
  const [creating, setCreating] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const move = async () => {
    if (busy || target === current) return;
    setBusy(true);
    try {
      const r = await mutate<{ path: string; updatedNotes: string[] }>("notes.move", {
        path: note.path,
        folder: target,
      });
      onDone(r.path, target, r.updatedNotes.length);
    } catch (e) {
      setBusy(false);
      onFail(e);
    }
  };
  const createFolder = async (e: FormEvent) => {
    e.preventDefault();
    const name = creating?.trim();
    if (!name || busy) return;
    setBusy(true);
    try {
      const r = await mutate<{ path: string }>("notes.folder.create", {
        path: target ? `${target}/${name}` : name,
      });
      setTarget(r.path);
      setCreating(null);
    } catch (err) {
      onFail(err);
    } finally {
      setBusy(false);
    }
  };

  let body: ReactNode;
  if (tree.status === "error") {
    body = <ErrorCard title={t("notes.treeError")} message={tree.message} onRetry={tree.retry} />;
  } else if (!tree.data) {
    body = (
      <div className="flex flex-col gap-2" aria-busy>
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-11" />
        ))}
      </div>
    );
  } else {
    body = (
      <div className="flex flex-col">
        <button
          type="button"
          onClick={() => setTarget("")}
          aria-current={target === "" ? "true" : undefined}
          className={cn(
            "flex min-h-11 items-center gap-3 rounded-xl pr-3 pl-11 text-left transition-state",
            target === "" ? "bg-accent-container" : "hover:bg-surface-high",
          )}
        >
          <Icon
            name="folder"
            size={20}
            className={target === "" ? "text-accent" : "text-on-surface-variant"}
          />
          <span className="t-task flex-1">
            {t("notes.vault")}{" "}
            <span className="font-normal text-on-surface-muted">{t("notes.root")}</span>
          </span>
          {target === "" && <Icon name="check" size={20} className="text-accent" />}
        </button>
        <FolderTree
          root={tree.data}
          selected={target}
          onSelect={setTarget}
          label={t("notes.moveTree")}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      {body}
      <LinksHint note={note}>
        {(n) => t("notes.moveHint", { link: `[[${note.title}]]`, n })}
      </LinksHint>
      {creating !== null && (
        <form onSubmit={createFolder} className="flex gap-2 pt-3">
          <input
            value={creating}
            onChange={(e) => setCreating(e.target.value)}
            aria-label={t("notes.folderNameIn", { folder: target || t("notes.vault") })}
            placeholder={t("notes.folderName")}
            // biome-ignore lint/a11y/noAutofocus: поле з'являється за натисканням «Нова папка»
            autoFocus
            maxLength={180}
            className={cn(fieldClass, "flex-1")}
          />
          <ActionButton type="submit" size="lg" disabled={busy || !creating.trim()}>
            {t("notes.createFolder")}
          </ActionButton>
        </form>
      )}
      <div className="sticky -bottom-4 mt-4 flex gap-2.5 bg-surface pt-3 pb-4">
        {creating === null ? (
          <ActionButton
            tone="outline"
            size="lg"
            icon="add"
            className="flex-1"
            onClick={() => setCreating("")}
          >
            {t("notes.newFolder")}
          </ActionButton>
        ) : (
          <ActionButton tone="outline" size="lg" className="flex-1" onClick={onCancel}>
            {t("common.cancel")}
          </ActionButton>
        )}
        <ActionButton
          tone="accent"
          size="lg"
          className="flex-[1.4]"
          disabled={busy || target === current}
          onClick={move}
        >
          {t("notes.moveHere")}
        </ActionButton>
      </div>
    </div>
  );
}

function RenameForm({
  note,
  onCancel,
  onDone,
  onFail,
}: {
  note: NoteRef;
  onCancel(): void;
  onDone(path: string, updatedNotes: number): void;
  onFail(e: unknown): void;
}) {
  const { t } = useI18n();
  const { mutate } = useWorkspace();
  const [title, setTitle] = useState(note.title);
  const [busy, setBusy] = useState(false);
  const trimmed = title.trim();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !trimmed || trimmed === note.title) return;
    setBusy(true);
    try {
      const r = await mutate<{ path: string; updatedNotes: string[] }>("notes.rename", {
        path: note.path,
        title: trimmed,
      });
      onDone(r.path, r.updatedNotes.length);
    } catch (err) {
      setBusy(false);
      onFail(err);
    }
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3 pb-2">
      <FieldLabel htmlFor="rename-note">{t("notes.titleField")}</FieldLabel>
      <input
        id="rename-note"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        // biome-ignore lint/a11y/noAutofocus: у шторці фокус одразу на назві
        autoFocus
        onFocus={(e) => e.currentTarget.select()}
        maxLength={180}
        className={fieldClass}
      />
      <LinksHint note={note}>
        {(n) => t("notes.renameHint", { link: `[[${note.title}]]`, n })}
      </LinksHint>
      <div className="mt-3 flex gap-2.5">
        <ActionButton tone="outline" size="lg" className="flex-1" onClick={onCancel}>
          {t("common.cancel")}
        </ActionButton>
        <ActionButton
          tone="accent"
          size="lg"
          type="submit"
          className="flex-[1.4]"
          disabled={busy || !trimmed || trimmed === note.title}
        >
          {t("notes.renameDo")}
        </ActionButton>
      </div>
    </form>
  );
}
