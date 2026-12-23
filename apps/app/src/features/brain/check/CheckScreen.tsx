import {
  BENCHMARKS,
  type BenchmarkId,
  type BenchmarkRun,
  type BenchmarkScore,
  baselineFor,
  openRun,
  uuidv7,
  verdict,
} from "@study/core";
import { cn, ScreenShell, Skeleton } from "@study/ui";
import { type ComponentType, useCallback, useEffect, useRef, useState } from "react";
import { type TFunction, useI18n } from "../../../shared/i18n";
import { type CheckData, inputKind, loadCheck, saveBenchmark } from "../../../shared/training/data";
import { BigButton, BigLink } from "../../../shared/ui/Big";
import { IconLink } from "../../../shared/ui/ButtonLink";
import { ChangeTest } from "./ChangeTest";
import { FiguresTest } from "./FiguresTest";
import { ReactionTest } from "./ReactionTest";
import { RotationTest } from "./RotationTest";
import { TrackingTest } from "./TrackingTest";
import { TrailsTest } from "./TrailsTest";
import type { TestProps } from "./types";

const TESTS: Record<BenchmarkId, ComponentType<TestProps>> = {
  reaction: ReactionTest,
  tracking: TrackingTest,
  change: ChangeTest,
  trails: TrailsTest,
  rotation: RotationTest,
  figures: FiguresTest,
};

type Phase =
  | { kind: "home" }
  /** Правила тесту; `interrupted` — додаток згорнули посеред тесту. */
  | { kind: "rules"; runId: string; index: number; interrupted?: boolean }
  | { kind: "play"; runId: string; index: number };

/** Перевірка здібностей: шість тестів поспіль, потім порівняння з точкою відліку. */
export function CheckScreen() {
  const { t } = useI18n();
  const [data, setData] = useState<CheckData | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "home" });
  const [failed, setFailed] = useState<"load" | "save" | null>(null);
  const startedAt = useRef(0);

  const refresh = useCallback(
    () =>
      loadCheck()
        .then(setData)
        .catch(() => setFailed("load")),
    [],
  );
  useEffect(() => void refresh(), [refresh]);

  // Згорнутий додаток псує час відповіді: такий тест починаємо спочатку.
  useEffect(() => {
    if (phase.kind !== "play") return;
    const onHide = () => {
      if (document.hidden) setPhase({ ...phase, kind: "rules", interrupted: true });
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [phase]);

  function begin() {
    const open = openRun(data?.runs ?? [], inputKind(), Date.now());
    setPhase({
      kind: "rules",
      runId: open?.id ?? uuidv7(),
      index: open ? BENCHMARKS.findIndex((b) => !open.results[b.id]) : 0,
    });
  }
  const finish = useCallback(
    (score: BenchmarkScore) => {
      if (phase.kind !== "play") return;
      const test = BENCHMARKS[phase.index];
      if (!test) return;
      saveBenchmark(phase.runId, test.id, score, performance.now() - startedAt.current)
        .then(async () => {
          setFailed(null);
          if (phase.index + 1 < BENCHMARKS.length) {
            setPhase({ kind: "rules", runId: phase.runId, index: phase.index + 1 });
            return;
          }
          await refresh();
          setPhase({ kind: "home" });
        })
        .catch(() => {
          setFailed("save");
          setPhase({ ...phase, kind: "rules" });
        });
    },
    [phase, refresh],
  );

  const test = phase.kind === "home" ? undefined : BENCHMARKS[phase.index];
  const Test = test && TESTS[test.id];
  return (
    <ScreenShell
      immersive={phase.kind !== "home"}
      primaryMaxWidth="reading"
      header={{
        title: phase.kind === "play" && test ? t(`check.tests.${test.id}.title`) : t("check.title"),
        plain: true,
        back: <IconLink to="/brain" icon="arrow_back" label={t("training.backToBrain")} />,
      }}
      primary={
        phase.kind === "play" && Test ? (
          <Test key={phase.index} onDone={finish} />
        ) : phase.kind === "rules" && test ? (
          <div className="flex min-h-[70dvh] flex-col justify-center gap-6">
            <p className="t-body-md text-on-surface-variant tabular-nums">
              {t("check.step", { n: phase.index + 1, total: BENCHMARKS.length })}
            </p>
            <div className="flex flex-col gap-3">
              <h2 className="t-display-lg-m">{t(`check.tests.${test.id}.title`)}</h2>
              <p className="t-body-lg">{t(`check.tests.${test.id}.rules`)}</p>
            </div>
            {(phase.interrupted || failed) && (
              <p className="t-body-md text-error" role="alert">
                {t(failed ? "check.saveFailed" : "check.interrupted")}
              </p>
            )}
            <BigButton
              onClick={() => {
                startedAt.current = performance.now();
                setPhase({ kind: "play", runId: phase.runId, index: phase.index });
              }}
            >
              {t("training.start")}
            </BigButton>
          </div>
        ) : failed === "load" ? (
          <p className="t-body-lg text-error" role="alert">
            {t("training.loadFailed")}
          </p>
        ) : data ? (
          <Overview data={data} onStart={begin} />
        ) : (
          <Skeleton className="h-60 w-full" />
        )
      }
    />
  );
}

function Overview({ data, onStart }: { data: CheckData; onStart: () => void }) {
  const { t, locale } = useI18n();
  const { runs, state } = data;
  const last = runs.filter((r) => r.complete).at(-1);
  const open = openRun(runs, inputKind(), Date.now());
  const date = (at: number, year?: boolean) =>
    new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "long",
      ...(year && { hour: "2-digit", minute: "2-digit" }),
    }).format(at);
  const ready = state.kind === "first" || state.kind === "due" || open !== undefined;
  const start = (
    <BigButton tone={ready ? "accent" : "quiet"} onClick={onStart}>
      {t(open ? "check.continue" : ready ? "check.start" : "check.startEarly")}
    </BigButton>
  );
  return (
    <div className="flex flex-col gap-6 pb-6">
      {last ? (
        <>
          <p className="t-body-lg text-on-surface-variant">
            {t("check.lastAt", { date: date(last.at, true) })}{" "}
            {state.kind === "due"
              ? t(state.second ? "check.secondDue" : "check.dueNow")
              : state.kind === "wait"
                ? t(state.second ? "check.secondAt" : "check.nextAt", { date: date(state.at) })
                : ""}
          </p>
          {ready && start}
          <Results runs={runs} run={last} />
          {!ready && start}
        </>
      ) : (
        <>
          <p className="t-body-lg">{t("check.intro")}</p>
          {start}
          <ul className="flex flex-col gap-3">
            {BENCHMARKS.map((b) => (
              <li key={b.id} className="flex flex-col gap-0.5">
                <span className="t-title-md">{t(`check.tests.${b.id}.title`)}</span>
                <span className="t-body-md text-on-surface-variant">
                  {t(`check.tests.${b.id}.skill`)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="t-body-md text-on-surface-muted">{t("check.about")}</p>
    </div>
  );
}

function formatValue(t: TFunction, locale: string, id: BenchmarkId, value: number): string {
  // «5,0 фігури», а не «5 фігури»: з дробом форма слова одна.
  const digits = id === "tracking" || id === "change" || id === "trails" ? 1 : 0;
  return t(`check.tests.${id}.value`, {
    value: new Intl.NumberFormat(locale, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(value),
  });
}

function Results({ runs, run }: { runs: BenchmarkRun[]; run: BenchmarkRun }) {
  const { t, locale } = useI18n();
  const base = baselineFor(runs, run);
  const own = runs.filter((r) => r.complete && r.input === run.input);
  return (
    <section className="flex flex-col gap-3">
      {!base && (
        <p className="t-body-lg">
          {t(own[0]?.id === run.id ? "check.trialRun" : "check.baselineRun")}
        </p>
      )}
      <ul className="flex flex-col divide-y divide-outline-variant">
        {BENCHMARKS.map((b) => {
          const now = run.results[b.id];
          const before = base?.results[b.id];
          if (!now) return null;
          const v = before && verdict(b.better, before, now);
          return (
            <li key={b.id} className="flex items-center gap-4 py-3">
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="t-title-md">{t(`check.tests.${b.id}.title`)}</span>
                <span className="t-body-md text-on-surface-variant">
                  {t(`check.tests.${b.id}.skill`)}
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-0.5 text-right">
                <span className="t-title-lg lining-nums tabular-nums">
                  {formatValue(t, locale, b.id, now.value)}
                </span>
                {before && v && (
                  <span
                    className={cn(
                      "t-body-md tabular-nums",
                      v === "better" ? "text-accent" : "text-on-surface-variant",
                    )}
                  >
                    {t(`check.verdict.${v}`, {
                      value: formatValue(t, locale, b.id, before.value),
                    })}
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {base && <p className="t-body-md text-on-surface-variant">{t("check.compareNote")}</p>}
      <BigLink to="/brain" tone="quiet">
        {t("training.toBrain")}
      </BigLink>
    </section>
  );
}
