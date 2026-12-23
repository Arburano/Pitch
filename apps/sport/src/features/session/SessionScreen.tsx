import type { Shot } from "@study/body3d/view";
import type {
  ExerciseView,
  PrHit,
  SetLogResult,
  SetView,
  SuggestOutput,
  TodayItem,
  TodayResult,
  WorkoutDetail,
} from "@study/sport-module";
import { Button, cn, EmptyState, Icon, Keycap, Skeleton, useLayoutClass } from "@study/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { go } from "../../app/route";
import { type MessageKey, type TFunction, useI18n } from "../../i18n";
import { BACK, exerciseShot, LOWER, levelsOf } from "../../shared/clip";
import { errorMessage, useCommand, useSport } from "../../shared/data";
import { ExerciseThumb, useStage } from "../../shared/Figure";
import { clock, elapsed, repsRange } from "../../shared/format";
import { useExercises, useNames, useNow } from "../../shared/hooks";
import { topPr, usePrText } from "../../shared/prs";
import {
  clearSession,
  readSession,
  type SessionLocal,
  writeSession,
} from "../../shared/sessionLocal";
import { Line, RoundButton, SheetScreen, StudioScreen, useTop } from "../../shared/studio";
import {
  BigButton,
  ErrorCard,
  PrBanner,
  Section,
  Stepper,
  useSettings,
  useWeight,
} from "../../shared/ui";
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
  type MenuAction,
  MenuSheet,
  NoteSheet,
  PlatesPanel,
  PlatesSheet,
  RestButtons,
  RestClock,
  SwapSheet,
  usePlatesLine,
} from "./parts";

const NO_ITEMS: TodayItem[] = [];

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
    <RoundButton
      icon="arrow_back"
      label={t("session.collapse")}
      onClick={() => go({ tab: "train" })}
    />
  );
  if (workout.status === "error" || (today.data && !activeId)) {
    return (
      <SheetScreen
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
      <SheetScreen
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
  useTop();
  const workoutId = detail.workout.id;
  const now = useNow(1000);

  // ── локальний стан ──
  const [local, setLocal] = useState<SessionLocal>(() => readSession(workoutId));
  useEffect(() => {
    writeSession(workoutId, local);
  }, [local, workoutId]);

  // ── пункти: план дня (у вільному тренуванні його немає) (з замінами) + додані вправи ──
  const planned =
    today.day && today.active?.id === workoutId && today.active.dayId === today.day.id
      ? today.day.items
      : NO_ITEMS;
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
      if (s) out.push(adHocItem(k, { ...s, ...local.targets[k] }, planned.length + i));
    });
    return out;
  }, [planned, local.swaps, local.targets, adHocKeys, suggestions]);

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
            clearSession(workoutId);
            go({ tab: "train" });
          })
          .catch((e: unknown) => setNotice(errorMessage(e)));
      },
    },
  ];

  // ── частини екрана ──
  const wide = layout === "expanded";
  const nameOf = (it: TodayItem) => ex(exercises.get(it.exerciseKey) ?? it, it.exerciseKey);
  const jump = (i: number) => {
    setBi(i);
    setSel(null);
  };
  const progress = (
    <div className="flex w-full flex-col items-center">
      <div className="flex w-full gap-1" role="tablist" aria-label={t("session.progress")}>
        {blocks.map((b, i) => (
          <button
            key={b.items[0]?.id ?? i}
            type="button"
            role="tab"
            aria-selected={i === cur}
            aria-label={t("session.goTo", { n: i + 1, name: b.items[0] ? nameOf(b.items[0]) : "" })}
            onClick={() => jump(i)}
            className="flex h-6 flex-1 items-center"
          >
            <span
              className={cn(
                "h-1.5 w-full rounded-full",
                i === cur ? "bg-on-surface" : blockDone[i] ? "bg-load" : "bg-on-surface/20",
              )}
            />
          </button>
        ))}
      </div>
      <span className="t-body-md text-on-surface-variant tabular-nums">{meta}</span>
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

  const rowName = (row: SessionRow) =>
    row.kind === "warmup"
      ? t("set.warmup")
      : row.kind === "drop"
        ? t("set.drop")
        : t("set.n", { n: row.n });

  const tile = (row: SessionRow, it: TodayItem) => {
    const isSel = row.key === selRow?.key && !allDone;
    const d = isSel && draft ? draft : row;
    const done = row.logged !== null;
    const bad = failed?.key === row.key;
    const pr = Boolean(lastPr && row.logged && lastPr.set.id === row.logged.id);
    return (
      <button
        key={row.key}
        type="button"
        onClick={() => {
          setSel(row.key);
          setBi(cur);
        }}
        aria-current={isSel ? "step" : undefined}
        aria-label={t("session.selectSet", { n: rowName(row).toLowerCase(), name: nameOf(it) })}
        className={cn(
          "flex min-h-14 min-w-0 flex-col items-center justify-center rounded-[14px] px-1 py-2 transition-state",
          done ? "bg-load text-ink" : isSel ? "" : "bg-surface text-on-surface-variant",
          isSel && "outline-[2.5px] outline-primary -outline-offset-[2.5px]",
          bad && "outline-[2.5px] outline-danger -outline-offset-[2.5px]",
        )}
      >
        <span className="t-sp-num whitespace-nowrap tabular-nums">
          {d.loadG === null ? "" : `${w(d.loadG)} × `}
          {d.reps ?? "–"}
        </span>
        <span className="t-label-sm flex items-center gap-0.5 whitespace-nowrap">
          {pr && <Icon name="trophy" filled size={16} />}
          {bad
            ? t("session.bad")
            : done
              ? t(pr ? "train.pr" : "session.tileDone")
              : isSel
                ? t("session.tileNow")
                : rowName(row).toLowerCase()}
        </span>
      </button>
    );
  };

  /** Одним реченням: як було минулого разу і що далі. */
  const ruleText = (it: TodayItem) => {
    const s = it.suggestion;
    const last = s.last?.sets.map((x) => x.reps ?? "–").join(", ");
    const lastLoad = s.last?.sets[0]?.loadG ?? null;
    let text = "";
    if (s.reason === "deload_week") text = t("reason.deload");
    else if (s.reason === "increase")
      text = t("reason.increase", { load: `${w(s.loadG)} ${unitLabel}` });
    else if (s.reason === "pick_load") text = t("reason.pick");
    else if (s.repsMax !== null && s.sets) {
      text = t("reason.hold", {
        reps: s.repsMax,
        load: `${w((s.loadG ?? 0) + (s.incrementG ?? 0))} ${unitLabel}`,
      });
    }
    return [
      last && lastLoad !== null ? t("reason.last", { load: w(lastLoad), reps: last }) : "",
      text,
    ]
      .filter(Boolean)
      .join(" ");
  };

  const single = block?.items.length === 1 ? block.items[0] : null;
  const tiles = block && (
    <div className="flex flex-col gap-4">
      {single && !local.targets[single.exerciseKey] && (
        <p className="t-body-md text-on-surface-variant" aria-live="polite">
          {ruleText(single)}
        </p>
      )}
      {block.items.map((it, k) => {
        const rows = blockRows[cur]?.[k] ?? [];
        return (
          <div key={it.id} className="flex flex-col gap-2">
            {!single && (
              <h2 className="t-title-md">
                {nameOf(it)}
                <span className="font-normal text-on-surface-variant">
                  {`, ${it.suggestion.sets} × ${repsRange(it.suggestion.repsMin, it.suggestion.repsMax)}`}
                </span>
              </h2>
            )}
            <div className="grid grid-cols-[repeat(auto-fit,minmax(76px,1fr))] gap-2">
              {rows.map((row) => tile(row, it))}
            </div>
          </div>
        );
      })}
      {failed && (
        <p role="alert" className="t-body-md text-danger">
          {t("session.logFailed", { message: failed.message })}
        </p>
      )}
    </div>
  );

  const isBarbell = selExercise?.equipment === "barbell";
  const platesLine = usePlatesLine(settings);

  const primaryLabel = allDone
    ? t("session.finish")
    : failed && failed.key === selRow?.key
      ? t("common.retry")
      : selRow?.logged
        ? t("session.saveSet")
        : t("session.done");
  const primaryAction = () => {
    if (allDone || !selRow) go({ tab: "finish" });
    else void logRow(selRow);
  };
  // Комплекси «Тіла» виконують без ваги: лишаються тільки повтори.
  const weightless = Boolean(
    selItem && local.targets[selItem.exerciseKey] && draft && draft.loadG === null,
  );
  const steppers = draft && !allDone && (
    <div className="flex flex-col gap-4">
      <div className="flex gap-4">
        {!weightless && (
          <Stepper
            wide
            value={w(draft.loadG ?? 0)}
            caption={unitLabel}
            decLabel={t("session.weightDown")}
            incLabel={t("session.weightUp")}
            onDec={() => setDraft({ loadG: Math.max(0, (draft.loadG ?? 0) - step) })}
            onInc={() => setDraft({ loadG: (draft.loadG ?? 0) + step })}
          />
        )}
        <Stepper
          value={draft.reps === null ? "–" : String(draft.reps)}
          caption={t("set.repsCaption")}
          decLabel={t("session.repsDown")}
          incLabel={t("session.repsUp")}
          onDec={() => setDraft({ reps: Math.max(0, (draft.reps ?? 0) - 1) })}
          onInc={() => setDraft({ reps: (draft.reps ?? 0) + 1 })}
        />
      </div>
      {selRow?.kind !== "warmup" && (
        <div className="flex items-center gap-1 rounded-xl bg-surface-high p-1">
          <span className="t-body-md px-2.5 text-on-surface-variant">{t("session.reserve")}</span>
          <div className="flex flex-1" role="radiogroup" aria-label={t("session.reserveAria")}>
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
                    "h-9 touch:h-11 flex-1 rounded-lg tabular-nums transition-state",
                    on ? "t-label-lg bg-on-surface text-ink" : "t-body-md hover:bg-surface",
                  )}
                >
                  {r === 4 ? "4+" : r}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
  const mainButton = (
    <div className={cn(layout !== "expanded" && "sticky bottom-0 z-10 -mb-2 bg-bg py-2")}>
      <BigButton
        block
        icon={allDone ? "flag" : "check"}
        disabled={busy || (!allDone && !selRow)}
        onClick={primaryAction}
      >
        {primaryLabel}
        {layout === "expanded" && (
          <Keycap className="ml-1 border-on-primary/40! bg-transparent! text-on-primary!">
            Enter
          </Keycap>
        )}
      </BigButton>
    </div>
  );
  const chip = (icon: string, label: string, onClick: () => void) => (
    <Button
      variant="outline"
      icon={icon}
      onClick={onClick}
      className="h-11! rounded-xl! border-outline!"
    >
      {label}
    </Button>
  );
  const extras = (
    <div className="grid grid-cols-2 gap-2">
      {chip("add", t("session.chipSet"), () => addExtra("work"))}
      {chip("bolt", t("session.chipDrop"), () => addExtra("drop"))}
      {chip("swap_horiz", t("session.chipSwap"), () => setSheet("swap"))}
      {isBarbell && draft?.loadG && layout !== "expanded"
        ? chip("fitness_center", t("plates.open"), () => setSheet("plates"))
        : chip("description", t("session.chipNote"), () => setSheet("note"))}
    </div>
  );
  const note = selExercise?.notes && (
    <p className="t-body-md text-on-surface-variant">
      <Icon name="description" size={16} className="mr-1 align-[-3px]" />
      {selExercise.notes}
    </p>
  );

  // ── відпочинок ──
  const nextRow = nextPending(curOrdered);
  const nextBlock = blocks.find((_, i) => i > cur && !blockDone[i]);
  const nextLoad = nextRow ? (drafts[nextRow.key]?.loadG ?? nextRow.loadG) : null;
  const nextIsBar =
    nextRow && exercises.get(nextRow.exerciseKey)?.equipment === "barbell" ? nextLoad : null;
  const showRest = rest !== null && resting;
  const restSheet = rest && (
    <div className="flex flex-col gap-5">
      <RestClock timer={rest} now={now} small={layout !== "compact"} />
      <RestButtons
        onMinus={() => setRest(adjustRest(rest, -15, Date.now()))}
        onPlus={() => setRest(adjustRest(rest, 15, Date.now()))}
      />
      {prBanner}
      {nextRow ? (
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="t-headline-md">
              {t("rest.nextSet", { set: rowName(nextRow).toLowerCase() })}
            </h2>
            <p className="t-body-md text-on-surface-variant">
              {block && block.items.length > 1
                ? ex(exercises.get(nextRow.exerciseKey), nextRow.exerciseKey)
                : platesLine(nextIsBar)}
            </p>
          </div>
          <span className="t-headline-lg shrink-0 tabular-nums">
            {w(nextLoad)} × {drafts[nextRow.key]?.reps ?? nextRow.reps ?? "–"}
          </span>
        </div>
      ) : (
        nextBlock?.items[0] && (
          <div>
            <h2 className="t-headline-md">
              {t("rest.nextExercise", { name: nextBlock.items.map(nameOf).join(" + ") })}
            </h2>
          </div>
        )
      )}
      <div className={cn(!wide && "sticky bottom-0 -mb-2 bg-bg py-2")}>
        <BigButton block onClick={() => setRest(null)}>
          {t("rest.skip")}
        </BigButton>
      </div>
    </div>
  );

  // ── сцена ──
  const levels = selExercise ? levelsOf(selExercise.primary, selExercise.secondary) : {};
  const lower = selExercise?.primary.every((m) => LOWER.has(m)) ?? false;
  const back = selExercise?.primary.some((m) => BACK.has(m)) ?? false;
  const shot: Shot | null = showRest
    ? {
        levels,
        az: back ? 204 : 24,
        h: lower ? 1.2 : 0.86,
        at: lower ? [0, 0.62, 0] : [0, 1.24, 0],
        floor: false,
      }
    : selExercise
      ? exerciseShot(selExercise)
      : blocks.length === 0
        ? exerciseShot({ primary: [], secondary: [] })
        : null;
  const heading = selItem ? nameOf(selItem) : title;
  const stage = useStage(
    shot,
    t("body3d.exerciseAria", {
      name: heading,
      list: (selExercise?.primary ?? []).map((m) => t(`muscle.${m}` as MessageKey)).join(", "),
    }),
  );
  const menuButton = (
    <RoundButton icon="more_horiz" label={t("session.menu")} onClick={() => setSheet("menu")} />
  );
  const sub = wide
    ? [
        title,
        meta,
        block && !single ? t("plan.superset", { label: block.label ?? "" }).toLowerCase() : null,
      ]
        .filter(Boolean)
        .join(", ")
    : block && !single
      ? t("session.superset", {
          label: block.label ?? "",
          rounds: Math.max(...block.items.map((i) => i.suggestion.sets)),
          time: clock(block.items.at(-1)?.restS ?? 90),
        })
      : undefined;

  const upcoming = (
    <Section title={t("session.progress")}>
      <ul className="flex flex-col">
        {blocks.map((b, i) =>
          b.items.map((it) => (
            <Line
              key={it.id}
              onClick={() => jump(i)}
              lead={
                exercises.get(it.exerciseKey) && (
                  <ExerciseThumb
                    exercise={exercises.get(it.exerciseKey) as ExerciseView}
                    className="size-14"
                  />
                )
              }
              title={nameOf(it)}
              sub={
                i === cur ? t("session.tileNow") : blockDone[i] ? t("session.tileDone") : undefined
              }
              value={`${it.suggestion.sets} × ${repsRange(it.suggestion.repsMin, it.suggestion.repsMax)}`}
            />
          )),
        )}
      </ul>
      <Button variant="ghost" className="self-start" icon="add" onClick={() => setSheet("add")}>
        {t("session.addExercise")}
      </Button>
    </Section>
  );

  const work = (
    <div className="flex flex-col gap-5">
      {tiles}
      {steppers}
      {mainButton}
      {prBanner}
      {extras}
      {note}
      {wide && isBarbell && settings && draft?.loadG ? (
        <Section title={t("plates.title", { load: `${w(draft.loadG)} ${unitLabel}` })}>
          <PlatesPanel
            loadG={draft.loadG}
            settings={settings}
            onApply={(g) => setDraft({ loadG: g })}
          />
        </Section>
      ) : null}
      {upcoming}
      {!allDone && (
        <BigButton outline icon="flag" onClick={() => go({ tab: "finish" })}>
          {t("session.finish")}
        </BigButton>
      )}
      {wide && <p className="t-body-md text-on-surface-variant">{t("session.keys")}</p>}
    </div>
  );

  return (
    <>
      <StudioScreen
        title={showRest && !wide ? "" : heading}
        sub={showRest && !wide ? undefined : sub}
        titleBelow
        immersive
        back={
          <RoundButton
            icon="arrow_back"
            label={t("session.collapse")}
            onClick={() => go({ tab: "train" })}
          />
        }
        center={progress}
        actions={menuButton}
        stage={
          <>
            {stage.view}
            <div
              className={cn(
                "absolute z-10 flex gap-2",
                wide ? "bottom-8 left-8" : "top-2 right-5 flex-col",
              )}
            >
              {stage.play}
              {stage.reset}
              {wide && stage.layers}
            </div>
          </>
        }
        stageClass={showRest ? "h-[35dvh]" : "h-[33dvh] min-h-60"}
        sheet={
          blocks.length === 0 ? (
            <EmptyState
              icon="playlist_add"
              title={t("session.empty")}
              description={t("session.empty.text")}
              action={
                <Button icon="search" onClick={() => setSheet("add")}>
                  {t("session.addExercise")}
                </Button>
              }
            />
          ) : showRest ? (
            restSheet
          ) : (
            work
          )
        }
      />
      {notice && (
        <div
          role="status"
          className="plaster t-body-md fixed inset-x-4 top-[calc(var(--s-4)+var(--safe-top))] z-30 mx-auto max-w-md rounded-xl px-4 py-3"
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
