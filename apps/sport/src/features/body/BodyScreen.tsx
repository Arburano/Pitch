import type { Points, Shot } from "@study/body3d/view";
import type { TodayResult, WorkoutView } from "@study/sport-module";
import { Skeleton } from "@study/ui";
import type { ReactNode } from "react";
import { useMemo, useState } from "react";
import { BODY_VIEWS, type BodyView, go, href } from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import { errorMessage, useCommand, useSport } from "../../shared/data";
import { ExerciseThumb, useStage } from "../../shared/Figure";
import { useExercises, useNames } from "../../shared/hooks";
import { apexOf, type Curve, EXAMPLE, regionOf, useOwnPosture } from "../../shared/posture";
import { writeSession } from "../../shared/sessionLocal";
import { Line, Segments, StudioScreen, useTop } from "../../shared/studio";
import { BigButton } from "../../shared/ui";
import { CurvesSheet } from "./CurvesSheet";
import { ROUTINES } from "./routines";

/** Вкладка «Тіло»: мій хребет, вправи для постави, вправи для стоп. */
export function BodyScreen({ view }: { view: BodyView }) {
  const { t } = useI18n();
  const tabs = (
    <Segments
      label={t("nav.body")}
      value={view}
      onChange={(v) => go({ tab: "body", view: v })}
      options={BODY_VIEWS.map((v) => ({ value: v, label: t(`body.tab.${v}` as MessageKey) }))}
    />
  );
  return view === "spine" ? <Spine tabs={tabs} /> : <Routine key={view} view={view} tabs={tabs} />;
}

const LINE = ["T1", "T3", "T5", "T7", "T8", "T9", "T11", "L1", "L2", "L4", "pelvis"];

/** Скелет зі спини: лінія хребта, висок від таза й кути дуг біля вершин. */
function Spine({ tabs }: { tabs: ReactNode }) {
  const { t } = useI18n();
  useTop();
  const own = useOwnPosture();
  const [edit, setEdit] = useState(false);
  const [points, setPoints] = useState<Points | null>(null);
  const posture = own ?? EXAMPLE;
  const curves = posture.curves ?? [];
  const shot = useMemo<Shot>(
    () => ({ az: 180, el: 2, h: 1.02, at: [0, 1.18, 0], posture, floor: false }),
    [posture],
  );
  const region = (c: Curve) => t(`body.region.${regionOf(c)}` as MessageKey);
  const side = (c: Curve) => t(c.side === "r" ? "body.toRight" : "body.toLeft");
  const summary = curves.map((c) => `${region(c)} ${c.deg}°, ${side(c)}`).join("; ");
  const stage = useStage(shot, t("body.spineAria", { list: summary || t("body.straight") }), {
    only: "skeleton",
    onPoints: setPoints,
  });
  const line = LINE.flatMap((k) => (points?.[k] ? [points[k]] : []));
  const top = line[0];
  const base = line.at(-1);
  return (
    <>
      <StudioScreen
        tabs={tabs}
        title={t("body.spine")}
        sub={own ? t("body.own") : t("body.example")}
        stageClass="h-[50dvh] min-h-80"
        stage={
          <>
            {stage.view}
            {top && base && (
              <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full">
                {/* Висок від таза: темна підкладка, щоб пунктир читався на білих кістках. */}
                {["stroke-bg", "stroke-on-surface"].map((cls, i) => (
                  <line
                    key={cls}
                    x1={base[0]}
                    x2={base[0]}
                    y1={0}
                    y2={base[1] + 24}
                    className={cls}
                    strokeWidth={i === 0 ? 3 : 1.5}
                    strokeDasharray={i === 0 ? undefined : "4 6"}
                    opacity={i === 0 ? 0.55 : 1}
                  />
                ))}
                <polyline
                  points={line.map((p) => p.join(",")).join(" ")}
                  className="fill-none stroke-load"
                  strokeWidth={4}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </svg>
            )}
            {curves.map((c) => {
              const p = points?.[apexOf(c)];
              if (!p) return null;
              const right = c.side === "r";
              return (
                <div
                  key={c.from}
                  className={`pointer-events-none absolute flex w-1/2 items-start gap-2 ${right ? "right-5 flex-row-reverse text-right" : "left-5"}`}
                  style={{ top: p[1] - 18 }}
                >
                  <span>
                    <span className="t-sp-num block tabular-nums">{c.deg}°</span>
                    <span className="t-body-md block max-w-24 leading-4">
                      {t(`body.place.${regionOf(c)}` as MessageKey)}, {side(c)}
                    </span>
                  </span>
                </div>
              );
            })}
            <div className="absolute right-5 bottom-5">{stage.reset}</div>
          </>
        }
        sheet={
          <div className="flex flex-col gap-6">
            {curves.length > 0 ? (
              <ul className="flex flex-col">
                {curves.map((c) => (
                  <Line
                    key={c.from}
                    title={t("body.curve", { region: region(c) })}
                    sub={t("body.curveSpan", { from: c.from, to: c.to, side: side(c) })}
                    value={<span className="t-headline-lg">{c.deg}°</span>}
                  />
                ))}
              </ul>
            ) : (
              <p className="t-body-lg">{t("body.straight")}</p>
            )}
            <div className="flex flex-wrap gap-2.5">
              <BigButton
                className="flex-[1.3]"
                onClick={() => go({ tab: "body", view: "posture" })}
              >
                {t("body.toExercises")}
              </BigButton>
              <BigButton outline className="flex-1" onClick={() => setEdit(true)}>
                {t(own ? "body.change" : "body.fill")}
              </BigButton>
            </div>
            <p className="t-body-md text-on-surface-variant">{t("body.spineNote")}</p>
          </div>
        }
      />
      <CurvesSheet open={edit} own={own} onClose={() => setEdit(false)} />
    </>
  );
}

const POSTURE_KEY = "own:wall_angel";
const FEET_SHOT: Shot = {
  clip: "footEversion",
  t: 0.5,
  parts: { fibularis: 4, "extensor digitorum longus": 2 },
  joint: "foot_l",
  off: [-0.07, 0.12, 0.02],
  h: 0.5,
  az: 38,
  el: 10,
  props: [],
  floor: false,
};

/** Комплекс: фігура, список вправ і «Почати» (вільне тренування з цими вправами). */
function Routine({ view, tabs }: { view: "posture" | "feet"; tabs: ReactNode }) {
  const { t } = useI18n();
  const { ex } = useNames();
  const { invoke, mutate, readOnly } = useSport();
  useTop();
  const routine = ROUTINES[view];
  const exercises = useExercises(routine.items.map((i) => i.key));
  const today = useCommand<TodayResult>("sport.workout.today", {});
  const active = today.data?.active ?? null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wall = exercises.get(POSTURE_KEY);
  const shot = useMemo<Shot>(
    () =>
      view === "feet"
        ? FEET_SHOT
        : {
            clip: "wallAngel",
            t: 0.5,
            h: 1.5,
            at: [0, 1.3, 0],
            floor: false,
            levels: Object.fromEntries((wall?.primary ?? []).map((m) => [m, 4])),
          },
    [view, wall],
  );
  const title = t(`body.${view}` as MessageKey);
  const stage = useStage(shot, title, { only: "muscles" });

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      // Перевіряємо ще раз: інше тренування могло початися, поки екран відкритий.
      const now = await invoke<TodayResult>("sport.workout.today", {});
      if (!now.active) {
        const r = (await mutate("sport.workout.start", { free: true, title })) as {
          resumed: boolean;
          workout: WorkoutView;
        };
        if (!r.resumed) {
          writeSession(r.workout.id, {
            added: routine.items.map((i) => i.key),
            targets: Object.fromEntries(
              routine.items.map((i) => [i.key, { sets: i.sets, reps: i.reps }]),
            ),
          });
        }
      }
      go({ tab: "session" });
    } catch (e) {
      console.error("sport: routine start failed", e);
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <StudioScreen
      tabs={tabs}
      title={title}
      sub={t(`body.${view}.sub` as MessageKey, { n: routine.minutes })}
      stageClass="h-[36dvh] min-h-64"
      stage={
        <>
          {stage.view}
          {view === "feet" && (
            <p className="t-body-md pointer-events-none absolute top-6 left-5 max-w-40">
              {t("body.feet.note")}
            </p>
          )}
          <div className="absolute right-5 bottom-5 flex gap-2">
            {stage.play}
            {stage.reset}
          </div>
        </>
      }
      sheet={
        <div className="flex flex-col gap-6">
          <ul className="flex flex-col">
            {routine.items.map((i) => {
              const e = exercises.get(i.key);
              return (
                <Line
                  key={i.key}
                  href={href({ tab: "exercises", key: i.key })}
                  lead={
                    e ? (
                      <ExerciseThumb exercise={e} className="h-19 w-24" />
                    ) : (
                      <Skeleton className="h-19 w-24 shrink-0" />
                    )
                  }
                  title={ex(e, "")}
                  sub={t(`body.tip.${i.tip}` as MessageKey)}
                  value={`${i.sets} × ${i.holdS ? t("body.sec", { n: i.holdS }) : i.reps}`}
                />
              );
            })}
          </ul>
          {active ? (
            <BigButton block onClick={() => go({ tab: "session" })}>
              {t("body.finishFirst", { title: active.title })}
            </BigButton>
          ) : (
            <BigButton
              block
              icon="play_arrow"
              disabled={busy || readOnly || today.status !== "ready"}
              onClick={() => void start()}
            >
              {t("body.start", { n: routine.minutes })}
            </BigButton>
          )}
          {error && (
            <p role="alert" className="t-body-md text-danger">
              {error}
            </p>
          )}
          <p className="t-body-md text-on-surface-variant">
            {t(`body.${view}.care` as MessageKey)}
          </p>
        </div>
      }
    />
  );
}
