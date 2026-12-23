import type { FolderNode, NoteSummary, SearchResult } from "@study/notes-module";
import { cn, Icon } from "@study/ui";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { useI18n } from "../i18n";
import { useCommand } from "./data";
import { highlightParts, noteDate, plainSnippet, plainText } from "./notesFormat";

/** Тека, куди потрапляє записане нашвидку. */
export const INBOX_FOLDER = "Вхідні";

/** Нотатка, з якою діють меню й шторки. */
export interface NoteRef {
  path: string;
  title: string;
  pinned?: boolean;
}

/** Дії з нотатками: відкриття (маршрут) і шторки (нова, перемістити, перейменувати, видалити). */
export interface NotesActions {
  openNote(path: string, opts?: { edit?: boolean }): void;
  openFolder(folder: string): void;
  search(opts?: { q?: string; tag?: string }): void;
  /** Шторка «Нова нотатка» (тека й назва за замовчуванням). */
  newNote(folder?: string, title?: string): void;
  newFolder(parent: string): void;
  move(note: NoteRef): void;
  rename(note: NoteRef): void;
  /** У кошик із тостом «Скасувати». */
  remove(note: NoteRef): void;
  togglePin(note: NoteRef): void;
  copyLink(note: NoteRef): void;
}

const noop = () => {};
export const NotesActionsContext = createContext<NotesActions>({
  openNote: noop,
  openFolder: noop,
  search: noop,
  newNote: noop,
  newFolder: noop,
  move: noop,
  rename: noop,
  remove: noop,
  togglePin: noop,
  copyLink: noop,
});
export const useNotesActions = () => useContext(NotesActionsContext);

/**
 * Відкриті редактори з незбереженим текстом: дії зі шляхом нотатки (перейменувати, перемістити,
 * видалити) спершу чекають їхнього запису (`flush`). `false` — запис не вдався.
 */
export interface PendingSaves {
  register(path: string, flush: () => Promise<boolean>): () => void;
  flush(path: string): Promise<boolean>;
}

export function createPendingSaves(): PendingSaves {
  const editors = new Map<string, Set<() => Promise<boolean>>>();
  return {
    register(path, flush) {
      const set = editors.get(path) ?? new Set();
      set.add(flush);
      editors.set(path, set);
      return () => {
        set.delete(flush);
        if (set.size === 0 && editors.get(path) === set) editors.delete(path);
      };
    },
    async flush(path) {
      const results = await Promise.all([...(editors.get(path) ?? [])].map((f) => f()));
      return results.every(Boolean);
    },
  };
}

export const PendingSavesContext = createContext<PendingSaves>(createPendingSaves());
export const usePendingSaves = () => useContext(PendingSavesContext);

/** Текст із підсвіченими збігами (акцентний контейнер). */
export function Highlight({
  text: raw,
  ranges: rawRanges,
}: {
  text: string;
  ranges: ReadonlyArray<readonly [number, number]>;
}) {
  const { text, ranges } = plainSnippet(raw, rawRanges);
  return (
    <>
      {highlightParts(text, ranges).map((p, i) =>
        p.hit ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: частини рядка не переставляються
          <mark key={i} className="search-hit">
            {p.text}
          </mark>
        ) : (
          p.text
        ),
      )}
    </>
  );
}

/** Рядок з `[[посиланнями]]` (контекст зворотного посилання): посилання — акцентом. */
export function LinkedText({ text }: { text: string }) {
  const parts = plainText(text).split(/(!?\[\[[^\]\n]+\]\])/g);
  return (
    <>
      {parts.map((p, i) =>
        /^!?\[\[/.test(p) ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: частини рядка не переставляються
          <span key={i} className="text-accent underline decoration-1 underline-offset-2">
            {p}
          </span>
        ) : (
          p
        ),
      )}
    </>
  );
}

/** Рядок нотатки: іконка, назва (+ закріплено), прев'ю у 2 рядки, дата праворуч. */
export function NoteRow({
  note,
  selected,
  folderLabel,
  compact,
}: {
  note: NoteSummary;
  selected?: boolean;
  /** Показати теку поруч із назвою (Нещодавні). */
  folderLabel?: boolean;
  /** Без прев'ю (Нещодавні). */
  compact?: boolean;
}) {
  const { t, locale } = useI18n();
  const actions = useNotesActions();
  return (
    <li>
      <button
        type="button"
        onClick={() => actions.openNote(note.path)}
        aria-current={selected ? "true" : undefined}
        className={cn(
          "flex w-full items-start gap-3.5 rounded-xl px-3 text-left transition-state hover:bg-surface",
          compact ? "min-h-11 items-center py-2" : "py-3",
          selected && "bg-surface-high hover:bg-surface-high",
        )}
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="t-task truncate">{note.title}</span>
            {note.pinned && (
              <span
                role="img"
                aria-label={t("notes.pinned")}
                className="inline-flex shrink-0 text-accent"
              >
                <Icon name="keep" size={16} filled />
              </span>
            )}
          </span>
          {!compact && note.preview && (
            <span className="t-body line-clamp-2 text-on-surface-variant">
              {plainText(note.preview)}
            </span>
          )}
        </span>
        {folderLabel && note.folder && (
          <span className="t-meta max-w-32 shrink-0 truncate font-normal text-on-surface-muted">
            {note.folder.split("/").pop()}
          </span>
        )}
        <span
          className={cn(
            "t-meta shrink-0 font-normal text-on-surface-muted tabular-nums",
            !compact && "pt-0.5",
          )}
        >
          {noteDate(note.updated, locale, t)}
        </span>
      </button>
    </li>
  );
}

/** Рядок теки: шеврон (розгорнути), іконка, назва, лічильник. */
function FolderRowButton({
  node,
  depth,
  open,
  hasChildren,
  selected,
  size,
  onToggle,
  onSelect,
  selectLabel,
}: {
  node: FolderNode;
  depth: number;
  open: boolean;
  hasChildren: boolean;
  selected: boolean;
  size: "lg" | "sm";
  onToggle(): void;
  onSelect(): void;
  selectLabel?: string;
}) {
  const { t } = useI18n();
  const indent = { paddingLeft: `calc(${depth} * var(--s-6))` };
  return (
    <div
      style={indent}
      className={cn(
        "flex items-center rounded-xl transition-state",
        selected ? "bg-accent-container text-on-surface" : "hover:bg-surface",
      )}
    >
      <button
        type="button"
        onClick={onToggle}
        disabled={!hasChildren}
        aria-expanded={hasChildren ? open : undefined}
        aria-label={t(open ? "notes.collapse" : "notes.expand", { name: node.name })}
        className={cn(
          "flex shrink-0 items-center justify-center text-on-surface-muted transition-state disabled:opacity-0",
          size === "lg" ? "size-11" : "size-8 touch:size-11",
        )}
      >
        <Icon name={open ? "expand_more" : "chevron_right"} size={18} />
      </button>
      <button
        type="button"
        onClick={onSelect}
        aria-current={selected ? "true" : undefined}
        aria-label={selectLabel}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-3 pr-3 text-left",
          size === "lg" ? "min-h-11 py-1.5" : "min-h-9 touch:min-h-11",
        )}
      >
        <span className={cn("inline-flex", selected ? "text-accent" : "text-on-surface-variant")}>
          <Icon name={open ? "folder_open" : "folder"} size={size === "lg" ? 24 : 18} />
        </span>
        <span className={cn("min-w-0 flex-1 truncate", size === "lg" ? "t-task" : "t-label")}>
          {node.name}
        </span>
        <span className="t-meta font-normal text-on-surface-muted tabular-nums">{node.total}</span>
      </button>
    </div>
  );
}

/** Нотатки розгорнутої теки (домівка): лише назви, менші рядки. */
function FolderNotesInline({ folder, depth }: { folder: string; depth: number }) {
  const actions = useNotesActions();
  const list = useCommand<NoteSummary[]>("notes.list", { folder, sort: "title" });
  if (!list.data?.length) return null;
  return (
    <ul>
      {list.data.map((n) => (
        <li key={n.path} style={{ paddingLeft: `calc(${depth} * var(--s-6) + var(--s-12))` }}>
          <button
            type="button"
            onClick={() => actions.openNote(n.path)}
            className="t-label flex min-h-10 w-full items-center gap-3 rounded-lg px-2 text-left font-normal text-on-surface-variant transition-state hover:bg-surface hover:text-on-surface touch:min-h-11"
          >
            <Icon name="description" size={18} className="text-on-surface-muted" />
            <span className="truncate">{n.title}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * Дерево тек сховища. `mode="open"` — тап по теці відкриває її (`onSelect`), шеврон розгортає;
 * `withNotes` — під розгорнутою текою її нотатки (домівка). `mode="pick"` — вибір теки (шторка
 * «Перемістити»): вибрана тека з акцентом. Розгорнуто шлях до `selected` і `initiallyOpen`.
 */
export function FolderTree({
  root,
  selected,
  onSelect,
  size = "lg",
  withNotes,
  initiallyOpen = [],
  label,
}: {
  root: FolderNode;
  selected?: string | null;
  onSelect(path: string): void;
  size?: "lg" | "sm";
  withNotes?: boolean;
  initiallyOpen?: string[];
  label: string;
}) {
  const [open, setOpen] = useState<Set<string>>(() => {
    const s = new Set(initiallyOpen);
    if (selected) {
      const parts = selected.split("/");
      for (let i = 1; i <= parts.length; i++) s.add(parts.slice(0, i).join("/"));
    }
    return s;
  });
  // Вибрана тека змінилась ззовні (маршрут) — розгорнути шлях до неї.
  useEffect(() => {
    if (!selected) return;
    const parts = selected.split("/");
    setOpen((prev) => {
      const next = new Set(prev);
      for (let i = 1; i <= parts.length; i++) next.add(parts.slice(0, i).join("/"));
      return next.size === prev.size ? prev : next;
    });
  }, [selected]);
  const toggle = (p: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });
  const render = (nodes: FolderNode[], depth: number): ReactNode =>
    nodes.map((n) => {
      const isOpen = open.has(n.path);
      return (
        <li key={n.path}>
          <FolderRowButton
            node={n}
            depth={depth}
            open={isOpen}
            hasChildren={n.children.length > 0 || Boolean(withNotes && n.notes > 0)}
            selected={selected === n.path}
            size={size}
            onToggle={() => toggle(n.path)}
            onSelect={() => onSelect(n.path)}
          />
          {isOpen && (
            <>
              {n.children.length > 0 && <ul>{render(n.children, depth + 1)}</ul>}
              {withNotes && n.notes > 0 && <FolderNotesInline folder={n.path} depth={depth} />}
            </>
          )}
        </li>
      );
    });
  return (
    <ul aria-label={label} className="flex flex-col">
      {render(root.children, 0)}
    </ul>
  );
}

/** Поле-кнопка «Пошук у нотатках» (відкриває екран пошуку). */
export function SearchField({
  onOpen,
  hotkey,
  total,
}: {
  onOpen(): void;
  hotkey?: boolean;
  /** Скільки нотаток у сховищі: «Пошук у 26 нотатках». */
  total?: number | undefined;
}) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={onOpen}
      className="t-task flex h-12 w-full items-center gap-3 rounded-full bg-surface px-4 text-left font-normal text-on-surface-muted transition-state hover:bg-surface-high"
    >
      <Icon name="search" size={20} />
      <span className="flex-1 truncate">
        {total === undefined ? t("notes.searchPlaceholder") : t("notes.searchIn", { n: total })}
      </span>
      {hotkey && (
        <kbd className="t-caption rounded-md bg-surface-high px-1.5 py-0.5 font-mono text-on-surface-muted">
          Ctrl K
        </kbd>
      )}
    </button>
  );
}

export interface MenuItem {
  icon: string;
  label: string;
  onSelect(): void;
  danger?: boolean;
}

/**
 * Меню «⋯»: кнопка й список дій (role=menu). Фокус — на першому пункті, стрілки ↑↓,
 * Esc і клік поза меню закривають, фокус повертається на кнопку.
 */
export function MenuButton({
  label,
  items,
  icon = "more_horiz",
}: {
  label: string;
  items: MenuItem[];
  icon?: string;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = useCallback((focus = true) => {
    setOpen(false);
    if (focus) button.current?.focus();
  }, []);
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!menu.current?.contains(target) && !button.current?.contains(target)) close(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, close]);
  const onKey = (e: React.KeyboardEvent) => {
    const all = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const i = all.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      all[(i + 1) % all.length]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      all[(i - 1 + all.length) % all.length]?.focus();
    } else if (e.key === "Tab") close(false);
  };
  return (
    <div className="relative">
      <button
        ref={button}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-on-surface-variant transition-state hover:bg-surface-high hover:text-on-surface touch:size-11"
      >
        <Icon name={icon} />
      </button>
      {open && (
        <div
          ref={menu}
          id={id}
          role="menu"
          aria-label={label}
          tabIndex={-1}
          onKeyDown={onKey}
          className="absolute top-full right-0 z-40 mt-1 flex min-w-56 flex-col rounded-xl border border-outline-variant bg-surface-high p-1"
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              onClick={() => {
                close();
                item.onSelect();
              }}
              className={cn(
                "t-label flex min-h-10 items-center gap-3 rounded-lg px-3 text-left transition-state hover:bg-surface-highest focus-visible:bg-surface-highest touch:min-h-11",
                item.danger ? "text-danger" : "text-on-surface",
              )}
            >
              <Icon name={item.icon} size={18} />
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Пошук нотатки для прив'язки (задача): поле й до 8 результатів. */
export function NotePicker({
  onPick,
  exclude = [],
  autoFocus,
}: {
  onPick(note: { path: string; title: string; folder: string }): void;
  exclude?: string[];
  autoFocus?: boolean;
}) {
  const { t } = useI18n();
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(q), 150);
    return () => clearTimeout(timer);
  }, [q]);
  const res = useCommand<SearchResult>(
    "notes.search",
    { query: debounced, limit: 8 + exclude.length },
    { keepPrevious: true },
  );
  const hits = res.data?.hits.filter((h) => !exclude.includes(h.path)).slice(0, 8) ?? [];
  const listId = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label className="flex h-11 items-center gap-2.5 rounded-xl bg-bg px-3.5">
        <Icon name="search" size={18} className="text-on-surface-muted" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          // biome-ignore lint/a11y/noAutofocus: поле з'являється за натисканням «Прив'язати нотатку»
          autoFocus={autoFocus}
          aria-label={t("notes.pickerLabel")}
          aria-controls={listId}
          placeholder={t("notes.pickerPlaceholder")}
          className="t-body min-w-0 flex-1 bg-transparent outline-none placeholder:text-on-surface-muted"
        />
      </label>
      {res.status === "error" ? (
        <p role="alert" className="t-meta text-danger">
          {res.message}
        </p>
      ) : (
        <ul id={listId} aria-label={t("notes.pickerResults")} className="flex flex-col">
          {hits.map((h) => (
            <li key={h.path}>
              <button
                type="button"
                onClick={() => onPick({ path: h.path, title: h.title, folder: h.folder })}
                className="flex min-h-11 w-full items-center gap-3 rounded-lg px-2 text-left transition-state hover:bg-surface-high"
              >
                <Icon name="description" size={18} className="text-accent" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="t-label truncate">{h.title}</span>
                  {h.folder && (
                    <span className="t-caption truncate text-on-surface-muted">{h.folder}</span>
                  )}
                </span>
              </button>
            </li>
          ))}
          {res.data && hits.length === 0 && (
            <li className="t-meta px-2 py-2 text-on-surface-muted">{t("notes.pickerEmpty")}</li>
          )}
        </ul>
      )}
    </div>
  );
}
