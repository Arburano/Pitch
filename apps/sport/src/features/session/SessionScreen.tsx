import type {
  PrHit,
  SetLogResult,
  SetView,
  SuggestOutput,
  TodayItem,
  TodayResult,
  WorkoutDetail,
} from "@study/sport-module";
import {
  Button,
  cn,
  EmptyState,
  Icon,
  IconButton,
  Keycap,
  ScreenShell,
  Skeleton,
  useLayoutClass,
} from "@study/ui";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { go } from "../../app/route";
import { type TFunction, useI18n } from "../../i18n";
import { BodyMap, levelsOf } from "../../shared/BodyMap";
import { errorMessage, useCommand, useSport } from "../../shared/data";
import { clock, elapsed, repsRange } from "../../shared/format";
import { useExercises, useNames, useNow } from "../../shared/hooks";
import { topPr, usePrText } from "../../shared/prs";
import { SetHeader, SetLine } from "../../shared/SetLine";
import { ErrorCard, PrBanner, Section, Stepper, useSettings, useWeight } from "../../shared/ui";
import {
  adjustRest,
  type Block,
  blockOrder,
  blocksOf,
  buildRows,
  type Extras,
  nextPending,
  parseRest,
  REST_KEY,
  type RestTimer,
  RIR_CHOICES,
  restAfter,
  restLeftS,
  type SessionRow,
  startRest,
  stepOf,
} from "./logic";
import {
  InfoCard,
  type MenuAction,
  MenuSheet,
  NoteSheet,
  PlatesPanel,
  PlatesSheet,
  RestButtons,
  RestRing,
  SwapSheet,
  usePlatesLine,
} from "./parts";

/** Локальний стан сесії поверх бази: додані підходи/вправи, заміни (переживає перезавантаження). */
interface Local {
  extras: Record<string, Extras>;
  added: string[];
  swaps: Record<string, string>;
}
const EMPTY_LOCAL: Local = { extras: {}, added: [], swaps: {} };
const NO_ITEMS: TodayItem[] = [];
const localKey = (workoutId: string) => `sport.session.${workoutId}`;

function readLocal(workoutId: string): Local {
  try {
    const raw = globalThis.localStorage?.getItem(localKey(workoutId));
    if (!raw) return EMPTY_LOCAL;
    const v = JSON.parse(raw) as Partial<Local>;
    return { extras: v.extras ?? {}, added: v.added ?? [], swaps: v.swaps ?? {} };
  } catch {
    return EMPTY_LOCAL;
  }
}

/** Пункт для вправи поза планом (вільне тренування, «+ Вправа»). */
function adHocItem(key: string, s: SuggestOutput, ord: number): TodayItem {
  return {
    id: `x:${key}`,
    dayId: "",
    ord,
    exerciseKey: key,
    exerciseName: null,
    exerciseNameUk: null,
    groupLabel: null,
    sets: s.sets,
    repsMin: s.repsMin,
    repsMax: s.repsMax,
    durationMinS: null,
    durationMaxS: null,
    rirMin: s.rir,
    rirMax: s.rir,
    restS: s.restS,
    warmupSets: 0,
    technique: null,
    load: null,
    progression: null,
    notes: null,
    suggestion: s,
  };
}

interface Draft {
  loadG: number | null;
  reps: number | null;
  rir: number | null;
}

interface LastPr {
  pr: PrHit;
  exerciseKey: string;
  set: SetView;
}

/** Підписи шторки (ключі `Labels` плагіна lifeos-notify); `{time}`, `{title}` підставляє Kotlin. */
export function notifyLabels(t: TFunction): Record<string, string> {
  return {
    channelTimer: t("notify.channelTimer"),
    channelTimerEnd: t("notify.channelTimerEnd"),
    timerNone: t("notify.timerNone"),
    timerPomodoro: t("notify.timerRest"),
    timerStopwatch: t("notify.timerWorkout"),
    timerPaused: t("notify.timerPaused"),
    timerOverrun: t("notify.timerOverrun"),
    timerEndTitle: t("notify.timerEndTitle"),
    timerEndText: t("notify.timerEndText"),
    pause: t("notify.pause"),
    resume: t("notify.resume"),
    stop: t("notify.stop"),
    privateTimer: t("notify.private"),
  };
}

export function SessionScreen() {
  const { t } = useI18n();
  const today = useCommand<TodayResult>("sport.workout.today", {});
  // Активне тренування — з «сьогодні»; без нього `workout.get` не викликаємо (не помилка).
  const activeId = today.data?.active?.id ?? null;
  const workout = useCommand<WorkoutDetail>(
    "sport.workout.get",
    activeId ? { id: activeId } : null,
  );
  const back = (
    <IconButton
      icon="arrow_back"
      label={t("session.collapse")}
      onClick={() => go({ tab: "train" })}
    />
  );
  if (workout.status === "error" || (today.data && !activeId)) {
    return (
      <ScreenShell
        header={{ title: t("session.title"), back }}
        primary={
          <EmptyState
            icon="fitness_center"
            title={t("session.none")}
            description={t("session.none.text")}
            action={
              <Button variant="secondary" icon="arrow_back" onClick={() => go({ tab: "train" })}>
                {t("nav.train")}
              </Button>
            }
          />
        }
      />
    );
  }
  if (!workout.data || !today.data) {
    return (
      <ScreenShell
        header={{ title: t("session.title"), back }}
        immersive
        primary={
          <div className="flex flex-col gap-3" aria-busy>
            {today.status === "error" && (
              <ErrorCard title={t("state.error")} message={today.message} onRetry={today.retry} />
            )}
            <Skeleton className="h-8 w-3/4" />
            <Skeleton className="h-16" />
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
          </div>
        }
      />
    );
  }
  return <Session today={today.data} detail={workout.data} />;
}

function Session({ today, detail }: { today: TodayResult; detail: WorkoutDetail }) {
  const { t, locale } = useI18n();
  const layout = useLayoutClass();
  const { invoke, mutate, restAlarm } = useSport();
  const settingsQ = useSettings();
  const settings = settingsQ.data;
  const { ex } = useNames();
  const { w, unitLabel } = useWeight();
  const prText = usePrText();
  const workoutId = detail.workout.id;
  const now = useNow(1000);

  // ── локальний стан ──
  const [local, setLocal] = useState<Local>(() => readLocal(workoutId));
  useEffect(() => {
    globalThis.localStorage?.setItem(localKey(workoutId), JSON.stringify(local));
  }, [local, workoutId]);

  // ── пункти: план дня (з замінами) + додані вправи ──
  const planned = today.day && today.active?.id === workoutId ? today.day.items : NO_ITEMS;
  const logged = useMemo(() => detail.exercises.flatMap((e) => e.sets), [detail]);
  const plannedIds = useMemo(() => new Set(planned.map((i) => i.id)), [planned]);
  const adHocKeys = useMemo(() => {
    const keys = [...local.added];
    for (const s of logged) {
      if ((!s.planItemId || !plannedIds.has(s.planItemId)) && !keys.includes(s.exerciseKey)) {
        keys.push(s.exerciseKey);
      }
    }
    return keys;
  }, [local.added, logged, plannedIds]);
  const swapKeys = Object.entries(local.swaps).filter(([id]) => plannedIds.has(id));
  const suggestKeys = [...adHocKeys, ...swapKeys.map(([, k]) => k)];
  const [suggestions, setSuggestions] = useState<Map<string, SuggestOutput>>(new Map());
  const suggestSig = suggestKeys.join("|");
  useEffect(() => {
    let alive = true;
    const keys = suggestSig ? suggestSig.split("|") : [];
    Promise.all(
      keys.map((k) =>
        invoke<SuggestOutput>("sport.set.suggest", { exerciseKey: k, workoutId }).then(
          (s) => [k, s] as const,
          (e: unknown) => {
            console.error("sport: suggest failed", e);
            return null;
          },
        ),
      ),
    ).then((rs) => {
      if (alive) setSuggestions(new Map(rs.filter((r) => r !== null)));
    });
    return () => {
      alive = false;
    };
  }, [suggestSig, workoutId, invoke]);

  const items: TodayItem[] = useMemo(() => {
    const out: TodayItem[] = planned.map((it) => {
      const key = local.swaps[it.id];
      const s = key ? suggestions.get(key) : undefined;
      if (!key || !s) return it;
      return {
        ...it,
        exerciseKey: key,
        exerciseName: null,
        exerciseNameUk: null,
        suggestion: { ...s, sets: it.suggestion.sets, warmups: [] },
      };
    });
    adHocKeys.forEach((k, i) => {
      const s = suggestions.get(k);
      if (s) out.push(adHocItem(k, s, planned.length + i));
    });
    return out;
  }, [planned, local.swaps, adHocKeys, suggestions]);

  const exercises = useExercises(items.map((i) => i.exerciseKey));
  // Підходи поза планом — до псевдопунктів `x:<key>`.
  const loggedForRows = useMemo(
    () =>
      logged.map((s) =>
        s.planItemId && plannedIds.has(s.planItemId)
          ? s
          : { ...s, planItemId: `x:${s.exerciseKey}` },
      ),
    [logged, plannedIds],
  );
  const blocks = useMemo(() => blocksOf(items), [items]);
  const rowsOf = useCallback(
    (it: TodayItem) =>
      buildRows(it, loggedForRows, local.extras[it.id], {
        stepG: stepOf(it),
      }),
    [loggedForRows, local.extras],
  );
  const blockRows = useMemo(() => blocks.map((b) => b.items.map(rowsOf)), [blocks, rowsOf]);
  const ordered = useMemo(() => blockRows.map((r) => blockOrder(r)), [blockRows]);
  const blockDone = ordered.map((o) => o.length > 0 && nextPending(o) === null);

  // ── поточний блок і рядок ──
  const [bi, setBi] = useState<number | null>(null);
  const firstOpen = blockDone.findIndex((d) => !d);
  const cur = Math.min(bi ?? Math.max(firstOpen, 0), Math.max(0, blocks.length - 1));
  const block: Block | undefined = blocks[cur];
  const curOrdered = ordered[cur] ?? [];
  const [sel, setSel] = useState<string | null>(null);
  const selRow = curOrdered.find((r) => r.key === sel) ?? nextPending(curOrdered);
  const selItem = block?.items.find((i) => i.id === selRow?.itemId) ?? block?.items[0];
  const selExercise = selItem ? exercises.get(selItem.exerciseKey) : undefined;
  const allDone = blocks.length > 0 && blockDone.every(Boolean);

  // ── чернетка значень поточного рядка ──
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const draft: Draft | null = selRow
    ? (drafts[selRow.key] ?? { loadG: selRow.loadG, reps: selRow.reps, rir: selRow.rir })
    : null;
  const setDraft = (patch: Partial<Draft>) => {
    if (!selRow || !draft) return;
    setDrafts((d) => ({ ...d, [selRow.key]: { ...draft, ...patch } }));
  };
  const step = stepOf(selItem);

  // ── таймер відпочинку ──
  const [rest, setRestState] = useState<RestTimer | null>(() => {
    const r = parseRest(globalThis.localStorage?.getItem(REST_KEY) ?? null);
    return r && r.workoutId === workoutId && r.endAt > Date.now() ? r : null;
  });
  const setRest = useCallback(
    (r: RestTimer | null) => {
      setRestState(r);
      if (r) {
        globalThis.localStorage?.setItem(REST_KEY, JSON.stringify(r));
        restAlarm.schedule(r.endAt, {
          sound: settings?.timerSound ?? true,
          vibrate: settings?.timerVibrate ?? true,
          title: detail.workout.title,
        });
      } else {
        globalThis.localStorage?.removeItem(REST_KEY);
        restAlarm.cancel();
      }
    },
    [restAlarm, settings, detail.workout.title],
  );
  // Шторка Android: «тренування триває», підписи мовою UI, відновлений відпочинок, «Стоп» зі шторки.
  const startedAtMs = detail.workout.startedAt ?? null;
  const workoutTitle = detail.workout.title;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `t` змінюється разом з `locale`
  useEffect(() => {
    restAlarm.labels(notifyLabels(t));
  }, [restAlarm, locale]);
  useEffect(() => {
    if (startedAtMs !== null)
      restAlarm.workout({ id: workoutId, title: workoutTitle, startedAt: startedAtMs });
  }, [restAlarm, workoutId, workoutTitle, startedAtMs]);
  useEffect(() => restAlarm.onSkip(() => setRest(null)), [restAlarm, setRest]);
  const restoredRest = useRef(false);
  useEffect(() => {
    if (restoredRest.current || !settings) return;
    restoredRest.current = true;
    if (rest && rest.endAt > Date.now()) setRest(rest);
  }, [rest, settings, setRest]);
  const resting = rest !== null && restLeftS(rest, now) > 0;
  useEffect(() => {
    if (rest && restLeftS(rest, now) <= 0) {
      const timer = setTimeout(() => setRest(null), 800);
      return () => clearTimeout(timer);
    }
  }, [rest, now, setRest]);

  // ── запис підходу ──
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  const [lastPr, setLastPr] = useState<LastPr | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const restFor = (row: SessionRow) => {
    const items = block?.items ?? [];
    const it = items.at(-1) ?? selItem;
    const s = it?.restS ?? it?.suggestion.restS ?? settings?.restDefaults.compoundS ?? 120;
    return row.kind === "drop" ? Math.max(s, 60) : s;
  };

  const logRow = async (row: SessionRow) => {
    if (!draft || busy) return;
    const values =
      row.key === selRow?.key ? draft : { loadG: row.loadG, reps: row.reps, rir: row.rir };
    setBusy(true);
    setFailed(null);
    const isAdHoc = row.itemId.startsWith("x:");
    try {
      const res = row.logged
        ? await mutate<SetLogResult>("sport.set.update", {
            id: row.logged.id,
            loadG: values.loadG,
            reps: values.reps,
            rir: row.kind === "warmup" ? null : values.rir,
          })
        : await mutate<SetLogResult>("sport.set.log", {
            workoutId,
            exerciseKey: row.exerciseKey,
            planItemId: isAdHoc ? null : row.itemId,
            kind: row.kind,
            groupLabel: block?.label ?? null,
            loadG: values.loadG,
            reps: values.reps,
            rir: row.kind === "warmup" ? null : values.rir,
          });
      const pr = topPr(res.prs);
      if (pr && !row.logged) setLastPr({ pr, exerciseKey: row.exerciseKey, set: res.set });
      setSel(null);
      if (!row.logged) {
        if (restAfter(curOrdered, row)) setRest(startRest(workoutId, restFor(row), Date.now()));
        const left = curOrdered.filter((r) => r.logged === null && r.key !== row.key);
        if (left.length === 0) {
          const next = blockDone.findIndex((d, i) => !d && i !== cur);
          if (next >= 0) setBi(next);
        }
      } else {
        setNotice(t("session.updated"));
      }
    } catch (e) {
      console.error("sport: set log failed", e);
      setFailed({ key: row.key, message: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 2500);
    return () => clearTimeout(timer);
  }, [notice]);

  const addExtra = (kind: keyof Extras) => {
    if (!selItem) return;
    setLocal((l) => {
      const e = l.extras[selItem.id] ?? { work: 0, drop: 0 };
      return { ...l, extras: { ...l.extras, [selItem.id]: { ...e, [kind]: e[kind] + 1 } } };
    });
  };

  // ── шторки ──
  const [sheet, setSheet] = useState<null | "plates" | "swap" | "note" | "menu" | "add">(null);
  const close = () => setSheet(null);

  const doneSets = detail.setCount;
  const startedAt = detail.workout.startedAt ?? now;
  const title = detail.workout.title;
  const meta = t("session.meta", {
    time: elapsed(now - startedAt),
    n: Math.min(cur + 1, Math.max(1, blocks.length)),
    of: Math.max(1, blocks.length),
  });

  // ── клавіатура (ПК) ──
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e) => {
    if (layout !== "expanded" || sheet) return;
    if (e.target instanceof HTMLElement && e.target.closest("input, textarea, [role=dialog]"))
      return;
    if (!selRow || !draft) return;
    if (e.key === "Enter") {
      e.preventDefault();
      void logRow(selRow);
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const d = e.key === "ArrowUp" ? step : -step;
      setDraft({ loadG: Math.max(0, (draft.loadG ?? 0) + d) });
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      const d = e.key === "ArrowRight" ? 1 : -1;
      setDraft({ reps: Math.max(0, (draft.reps ?? 0) + d) });
    } else if (e.key === "r" || e.key === "R") {
      setDraft({ rir: ((draft.rir ?? -1) + 1) % 5 });
    }
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keyRef.current(e);
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, []);

  const menuActions: MenuAction[] = [
    { id: "swap", icon: "swap_horiz", label: t("session.swap"), onClick: () => setSheet("swap") },
    { id: "set", icon: "add", label: t("session.addSet"), onClick: () => addExtra("work") },
    { id: "drop", icon: "bolt", label: t("session.addDrop"), onClick: () => addExtra("drop") },
    { id: "note", icon: "description", label: t("session.note"), onClick: () => setSheet("note") },
    {
      id: "add",
      icon: "playlist_add",
      label: t("session.addExercise"),
      onClick: () => setSheet("add"),
    },
    {
      id: "timer",
      icon: "timer",
      label: t("session.timer"),
      onClick: () => setRest(startRest(workoutId, selItem?.restS ?? 90, Date.now())),
    },
    {
      id: "finish",
      icon: "flag",
      label: t("session.finish"),
      onClick: () => go({ tab: "finish" }),
    },
    {
      id: "abandon",
      icon: "delete",
      label: t("session.abandon"),
      danger: true,
      onClick: () => {
        if (!globalThis.confirm?.(t("session.abandon.confirm"))) return;
        void mutate("sport.workout.abandon", {})
          .then(() => {
            setRest(null);
            restAlarm.workout(null);
            globalThis.localStorage?.removeItem(localKey(workoutId));
            go({ tab: "train" });
          })
          .catch((e: unknown) => setNotice(errorMessage(e)));
      },
    },
  ];

  // ── частини екрана ──
  const progress = (
    <div className="flex gap-1.5" role="tablist" aria-label={t("session.progress")}>
      {blocks.map((b, i) => (
        <button
          key={b.items[0]?.id ?? i}
          type="button"
          role="tab"
          aria-selected={i === cur}
          aria-label={t("session.goTo", {
            n: i + 1,
            name: ex(exercises.get(b.items[0]?.exerciseKey ?? "") ?? b.items[0]),
          })}
          onClick={() => {
            setBi(i);
            setSel(null);
          }}
          className="flex h-6 flex-1 items-center"
        >
          <span
            className={cn(
              "h-1 w-full rounded-full",
              i === cur ? "bg-on-surface" : blockDone[i] ? "bg-accent" : "bg-surface-highest",
            )}
          />
        </button>
      ))}
    </div>
  );

  const prBanner = lastPr ? (
    <PrBanner>
      {prText.banner(
        lastPr.pr,
        ex(exercises.get(lastPr.exerciseKey), lastPr.exerciseKey).toLowerCase(),
        lastPr.set,
      )}
    </PrBanner>
  ) : null;

  const labels = { n: "#", prev: t("set.prev"), load: unitLabel, reps: t("set.reps"), rir: "RIR" };
  const rowLine = (row: SessionRow, it: TodayItem, compact: boolean) => {
    const isSel = row.key === selRow?.key;
    const d = isSel && draft ? draft : row;
    const label =
      row.kind === "warmup" ? t("set.warmupShort") : row.kind === "drop" ? "↓" : String(row.n);
    return (
      <SetLine
        key={row.key}
        label={label}
        prev={
          row.prev
            ? `${w(row.prev.loadG)} × ${row.prev.reps ?? "–"}`
            : row.kind === "work"
              ? ""
              : null
        }
        load={w(d.loadG)}
        reps={d.reps === null ? "–" : String(d.reps)}
        rir={row.kind === "warmup" || d.rir === null ? "–" : String(d.rir)}
        done={row.logged !== null}
        current={isSel && !allDone}
        warmup={row.kind === "warmup"}
        drop={row.kind === "drop"}
        pr={Boolean(lastPr && row.logged && lastPr.set.id === row.logged.id)}
        failed={failed?.key === row.key}
        dense={compact}
        onSelect={() => {
          setSel(row.key);
          setBi(cur);
        }}
        selectLabel={t("session.selectSet", {
          n: label,
          name: ex(exercises.get(it.exerciseKey) ?? it),
        })}
        onCheck={() => {
          setSel(row.key);
          void logRow(row);
        }}
        checkLabel={t("session.logSet", { n: label })}
      />
    );
  };

  const target = (it: TodayItem) => {
    const s = it.suggestion;
    return [
      `${s.sets} × ${repsRange(s.repsMin, s.repsMax)}`,
      s.rir !== null ? `RIR ${s.rir}` : null,
      (it.restS ?? s.restS) ? t("session.rest", { time: clock(it.restS ?? s.restS) }) : null,
    ]
      .filter(Boolean)
      .join(" · ");
  };

  const ruleCard = (it: TodayItem) => {
    const s = it.suggestion;
    const last = s.last?.sets.map((x) => x.reps ?? "–").join(", ");
    const lastLoad = s.last?.sets[0]?.loadG ?? null;
    const rule =
      s.rule.type === "double"
        ? t("rule.double")
        : s.rule.type === "linear"
          ? t("rule.linear")
          : s.rule.type === "rir"
            ? t("rule.rir")
            : t("rule.none");
    let text = "";
    if (s.reason === "deload_week") text = t("reason.deload");
    else if (s.reason === "increase")
      text = t("reason.increase", { load: `${w(s.loadG)} ${unitLabel}` });
    else if (s.reason === "pick_load") text = t("reason.pick");
    else if (s.repsMax !== null && s.sets) {
      text = t("reason.hold", {
        sets: s.sets,
        reps: s.repsMax,
        load: `${w((s.loadG ?? 0) + (it.suggestion.incrementG ?? 0))} ${unitLabel}`,
      });
    }
    return (
      <div className="flex items-start gap-3 rounded-lg bg-surface p-3">
        <Icon name="trending_up" className="text-accent" />
        <p className="t-body-md">
          <strong>{rule}.</strong>{" "}
          {last && lastLoad !== null ? t("reason.last", { load: w(lastLoad), reps: last }) : ""}{" "}
          {text}
        </p>
      </div>
    );
  };

  const exerciseBlock = (compact: boolean) => {
    if (!block) return null;
    const single = block.items.length === 1 ? block.items[0] : null;
    return (
      <div className="flex flex-col gap-3">
        {single ? (
          <div className="flex flex-col gap-1">
            <h2 className={compact ? "t-title-lg" : "t-headline-md"}>
              {ex(exercises.get(single.exerciseKey) ?? single, single.exerciseKey)}
            </h2>
            <p className="t-body-md text-on-surface-variant">{target(single)}</p>
          </div>
        ) : (
          <p className="t-label-sm text-accent">
            {t("session.superset", {
              label: block.label ?? "",
              rounds: Math.max(...block.items.map((i) => i.suggestion.sets)),
              time: clock(block.items.at(-1)?.restS ?? 90),
            })}
          </p>
        )}
        {single && !compact && ruleCard(single)}
        <div className={cn("flex flex-col gap-2", !single && "border-l-2 border-accent pl-3")}>
          {single && <SetHeader withPrev labels={labels} />}
          {block.items.map((it, k) => (
            <div key={it.id} className="flex flex-col gap-2">
              {!single && (
                <div className="flex items-baseline justify-between gap-2 pt-1">
                  <span className="t-title-md">
                    {block.label}
                    {k + 1} · {ex(exercises.get(it.exerciseKey) ?? it, it.exerciseKey)}
                  </span>
                  <span className="t-body-md shrink-0 text-on-surface-variant">
                    {repsRange(it.suggestion.repsMin, it.suggestion.repsMax)}
                    {it.suggestion.rir !== null ? ` · RIR ${it.suggestion.rir}` : ""}
                  </span>
                </div>
              )}
              {(blockRows[cur]?.[k] ?? []).map((row) => rowLine(row, it, compact))}
            </div>
          ))}
        </div>
        {failed && (
          <p role="alert" className="t-body-md text-danger">
            {t("session.logFailed", { message: failed.message })}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            className="rounded-full!"
            icon="add"
            onClick={() => addExtra("work")}
          >
            {t("session.chipSet")}
          </Button>
          <Button
            variant="secondary"
            className="rounded-full!"
            icon="bolt"
            onClick={() => addExtra("drop")}
          >
            {t("session.chipDrop")}
          </Button>
          <Button
            variant="secondary"
            className="rounded-full!"
            icon="swap_horiz"
            onClick={() => setSheet("swap")}
          >
            {t("session.chipSwap")}
          </Button>
          <Button
            variant="secondary"
            className="rounded-full!"
            icon="description"
            onClick={() => setSheet("note")}
          >
            {t("session.chipNote")}
          </Button>
        </div>
        {selExercise?.notes && (
          <p className="t-body-md rounded-md bg-surface px-3 py-2 text-on-surface-variant">
            <Icon name="description" size={16} className="mr-1 align-[-3px]" />
            {selExercise.notes}
          </p>
        )}
      </div>
    );
  };

  const platesLine = usePlatesLine(settings);
  const isBarbell = selExercise?.equipment === "barbell";
  const plates =
    isBarbell && draft?.loadG ? (
      <div className="flex items-center justify-between gap-3">
        <span className="t-body-md flex min-w-0 items-center gap-2 text-on-surface-variant">
          <Icon name="fitness_center" size={18} />
          <span className="truncate">{platesLine(draft.loadG)}</span>
        </span>
        <button
          type="button"
          className="t-label-lg shrink-0 text-accent"
          onClick={() => setSheet("plates")}
        >
          {t("plates.open")}
        </button>
      </div>
    ) : null;

  const primaryLabel = allDone
    ? t("session.finish")
    : selRow?.logged
      ? t("session.saveSet")
      : t("session.done");
  const primaryAction = () => {
    if (allDone || !selRow) go({ tab: "finish" });
    else void logRow(selRow);
  };
  const controls = (compactSteppers: boolean, keys: boolean) => (
    <div className="flex flex-col gap-3">
      {draft && !allDone && (
        <>
          <div className="flex gap-3">
            <Stepper
              value={w(draft.loadG ?? 0)}
              caption={t("session.weightCaption", { unit: unitLabel, step: w(step) })}
              decLabel={t("session.weightDown")}
              incLabel={t("session.weightUp")}
              onDec={() => setDraft({ loadG: Math.max(0, (draft.loadG ?? 0) - step) })}
              onInc={() => setDraft({ loadG: (draft.loadG ?? 0) + step })}
              compact={compactSteppers}
            />
            <Stepper
              value={draft.reps === null ? "–" : String(draft.reps)}
              caption={t("set.repsCaption")}
              decLabel={t("session.repsDown")}
              incLabel={t("session.repsUp")}
              onDec={() => setDraft({ reps: Math.max(0, (draft.reps ?? 0) - 1) })}
              onInc={() => setDraft({ reps: (draft.reps ?? 0) + 1 })}
              compact={compactSteppers}
            />
          </div>
          {selRow?.kind !== "warmup" && (
            <div className="grid grid-cols-6 gap-2" role="radiogroup" aria-label="RIR">
              <span className="t-label-lg flex h-11 items-center justify-center rounded-md bg-surface-high text-on-surface-muted">
                RIR
              </span>
              {RIR_CHOICES.map((r) => {
                const on = (draft.rir ?? -1) === r || (r === 4 && (draft.rir ?? 0) >= 4);
                return (
                  // biome-ignore lint/a11y/useSemanticElements: стилізована радіогрупа, стан через aria-checked
                  <button
                    key={r}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setDraft({ rir: r })}
                    className={cn(
                      "h-11 rounded-md t-title-md tabular-nums transition-state",
                      on
                        ? "bg-on-surface text-bg"
                        : "bg-surface-high text-on-surface hover:bg-surface-highest",
                    )}
                  >
                    {r === 4 ? "4+" : r}
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}
      <Button
        className="h-14! rounded-full! t-title-md bg-accent! text-on-accent! hover:brightness-110"
        icon={allDone ? "flag" : "check"}
        disabled={busy || (!allDone && !selRow)}
        onClick={primaryAction}
      >
        {primaryLabel}
        {keys && (
          <Keycap className="ml-1 border-on-accent! bg-transparent! text-on-accent!">Enter</Keycap>
        )}
      </Button>
    </div>
  );

  // Що далі (екран відпочинку).
  const nextRow = nextPending(curOrdered);
  const nextBlock = blocks.find((_, i) => i > cur && !blockDone[i]);
  const nextItem = (row: SessionRow | null) => block?.items.find((i) => i.id === row?.itemId);
  const restInfo = (
    <div className="flex flex-col gap-3">
      {nextRow && (
        <InfoCard
          label={t("rest.nextSet")}
          title={t("rest.nextSetTitle", {
            n: nextRow.kind === "warmup" ? t("set.warmupShort") : nextRow.n,
            load: `${w(drafts[nextRow.key]?.loadG ?? nextRow.loadG)} ${unitLabel}`,
            reps: nextRow.reps ?? "–",
          })}
          text={[
            ex(exercises.get(nextRow.exerciseKey) ?? nextItem(nextRow), nextRow.exerciseKey),
            nextRow.rir !== null ? t("rest.targetRir", { rir: nextRow.rir }) : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        />
      )}
      {nextBlock?.items[0] && (
        <InfoCard
          label={t("rest.then")}
          title={nextBlock.items
            .map((i) => ex(exercises.get(i.exerciseKey) ?? i, i.exerciseKey))
            .join(" + ")}
          text={[
            target(nextBlock.items[0]),
            nextBlock.items[0].suggestion.last
              ? t("rest.lastTime", {
                  sets: `${w(nextBlock.items[0].suggestion.last.sets[0]?.loadG ?? null)} × ${nextBlock.items[0].suggestion.last.sets.map((s) => s.reps ?? "–").join(", ")}`,
                })
              : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        />
      )}
    </div>
  );
  const restControls = rest ? (
    <RestButtons
      onMinus={() => setRest(adjustRest(rest, -15, Date.now()))}
      onPlus={() => setRest(adjustRest(rest, 15, Date.now()))}
      onSkip={() => setRest(null)}
    />
  ) : null;

  const header = {
    title,
    meta,
    back:
      layout === "expanded" ? undefined : (
        <IconButton
          icon="arrow_back"
          label={t("session.collapse")}
          onClick={() => go({ tab: "train" })}
        />
      ),
    actions:
      layout === "expanded" ? (
        <Button
          variant="outline"
          className="rounded-full!"
          icon="flag"
          onClick={() => go({ tab: "finish" })}
        >
          {t("session.finishShort")}
        </Button>
      ) : (
        <>
          <IconButton
            icon="timer"
            label={t("session.timer")}
            onClick={() => setRest(startRest(workoutId, selItem?.restS ?? 90, Date.now()))}
          />
          <IconButton
            icon="more_horiz"
            label={t("session.menu")}
            onClick={() => setSheet("menu")}
          />
        </>
      ),
  };

  const emptyFree = blocks.length === 0 && (
    <EmptyState
      icon="playlist_add"
      title={t("session.empty")}
      description={t("session.empty.text")}
      action={
        <Button variant="secondary" icon="search" onClick={() => setSheet("add")}>
          {t("session.addExercise")}
        </Button>
      }
    />
  );

  let primary: ReactNode;
  let tertiary: ReactNode;
  if (layout === "expanded") {
    primary = (
      <div className="grid grid-cols-[minmax(240px,300px)_minmax(0,1fr)] items-start gap-4">
        <nav
          aria-label={t("session.progress")}
          className="flex flex-col gap-1 rounded-xl bg-surface p-2"
        >
          {blocks.map((b, i) => (
            <button
              key={b.items[0]?.id ?? i}
              type="button"
              aria-current={i === cur ? "step" : undefined}
              onClick={() => {
                setBi(i);
                setSel(null);
              }}
              className={cn(
                "flex flex-col gap-0.5 rounded-md px-3 py-2.5 text-left transition-state",
                i === cur ? "bg-surface-high" : "hover:bg-surface-high",
              )}
            >
              {b.items.map((it, k) => (
                <span key={it.id} className="t-title-md flex items-center gap-2">
                  {blockDone[i] && <Icon name="check" size={16} className="text-accent" />}
                  {b.items.length > 1 ? `${b.label}${k + 1} ` : ""}
                  {ex(exercises.get(it.exerciseKey) ?? it, it.exerciseKey)}
                </span>
              ))}
              <span className="t-body-md text-on-surface-variant tabular-nums">
                {i === cur
                  ? t("session.ofSets", {
                      done: (ordered[i] ?? []).filter((r) => r.logged && r.kind !== "warmup")
                        .length,
                      all: (ordered[i] ?? []).filter((r) => r.kind !== "warmup").length,
                    })
                  : `${b.items[0]?.suggestion.sets ?? 0} × ${repsRange(b.items[0]?.suggestion.repsMin ?? null, b.items[0]?.suggestion.repsMax ?? null)}`}
              </span>
            </button>
          ))}
          <Button
            variant="ghost"
            className="self-start rounded-full!"
            icon="add"
            onClick={() => setSheet("add")}
          >
            {t("session.exercise")}
          </Button>
        </nav>
        <div className="flex flex-col gap-4 rounded-xl bg-surface p-5">
          {emptyFree || (
            <>
              {exerciseBlock(false)}
              <div className="flex items-end gap-4">
                <div className="flex-1">{controls(false, true)}</div>
              </div>
              <p className="t-body-md text-on-surface-muted">{t("session.keys")}</p>
            </>
          )}
        </div>
      </div>
    );
    tertiary = (
      <div className="flex flex-col gap-6">
        <Section title={t("rest.title")}>
          {rest && resting ? (
            <>
              <RestRing timer={rest} now={now} size="sm" />
              {restControls}
            </>
          ) : (
            <Button
              variant="secondary"
              icon="timer"
              onClick={() => setRest(startRest(workoutId, selItem?.restS ?? 90, Date.now()))}
            >
              {t("session.timer")}
            </Button>
          )}
        </Section>
        {prBanner}
        {isBarbell && settings && draft?.loadG ? (
          <Section title={t("plates.block", { load: `${w(draft.loadG)} ${unitLabel}` })}>
            <PlatesPanel
              loadG={draft.loadG}
              settings={settings}
              onApply={(g) => setDraft({ loadG: g })}
            />
          </Section>
        ) : null}
        <Section
          title={t("note.title")}
          aside={
            <button
              type="button"
              className="t-label-lg text-accent"
              onClick={() => setSheet("note")}
            >
              {t("common.edit")}
            </button>
          }
        >
          <p className="t-body-md text-on-surface-variant">
            {selExercise?.notes || t("note.none")}
          </p>
        </Section>
        {selExercise && (
          <div className="flex justify-center gap-4">
            <BodyMap
              view="front"
              levels={levelsOf(selExercise.primary, selExercise.secondary)}
              width={104}
              label={t("session.muscles")}
            />
            <BodyMap
              view="back"
              levels={levelsOf(selExercise.primary, selExercise.secondary)}
              width={104}
            />
          </div>
        )}
      </div>
    );
  } else if (layout === "compact") {
    primary = (
      <div className="flex flex-col gap-4 pb-[calc(var(--sp-stepper-h)*4+var(--safe-bottom))]">
        {progress}
        {emptyFree ||
          (rest && resting ? (
            <div className="flex flex-col gap-5">
              {prBanner}
              <RestRing timer={rest} now={now} />
              {restControls}
              {restInfo}
              <p className="t-body-md text-center text-on-surface-muted">{t("rest.hint")}</p>
            </div>
          ) : (
            <>
              {exerciseBlock(true)}
              {block?.items.length === 1 && block.items[0] && ruleCard(block.items[0])}
            </>
          ))}
      </div>
    );
  } else {
    // compact-landscape (L1) і medium: підходи | керування.
    primary = (
      <div className="grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] items-start gap-4">
        <div className="flex flex-col gap-3">
          {progress}
          {emptyFree || exerciseBlock(true)}
        </div>
        <div className="sticky top-2 flex flex-col gap-3">
          {rest && resting ? (
            <>
              <RestRing timer={rest} now={now} size="sm" />
              {restControls}
              {prBanner}
              {restInfo}
            </>
          ) : (
            <>
              {prBanner}
              {controls(true, false)}
              {plates}
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      <ScreenShell
        header={header}
        immersive={layout === "compact"}
        primary={primary}
        tertiary={tertiary}
        tabs={{ tertiary: { label: t("rest.title"), icon: "timer" } }}
      />
      {layout === "compact" && !(rest && resting) && blocks.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 flex flex-col gap-3 rounded-t-xl border-t border-outline-variant bg-surface-low px-4 pt-3 pb-[calc(var(--s-4)+var(--safe-bottom))]">
          {plates}
          {controls(false, false)}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="t-body-md fixed inset-x-4 top-[calc(var(--s-4)+var(--safe-top))] z-30 mx-auto max-w-md rounded-md bg-surface-highest px-4 py-3"
        >
          {notice}
        </div>
      )}
      <PlatesSheet
        open={sheet === "plates"}
        onClose={close}
        loadG={draft?.loadG ?? 0}
        settings={settings}
        onApply={(g) => setDraft({ loadG: g })}
      />
      <SwapSheet
        open={sheet === "swap"}
        onClose={close}
        current={selExercise}
        onPick={(key) => {
          if (!selItem) return;
          if (selItem.id.startsWith("x:")) {
            setLocal((l) => ({
              ...l,
              added: [...l.added.filter((k) => k !== selItem.exerciseKey), key],
            }));
          } else {
            setLocal((l) => ({ ...l, swaps: { ...l.swaps, [selItem.id]: key } }));
          }
          setDrafts({});
          setNotice(t("session.swapped"));
        }}
      />
      <SwapSheet
        open={sheet === "add"}
        onClose={close}
        current={undefined}
        title={t("session.addExercise")}
        onPick={(key) => {
          setLocal((l) => ({ ...l, added: l.added.includes(key) ? l.added : [...l.added, key] }));
          setBi(blocks.length);
        }}
      />
      <NoteSheet open={sheet === "note"} onClose={close} exercise={selExercise} />
      <MenuSheet open={sheet === "menu"} onClose={close} actions={menuActions} />
      <span className="sr-only" aria-live="polite">
        {t("session.setsDone", { n: doneSets })}
      </span>
    </>
  );
}
