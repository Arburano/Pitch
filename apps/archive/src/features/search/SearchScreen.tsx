import {
  ChatCircleText,
  Compass,
  type Icon,
  MagnifyingGlass,
  PaperPlaneRight,
  SealCheck,
  Sparkle,
  X,
} from "@phosphor-icons/react";
import type { FactCheckReport, ResearchResult } from "@study/inbox";
import { cn, useLayoutClass } from "@study/ui";
import { type FormEvent, type ReactNode, useMemo, useState } from "react";
import { type MessageKey, useI18n } from "../../i18n";
import { useArchive } from "../../shared/data";
import { Feed } from "../../shared/FeedView";
import { find } from "../../shared/lists";
import {
  type AskResult,
  askArchive,
  researchDeps,
  runFactCheck,
  runResearch,
  useAiTask,
} from "../../shared/research";
import { Empty } from "../../shared/ui";
import {
  AskView,
  FactCheckView,
  ProblemView,
  ResearchView,
  type Stage,
  StageLine,
} from "./Results";

type Mode = "find" | "ask" | "research" | "factCheck";

const MODES: { id: Mode; icon: Icon; label: MessageKey; hint: MessageKey }[] = [
  { id: "find", icon: MagnifyingGlass, label: "search.find", hint: "search.findHint" },
  { id: "ask", icon: Sparkle, label: "search.ask", hint: "search.askHint" },
  { id: "research", icon: Compass, label: "search.research", hint: "search.researchHint" },
  { id: "factCheck", icon: SealCheck, label: "search.factCheck", hint: "search.factCheckHint" },
];

type Outcome =
  | { mode: "ask"; value: AskResult }
  | { mode: "research"; value: ResearchResult }
  | { mode: "factCheck"; value: FactCheckReport };

const EMPTY: Record<Exclude<Mode, "find">, { icon: Icon; title: MessageKey; body: MessageKey }> = {
  ask: { icon: ChatCircleText, title: "search.ask.emptyTitle", body: "search.ask.emptyBody" },
  research: {
    icon: Compass,
    title: "search.research.emptyTitle",
    body: "search.research.emptyBody",
  },
  factCheck: {
    icon: SealCheck,
    title: "search.factCheck.emptyTitle",
    body: "search.factCheck.emptyBody",
  },
};

/** Пошук: результати над панеллю, перемикач режимів і поле — внизу, під великим пальцем. */
export function SearchScreen() {
  const { t } = useI18n();
  const { state, prefs } = useArchive();
  const task = useAiTask<Outcome, Stage>();
  const rail = useLayoutClass() !== "compact";
  const [mode, setMode] = useState<Mode>("find");
  const [query, setQuery] = useState("");
  const current = MODES.find((m) => m.id === mode) ?? MODES[0];
  const entries = state.status === "ready" ? state.entries : [];
  const results = useMemo(() => find(entries, query), [entries, query]);
  const ready = state.status === "ready" ? state : null;

  const openUrl = (url: string) =>
    void ready?.platform.openUrl(url).catch((e: unknown) => console.error("openUrl failed", e));

  const choose = (next: Mode) => {
    if (next === mode) return;
    task.reset();
    setMode(next);
  };

  /** Ask / Research / Fact check запускаються за Enter або кнопкою, не на кожну літеру. */
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const text = query.trim();
    if (mode === "find" || text === "" || !ready) return;
    void task.start(async (onStage) => {
      const deps = await researchDeps(ready.platform, prefs);
      switch (mode) {
        case "ask":
          return {
            mode,
            value: await askArchive(deps.llm, text, ready.entries, ready.projects, onStage),
          };
        case "research":
          return {
            mode,
            value: await runResearch(deps, text, ready.entries, ready.projects, onStage),
          };
        case "factCheck":
          return { mode, value: await runFactCheck(deps, text, onStage) };
      }
    });
  };

  let body: ReactNode;
  if (mode !== "find") {
    const s = task.state;
    const e = EMPTY[mode];
    if (s.status === "running") body = <StageLine stage={s.stage} />;
    else if (s.status === "failed") body = <ProblemView problem={s.problem} onRetry={submit} />;
    else if (s.status === "done" && s.value.mode === mode) {
      const v = s.value;
      body =
        v.mode === "ask" ? (
          <AskView result={v.value} />
        ) : v.mode === "research" ? (
          <ResearchView result={v.value} onOpen={openUrl} />
        ) : (
          <FactCheckView report={v.value} onOpen={openUrl} />
        );
    } else {
      body = (
        <Empty icon={e.icon} title={t(e.title)} description={t(e.body)}>
          {ready?.mock && <p className="t-meta text-on-surface-muted">{t("search.demo")}</p>}
        </Empty>
      );
    }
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
              onClick={() => choose(id)}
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
        <form
          onSubmit={submit}
          className="flex min-h-14 items-center gap-3 rounded-lg bg-surface-high px-4"
        >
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
              onClick={() => {
                setQuery("");
                task.reset();
              }}
              aria-label={t("search.clear")}
              title={t("search.clear")}
              className="flex size-11 items-center justify-center text-on-surface-muted"
            >
              <X size={20} aria-hidden />
            </button>
          )}
          {mode !== "find" && (
            <button
              type="submit"
              disabled={query.trim() === "" || task.state.status === "running"}
              aria-label={t("search.send")}
              title={t("search.send")}
              className="flex size-11 items-center justify-center text-on-surface disabled:opacity-40"
            >
              <PaperPlaneRight size={20} aria-hidden />
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
