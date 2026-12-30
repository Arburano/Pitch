import type { IndexRecord, Kind } from "@study/search";
import {
  Button,
  cn,
  EmptyState,
  Icon,
  IconButton,
  Sheet,
  Skeleton,
  useLayoutClass,
} from "@study/ui";
import { useEffect, useState } from "react";
import { Cleanup } from "../features/Cleanup";
import { FileDetails } from "../features/FileDetails";
import { Find, type Query } from "../features/Find";
import { Library } from "../features/Library";
import { Settings } from "../features/Settings";
import { useI18n } from "../i18n";
import { useDock } from "../shared/dock";
import { KindTabs } from "../shared/ui";

type Screen = "library" | "find" | "cleanup";
const SCREENS: { id: Screen; icon: string }[] = [
  { id: "library", icon: "grid_view" },
  { id: "find", icon: "search" },
  { id: "cleanup", icon: "swipe" },
];

export function App() {
  const dock = useDock();
  const { t } = useI18n();
  const layout = useLayoutClass();
  const [screen, setScreen] = useState<Screen>("library");
  const [kind, setKind] = useState<Kind>("photo");
  const [query, setQuery] = useState<Query>({ text: "" });
  const [selected, setSelected] = useState<string | null>(null);
  const [settings, setSettings] = useState(false);
  const record = [...dock.records, ...dock.remote].find((r) => r.path === selected) ?? null;
  const side = layout === "expanded" && screen !== "cleanup";
  const counts = { photo: 0, video: 0, audio: 0, document: 0, file: 0 };
  for (const r of dock.records) counts[r.kind]++;

  const { setSearching } = dock;
  useEffect(() => setSearching(screen === "find"), [screen, setSearching]);

  const select = (r: IndexRecord) => setSelected((old) => (old === r.path ? null : r.path));
  const similar = (r: IndexRecord) => {
    setQuery({ like: r });
    setSelected(null);
    setScreen("find");
  };

  return (
    <div className="flex h-full flex-col pt-(--safe-top) landscape:flex-row">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-outline-variant border-b px-2 expanded:px-6 expanded:pt-2">
          {screen === "find" ? (
            <span className="min-h-12 flex-1" />
          ) : (
            <KindTabs value={kind} counts={counts} onChange={setKind} />
          )}
          <IconButton
            icon="settings"
            label={t("settings.open")}
            onClick={() => setSettings(true)}
          />
        </header>
        <div className="flex min-h-0 flex-1 gap-5 px-4 pt-4 expanded:px-6">
          <main className="min-h-0 min-w-0 flex-1 overflow-y-auto pb-4 expanded:pb-28">
            {!dock.ready ? (
              <div
                role="status"
                aria-busy="true"
                aria-label={t("common.loading")}
                className="grid grid-cols-3 gap-2"
              >
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <Skeleton key={i} className="aspect-square" />
                ))}
              </div>
            ) : !dock.access ? (
              <EmptyState
                icon="folder_open"
                title={t("access.title")}
                description={t("access.body")}
                action={
                  <Button onClick={() => dock.platform.phone?.request()}>
                    {t("access.allow")}
                  </Button>
                }
              />
            ) : screen === "library" ? (
              <Library key={kind} kind={kind} selected={selected} onSelect={select} />
            ) : screen === "find" ? (
              <Find query={query} onQuery={setQuery} selected={selected} onSelect={select} />
            ) : (
              <Cleanup kind={kind} />
            )}
          </main>
          {side && record && (
            <aside className="mb-28 w-72 shrink-0 overflow-y-auto rounded-lg bg-surface-low p-4">
              <FileDetails record={record} onSimilar={() => similar(record)} />
            </aside>
          )}
        </div>
        <Status />
      </div>

      <nav
        className={cn(
          "flex shrink-0 justify-around gap-1 border-outline-variant border-t px-2 pt-2 pb-(--safe-bottom)",
          "landscape:flex-col landscape:justify-center landscape:border-t-0 landscape:border-l landscape:pb-2",
          "expanded:-translate-x-1/2 expanded:fixed expanded:bottom-4 expanded:left-1/2 expanded:rounded-xl expanded:border expanded:bg-surface expanded:p-2",
        )}
      >
        {SCREENS.map(({ id, icon }) => (
          <button
            key={id}
            type="button"
            aria-current={screen === id ? "page" : undefined}
            onClick={() => {
              setScreen(id);
              setSelected(null);
              if (id === "find") setQuery((q) => ("like" in q ? { text: "" } : q));
            }}
            className={cn(
              "mb-2 flex min-h-12 w-28 flex-col items-center justify-center gap-1 rounded-lg t-small landscape:mb-0 landscape:w-20 expanded:mb-0",
              screen === id ? "bg-surface-high text-on-surface" : "text-on-surface-variant",
            )}
          >
            <Icon name={icon} size={24} />
            {t(`nav.${id}`)}
          </button>
        ))}
      </nav>

      {!side && (
        <Sheet
          open={record !== null && screen !== "cleanup"}
          onOpenChange={(o) => !o && setSelected(null)}
          title={t("nav.library")}
          closeLabel={t("common.close")}
        >
          {record && (
            <div className="overflow-y-auto p-4">
              <FileDetails record={record} onSimilar={() => similar(record)} />
            </div>
          )}
        </Sheet>
      )}
      <Settings open={settings} onClose={() => setSettings(false)} />
    </div>
  );
}

/** Що зараз робить індексація; мовчить, коли все пораховано. */
function Status() {
  const { status, problem, progress, download, paused, setPaused, computeAll, records } = useDock();
  const { t } = useI18n();
  if (status === "idle" && download === null) return null;
  const left = records.filter((r) => r.vectors.length === 0).length;
  if (status === "waiting" && download === null && left === 0) return null;
  const text =
    status === "error"
      ? `${t("index.error")} ${problem}`
      : download !== null
        ? download < 0.999
          ? t("index.download", { percent: Math.floor(download * 100) })
          : t("index.starting")
        : status === "working"
          ? t("index.working", { done: progress.done, total: progress.total })
          : status === "waiting"
            ? t("index.waiting", { count: left })
            : t(status === "battery" ? "index.battery" : "index.paused");
  return (
    <div
      role="status"
      className="flex items-center justify-end gap-2 px-4 text-on-surface-variant t-small expanded:fixed expanded:right-4 expanded:bottom-6"
    >
      {text}
      {status !== "battery" && (
        <IconButton
          icon={status === "working" ? "pause" : status === "error" ? "refresh" : "play_arrow"}
          label={t(
            status === "working"
              ? "index.pause"
              : status === "error"
                ? "index.retry"
                : "index.resume",
          )}
          onClick={() => {
            if (status === "waiting") computeAll();
            else setPaused(status === "error" ? false : !paused);
          }}
        />
      )}
    </div>
  );
}
