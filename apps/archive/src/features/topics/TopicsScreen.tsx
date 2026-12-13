import {
  BookmarkSimple,
  CircleDashed,
  GearSix,
  Hash,
  type Icon,
  Lock,
  Plus,
  Stack,
} from "@phosphor-icons/react";
import { SegmentedControl, Skeleton } from "@study/ui";
import type { ItemEntry, Project } from "@study/vault";
import { useState } from "react";
import { go } from "../../app/route";
import { useI18n } from "../../i18n";
import { activityBars, addDays, localDay, parseDay } from "../../shared/calendar";
import { useArchive } from "../../shared/data";
import { Feed } from "../../shared/FeedView";
import { Row } from "../../shared/list";
import { type ListId, listEntries } from "../../shared/lists";
import { NewTopicSheet } from "../../shared/NewTopicSheet";
import { Empty, IconAction, ScreenTitle } from "../../shared/ui";
import { Moodboard } from "./Moodboard";

export function TopicsScreen({ list }: { list: ListId | undefined }) {
  const { state } = useArchive();
  if (state.status !== "ready") {
    return (
      <div className="flex flex-col gap-4 px-page pt-16">
        <Skeleton className="h-32" />
        <Skeleton className="h-48" />
      </div>
    );
  }
  return list ? (
    <ListScreen list={list} entries={state.entries} projects={state.projects} />
  ) : (
    <Overview entries={state.entries} projects={state.projects} />
  );
}

function Overview({ entries, projects }: { entries: ItemEntry[]; projects: Project[] }) {
  const { t } = useI18n();
  const [creating, setCreating] = useState(false);
  const today = localDay(new Date());
  const { counts, total, maxY } = activityBars(
    today,
    14,
    entries.map((e) => e.item.createdAt),
  );
  const live = projects.filter((p) => !p.archived);

  return (
    <>
      <ScreenTitle
        title={t("topics.title")}
        actions={
          <IconAction
            icon={GearSix}
            label={t("settings.title")}
            onClick={() => go({ tab: "settings" })}
          />
        }
      />
      <section className="flex flex-col gap-6 px-page pt-6 pb-8">
        <p className="flex items-baseline gap-3">
          <span className="t-day text-on-surface">{total}</span>
          <span className="t-preview text-on-surface-variant">{t("topics.saved14")}</span>
        </p>
        <ActivityChart counts={counts} maxY={maxY} today={today} />
      </section>
      <ul className="flex flex-col pb-6">
        <ListRow
          icon={BookmarkSimple}
          filled
          title={t("topics.bookmarks")}
          subtitle={t("topics.bookmarks.sub")}
          count={listEntries(entries, "bookmarks").length}
          onOpen={() => go({ tab: "topics", list: "bookmarks" })}
        />
        <ListRow
          icon={Stack}
          title={t("topics.all")}
          subtitle={t("topics.all.sub")}
          count={entries.length}
          onOpen={() => go({ tab: "topics", list: "all" })}
        />
        <ListRow
          icon={CircleDashed}
          title={t("topics.none")}
          subtitle={t("topics.none.sub")}
          count={listEntries(entries, "none").length}
          onOpen={() => go({ tab: "topics", list: "none" })}
        />
      </ul>
      <header className="flex items-center justify-between gap-3 px-page pt-6 pb-3">
        <h2 className="t-headline text-on-surface">{t("topics.yours")}</h2>
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="t-label flex min-h-11 items-center gap-2 text-on-surface transition-state hover:text-on-surface-variant"
        >
          <Plus size={20} aria-hidden />
          {t("topics.new")}
        </button>
      </header>
      {live.length === 0 ? (
        <p className="t-preview px-page text-on-surface-variant">{t("topics.emptyHint")}</p>
      ) : (
        <ul className="flex flex-col pb-32">
          {live.map((p) => (
            <ListRow
              key={p.id}
              icon={p.localOnly ? Lock : Hash}
              title={p.name}
              count={listEntries(entries, `topic:${p.id}`).length}
              onOpen={() => go({ tab: "topics", list: `topic:${p.id}` })}
            />
          ))}
        </ul>
      )}
      <NewTopicSheet open={creating} onOpenChange={setCreating} />
    </>
  );
}

/** 14 днів: стовпчики `ash`, порожні дні — риска (4% від максимуму), сьогодні — білий. */
function ActivityChart({ counts, maxY, today }: { counts: number[]; maxY: number; today: string }) {
  const { locale } = useI18n();
  const day = (i: number) => {
    const { y, m, d } = parseDay(addDays(today, -(counts.length - 1 - i)));
    return new Date(Date.UTC(y, m - 1, d));
  };
  const letter = new Intl.DateTimeFormat(locale, { weekday: "narrow", timeZone: "UTC" });
  const full = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
  return (
    <ol className="flex h-36 items-end gap-2" aria-label={counts.join(", ")}>
      {counts.map((n, i) => {
        const isToday = i === counts.length - 1;
        const d = day(i);
        return (
          <li
            key={d.toISOString()}
            className="flex h-full flex-1 flex-col items-center justify-end gap-2"
            title={`${full.format(d)}: ${n}`}
          >
            <span
              className={`w-full max-w-5 rounded-full motion-safe:transition-[height] ${
                isToday ? "bg-primary" : n === 0 ? "bg-surface-high" : "bg-on-surface-muted"
              }`}
              style={{ height: `${Math.max(0.04, n / maxY) * 80}%` }}
            />
            <span className="t-meta text-on-surface-muted">{letter.format(d)}</span>
          </li>
        );
      })}
    </ol>
  );
}

function ListRow({
  icon,
  filled,
  title,
  subtitle,
  count,
  onOpen,
}: {
  icon: Icon;
  filled?: boolean;
  title: string;
  subtitle?: string;
  count: number;
  onOpen(): void;
}) {
  return (
    <li>
      <Row
        icon={filled ? BookmarkSimple : icon}
        title={title}
        subtitle={subtitle}
        value={count}
        onClick={onOpen}
      />
    </li>
  );
}

function ListScreen({
  list,
  entries,
  projects,
}: {
  list: ListId;
  entries: ItemEntry[];
  projects: Project[];
}) {
  const { t } = useI18n();
  const title =
    list === "bookmarks"
      ? t("topics.bookmarks")
      : list === "all"
        ? t("topics.all")
        : list === "none"
          ? t("topics.none")
          : (projects.find((p) => `topic:${p.id}` === list)?.name ?? "");
  const items = listEntries(entries, list);
  const [mode, setMode] = useState<"records" | "board">("records");
  const topicId = list.startsWith("topic:") ? list.slice("topic:".length) : null;
  return (
    <>
      <ScreenTitle
        title={title}
        onBack={() => go({ tab: "topics" })}
        backLabel={t("common.back")}
      />
      {topicId && (
        <div className="px-page pb-2">
          <SegmentedControl
            label={t("mood.tab.label")}
            value={mode}
            onChange={setMode}
            options={[
              { value: "records", label: t("mood.tab.records") },
              { value: "board", label: t("mood.tab.board") },
            ]}
          />
        </div>
      )}
      {topicId && mode === "board" ? (
        <Moodboard topicId={topicId} entries={items} />
      ) : items.length === 0 ? (
        <Empty icon={Stack} title={t("topics.list.empty")} />
      ) : (
        <Feed entries={items} suggestions={list === "none"} />
      )}
    </>
  );
}
