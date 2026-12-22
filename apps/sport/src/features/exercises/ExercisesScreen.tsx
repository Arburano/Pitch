import {
  type AnalyticsExerciseRow,
  EQUIPMENT,
  type Equipment,
  type ExerciseView,
  MUSCLE_GROUPS,
  type MuscleGroup,
} from "@study/sport-module";
import { Button, EmptyState, Input, Sheet, Skeleton, useLayoutClass } from "@study/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { go, href } from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import { useCommand } from "../../shared/data";
import { ExerciseThumb } from "../../shared/Figure";
import { capitalize } from "../../shared/format";
import { useNames } from "../../shared/hooks";
import { RoundButton, StudioScreen } from "../../shared/studio";
import { ChoiceChip, ErrorCard, useWeight } from "../../shared/ui";
import { ExerciseCard } from "./ExerciseCard";
import { ExerciseForm } from "./ExerciseForm";

/** Групи-чипи бібліотеки → групи м'язів (основні); «постава» — власна категорія вправ. */
const GROUPS: Record<string, MuscleGroup[]> = {
  chest: ["chest"],
  back: ["lats", "traps", "lowerback"],
  shoulders: ["delts"],
  legs: ["quads", "hamstrings", "glutes", "adductors", "calves"],
  arms: ["biceps", "triceps", "forearms"],
  core: ["abs", "obliques"],
};
const POSTURE = "posture";
const GROUP_IDS = ["all", ...Object.keys(GROUPS), POSTURE];

const PAGE = 24;

/** Фільтр і місце в списку переживають перехід у картку й назад. */
const kept = { q: "", group: "all", equipment: null as Equipment | null, limit: PAGE, scroll: 0 };

interface SearchResult {
  total: number;
  items: ExerciseView[];
}

/** Вкладка «Вправи»: бібліотека з фігурами або картка вправи. */
export function ExercisesScreen({
  exerciseKey,
  muscle,
}: {
  exerciseKey: string | null;
  muscle: string | null;
}) {
  return exerciseKey ? (
    <ExerciseCard key={exerciseKey} exerciseKey={exerciseKey} />
  ) : (
    <Library key={muscle ?? ""} muscle={muscle} />
  );
}

function Library({ muscle }: { muscle: string | null }) {
  const { t, locale } = useI18n();
  const layout = useLayoutClass();
  const { ex } = useNames();
  const { e1, unitLabel } = useWeight();
  const routeMuscle = MUSCLE_GROUPS.find((m) => m === muscle) ?? null;
  const [q, setQ] = useState(routeMuscle ? "" : kept.q);
  const [group, setGroup] = useState(kept.group);
  const [equipment, setEquipment] = useState(kept.equipment);
  const [limit, setLimit] = useState(kept.limit);
  const [eqOpen, setEqOpen] = useState(false);
  const [form, setForm] = useState<string | null>(null);
  const muscles = routeMuscle ? [routeMuscle] : (GROUPS[group] ?? null);
  const posture = !routeMuscle && group === POSTURE;
  const filtered = Boolean(q.trim() || muscles || posture || equipment);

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
  const recentQ = useCommand<{ items: AnalyticsExerciseRow[] }>("sport.analytics.exercises", {
    range: "all",
  });
  const res = filtered ? search : all;
  const done = useMemo(
    () => new Map((recentQ.data?.items ?? []).map((e) => [e.key, e])),
    [recentQ.data],
  );
  const items = useMemo(() => {
    const list = (res.data?.items ?? []).filter((e) => !posture || e.category === POSTURE);
    if (q.trim()) return list;
    const collator = new Intl.Collator(locale === "uk" ? "uk" : "en");
    const bare = (e: ExerciseView) => ex(e).replace(/^[^\p{L}\p{N}]+/u, "");
    // Спершу ті, що користувач уже робить, далі за абеткою.
    return [...list].sort(
      (a, b) =>
        (done.get(b.key)?.workouts ?? 0) - (done.get(a.key)?.workouts ?? 0) ||
        collator.compare(bare(a), bare(b)),
    );
  }, [res.data, q, locale, ex, posture, done]);

  // Місце в списку: зберігаємо під час гортання, повертаємо один раз, коли список готовий.
  const ready = Boolean(res.data);
  const restored = useRef(false);
  useEffect(() => {
    if (!ready) return;
    if (!restored.current) {
      restored.current = true;
      if (!routeMuscle && kept.scroll) globalThis.scrollTo?.(0, kept.scroll);
    }
    const on = () => {
      kept.scroll = globalThis.scrollY;
    };
    addEventListener("scroll", on, { passive: true });
    return () => removeEventListener("scroll", on);
  }, [ready, routeMuscle]);
  useEffect(() => {
    if (!routeMuscle) Object.assign(kept, { q, group, equipment, limit });
  }, [routeMuscle, q, group, equipment, limit]);

  const setFilter = (fn: () => void) => {
    fn();
    setLimit(PAGE);
  };
  const own = (all.data?.items ?? []).filter((e) => e.source === "custom").length;

  const valueFor = (e: ExerciseView) => {
    const row = done.get(e.key);
    if (row?.e1rmG) return `${e1(row.e1rmG)} ${unitLabel}`;
    if (e.archived) return t("lib.archived");
    if (e.source === "custom") return t("lib.own");
    return e.primary[0] ? t(`muscle.${e.primary[0]}` as MessageKey) : "";
  };

  return (
    <>
      <StudioScreen
        title={t("lib.title")}
        sub={
          all.data
            ? t("lib.meta", { n: all.data.total }) + (own ? t("lib.meta.own", { own }) : "")
            : ""
        }
        actions={<RoundButton icon="add" label={t("lib.add")} onClick={() => setForm("")} />}
        dark={
          <div className="flex flex-col gap-4">
            <Input
              icon="search"
              value={q}
              onChange={(e) => setFilter(() => setQ(e.target.value))}
              placeholder={t("lib.search")}
              aria-label={t("lib.searchLabel")}
              className="bg-glass! h-12! max-w-2xl rounded-xl! border-transparent!"
            />
            <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none]">
              {routeMuscle && (
                <ChoiceChip
                  label={capitalize(t(`muscle.${routeMuscle}` as MessageKey))}
                  icon="close"
                  selected
                  onClick={() => go({ tab: "exercises" })}
                />
              )}
              {GROUP_IDS.map((g) => (
                <ChoiceChip
                  key={g}
                  label={g === "all" ? t("lib.all") : t(`lib.group.${g}` as MessageKey)}
                  selected={!routeMuscle && group === g}
                  onClick={() =>
                    setFilter(() => {
                      setGroup(g);
                      kept.group = g;
                      if (routeMuscle) go({ tab: "exercises" });
                    })
                  }
                />
              ))}
              <ChoiceChip
                label={
                  equipment ? capitalize(t(`eq.${equipment}` as MessageKey)) : t("lib.equipment")
                }
                icon="tune"
                selected={equipment !== null}
                onClick={() => setEqOpen(true)}
              />
            </div>
            {res.status === "error" ? (
              <ErrorCard title={t("state.error")} message={res.message} onRetry={res.retry} />
            ) : !res.data ? (
              <div className="grid grid-cols-2 gap-3" aria-busy>
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-52" />
                ))}
              </div>
            ) : items.length === 0 ? (
              <EmptyState
                icon="search_off"
                title={t("lib.empty")}
                action={
                  q.trim().length >= 2 ? (
                    <Button variant="secondary" icon="add" onClick={() => setForm(q.trim())}>
                      {t("lib.create", { name: q.trim() })}
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <>
                {q.trim() && (
                  <p className="t-body-md text-on-surface-variant" role="status">
                    {t("lib.results", { n: items.length })}
                  </p>
                )}
                <ul
                  className={
                    layout === "expanded"
                      ? "grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-x-4 gap-y-6"
                      : "grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-3 gap-y-5"
                  }
                >
                  {items.slice(0, limit).map((e) => (
                    <li key={e.key}>
                      <a
                        href={href({ tab: "exercises", key: e.key })}
                        className="flex h-full flex-col transition-state hover:opacity-80"
                      >
                        <ExerciseThumb exercise={e} className="mb-2 aspect-square w-full" />
                        <span className="t-title-md">{ex(e)}</span>
                        <span className="t-body-md text-on-surface-variant">{valueFor(e)}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {items.length > limit && (
              <Button
                variant="outline"
                className="h-12! self-center rounded-xl! px-8!"
                onClick={() => setLimit((l) => l + PAGE * 2)}
              >
                {t("lib.more")}
              </Button>
            )}
          </div>
        }
      />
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
      <ExerciseForm
        open={form !== null}
        onClose={() => setForm(null)}
        exercise={null}
        presetName={form ?? ""}
        onSaved={(key) => go({ tab: "exercises", key })}
      />
    </>
  );
}
