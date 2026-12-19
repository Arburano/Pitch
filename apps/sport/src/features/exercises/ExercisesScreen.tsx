import {
  type AnalyticsExerciseRow,
  EQUIPMENT,
  type Equipment,
  type ExerciseView,
  MUSCLE_GROUPS,
  type MuscleGroup,
} from "@study/sport-module";
import {
  Button,
  cn,
  EmptyState,
  Icon,
  IconButton,
  Input,
  MetaLabel,
  ScreenShell,
  Sheet,
  Skeleton,
  useLayoutClass,
} from "@study/ui";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { go, href } from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import { BodyMap, cropFor, levelsOf, viewFor } from "../../shared/BodyMap";
import { useCommand } from "../../shared/data";
import { capitalize } from "../../shared/format";
import { useNames } from "../../shared/hooks";
import { ChoiceChip, ErrorCard, useWeight } from "../../shared/ui";
import {
  ExerciseCardBody,
  type ExerciseDetail,
  ExerciseMenu,
  NoExercise,
  useExerciseDetail,
} from "./ExerciseCard";
import { ExerciseForm } from "./ExerciseForm";

/** Групи-чипи бібліотеки → групи мʼязів (основні). */
const GROUPS: Record<string, MuscleGroup[]> = {
  chest: ["chest"],
  back: ["lats", "traps", "lowerback"],
  legs: ["quads", "hamstrings", "glutes", "adductors", "calves"],
  shoulders: ["delts"],
  arms: ["biceps", "triceps", "forearms"],
  core: ["abs", "obliques"],
};
type Group = "all" | keyof typeof GROUPS;
const GROUP_IDS = ["all", ...Object.keys(GROUPS)] as Group[];

const PAGE = 60;

interface SearchResult {
  total: number;
  items: ExerciseView[];
}

/** Вкладка Вправи (екран 21) і картка вправи (22). */
export function ExercisesScreen({
  exerciseKey,
  muscle,
}: {
  exerciseKey: string | null;
  muscle: string | null;
}) {
  const { t } = useI18n();
  const layout = useLayoutClass();
  const detail = useExerciseDetail(exerciseKey);
  const [menu, setMenu] = useState(false);
  const [form, setForm] = useState<{ exercise: ExerciseDetail | null; name: string } | null>(null);
  const { ex } = useNames();
  // Телефон: картка відкривається окремим екраном — з початку, а не з позиції списку.
  useEffect(() => {
    if (exerciseKey && layout === "compact") globalThis.scrollTo?.(0, 0);
  }, [exerciseKey, layout]);

  const formSheet = (
    <ExerciseForm
      open={form !== null}
      onClose={() => setForm(null)}
      exercise={form?.exercise ?? null}
      presetName={form?.name ?? ""}
      onSaved={(key) => go({ tab: "exercises", key })}
    />
  );
  const menuSheet = (
    <ExerciseMenu
      exercise={detail.data}
      open={menu}
      onClose={() => setMenu(false)}
      onEdit={() => detail.data && setForm({ exercise: detail.data, name: "" })}
    />
  );
  const menuButton = exerciseKey ? (
    <IconButton icon="more_horiz" label={t("card.menu")} onClick={() => setMenu(true)} />
  ) : null;

  // Телефон: картка — окремий екран зі стрілкою назад.
  if (exerciseKey && layout === "compact") {
    return (
      <>
        <ScreenShell
          header={{
            title: detail.data ? ex(detail.data) : t("card.title"),
            meta:
              detail.data && ex(detail.data) !== detail.data.name ? detail.data.name : undefined,
            back: (
              <IconButton
                icon="arrow_back"
                label={t("common.back")}
                onClick={() => go({ tab: "exercises" })}
              />
            ),
            actions: menuButton,
          }}
          primary={<ExerciseCardBody q={detail} />}
        />
        {menuSheet}
        {formSheet}
      </>
    );
  }

  const card = exerciseKey ? (
    <section className="flex flex-col gap-4">
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="t-headline-md">{detail.data ? ex(detail.data) : t("card.title")}</h2>
          {detail.data && ex(detail.data) !== detail.data.name && (
            <span className="t-body-md text-on-surface-variant">{detail.data.name}</span>
          )}
        </div>
        {menuButton}
      </div>
      <ExerciseCardBody q={detail} />
    </section>
  ) : (
    <NoExercise />
  );

  return (
    <>
      <Library
        muscle={muscle}
        selected={exerciseKey}
        aside={card}
        onCreate={(name) => setForm({ exercise: null, name })}
      />
      {menuSheet}
      {formSheet}
    </>
  );
}

function Library({
  muscle,
  selected,
  aside,
  onCreate,
}: {
  muscle: string | null;
  selected: string | null;
  aside: ReactNode;
  onCreate: (name: string) => void;
}) {
  const { t, locale } = useI18n();
  const layout = useLayoutClass();
  const { ex } = useNames();
  const routeMuscle = MUSCLE_GROUPS.find((m) => m === muscle) ?? null;
  const [q, setQ] = useState("");
  const [group, setGroup] = useState<Group>("all");
  const [equipment, setEquipment] = useState<Equipment | null>(null);
  const [eqOpen, setEqOpen] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const muscles = routeMuscle ? [routeMuscle] : group === "all" ? null : GROUPS[group];
  const filtered = Boolean(q.trim() || muscles || equipment);

  const all = useCommand<SearchResult>("sport.exercise.search", { limit: 1000 });
  const search = useCommand<SearchResult>(
    "sport.exercise.search",
    filtered
      ? {
          q,
          limit: 1000,
          ...(muscles ? { muscle: muscles } : {}),
          ...(equipment ? { equipment } : {}),
        }
      : null,
  );
  const recentQ = useCommand<{ items: AnalyticsExerciseRow[] }>(
    "sport.analytics.exercises",
    filtered ? null : { range: "all", limit: 100 },
  );
  const res = filtered ? search : all;
  const items = useMemo(() => {
    const list = res.data?.items ?? [];
    if (q.trim()) return list;
    const collator = new Intl.Collator(locale === "uk" ? "uk" : "en");
    const bare = (e: ExerciseView) => ex(e).replace(/^[^\p{L}\p{N}]+/u, "");
    return [...list].sort((a, b) => collator.compare(bare(a), bare(b)));
  }, [res.data, q, locale, ex]);
  const own = (all.data?.items ?? []).filter((e) => e.source === "custom").length;
  const libraryCount = (all.data?.total ?? 0) - own;
  const recent = [...(recentQ.data?.items ?? [])]
    .sort((a, b) => (a.lastDate < b.lastDate ? 1 : -1))
    .slice(0, 5);

  const setFilter = (fn: () => void) => {
    fn();
    setLimit(PAGE);
  };

  const groupChips = GROUP_IDS.map((g) => (
    <ChoiceChip
      key={g}
      label={g === "all" ? t("lib.all") : t(`lib.group.${g}` as MessageKey)}
      selected={!routeMuscle && group === g}
      onClick={() =>
        setFilter(() => {
          setGroup(g);
          if (routeMuscle) go({ tab: "exercises" });
        })
      }
    />
  ));
  const eqChip = (
    <ChoiceChip
      label={equipment ? t(`eq.${equipment}` as MessageKey) : t("lib.equipment")}
      icon="tune"
      selected={equipment !== null}
      onClick={() => setEqOpen(true)}
    />
  );

  const searchBox = (
    <Input
      icon="search"
      value={q}
      onChange={(e) => setFilter(() => setQ(e.target.value))}
      placeholder={t("lib.search")}
      aria-label={t("lib.search")}
      className="h-12! rounded-full! bg-surface-high"
    />
  );

  const list = (
    <div className="flex flex-col gap-4">
      {routeMuscle && (
        <div className="flex items-center gap-2">
          <span className="t-body-md text-on-surface-variant">
            {t("lib.muscleFilter", { muscle: t(`muscle.${routeMuscle}` as MessageKey) })}
          </span>
          <Button variant="ghost" icon="close" onClick={() => go({ tab: "exercises" })}>
            {t("lib.clear")}
          </Button>
        </div>
      )}
      {!filtered && recent.length > 0 && (
        <section className="flex flex-col gap-1">
          <MetaLabel>{t("lib.recent")}</MetaLabel>
          <ul className="flex flex-col">
            {recent.map((e) => (
              <Row
                key={e.key}
                e={e}
                title={ex(e, e.key)}
                sub={subOf(e, ex(e, e.key))}
                selected={selected === e.key}
                e1rmG={e.bestE1rmG}
                own={e.source === "custom"}
              />
            ))}
          </ul>
        </section>
      )}
      <section className="flex flex-col gap-1">
        <MetaLabel>{filtered ? t("lib.results", { n: items.length }) : t("lib.az")}</MetaLabel>
        {res.status === "error" ? (
          <ErrorCard title={t("state.error")} message={res.message} onRetry={res.retry} />
        ) : !res.data ? (
          <div className="flex flex-col gap-2" aria-busy>
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon="search_off"
            title={t("lib.empty")}
            action={
              q.trim().length >= 2 ? (
                <Button variant="secondary" icon="add" onClick={() => onCreate(q.trim())}>
                  {t("lib.create", { name: q.trim() })}
                </Button>
              ) : undefined
            }
          />
        ) : (
          <ul className="flex flex-col">
            {items.slice(0, limit).map((e) => (
              <Row
                key={e.key}
                e={e}
                title={ex(e)}
                sub={subOf(e, ex(e))}
                selected={selected === e.key}
                own={e.source === "custom"}
                archived={e.archived}
              />
            ))}
          </ul>
        )}
        {items.length > limit && (
          <Button
            variant="ghost"
            className="self-center"
            onClick={() => setLimit((l) => l + PAGE * 2)}
          >
            {t("lib.more")}
          </Button>
        )}
      </section>
    </div>
  );

  function subOf(
    e: { name: string | null; equipment: string | null; primary: readonly MuscleGroup[] },
    title: string,
  ) {
    return [
      e.name && e.name !== title ? e.name : null,
      e.equipment ? t(`eq.${e.equipment}` as MessageKey) : null,
      e.primary[0] ? t(`muscle.${e.primary[0]}` as MessageKey) : null,
    ]
      .filter(Boolean)
      .join(" · ");
  }

  const eqSheet = (
    <Sheet
      open={eqOpen}
      onOpenChange={setEqOpen}
      title={t("lib.equipment")}
      closeLabel={t("common.close")}
    >
      <div className="flex flex-wrap gap-2">
        {[null, ...EQUIPMENT].map((eq) => (
          <ChoiceChip
            key={eq ?? "any"}
            label={eq ? capitalize(t(`eq.${eq}` as MessageKey)) : t("lib.equipment.any")}
            selected={equipment === eq}
            onClick={() => {
              setFilter(() => setEquipment(eq));
              setEqOpen(false);
            }}
          />
        ))}
      </div>
    </Sheet>
  );

  const header = {
    title: t("lib.title"),
    meta: all.data ? t("lib.meta", { n: libraryCount, own }) : undefined,
    large: true,
    actions: <IconButton icon="add" label={t("lib.add")} onClick={() => onCreate("")} />,
  };

  if (layout === "expanded") {
    return (
      <ScreenShell
        header={header}
        primary={
          <div className="grid grid-cols-[200px_minmax(0,1fr)] items-start gap-6">
            <nav aria-label={t("lib.filters")} className="sticky top-6 flex flex-col gap-4">
              <div className="flex flex-col items-start gap-2">{groupChips}</div>
              <MetaLabel>{t("lib.equipment")}</MetaLabel>
              <div className="flex flex-col items-start gap-2">
                {[null, ...EQUIPMENT].map((eq) => (
                  <ChoiceChip
                    key={eq ?? "any"}
                    label={eq ? capitalize(t(`eq.${eq}` as MessageKey)) : t("lib.equipment.any")}
                    selected={equipment === eq}
                    onClick={() => setFilter(() => setEquipment(eq))}
                  />
                ))}
              </div>
            </nav>
            <div className="flex min-w-0 flex-col gap-4">
              {searchBox}
              {list}
            </div>
          </div>
        }
        tertiary={aside}
        tabs={{ tertiary: { label: t("card.title"), icon: "info" } }}
      />
    );
  }

  return (
    <>
      <ScreenShell
        header={header}
        primary={
          <div className="flex flex-col gap-4">
            {searchBox}
            <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
              {groupChips}
              {eqChip}
            </div>
            {list}
          </div>
        }
        tertiary={layout === "compact" ? undefined : aside}
        tabs={{ tertiary: { label: t("card.title"), icon: "info" } }}
      />
      {eqSheet}
    </>
  );
}

function Row({
  e,
  title,
  sub,
  selected,
  e1rmG,
  own,
  archived,
}: {
  e: { key: string; primary: MuscleGroup[]; secondary: MuscleGroup[] };
  title: string;
  sub: string;
  selected: boolean;
  e1rmG?: number | null;
  own?: boolean;
  archived?: boolean;
}) {
  const { t } = useI18n();
  const { e1 } = useWeight();
  return (
    <li>
      <a
        href={href({ tab: "exercises", key: e.key })}
        aria-current={selected ? "page" : undefined}
        className={cn(
          "flex min-h-16 items-center gap-4 rounded-md px-1 py-2 transition-state hover:bg-surface",
          selected && "bg-surface",
        )}
      >
        <span className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-md bg-surface-high">
          {e.primary.length > 0 ? (
            <BodyMap
              view={viewFor(e.primary)}
              levels={levelsOf(e.primary, e.secondary)}
              width={40}
              crop={cropFor(e.primary)}
              mini
            />
          ) : (
            <Icon name="fitness_center" className="text-on-surface-variant" />
          )}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-center gap-2">
            <span className="t-title-md truncate">{title}</span>
            {own && (
              <span className="t-label-sm shrink-0 rounded-full bg-surface-high px-2 py-0.5 normal-case text-on-surface-variant">
                {t("lib.own")}
              </span>
            )}
            {archived && (
              <span className="t-label-sm shrink-0 normal-case text-on-surface-muted">
                {t("lib.archived")}
              </span>
            )}
          </span>
          {sub && <span className="t-body-md truncate text-on-surface-variant">{sub}</span>}
        </span>
        {e1rmG ? (
          <span className="flex shrink-0 flex-col items-end">
            <span className="t-title-md tabular-nums">{e1(e1rmG)}</span>
            <span className="t-label-sm normal-case text-on-surface-variant">e1RM</span>
          </span>
        ) : (
          <Icon name="chevron_right" className="text-on-surface-variant" />
        )}
      </a>
    </li>
  );
}
