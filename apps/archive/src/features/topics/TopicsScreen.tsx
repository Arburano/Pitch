import {
  BookmarkSimple,
  CaretRight,
  CircleDashed,
  GearSix,
  Hash,
  type Icon,
  Lock,
  Plus,
  Stack,
} from "@phosphor-icons/react";
import { Sheet, Skeleton } from "@study/ui";
import type { ItemEntry, Project } from "@study/vault";
import { type FormEvent, useState } from "react";
import { go } from "../../app/route";
import { useI18n } from "../../i18n";
import { useArchive } from "../../shared/data";
import { Feed } from "../../shared/Feed";
import { activity, type ListId, listEntries } from "../../shared/lists";
import { Empty, IconAction, ScreenTitle } from "../../shared/ui";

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
  const counts = activity(entries, new Date());
  const total = counts.reduce((a, b) => a + b, 0);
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
        <ActivityChart counts={counts} />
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

/** 14 днів: стовпчики `ash`, порожні дні — риска, сьогодні — білий (design.md, «Діаграми»). */
function ActivityChart({ counts }: { counts: number[] }) {
  const { locale } = useI18n();
  const max = Math.max(1, ...counts);
  const now = new Date();
  const day = (i: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - (counts.length - 1 - i));
  const letter = new Intl.DateTimeFormat(locale, { weekday: "narrow" });
  const full = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" });
  return (
    <ol className="flex h-36 items-end gap-2" aria-label={counts.join(", ")}>
      {counts.map((n, i) => {
        const today = i === counts.length - 1;
        const d = day(i);
        return (
          <li
            key={d.toISOString()}
            className="flex h-full flex-1 flex-col items-center justify-end gap-2"
            title={`${full.format(d)}: ${n}`}
          >
            <span
              className={
                n === 0
                  ? today
                    ? "h-2 w-full max-w-5 rounded-full bg-primary"
                    : "h-2 w-full max-w-5 rounded-full bg-surface-high"
                  : today
                    ? "w-full max-w-5 rounded-full bg-primary"
                    : "w-full max-w-5 rounded-full bg-on-surface-muted"
              }
              style={n === 0 ? undefined : { height: `${Math.max(8, (n / max) * 100)}%` }}
            />
            <span className="t-meta text-on-surface-muted">{letter.format(d)}</span>
          </li>
        );
      })}
    </ol>
  );
}

function ListRow({
  icon: Glyph,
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
      <button
        type="button"
        onClick={onOpen}
        className="flex min-h-16 w-full items-center gap-5 px-page py-3 text-left transition-state hover:bg-surface"
      >
        <Glyph
          size={28}
          weight={filled ? "fill" : "regular"}
          className="shrink-0 text-on-surface"
          aria-hidden
        />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="t-title truncate text-on-surface">{title}</span>
          {subtitle && (
            <span className="t-preview truncate text-on-surface-variant">{subtitle}</span>
          )}
        </span>
        <span className="t-label text-on-surface-variant">{count}</span>
        <CaretRight size={18} className="text-on-surface-muted" aria-hidden />
      </button>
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
  return (
    <>
      <ScreenTitle
        title={title}
        onBack={() => go({ tab: "topics" })}
        backLabel={t("common.back")}
      />
      {items.length === 0 ? (
        <Empty icon={Stack} title={t("topics.list.empty")} />
      ) : (
        <Feed entries={items} />
      )}
    </>
  );
}

function NewTopicSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  const { t } = useI18n();
  const { state, reload } = useArchive();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (state.status !== "ready" || name.trim() === "") return;
    await state.vault.createProject(name.trim(), { description: description.trim() });
    await reload();
    setName("");
    setDescription("");
    onOpenChange(false);
  };

  const field =
    "t-body w-full rounded-lg bg-surface-high px-4 py-3 text-on-surface outline-none placeholder:text-on-surface-muted focus-visible:ring-1 focus-visible:ring-outline";
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={t("topics.new")}
      closeLabel={t("common.close")}
    >
      <form onSubmit={submit} className="flex flex-col gap-3">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t("topics.new.name")}
          aria-label={t("topics.new.name")}
          className={field}
        />
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={t("topics.new.description")}
          aria-label={t("topics.new.description")}
          rows={3}
          className={`${field} resize-none`}
        />
        <button
          type="submit"
          disabled={name.trim() === ""}
          className="t-label min-h-12 rounded-full bg-primary text-on-primary transition-state hover:opacity-90 disabled:opacity-40"
        >
          {t("topics.new.create")}
        </button>
      </form>
    </Sheet>
  );
}
