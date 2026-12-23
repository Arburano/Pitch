import { cn } from "@study/ui";
import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";
import type { MarkRow } from "../../shared/cards/cards";
import { MARK_BG, type ShownMark } from "./BookText";

const GAP = 12;

/**
 * Нотатки на полях поряд зі своїм рядком (ПК). Відкрита картка стоїть точно навпроти рядка,
 * сусідні нотатки відсуваються, щоб не накривати одна одну.
 */
export function MarginNotes({
  article,
  marks,
  rows,
  anchor,
  active,
  onOpen,
  layoutKey,
}: {
  article: RefObject<HTMLElement | null>;
  marks: readonly ShownMark[];
  rows: readonly MarkRow[];
  /** id відкритої цитати або `picked` — слово. */
  anchor: string | null;
  active: ReactNode;
  onOpen: (id: string) => void;
  layoutKey: string;
}) {
  const column = useRef<HTMLElement>(null);
  const [tops, setTops] = useState<ReadonlyMap<string, number>>(new Map());
  const notes = marks.flatMap((m) => {
    const row = rows.find((r) => r.id === m.id);
    return row?.note && m.id !== anchor ? [{ id: m.id, kind: m.kind, note: row.note }] : [];
  });
  const signature = `${layoutKey}|${anchor}|${notes.map((n) => `${n.id}:${n.note.length}`).join()}`;

  // biome-ignore lint/correctness/useExhaustiveDependencies: signature описує все, від чого залежить розкладка
  useLayoutEffect(() => {
    const col = column.current;
    const text = article.current;
    if (!col || !text) return;
    const place = () => {
      const base = col.getBoundingClientRect().top;
      const items = [...col.children].flatMap((el) => {
        const id = (el as HTMLElement).dataset.for ?? "";
        const target =
          id === "picked"
            ? text.querySelector(".bg-accent")
            : text.querySelector(`[data-mark="${id}"]`);
        if (!target) return [];
        return [
          {
            id,
            want: Math.max(0, target.getBoundingClientRect().top - base - 6),
            height: (el as HTMLElement).offsetHeight,
          },
        ];
      });
      items.sort((a, b) => a.want - b.want);
      const out = new Map<string, number>();
      const fixed = Math.max(
        0,
        items.findIndex((i) => i.id === anchor),
      );
      let floor = 0;
      for (const item of items.slice(fixed)) {
        const at = Math.max(item.want, floor);
        out.set(item.id, at);
        floor = at + item.height + GAP;
      }
      let ceiling = items[fixed] ? (out.get(items[fixed].id) ?? 0) : 0;
      for (const item of items.slice(0, fixed).reverse()) {
        const at = Math.min(item.want, ceiling - item.height - GAP);
        out.set(item.id, at);
        ceiling = at;
      }
      setTops((old) =>
        old.size === out.size && [...out].every(([k, v]) => old.get(k) === v) ? old : out,
      );
    };
    place();
    // Картинки довантажуються, картка росте, коли відкривають поле.
    const observer = new ResizeObserver(place);
    observer.observe(text);
    for (const el of col.children) observer.observe(el);
    return () => observer.disconnect();
  }, [signature, article]);

  const at = (id: string) => ({
    top: tops.get(id) ?? 0,
    visibility: tops.has(id) ? undefined : ("hidden" as const),
  });
  return (
    <aside ref={column} className="relative">
      {notes.map((n) => (
        <button
          key={n.id}
          type="button"
          data-for={n.id}
          style={at(n.id)}
          onClick={() => onOpen(n.id)}
          className="absolute inset-x-0 flex gap-3 rounded-md p-3 text-left transition-state mouse:hover:bg-surface"
        >
          <span
            className={cn(
              "mt-1.5 size-2.5 shrink-0 rounded-full",
              n.kind !== "picked" && MARK_BG[n.kind],
            )}
          />
          <span className="line-clamp-6 whitespace-pre-line t-body-md">{n.note}</span>
        </button>
      ))}
      {active && anchor && (
        <div key={anchor} data-for={anchor} style={at(anchor)} className="absolute inset-x-0 z-10">
          {active}
        </div>
      )}
    </aside>
  );
}
