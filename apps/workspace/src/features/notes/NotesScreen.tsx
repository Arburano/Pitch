import type {
  FolderNode,
  NoteDetail,
  NoteSort,
  NoteSummary,
  SearchHit,
  SearchResult,
  TrashEntry,
} from "@study/notes-module";
import { cn, Icon, IconButton, ScreenShell, Skeleton, useLayoutClass } from "@study/ui";
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { goNotes, type NotesView } from "../../app/route";
import { useI18n } from "../../i18n";
import { errorMessage, useCommand, useWorkspace } from "../../shared/data";
import {
  FolderTree,
  Highlight,
  MenuButton,
  NoteRow,
  SearchField,
  useNotesActions,
  usePendingSaves,
} from "../../shared/notes";
import {
  findFolder,
  flattenFolders,
  folderOf,
  loadRecentSearches,
  noteDate,
  pushRecent,
  saveRecentSearches,
} from "../../shared/notesFormat";
import { ActionButton, Empty, ErrorCard, HeaderAdd, SectionTitle } from "../../shared/ui";
import { FolderContents, SortSelect } from "./FolderContents";
import {
  BacklinksSection,
  ModeSwitch,
  NoteCrumbs,
  NoteEditPane,
  NoteMissing,
  NoteReader,
  NoteSkeleton,
  noteMenuItems,
  OutgoingSection,
  RelatedTasksSection,
  StructureSection,
  saveLabel,
  useAutosave,
} from "./NoteParts";
import { INBOX_FOLDER } from "./NotesSheets";

/**
 * Вкладка «Нотатки» (макети 6–11, D3). Телефон і планшет — по одному екрану на маршрут;
 * ПК — три панелі: дерево тек у рейці (Shell), список теки / пошук, нотатка з бічною колонкою.
 */
export function NotesScreen({ view }: { view?: NotesView }) {
  const layout = useLayoutClass();
  // Ctrl+K — пошук (ПК і клавіатура).
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        goNotes({ view: "search" });
      }
    };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, []);
  if (layout === "expanded") return <NotesDesktop view={view} />;
  switch (view?.view) {
    case "folder":
      return <FolderScreen key={view.folder} folder={view.folder} />;
    case "note":
      return view.edit ? (
        <NoteEditScreen key={`e:${view.path}`} path={view.path} />
      ) : (
        <NoteViewScreen key={`v:${view.path}`} path={view.path} />
      );
    case "search":
      return <SearchScreen key={`${view.q ?? ""}#${view.tag ?? ""}`} initial={view} />;
    case "trash":
      return <TrashScreen />;
    default:
      return <NotesHome />;
  }
}

function BackButton({ onClick }: { onClick(): void }) {
  const { t } = useI18n();
  return <IconButton icon="arrow_back" label={t("common.back")} onClick={onClick} />;
}

const backToFolder = (folder: string) => goNotes(folder ? { view: "folder", folder } : undefined);

// ---------- Домівка (6) ----------

function useVaultMenu(folder: string) {
  const { t } = useI18n();
  const actions = useNotesActions();
  return [
    {
      icon: "edit_note",
      label: t("notes.new"),
      onSelect: () => actions.newNote(folder || undefined),
    },
    {
      icon: "create_new_folder",
      label: t("notes.newFolder"),
      onSelect: () => actions.newFolder(folder),
    },
    { icon: "delete", label: t("notes.trash"), onSelect: () => goNotes({ view: "trash" }) },
  ];
}

/** Закріплені (плитки) і Нещодавні. */
function HomeLists({ tiles }: { tiles: boolean }) {
  const { t } = useI18n();
  const actions = useNotesActions();
  const pinned = useCommand<NoteSummary[]>("notes.list", {
    recursive: true,
    pinned: true,
    sort: "title",
  });
  const recent = useCommand<NoteSummary[]>("notes.recent", { limit: 5 });
  const failed = [pinned, recent].find((q) => q.status === "error");
  if (failed?.status === "error") {
    return (
      <ErrorCard title={t("notes.listError")} message={failed.message} onRetry={failed.retry} />
    );
  }
  if (!pinned.data || !recent.data) {
    return (
      <div className="flex flex-col gap-3 pt-4" aria-busy>
        <Skeleton className="h-16 rounded-xl" />
        <Skeleton className="h-11" />
        <Skeleton className="h-11" />
      </div>
    );
  }
  return (
    <>
      {pinned.data.length > 0 && (
        <section aria-label={t("notes.pinnedTitle")}>
          <SectionTitle title={t("notes.pinnedTitle")} count={pinned.data.length} />
          {tiles ? (
            <ul className="grid grid-cols-2 gap-2.5">
              {pinned.data.map((n) => (
                <li key={n.path}>
                  <button
                    type="button"
                    onClick={() => actions.openNote(n.path)}
                    className="flex min-h-18 w-full flex-col gap-0.5 rounded-2xl bg-surface px-4 py-3.5 text-left transition-state hover:bg-surface-high"
                  >
                    <span className="flex items-start justify-between gap-2">
                      <span className="t-label truncate font-semibold">{n.title}</span>
                      <Icon name="keep" size={16} filled className="shrink-0 text-accent" />
                    </span>
                    <span className="t-meta truncate font-normal text-on-surface-muted">
                      {n.folder || t("notes.vault")}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <ul className="-mx-3 flex flex-col">
              {pinned.data.map((n) => (
                <NoteRow key={n.path} note={n} compact folderLabel />
              ))}
            </ul>
          )}
        </section>
      )}
      <section aria-label={t("notes.recent")}>
        <SectionTitle title={t("notes.recent")} />
        {recent.data.length === 0 ? (
          <p className="t-meta py-2 font-normal text-on-surface-muted">{t("notes.noRecent")}</p>
        ) : (
          <ul className="-mx-3 flex flex-col">
            {recent.data.map((n) => (
              <NoteRow key={n.path} note={n} compact folderLabel />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function NotesHome() {
  const { t } = useI18n();
  const layout = useLayoutClass();
  const actions = useNotesActions();
  const tree = useCommand<FolderNode>("notes.folder.list", {});
  const menu = useVaultMenu("");
  const total = tree.data?.total;
  let folders: ReactNode;
  if (tree.status === "error") {
    folders = (
      <ErrorCard title={t("notes.vaultError")} message={tree.message} onRetry={tree.retry} />
    );
  } else if (!tree.data) {
    folders = (
      <div className="flex flex-col gap-2" aria-busy>
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-11" />
        ))}
      </div>
    );
  } else if (tree.data.total === 0 && tree.data.children.length === 0) {
    folders = (
      <Empty
        icon="note_stack"
        title={t("notes.vaultEmpty")}
        text={t("notes.vaultEmptyText")}
        action={
          <ActionButton tone="accent" icon="add" onClick={() => actions.newNote()}>
            {t("notes.new")}
          </ActionButton>
        }
      />
    );
  } else {
    folders = (
      <FolderTree
        root={tree.data}
        onSelect={(p) => actions.openFolder(p)}
        withNotes
        initiallyOpen={tree.data.children[0] ? [tree.data.children[0].path] : []}
        label={t("notes.folders")}
      />
    );
  }
  const search = <SearchField onOpen={() => actions.search()} total={total} />;
  const landscape = layout === "compact-landscape" || layout === "medium";
  return (
    <ScreenShell
      header={{
        title: t("notes.title"),
        large: true,
        plain: true,
        actions: (
          <>
            <MenuButton label={t("notes.more")} items={menu} />
            <HeaderAdd label={t("notes.new")} onClick={() => actions.newNote(INBOX_FOLDER)} />
          </>
        ),
      }}
      primary={
        landscape ? (
          <div className="grid grid-cols-2 items-start gap-6 pb-4">
            <div className="flex flex-col gap-1">
              {search}
              <HomeLists tiles={false} />
            </div>
            <section aria-label={t("notes.folders")}>
              <SectionTitle title={t("notes.folders")} className="pt-1" />
              {folders}
            </section>
          </div>
        ) : (
          <div className="flex flex-col gap-1 pb-4">
            {search}
            <HomeLists tiles />
            <section aria-label={t("notes.folders")}>
              <SectionTitle title={t("notes.folders")} />
              <div className="-mx-3">{folders}</div>
            </section>
          </div>
        )
      }
    />
  );
}

// ---------- Папка (7) ----------

function FolderScreen({ folder }: { folder: string }) {
  const { t } = useI18n();
  const actions = useNotesActions();
  const [sort, setSort] = useState<NoteSort>("updated");
  const menu = useVaultMenu(folder);
  const name = folder.split("/").pop() ?? folder;
  return (
    <ScreenShell
      header={{
        title: name,
        back: <BackButton onClick={() => backToFolder(folderOf(folder))} />,
        actions: (
          <>
            <IconButton icon="search" label={t("notes.search")} onClick={() => actions.search()} />
            <MenuButton label={t("notes.more")} items={menu} />
            <HeaderAdd label={t("notes.new")} onClick={() => actions.newNote(folder)} />
          </>
        ),
      }}
      primary={
        <div className="flex flex-col gap-2 pb-4">
          <NoteCrumbs folder={folder} />
          <SortSelect value={sort} onChange={setSort} />
          <FolderContents folder={folder} sort={sort} />
        </div>
      }
    />
  );
}

// ---------- Пошук (8) ----------

type Since = "any" | "day" | "week" | "month";
const SINCE_DAYS: Record<Exclude<Since, "any">, number> = { day: 1, week: 7, month: 30 };

function sinceIso(since: Since): string | undefined {
  if (since === "any") return undefined;
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - (SINCE_DAYS[since] - 1));
  return d.toISOString();
}

/** Чип-фільтр із нативним списком (доступний і на дотик). */
function FilterChip({
  icon,
  label,
  value,
  active,
  onChange,
  children,
}: {
  icon: string;
  label: string;
  value: string;
  active: boolean;
  onChange(v: string): void;
  children: ReactNode;
}) {
  return (
    <label
      className={cn(
        "t-meta relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full pr-7 pl-3 transition-state touch:h-11",
        active ? "bg-accent-container text-accent" : "bg-surface-high text-on-surface-variant",
      )}
    >
      <Icon name={icon} size={16} />
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="max-w-36 cursor-pointer appearance-none truncate bg-transparent outline-none"
      >
        {children}
      </select>
      <span className="pointer-events-none absolute right-2 inline-flex">
        <Icon name="expand_more" size={16} />
      </span>
    </label>
  );
}

/** Пошук: поле, фільтри Папка · Тег · Змінено, нещодавні, результати за теками. */
function SearchPanel({
  initial,
  embedded,
}: {
  initial: { q?: string; tag?: string };
  embedded?: boolean;
}) {
  const { t, locale } = useI18n();
  const actions = useNotesActions();
  const [q, setQ] = useState(initial.q ?? "");
  const [debounced, setDebounced] = useState(q);
  const [folder, setFolder] = useState("");
  const [tag, setTag] = useState(initial.tag ?? "");
  const [since, setSince] = useState<Since>("any");
  const [recent, setRecent] = useState(() => loadRecentSearches(globalThis.localStorage));
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(q), 200);
    return () => clearTimeout(timer);
  }, [q]);
  const tree = useCommand<FolderNode>("notes.folder.list", {});
  const tags = useCommand<Array<{ tag: string; count: number }>>("notes.tags", {});
  const active = Boolean(debounced.trim() || folder || tag || since !== "any");
  const input_ = useMemo(
    () => ({
      query: debounced,
      limit: 50,
      ...(folder ? { folder } : {}),
      ...(tag ? { tag } : {}),
      ...(since !== "any" ? { since: sinceIso(since) } : {}),
    }),
    [debounced, folder, tag, since],
  );
  const results = useCommand<SearchResult>("notes.search", input_, {
    keepPrevious: true,
    skip: !active,
  });
  const remember = (text: string) => {
    const next = pushRecent(recent, text);
    setRecent(next);
    saveRecentSearches(globalThis.localStorage, next);
  };
  const open = (hit: SearchHit) => {
    if (debounced.trim()) remember(debounced);
    actions.openNote(hit.path);
  };
  const groups = useMemo(() => {
    const map = new Map<string, SearchHit[]>();
    for (const h of results.data?.hits ?? []) {
      const list = map.get(h.folder) ?? [];
      list.push(h);
      map.set(h.folder, list);
    }
    return [...map];
  }, [results.data]);
  const inbox = tree.data ? findFolder(tree.data, INBOX_FOLDER) : null;

  const field = (
    <div className="flex items-center gap-2">
      <label
        htmlFor={inputId}
        className="flex h-12 min-w-0 flex-1 items-center gap-3 rounded-full bg-surface px-4 ring-accent"
      >
        <Icon name="search" size={20} className="text-on-surface-muted" />
        <span className="sr-only">{t("notes.search")}</span>
        <input
          ref={input}
          id={inputId}
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") remember(q);
            if (e.key === "Escape" && !embedded) goNotes();
          }}
          // biome-ignore lint/a11y/noAutofocus: екран пошуку відкривається, щоб одразу писати
          autoFocus
          enterKeyHint="search"
          placeholder={t("notes.searchPlaceholder")}
          className="t-task min-w-0 flex-1 bg-transparent font-normal outline-none placeholder:text-on-surface-muted [&::-webkit-search-cancel-button]:hidden"
        />
        {q && (
          <button
            type="button"
            onClick={() => {
              setQ("");
              input.current?.focus();
            }}
            aria-label={t("notes.clearQuery")}
            className="-mr-2 flex size-9 items-center justify-center rounded-full text-on-surface-muted hover:text-on-surface touch:size-11"
          >
            <Icon name="close" size={20} />
          </button>
        )}
      </label>
      <button
        type="button"
        onClick={() => goNotes()}
        className="t-label h-11 shrink-0 px-1 font-semibold text-accent"
      >
        {t("common.cancel")}
      </button>
    </div>
  );

  const filters = (
    <fieldset
      aria-label={t("notes.filters")}
      className="fade-x-end -mx-4 flex min-w-0 gap-2 overflow-x-auto px-4 pr-8 [scrollbar-width:none] expanded:mx-0 expanded:flex-wrap expanded:px-0 expanded:[mask-image:none]"
    >
      <FilterChip
        icon="folder"
        label={t("notes.filterFolder")}
        value={folder}
        active={folder !== ""}
        onChange={setFolder}
      >
        <option value="" className="bg-surface text-on-surface">
          {t("notes.filterFolder")}
        </option>
        {(tree.data ? flattenFolders(tree.data) : []).map(({ node, depth }) => (
          <option key={node.path} value={node.path} className="bg-surface text-on-surface">
            {`${"  ".repeat(depth)}${node.name}`}
          </option>
        ))}
      </FilterChip>
      <FilterChip
        icon="sell"
        label={t("notes.filterTag")}
        value={tag}
        active={tag !== ""}
        onChange={setTag}
      >
        <option value="" className="bg-surface text-on-surface">
          {t("notes.filterTag")}
        </option>
        {tag && !tags.data?.some((x) => x.tag === tag) && (
          <option value={tag} className="bg-surface text-on-surface">
            #{tag}
          </option>
        )}
        {tags.data?.map((x) => (
          <option key={x.tag} value={x.tag} className="bg-surface text-on-surface">
            #{x.tag}
          </option>
        ))}
      </FilterChip>
      <FilterChip
        icon="schedule"
        label={t("notes.filterChanged")}
        value={since}
        active={since !== "any"}
        onChange={(v) => setSince(v as Since)}
      >
        {(["any", "day", "week", "month"] as const).map((s) => (
          <option key={s} value={s} className="bg-surface text-on-surface">
            {t(`notes.since.${s}`)}
          </option>
        ))}
      </FilterChip>
    </fieldset>
  );

  let body: ReactNode;
  if (!active) {
    body = (
      <div className="flex flex-col">
        {recent.length > 0 && (
          <section aria-label={t("notes.recentSearches")}>
            <SectionTitle
              title={t("notes.recentSearches")}
              action={
                <button
                  type="button"
                  onClick={() => {
                    setRecent([]);
                    saveRecentSearches(globalThis.localStorage, []);
                  }}
                  className="t-label -my-2 min-h-9 font-semibold text-accent touch:min-h-11"
                >
                  {t("notes.clear")}
                </button>
              }
            />
            <ul className="-mx-3 flex flex-col">
              {recent.map((r) => (
                <li key={r}>
                  <button
                    type="button"
                    onClick={() => {
                      setQ(r);
                      setDebounced(r);
                    }}
                    className="flex min-h-12 w-full items-center gap-3.5 rounded-xl px-3 text-left transition-state hover:bg-surface"
                  >
                    <Icon name="history" size={20} className="text-on-surface-muted" />
                    <span className="t-task min-w-0 flex-1 truncate font-normal">{r}</span>
                    <Icon name="chevron_right" size={18} className="text-on-surface-muted" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {tags.data && tags.data.length > 0 && (
          <section aria-label={t("notes.tagsTitle")}>
            <SectionTitle title={t("notes.tagsTitle")} />
            <ul className="flex flex-wrap gap-2">
              {tags.data.slice(0, 12).map((x) => (
                <li key={x.tag}>
                  <button
                    type="button"
                    onClick={() => setTag(x.tag)}
                    className="t-label inline-flex h-9 items-center gap-1.5 rounded-full bg-surface-high px-3 font-normal transition-state hover:bg-surface-highest touch:h-11"
                  >
                    <Icon name="sell" size={16} className="text-on-surface-muted" />
                    {x.tag}
                    <span className="t-meta text-on-surface-muted">{x.count}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section aria-label={t("notes.quickFilters")}>
          <SectionTitle title={t("notes.quickFilters")} />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSince("day")}
              className="t-label inline-flex h-9 items-center gap-1.5 rounded-full bg-surface-high px-3 font-normal transition-state hover:bg-surface-highest touch:h-11"
            >
              <Icon name="schedule" size={16} className="text-on-surface-muted" />
              {t("notes.changedToday")}
            </button>
            {inbox && (
              <button
                type="button"
                onClick={() => setFolder(inbox.path)}
                className="t-label inline-flex h-9 items-center gap-1.5 rounded-full bg-surface-high px-3 font-normal transition-state hover:bg-surface-highest touch:h-11"
              >
                <Icon name="folder" size={16} className="text-on-surface-muted" />
                {inbox.name}
              </button>
            )}
          </div>
        </section>
        <p className="t-meta px-1 pt-6 font-normal text-on-surface-muted">
          {t("notes.searchHint")}
        </p>
      </div>
    );
  } else if (results.status === "error") {
    body = (
      <ErrorCard title={t("notes.searchError")} message={results.message} onRetry={results.retry} />
    );
  } else if (!results.data) {
    body = (
      <div className="flex flex-col gap-3" aria-busy>
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-16" />
        ))}
      </div>
    );
  } else if (results.data.hits.length === 0) {
    body = <Empty icon="search_off" title={t("notes.noResults")} text={t("notes.noResultsText")} />;
  } else {
    body = (
      <div className="flex flex-col">
        <p className="t-meta pb-1 font-normal text-on-surface-muted" aria-live="polite">
          {t("notes.resultCount", { n: results.data.total })}
          {results.data.matches > 0 && ` · ${t("notes.matchCount", { n: results.data.matches })}`}
        </p>
        {groups.map(([f, hits]) => (
          <section key={f || "root"} aria-label={f || t("notes.vault")}>
            <h2 className="t-section flex items-center gap-2 pt-5 pb-1.5 font-semibold text-on-surface-variant">
              <Icon name="folder" size={16} />
              <span className="truncate">{f || t("notes.vault")}</span>
              <span className="font-medium tracking-normal text-on-surface-muted normal-case">
                {hits.length}
              </span>
            </h2>
            <ul className="-mx-3 flex flex-col">
              {hits.map((h) => (
                <li key={h.path}>
                  <button
                    type="button"
                    onClick={() => open(h)}
                    className="flex w-full flex-col gap-1 rounded-xl px-3 py-2.5 text-left transition-state hover:bg-surface"
                  >
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="t-task min-w-0 truncate">
                        <Highlight text={h.title} ranges={h.titleRanges} />
                      </span>
                      <span className="t-meta shrink-0 font-normal text-on-surface-muted">
                        {noteDate(h.updated, locale, t)}
                      </span>
                    </span>
                    {h.snippets[0] && (
                      <span className="t-body line-clamp-2 text-on-surface-variant">
                        <Highlight text={h.snippets[0].text} ranges={h.snippets[0].ranges} />
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {field}
      {filters}
      {body}
    </div>
  );
}

function SearchScreen({ initial }: { initial: { q?: string; tag?: string } }) {
  const { t } = useI18n();
  return (
    <div className="flex min-h-dvh flex-col gap-3 p-4 pt-[calc(var(--s-4)+var(--safe-top))] landscape:px-6">
      <h1 className="sr-only">{t("notes.search")}</h1>
      <main className="mx-auto w-full max-w-[680px]">
        <SearchPanel initial={initial} />
      </main>
    </div>
  );
}

// ---------- Нотатка (9) і редактор (10) ----------

function useNote(path: string) {
  return useCommand<NoteDetail>("notes.get", { path });
}

function NoteViewScreen({ path }: { path: string }) {
  const { t } = useI18n();
  const layout = useLayoutClass();
  const actions = useNotesActions();
  const note = useNote(path);
  const folder = folderOf(path);
  const d = note.data;
  const header = {
    title: d?.title ?? "…",
    back: <BackButton onClick={() => backToFolder(folder)} />,
    actions: d ? (
      <>
        <IconButton
          icon="edit"
          label={t("notes.edit")}
          onClick={() => goNotes({ view: "note", path, edit: true }, { replace: true })}
        />
        <MenuButton
          label={t("notes.more")}
          items={noteMenuItems(d, actions, t, [
            {
              icon: "delete_sweep",
              label: t("notes.trash"),
              onSelect: () => goNotes({ view: "trash" }),
            },
          ])}
        />
      </>
    ) : undefined,
  };
  let body: ReactNode;
  if (note.status === "error") body = <NoteMissing message={note.message} onRetry={note.retry} />;
  else if (!d) body = <NoteSkeleton />;
  else if (layout === "compact-landscape" || layout === "medium") {
    body = (
      <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] items-start gap-6">
        <NoteReader note={d} crumbs />
        <aside className="flex flex-col">
          <BacklinksSection note={d} compact />
          <RelatedTasksSection note={d} />
        </aside>
      </div>
    );
  } else {
    body = (
      <div className="flex flex-col gap-2 pb-6">
        <NoteReader note={d} crumbs />
        <BacklinksSection note={d} />
        <RelatedTasksSection note={d} />
      </div>
    );
  }
  return <ScreenShell header={header} primary={body} />;
}

function NoteEditScreen({ path }: { path: string }) {
  const note = useCommand<NoteDetail>("notes.get", { path }, { once: true });
  const { t } = useI18n();
  if (note.status === "error") {
    return (
      <ScreenShell
        header={{ title: t("notes.notFound"), back: <BackButton onClick={() => goNotes()} /> }}
        primary={<NoteMissing message={note.message} onRetry={note.retry} />}
      />
    );
  }
  if (!note.data) {
    return (
      <ScreenShell
        header={{ title: "…", back: <BackButton onClick={() => goNotes()} /> }}
        primary={<NoteSkeleton />}
      />
    );
  }
  return <NoteEditor note={note.data} />;
}

function NoteEditor({ note }: { note: NoteDetail }) {
  const { t } = useI18n();
  const save = useAutosave(note.path, note.updated);
  const toView = async () => {
    // Запис не вдався — лишаємось у редакторі (видно помилку й «Повторити»).
    if (await save.flush()) goNotes({ view: "note", path: note.path }, { replace: true });
  };
  return (
    <ScreenShell
      header={{
        title: note.title,
        meta: (
          <span className="t-meta font-normal tracking-normal text-on-surface-muted normal-case">
            {t("notes.editing")} · {saveLabel(save.status, t)}
          </span>
        ),
        back: (
          <BackButton
            onClick={async () => {
              if (await save.flush()) backToFolder(note.folder);
            }}
          />
        ),
        actions: <IconButton icon="check" label={t("notes.done")} onClick={toView} />,
      }}
      primary={
        <div className="flex flex-col gap-3">
          <ModeSwitch editing block onChange={(edit) => !edit && toView()} />
          <NoteEditPane note={note} save={save} />
        </div>
      }
    />
  );
}

// ---------- Кошик ----------

function TrashList() {
  const { t } = useI18n();
  const { mutate } = useWorkspace();
  const actions = useNotesActions();
  const trash = useCommand<TrashEntry[]>("notes.trash.list", {});
  const [error, setError] = useState<string | null>(null);
  if (trash.status === "error") {
    return (
      <ErrorCard title={t("notes.trashError")} message={trash.message} onRetry={trash.retry} />
    );
  }
  if (!trash.data) return <Skeleton className="h-16" />;
  if (trash.data.length === 0) {
    return <Empty icon="delete" title={t("notes.trashEmpty")} text={t("notes.trashEmptyText")} />;
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="t-meta font-normal text-on-surface-muted">{t("notes.trashHint")}</p>
      {error && (
        <p role="alert" className="t-meta text-danger">
          {error}
        </p>
      )}
      <ul className="-mx-3 flex flex-col">
        {trash.data.map((e) => (
          <li key={e.trashPath} className="flex min-h-14 items-center gap-3 rounded-xl px-3">
            <Icon name="description" size={20} className="text-on-surface-muted" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="t-task truncate">{e.title}</span>
              <span className="t-meta truncate font-normal text-on-surface-muted">
                {folderOf(e.originalPath) || t("notes.vault")}
              </span>
            </span>
            <ActionButton
              icon="restore_from_trash"
              onClick={() =>
                mutate<NoteSummary>("notes.restore", { trashPath: e.trashPath }).then(
                  (n) => actions.openNote(n.path),
                  (err: unknown) => {
                    console.error("workspace: restoring the note failed", err);
                    setError(errorMessage(err));
                  },
                )
              }
            >
              {t("notes.restore")}
            </ActionButton>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TrashScreen() {
  const { t } = useI18n();
  return (
    <ScreenShell
      header={{ title: t("notes.trash"), back: <BackButton onClick={() => goNotes()} /> }}
      primary={<TrashList />}
    />
  );
}

// ---------- ПК (D3) ----------

function NotesDesktop({ view }: { view?: NotesView }) {
  const { t } = useI18n();
  const actions = useNotesActions();
  const [sort, setSort] = useState<NoteSort>("updated");
  const tree = useCommand<FolderNode>("notes.folder.list", {});
  const notePath = view?.view === "note" ? view.path : null;
  const folder =
    view?.view === "folder" ? view.folder : notePath !== null ? folderOf(notePath) : null;
  const node = tree.data && folder !== null ? findFolder(tree.data, folder) : null;

  let middle: ReactNode;
  if (view?.view === "search") {
    middle = <SearchPanel key={`${view.q ?? ""}#${view.tag ?? ""}`} initial={view} embedded />;
  } else if (view?.view === "trash") {
    middle = (
      <>
        <h2 className="t-headline">{t("notes.trash")}</h2>
        <TrashList />
      </>
    );
  } else if (folder !== null) {
    middle = (
      <>
        <SearchField onOpen={() => actions.search()} hotkey />
        <div className="flex items-start justify-between gap-2 pt-3">
          <div className="min-w-0">
            <h2 className="t-headline truncate">
              {folder ? (folder.split("/").pop() ?? folder) : t("notes.vault")}
            </h2>
            {node && (
              <p className="t-meta font-normal text-on-surface-muted">
                {t("notes.folderStats", { n: node.notes, f: node.children.length })}
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center">
            <IconButton
              icon="edit_square"
              label={t("notes.new")}
              onClick={() => actions.newNote(folder)}
            />
            <MenuButton
              label={t("notes.more")}
              items={[
                {
                  icon: "create_new_folder",
                  label: t("notes.newFolder"),
                  onSelect: () => actions.newFolder(folder),
                },
                {
                  icon: "delete",
                  label: t("notes.trash"),
                  onSelect: () => goNotes({ view: "trash" }),
                },
              ]}
            />
          </div>
        </div>
        <SortSelect value={sort} onChange={setSort} />
        <FolderContents folder={folder} sort={sort} selected={notePath} notesFirst />
      </>
    );
  } else {
    middle = (
      <>
        <SearchField onOpen={() => actions.search()} hotkey />
        <div className="flex items-start justify-between gap-2 pt-3">
          <div>
            <h2 className="t-headline">{t("notes.title")}</h2>
            {tree.data && (
              <p className="t-meta font-normal text-on-surface-muted">
                {t("notes.count", { n: tree.data.total })} · {t("notes.vault")}
              </p>
            )}
          </div>
          <IconButton icon="edit_square" label={t("notes.new")} onClick={() => actions.newNote()} />
        </div>
        <HomeLists tiles={false} />
      </>
    );
  }

  return (
    <div className="sticky top-0 flex h-dvh min-w-0 flex-1">
      <h1 className="sr-only">{t("notes.title")}</h1>
      <section
        aria-label={t("notes.list")}
        className="flex w-(--inspector-w) shrink-0 flex-col gap-2 overflow-y-auto border-r border-outline-variant px-4 pt-[calc(var(--s-4)+var(--safe-top))] pb-6"
      >
        {middle}
      </section>
      <section aria-label={t("notes.noteLabel")} className="flex min-w-0 flex-1 flex-col">
        {notePath ? (
          <DesktopNote
            key={notePath}
            path={notePath}
            edit={view?.view === "note" && Boolean(view.edit)}
          />
        ) : (
          <div className="flex flex-1 items-center justify-center p-10">
            <Empty icon="description" title={t("notes.selectHint")} />
          </div>
        )}
      </section>
    </div>
  );
}

function DesktopNote({ path, edit }: { path: string; edit: boolean }) {
  const note = useNote(path);
  if (note.status === "error") {
    return (
      <div className="p-8">
        <NoteMissing message={note.message} onRetry={note.retry} />
      </div>
    );
  }
  if (!note.data) {
    return (
      <div className="p-8">
        <NoteSkeleton />
      </div>
    );
  }
  return <DesktopNoteBody note={note.data} edit={edit} />;
}

function DesktopNoteBody({ note, edit }: { note: NoteDetail; edit: boolean }) {
  const { t } = useI18n();
  const actions = useNotesActions();
  const pending = usePendingSaves();
  // Редактор отримує тіло один раз (під час входу в «Редагувати»): оновлення з автозбереження
  // не перемальовують його.
  const [editBase, setEditBase] = useState<NoteDetail | null>(edit ? note : null);
  useEffect(() => {
    if (edit) setEditBase((b) => b ?? note);
    else setEditBase(null);
  }, [edit, note]);
  return (
    <>
      <div className="flex min-h-(--shell-topbar-h) shrink-0 items-center gap-3 border-b border-outline-variant px-6 pt-safe">
        <div className="min-w-0 flex-1">
          <NoteCrumbs folder={note.folder} file={`${note.title}.md`} />
        </div>
        <ModeSwitch
          editing={edit}
          onChange={async (e) => {
            // До перегляду — лише після запису редактора.
            if (!e && !(await pending.flush(note.path))) return;
            goNotes(
              { view: "note", path: note.path, ...(e ? { edit: true } : {}) },
              { replace: true },
            );
          }}
        />
        <IconButton
          icon="drive_file_move"
          label={t("notes.move")}
          onClick={() => actions.move(note)}
        />
        <IconButton
          icon="link"
          label={t("notes.copyLink")}
          onClick={() => actions.copyLink(note)}
        />
        <MenuButton label={t("notes.more")} items={noteMenuItems(note, actions, t)} />
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_var(--ws-rail)]">
        <div className="min-w-0 overflow-y-auto px-10 py-8">
          <div className="mx-auto max-w-[720px]">
            {edit && editBase ? <DesktopEditor note={editBase} /> : <NoteReader note={note} />}
          </div>
        </div>
        <aside
          aria-label={t("notes.sidePanel")}
          className="flex flex-col gap-2 overflow-y-auto border-l border-outline-variant px-5 pb-6"
        >
          <BacklinksSection note={note} compact />
          <OutgoingSection note={note} />
          <StructureSection note={note} />
          <RelatedTasksSection note={note} />
        </aside>
      </div>
    </>
  );
}

function DesktopEditor({ note }: { note: NoteDetail }) {
  const { t } = useI18n();
  const save = useAutosave(note.path, note.updated);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h1 className="t-screen truncate">{note.title}</h1>
        <p className="t-meta shrink-0 font-normal text-on-surface-muted" aria-live="polite">
          {t("notes.editing")} · {saveLabel(save.status, t)}
        </p>
      </div>
      <NoteEditPane note={note} save={save} />
    </div>
  );
}
