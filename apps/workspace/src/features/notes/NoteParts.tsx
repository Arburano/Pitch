import { type NoteDetail, type NoteSummary, NotesError } from "@study/notes-module";
import { cn, Icon, Sheet, Skeleton, useLayoutClass } from "@study/ui";
import type { TaskView } from "@study/workspace-module";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../../i18n";
import { Autosaver, type SaveStatus } from "../../shared/autosave";
import { errorMessage, ReadOnlyError, useCommand, useWorkspace } from "../../shared/data";
import { dueLabel, todayLocal } from "../../shared/format";
import {
  LinkedText,
  type MenuItem,
  type NoteRef,
  type NotesActions,
  useNotesActions,
  usePendingSaves,
} from "../../shared/notes";
import {
  changedLabel,
  crumbsOf,
  folderOf,
  linkKey,
  sizeLabel,
  titleOfPath,
} from "../../shared/notesFormat";
import { useTimerActions } from "../../shared/timerActions";
import { ActionButton, PriorityMark, SectionTitle, useTaskActions } from "../../shared/ui";
import { Markdown, type MarkdownHandlers, type WikiState } from "./Markdown";

const CodeEditor = lazy(() => import("./CodeEditor"));

/** Хлібні крихти: Vault › тека › … › `Назва.md` (останній — поточний, не кнопка). */
export function NoteCrumbs({ folder, file }: { folder: string; file?: string }) {
  const { t } = useI18n();
  const actions = useNotesActions();
  const items = [{ name: t("notes.vault"), path: "" }, ...crumbsOf(folder)];
  return (
    <nav aria-label={t("notes.breadcrumbs")} className="min-w-0">
      <ol className="t-meta flex min-w-0 items-center gap-1 font-normal text-on-surface-muted">
        {items.map((c, i) => {
          const last = !file && i === items.length - 1;
          return (
            <li key={c.path || "root"} className="flex min-w-0 items-center gap-1">
              {i > 0 && <Icon name="chevron_right" size={16} className="shrink-0" />}
              {last ? (
                <span aria-current="page" className="truncate font-medium text-on-surface">
                  {c.name}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => actions.openFolder(c.path)}
                  className="-my-2 min-h-9 truncate py-2 transition-state hover:text-on-surface touch:min-h-11"
                >
                  {c.name}
                </button>
              )}
            </li>
          );
        })}
        {file && (
          <li className="flex min-w-0 items-center gap-1">
            <Icon name="chevron_right" size={16} className="shrink-0" />
            <span aria-current="page" className="truncate font-medium text-on-surface">
              {file}
            </span>
          </li>
        )}
      </ol>
    </nav>
  );
}

/** Пункти меню «⋯» нотатки. */
export function noteMenuItems(
  note: NoteRef,
  actions: NotesActions,
  t: ReturnType<typeof useI18n>["t"],
  extra: MenuItem[] = [],
): MenuItem[] {
  return [
    {
      icon: "keep",
      label: t(note.pinned ? "notes.unpin" : "notes.pin"),
      onSelect: () => actions.togglePin(note),
    },
    { icon: "drive_file_move", label: t("notes.move"), onSelect: () => actions.move(note) },
    { icon: "edit", label: t("notes.rename"), onSelect: () => actions.rename(note) },
    { icon: "link", label: t("notes.copyLink"), onSelect: () => actions.copyLink(note) },
    ...extra,
    {
      icon: "delete",
      label: t("notes.delete"),
      danger: true,
      onSelect: () => actions.remove(note),
    },
  ];
}

/** Обробники markdown: стан посилань із `notes.get`, переходи, теги → пошук. */
function useMarkdownHandlers(note: NoteDetail, onAmbiguous: (candidates: string[]) => void) {
  const { t } = useI18n();
  const actions = useNotesActions();
  return useMemo<MarkdownHandlers>(() => {
    const byTarget = new Map(note.links.map((l) => [linkKey(l.target), l]));
    const state = (target: string): WikiState => {
      const l = byTarget.get(linkKey(target));
      if (!l?.resolved) return "broken";
      return l.ambiguous ? "ambiguous" : "ok";
    };
    return {
      linkState: state,
      onWiki: (target) => {
        const l = byTarget.get(linkKey(target));
        if (l?.resolved && l.ambiguous) onAmbiguous(l.candidates);
        else if (l?.resolved) actions.openNote(l.resolved);
        else {
          // Немає такої нотатки — запропонувати створити (тека джерела або шлях із посилання).
          const clean = target.replace(/^\/+/, "");
          const slash = clean.lastIndexOf("/");
          actions.newNote(
            slash < 0 ? note.folder : clean.slice(0, slash),
            slash < 0 ? clean : clean.slice(slash + 1),
          );
        }
      },
      onTag: (tag) => actions.search({ tag }),
      labels: {
        ambiguous: t("notes.linkAmbiguous"),
        broken: t("notes.linkBroken"),
        tag: t("notes.tagSearch"),
        external: t("notes.externalLink"),
        done: t("notes.checkDone"),
        todo: t("notes.checkTodo"),
      },
    };
  }, [note, actions, t, onAmbiguous]);
}

/** Тег-чип: тап — пошук за тегом. */
export function TagChip({ tag }: { tag: string }) {
  const { t } = useI18n();
  const actions = useNotesActions();
  return (
    <button
      type="button"
      onClick={() => actions.search({ tag })}
      aria-label={`${t("notes.tagSearch")} #${tag}`}
      className="t-meta inline-flex h-8 items-center rounded-full bg-surface-high px-3 text-on-surface-variant transition-state hover:text-on-surface touch:h-11"
    >
      <span className="text-accent">#</span>
      {tag}
    </button>
  );
}

/** Читання нотатки: назва, теги, метадані, неоднозначні посилання, markdown. */
export function NoteReader({ note, crumbs }: { note: NoteDetail; crumbs?: boolean }) {
  const { t, locale } = useI18n();
  const [candidates, setCandidates] = useState<string[] | null>(null);
  const handlers = useMarkdownHandlers(note, setCandidates);
  return (
    <article className="flex min-w-0 flex-col gap-3">
      {crumbs && <NoteCrumbs folder={note.folder} file={`${note.title}.md`} />}
      <h1 className="t-screen break-words">{note.title}</h1>
      {note.tags.length > 0 && (
        <ul aria-label={t("notes.tags")} className="flex flex-wrap gap-2">
          {note.tags.map((tag) => (
            <li key={tag}>
              <TagChip tag={tag} />
            </li>
          ))}
        </ul>
      )}
      <p className="t-meta font-normal text-on-surface-muted">
        {changedLabel(note.updated, locale, t)} · {sizeLabel(note.size, locale, t)} · .md
      </p>
      {note.ambiguousLinks.length > 0 && (
        <p className="t-meta flex items-start gap-2 rounded-xl bg-surface p-3 text-on-surface-variant">
          <Icon name="help" size={18} className="shrink-0 text-on-surface-muted" />
          {t("notes.ambiguousBanner", { n: note.ambiguousLinks.length })}
        </p>
      )}
      {note.frontMatterInvalid && (
        <p className="t-meta flex items-start gap-2 rounded-xl bg-surface p-3 text-on-surface-variant">
          <Icon name="warning" size={18} className="shrink-0 text-danger" />
          {t("notes.frontMatterInvalid")}
        </p>
      )}
      {note.body.trim() ? (
        <Markdown source={note.body} handlers={handlers} />
      ) : (
        <p className="t-body py-4 text-on-surface-muted">{t("notes.emptyBody")}</p>
      )}
      <AmbiguousSheet candidates={candidates} onClose={() => setCandidates(null)} />
    </article>
  );
}

/** Кілька нотаток з тією ж назвою — вибрати, яку відкрити. */
function AmbiguousSheet({ candidates, onClose }: { candidates: string[] | null; onClose(): void }) {
  const { t } = useI18n();
  const actions = useNotesActions();
  return (
    <Sheet
      open={candidates !== null}
      onOpenChange={(o) => !o && onClose()}
      title={t("notes.ambiguousTitle")}
      description={t("notes.ambiguousText")}
      closeLabel={t("common.close")}
    >
      <ul className="flex flex-col">
        {candidates?.map((p) => (
          <li key={p}>
            <button
              type="button"
              onClick={() => {
                onClose();
                actions.openNote(p);
              }}
              className="flex min-h-12 w-full items-center gap-3 rounded-xl px-2 text-left transition-state hover:bg-surface-high"
            >
              <Icon name="description" size={20} className="text-accent" />
              <span className="flex min-w-0 flex-col">
                <span className="t-task truncate">{titleOfPath(p)}</span>
                <span className="t-meta truncate font-normal text-on-surface-muted">
                  {folderOf(p) || t("notes.vault")}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

/** Зворотні посилання з контекстом. */
export function BacklinksSection({ note, compact }: { note: NoteDetail; compact?: boolean }) {
  const { t } = useI18n();
  const actions = useNotesActions();
  return (
    <section aria-label={t("notes.backlinks")}>
      <SectionTitle title={t("notes.backlinks")} count={note.backlinks.length} />
      {note.backlinks.length === 0 ? (
        <p className="t-meta py-2 font-normal text-on-surface-muted">{t("notes.noBacklinks")}</p>
      ) : (
        <ul className="-mx-2 flex flex-col">
          {note.backlinks.map((b) => (
            <li key={`${b.path}:${b.context}`}>
              <button
                type="button"
                onClick={() => actions.openNote(b.path)}
                className="flex w-full items-start gap-3 rounded-xl px-2 py-2.5 text-left transition-state hover:bg-surface"
              >
                {!compact && (
                  <Icon name="description" size={20} className="shrink-0 text-on-surface-muted" />
                )}
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="flex min-w-0 items-baseline gap-2">
                    <span className="t-label truncate">{b.title}</span>
                    <span className="t-caption truncate text-on-surface-muted">{b.folder}</span>
                  </span>
                  <span className="t-meta line-clamp-2 font-normal text-on-surface-variant">
                    <LinkedText text={b.context} />
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Вихідні посилання (ПК, бічна колонка). */
export function OutgoingSection({ note }: { note: NoteDetail }) {
  const { t } = useI18n();
  const actions = useNotesActions();
  const seen = new Set<string>();
  const links = note.links.filter((l) => {
    const k = l.resolved ?? `?${linkKey(l.target)}`;
    if (seen.has(k) || l.target === "") return false;
    seen.add(k);
    return true;
  });
  return (
    <section aria-label={t("notes.outgoing")}>
      <SectionTitle title={t("notes.outgoing")} count={links.length} />
      <ul className="-mx-2 flex flex-col">
        {links.map((l) => (
          <li key={l.resolved ?? l.target}>
            <button
              type="button"
              disabled={!l.resolved}
              onClick={() => l.resolved && actions.openNote(l.resolved)}
              className="flex w-full flex-col rounded-xl px-2 py-2 text-left transition-state enabled:hover:bg-surface"
            >
              <span className={cn("t-label", !l.resolved && "text-on-surface-muted line-through")}>
                {l.resolved ? titleOfPath(l.resolved) : l.target}
              </span>
              <span className="t-caption text-on-surface-muted">
                {l.resolved
                  ? (folderOf(l.resolved) || t("notes.vault")) +
                    (l.ambiguous ? ` · ${t("notes.linkAmbiguousShort")}` : "")
                  : t("notes.linkBroken")}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Структура (заголовки) — ПК. */
export function StructureSection({ note }: { note: NoteDetail }) {
  const { t } = useI18n();
  if (!note.headings.length) return null;
  const min = Math.min(...note.headings.map((h) => h.level));
  return (
    <section aria-label={t("notes.structure")}>
      <SectionTitle title={t("notes.structure")} />
      <ul className="flex flex-col gap-1">
        {note.headings.map((h) => (
          <li
            key={`${h.line}`}
            style={{ paddingLeft: `calc(${h.level - min} * var(--s-4))` }}
            className="t-label font-normal text-on-surface-variant"
          >
            {h.text}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Задачі, що посилаються на нотатку (`links_json`, `kind: note`). */
export function RelatedTasksSection({ note }: { note: NoteDetail }) {
  const { t, locale } = useI18n();
  const tasks = useCommand<TaskView[]>("ws.task.list", { open: true });
  const taskActions = useTaskActions();
  const related =
    tasks.data?.filter((x) => x.links.some((l) => l.kind === "note" && l.ref === note.path)) ?? [];
  if (!tasks.data || related.length === 0) return null;
  const today = todayLocal();
  return (
    <section aria-label={t("notes.relatedTasks")}>
      <SectionTitle title={t("notes.relatedTasks")} count={related.length} />
      <ul className="-mx-2 flex flex-col">
        {related.map((x) => (
          <li key={x.id}>
            <button
              type="button"
              onClick={() => taskActions.open(x.id)}
              className="flex w-full items-start gap-3 rounded-xl px-2 py-2.5 text-left transition-state hover:bg-surface"
            >
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="t-label">{x.title}</span>
                <span className="t-caption text-on-surface-muted">
                  {x.dueLocalDate
                    ? dueLabel(x.dueLocalDate, x.dueLocalTime, today, locale, t)
                    : t("date.none")}
                </span>
              </span>
              <PriorityMark priority={x.priority} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export type { SaveStatus };

/**
 * Автозбереження тіла нотатки (`shared/autosave.ts`: записи строго по черзі, кожен із `updated`
 * попереднього): через 800 мс після зміни, примусово — `flush()` (вихід з редагування, Ctrl+S,
 * розмонтування, перед перейменуванням / переміщенням / видаленням). Редактор реєструється в
 * `NotesProvider`, щоб дії з нотаткою спершу дочекались запису.
 */
export function useAutosave(path: string, initialBase: string | null) {
  const { mutate } = useWorkspace();
  const pending = usePendingSaves();
  const [status, setStatus] = useState<SaveStatus>("saved");
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  const [saver] = useState(
    () =>
      new Autosaver({
        base: initialBase,
        save: async (body, baseUpdated) => {
          const r = await mutate<NoteSummary>("notes.update", {
            path,
            body,
            ...(baseUpdated === undefined ? {} : { baseUpdated }),
          });
          return r.updated;
        },
        isConflict: (e) => e instanceof NotesError && e.code === "conflict",
        onStatus: (s, e) => {
          if (s === "error" || s === "conflict")
            console.error("workspace: saving the note failed", e);
          if (!alive.current) return;
          setStatus(s);
          setError(e && !(e instanceof ReadOnlyError) ? errorMessage(e) : null);
        },
      }),
  );

  useEffect(() => {
    alive.current = true;
    const unregister = pending.register(path, () => saver.flush());
    const onHide = () => void saver.flush();
    addEventListener("pagehide", onHide);
    return () => {
      alive.current = false;
      unregister();
      removeEventListener("pagehide", onHide);
      void saver.flush();
    };
  }, [saver, path, pending]);

  return {
    status,
    error,
    change: useCallback((text: string) => saver.change(text), [saver]),
    flush: useCallback(() => saver.flush(), [saver]),
    overwrite: useCallback(() => void saver.overwrite(), [saver]),
    retry: useCallback(() => void saver.flush(), [saver]),
  };
}

/** Рядок стану збереження: «Редагування · збережено». */
export function saveLabel(status: SaveStatus, t: ReturnType<typeof useI18n>["t"]): string {
  return t(`notes.save.${status}` as "notes.save.saved");
}

/**
 * Редактор нотатки: CodeMirror (окремий чанк) з автозбереженням і станом.
 * `toolbar`: зверху (ПК) або над клавіатурою (дотик).
 */
export function NoteEditPane({
  note,
  save,
}: {
  note: NoteDetail;
  save: ReturnType<typeof useAutosave>;
}) {
  const { t } = useI18n();
  const layout = useLayoutClass();
  const all = useCommand<NoteSummary[]>("notes.list", { recursive: true, sort: "title" });
  const titles = useMemo(
    () => (all.data ?? []).map((n) => ({ title: n.title, folder: n.folder })),
    [all.data],
  );
  const touch = layout !== "expanded";
  const timer = useTimerActions();
  // Без клавіатури панель стоїть над нижньою навігацією (і міні-панеллю таймера).
  const offset =
    layout !== "compact"
      ? "0px"
      : timer.current
        ? "calc(var(--shell-bottomnav-h) + var(--ws-minibar))"
        : "var(--shell-bottomnav-h)";
  return (
    <div className="flex flex-col gap-3">
      {(save.status === "conflict" || save.status === "error") && (
        <ConflictBar
          status={save.status}
          message={save.error}
          onOverwrite={save.overwrite}
          onRetry={save.retry}
        />
      )}
      <Suspense
        fallback={
          <div className="flex flex-col gap-2" aria-busy>
            <Skeleton className="h-10" />
            <Skeleton className="h-64" />
          </div>
        }
      >
        <CodeEditor
          initial={note.body}
          onChange={save.change}
          onSaveNow={() => void save.flush()}
          notes={titles}
          toolbar={touch ? "bottom" : "top"}
          bottomOffset={offset}
          leftOffset={layout === "compact" ? "0px" : "calc(var(--shell-rail-w) + var(--safe-left))"}
          autoFocus
          labels={{
            editor: t("notes.editorLabel", { title: note.title }),
            toolbar: t("notes.toolbar"),
            heading: t("notes.tool.heading"),
            bold: t("notes.tool.bold"),
            italic: t("notes.tool.italic"),
            list: t("notes.tool.list"),
            checkbox: t("notes.tool.checkbox"),
            wikilink: t("notes.tool.wikilink"),
            code: t("notes.tool.code"),
            link: t("notes.tool.link"),
            placeholder: t("notes.editorPlaceholder"),
          }}
        />
      </Suspense>
    </div>
  );
}

function ConflictBar({
  status,
  message,
  onOverwrite,
  onRetry,
}: {
  status: "conflict" | "error";
  message: string | null;
  onOverwrite(): void;
  onRetry(): void;
}) {
  const { t } = useI18n();
  return (
    <div role="alert" className="flex flex-col gap-2 rounded-xl bg-surface p-3">
      <p className="t-label text-danger">
        {status === "conflict" ? t("notes.conflict") : t("notes.saveError")}
      </p>
      {message && <p className="t-meta break-words text-on-surface-variant">{message}</p>}
      {status === "error" && (
        <div>
          <ActionButton icon="refresh" onClick={onRetry}>
            {t("common.retry")}
          </ActionButton>
        </div>
      )}
      {status === "conflict" && (
        <div className="flex flex-wrap gap-2">
          <ActionButton onClick={onOverwrite}>{t("notes.conflictOverwrite")}</ActionButton>
          <ActionButton tone="outline" onClick={() => location.reload()}>
            {t("notes.conflictReload")}
          </ActionButton>
        </div>
      )}
    </div>
  );
}

/** Перегляд / Редагувати. */
export function ModeSwitch({
  editing,
  onChange,
  block,
}: {
  editing: boolean;
  onChange(edit: boolean): void;
  block?: boolean;
}) {
  const { t } = useI18n();
  const options = [
    { edit: false, label: t("notes.view") },
    { edit: true, label: t("notes.edit") },
  ];
  return (
    <div
      role="radiogroup"
      aria-label={t("notes.mode")}
      className={cn("inline-flex gap-1 rounded-xl bg-surface p-1", block && "flex w-full")}
    >
      {options.map((o) => (
        // biome-ignore lint/a11y/useSemanticElements: сегментований перемикач, стан через aria-checked
        <button
          key={o.label}
          type="button"
          role="radio"
          aria-checked={editing === o.edit}
          onClick={() => onChange(o.edit)}
          className={cn(
            "t-label h-9 rounded-lg px-4 transition-state touch:h-11",
            block && "flex-1",
            editing === o.edit
              ? "bg-surface-highest text-on-surface"
              : "text-on-surface-variant hover:text-on-surface",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Скелет нотатки. */
export function NoteSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-busy>
      <Skeleton className="h-4 w-48" />
      <Skeleton className="h-9 w-2/3" />
      <Skeleton className="h-8 w-56 rounded-full" />
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-5" />
      ))}
      <Skeleton className="h-32 rounded-2xl" />
    </div>
  );
}

/** Нотатку не знайдено (перейменована, переміщена, видалена) — помилка з виходом. */
export function NoteMissing({ message, onRetry }: { message: string; onRetry(): void }) {
  const { t } = useI18n();
  const actions = useNotesActions();
  return (
    <div role="alert" className="flex flex-col items-start gap-3 rounded-xl bg-surface p-4">
      <p className="t-title">{t("notes.notFound")}</p>
      <p className="t-body break-words text-on-surface-variant">{message}</p>
      <div className="flex flex-wrap gap-2">
        <ActionButton icon="refresh" onClick={onRetry}>
          {t("common.retry")}
        </ActionButton>
        <ActionButton tone="outline" icon="folder" onClick={() => actions.openFolder("")}>
          {t("notes.toVault")}
        </ActionButton>
      </div>
    </div>
  );
}
