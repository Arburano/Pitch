import { Compass, type Icon, MagnifyingGlass, SealCheck, Sparkle, X } from "@phosphor-icons/react";
import { cn, useLayoutClass } from "@study/ui";
import { type ReactNode, useMemo, useState } from "react";
import { type MessageKey, useI18n } from "../../i18n";
import { useArchive } from "../../shared/data";
import { Feed } from "../../shared/Feed";
import { find } from "../../shared/lists";
import { Empty } from "../../shared/ui";

type Mode = "find" | "ask" | "research" | "factCheck";

const MODES: { id: Mode; icon: Icon; label: MessageKey; hint: MessageKey }[] = [
  { id: "find", icon: MagnifyingGlass, label: "search.find", hint: "search.findHint" },
  { id: "ask", icon: Sparkle, label: "search.ask", hint: "search.askHint" },
  { id: "research", icon: Compass, label: "search.research", hint: "search.researchHint" },
  { id: "factCheck", icon: SealCheck, label: "search.factCheck", hint: "search.factCheckHint" },
];

/** Пошук: результати над панеллю, перемикач режимів і поле — внизу, під великим пальцем. */
export function SearchScreen() {
  const { t } = useI18n();
  const { state } = useArchive();
  const rail = useLayoutClass() !== "compact";
  const [mode, setMode] = useState<Mode>("find");
  const [query, setQuery] = useState("");
  const current = MODES.find((m) => m.id === mode) ?? MODES[0];
  const entries = state.status === "ready" ? state.entries : [];
  const results = useMemo(() => find(entries, query), [entries, query]);

  let body: ReactNode;
  if (mode !== "find") {
    body = (
      <Empty
        icon={current?.icon ?? Sparkle}
        title={t("search.soon.title")}
        description={t("search.soon.description")}
      />
    );
  } else if (query.trim() === "") {
    body = (
      <Empty
        icon={MagnifyingGlass}
        title={t("search.empty.title")}
        description={t("search.empty.description")}
      />
    );
  } else if (results.length === 0) {
    body = (
      <Empty
        icon={MagnifyingGlass}
        title={t("search.noResults")}
        description={t("search.noResults.description")}
      />
    );
  } else {
    body = (
      <>
        <p className="t-meta px-page pt-6 text-on-surface-muted" aria-live="polite">
          {t("search.results", { count: results.length })}
        </p>
        <Feed entries={results} />
      </>
    );
  }

  return (
    <div className="flex min-h-[calc(100dvh-6rem)] flex-1 flex-col">
      <div className="flex flex-1 flex-col pt-safe">{body}</div>
      <div
        className={cn(
          "sticky z-10 flex flex-col gap-3 border-outline-variant border-t bg-bg px-page py-4",
          rail ? "bottom-0 pb-safe" : "bottom-24",
        )}
      >
        <div
          role="tablist"
          aria-label={t("nav.search")}
          className="flex gap-1 overflow-x-auto rounded-full bg-surface p-1"
        >
          {MODES.map(({ id, icon: Glyph, label }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={mode === id}
              onClick={() => setMode(id)}
              className={cn(
                "flex min-h-11 flex-1 items-center justify-center whitespace-nowrap rounded-full transition-state",
                rail ? "t-label gap-2 px-3" : "t-meta gap-1 px-1.5",
                mode === id
                  ? "bg-surface-high text-on-surface"
                  : "text-on-surface-muted hover:text-on-surface-variant",
              )}
            >
              <Glyph size={rail ? 20 : 18} aria-hidden />
              {t(label)}
            </button>
          ))}
        </div>
        <label className="flex min-h-14 items-center gap-3 rounded-lg bg-surface-high px-4">
          <MagnifyingGlass size={24} className="shrink-0 text-on-surface-muted" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t(current?.hint ?? "search.findHint")}
            aria-label={t(current?.hint ?? "search.findHint")}
            className="t-body min-w-0 flex-1 bg-transparent text-on-surface outline-none placeholder:text-on-surface-muted"
          />
          {query !== "" && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label={t("search.clear")}
              title={t("search.clear")}
              className="flex size-11 items-center justify-center text-on-surface-muted"
            >
              <X size={20} aria-hidden />
            </button>
          )}
        </label>
      </div>
    </div>
  );
}
