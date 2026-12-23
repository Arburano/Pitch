import {
  MINUS_AFTER,
  netRate,
  ORDER_DRIFT,
  ORDER_FROM,
  ORDER_START,
  type OrderState,
  orderNext,
  QUICK_STAGES,
  QUICK_WARMUP,
  type QuickStage,
  type QuickStageId,
  uuidv7,
} from "@study/core";
import { cn, Icon, useShell } from "@study/ui";
import { useNavigate } from "@tanstack/react-router";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useT } from "../../../shared/i18n";
import { saveBenchmark } from "../../../shared/training/data";
import { BigButton } from "../../../shared/ui/Big";
import { AttentionStage } from "./AttentionStage";
import { LogicStage } from "./LogicStage";
import { MemoryStage } from "./MemoryStage";
import { SpeedStage } from "./SpeedStage";
import { HintContext } from "./StageLayout";
import { StageArt } from "./shapes";
import { STAGE_ICONS, STAGE_WORLDS } from "./types";

interface Outcome {
  value: number;
  trials: number;
  durationMs: number;
}
type Phase =
  | { kind: "intro" }
  /** Розминка: без годинника, поки не вийде двічі. */
  | { kind: "warmup"; right: number }
  | { kind: "ready" }
  | { kind: "run" }
  | { kind: "result" };
type Tip = "minus" | "drift";
const TICK_MS = 100;

/** Швидкий тест: увага → пам'ять → логіка → швидкість, потім профіль. */
export function QuickTest({ onDone }: { onDone: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  const { setNavHidden } = useShell();
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<Phase>({ kind: "intro" });
  const [outcomes, setOutcomes] = useState<Partial<Record<QuickStageId, Outcome>>>({});
  const [paused, setPaused] = useState(false);
  const [tip, setTip] = useState<Tip | null>(null);
  const [leftMs, setLeftMs] = useState(0);
  const [score, setScore] = useState({ hits: 0, misses: 0 });
  const [flash, setFlash] = useState<{ right: boolean; id: number } | null>(null);
  /** Після паузи й підказок завдання нове: під час паузи його можна було розв'язати. */
  const [epoch, setEpoch] = useState(0);
  const runId = useRef(uuidv7());
  const startedAt = useRef(0);
  const [order, setOrder] = useState<OrderState>(ORDER_START);
  const [failed, setFailed] = useState(false);
  const stage = QUICK_STAGES[index] as QuickStage;
  const playing = phase.kind === "warmup" || phase.kind === "run";

  useEffect(() => {
    setNavHidden(phase.kind !== "result");
    return () => setNavHidden(false);
  }, [phase.kind, setNavHidden]);

  // Згорнутий додаток — пауза: інакше годинник з'їв би результат.
  useEffect(() => {
    if (!playing) return;
    const onHide = () => document.hidden && setPaused(true);
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [playing]);

  const done = useRef(onDone);
  done.current = onDone;
  const save = useCallback((all: Record<QuickStageId, Outcome>) => {
    setFailed(false);
    Promise.all(
      QUICK_STAGES.map((s) =>
        saveBenchmark(
          runId.current,
          `quick-${s.id}`,
          { value: all[s.id].value, spread: 0, trials: all[s.id].trials },
          all[s.id].durationMs,
        ),
      ),
    )
      .then(() => done.current())
      .catch(() => setFailed(true));
  }, []);

  const finish = useCallback(
    (value: number, trials: number) => {
      const next = {
        ...outcomes,
        [stage.id]: { value, trials, durationMs: Date.now() - startedAt.current },
      };
      setOutcomes(next);
      if (index + 1 < QUICK_STAGES.length) {
        setIndex(index + 1);
        setPhase({ kind: "intro" });
        return;
      }
      setPhase({ kind: "result" });
      save(next as Record<QuickStageId, Outcome>);
    },
    [outcomes, stage, index, save],
  );

  const ticking = phase.kind === "run" && !paused && !tip && stage.limitMs !== undefined;
  useEffect(() => {
    if (!ticking) return;
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      const passed = now - last;
      last = now;
      setLeftMs((ms) => Math.max(0, ms - passed));
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [ticking]);
  useEffect(() => {
    if (!ticking || leftMs > 0) return;
    finish(
      netRate(score.hits, score.misses, stage.options, stage.limitMs ?? 0),
      score.hits + score.misses,
    );
  }, [ticking, leftMs, score, stage, finish]);

  const answered = score.hits + score.misses;
  function onAnswer(right: boolean) {
    setFlash({ right, id: Date.now() });
    if (phase.kind === "warmup") {
      if (!right) return;
      if (phase.right + 1 >= QUICK_WARMUP) setPhase({ kind: "ready" });
      else setPhase({ kind: "warmup", right: phase.right + 1 });
      return;
    }
    const next = { hits: score.hits + (right ? 1 : 0), misses: score.misses + (right ? 0 : 1) };
    setScore(next);
    if (stage.id === "logic" && next.hits + next.misses === MINUS_AFTER) setTip("minus");
  }
  function onRound(right: boolean) {
    setEpoch((e) => e + 1);
    onAnswer(right);
    if (phase.kind !== "run") return;
    const next = orderNext(order, right);
    if (next.done) return finish(next.best, answered + 1);
    if (next.length === ORDER_DRIFT && order.length < ORDER_DRIFT) setTip("drift");
    setOrder(next);
  }
  function begin(kind: "warmup" | "run") {
    setEpoch((e) => e + 1);
    setFlash(null);
    setTip(null);
    setPaused(false);
    if (kind === "warmup") return setPhase({ kind, right: 0 });
    setScore({ hits: 0, misses: 0 });
    setOrder(ORDER_START);
    setLeftMs(stage.limitMs ?? 0);
    startedAt.current = Date.now();
    setPhase({ kind });
  }

  if (phase.kind === "result") {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
        {failed ? (
          <>
            <p className="t-body-lg" role="alert">
              {t("quick.saveFailed")}
            </p>
            <BigButton onClick={() => save(outcomes as Record<QuickStageId, Outcome>)}>
              {t("courses.saveAgain")}
            </BigButton>
          </>
        ) : (
          <p className="t-body-lg">{t("quick.saving")}</p>
        )}
      </div>
    );
  }

  const common = { answered: phase.kind === "run" ? answered : 0, onAnswer };
  const body: Record<QuickStageId, ReactNode> = {
    attention: <AttentionStage key={epoch} {...common} />,
    memory: (
      <MemoryStage
        key={epoch}
        length={phase.kind === "run" ? order.length : ORDER_FROM}
        onRound={onRound}
      />
    ),
    logic: <LogicStage key={epoch} {...common} />,
    speed: <SpeedStage key={epoch} {...common} />,
  };
  const world = STAGE_WORLDS[stage.id];
  const seconds = Math.ceil(leftMs / 1000);
  return (
    <div
      data-app="study"
      data-world={world}
      className="fixed inset-0 z-40 flex flex-col bg-bg pt-safe pl-safe text-on-surface"
    >
      <header className="flex shrink-0 items-center gap-3 px-3 py-2">
        <button
          type="button"
          aria-label={t(playing ? "quick.pause" : "quick.exit")}
          title={t(playing ? "quick.pause" : "quick.exit")}
          onClick={() => (playing ? setPaused(true) : void navigate({ to: "/brain" }))}
          className="flex size-11 shrink-0 items-center justify-center rounded-full bg-surface"
        >
          <Icon name={playing ? "pause" : "close"} />
        </button>
        <ol className="flex flex-1 items-center justify-center" aria-label={t("quick.progress")}>
          {QUICK_STAGES.map((s, i) => (
            <li
              key={s.id}
              aria-current={i === index ? "step" : undefined}
              aria-label={t(`training.skills.${s.id}`)}
              className="flex items-center"
            >
              {i > 0 && (
                <span
                  aria-hidden="true"
                  className={cn("h-0.5 w-5", i <= index ? "bg-accent" : "bg-surface-high")}
                />
              )}
              <span
                className={cn(
                  "relative flex items-center justify-center rounded-full transition-state",
                  i === index
                    ? "size-10 bg-accent text-on-accent"
                    : i < index
                      ? "size-7 bg-surface-high text-accent"
                      : "size-7 bg-surface text-on-surface-variant",
                )}
              >
                <Icon name={i < index ? "check" : STAGE_ICONS[s.id]} size={i === index ? 24 : 16} />
                {/* Відповідь видно на значку етапу: поле лишається чистим. */}
                {flash && playing && i === index && (
                  <span
                    key={flash.id}
                    role="status"
                    aria-label={t(flash.right ? "quick.right" : "quick.wrong")}
                    className={cn(
                      "absolute inset-0 flex animate-[quick-flash_700ms_ease-out_forwards] items-center justify-center rounded-full",
                      flash.right ? "bg-on-surface text-bg" : "bg-danger text-bg",
                    )}
                  >
                    <Icon name={flash.right ? "check" : "close"} />
                  </span>
                )}
              </span>
            </li>
          ))}
        </ol>
        <span
          role="timer"
          aria-label={t("quick.time")}
          className="w-11 shrink-0 text-right t-title-md tabular-nums"
        >
          {phase.kind === "run" && stage.limitMs
            ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
            : ""}
        </span>
      </header>

      {phase.kind === "intro" || phase.kind === "ready" ? (
        <main className="mx-auto flex min-h-0 w-full max-w-md flex-1 flex-col justify-center gap-7 overflow-y-auto px-6 pb-[calc(24px+var(--safe-bottom))] landscape:max-w-3xl landscape:flex-row landscape:items-center landscape:gap-10">
          {phase.kind === "intro" && (
            <div className="shrink-0">
              <StageArt id={stage.id} />
            </div>
          )}
          <div className="flex min-w-0 flex-col gap-6">
            <div className="flex flex-col gap-2">
              <h1 className="t-display-lg-m">
                {phase.kind === "intro" ? t(`training.skills.${stage.id}`) : t("quick.readyTitle")}
              </h1>
              <p className="t-body-lg text-on-surface-variant">
                {phase.kind === "intro"
                  ? t(`quick.about.${stage.id}`)
                  : stage.limitMs
                    ? t("quick.readyTimed", { count: stage.limitMs / 1000 })
                    : t("quick.readyMemory")}
              </p>
            </div>
            <BigButton onClick={() => begin(phase.kind === "intro" ? "warmup" : "run")}>
              {t(phase.kind === "intro" ? "quick.try" : "training.start")}
            </BigButton>
          </div>
        </main>
      ) : (
        <HintContext.Provider value={<p className="t-body-lg">{t(`quick.hint.${stage.id}`)}</p>}>
          <main className="relative flex min-h-0 flex-1 flex-col">
            {!paused && !tip && body[stage.id]}
            {(paused || tip) && (
              <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-6 pb-8">
                {paused ? (
                  <>
                    <h1 className="t-display-lg-m">{t("quick.paused")}</h1>
                    <div className="flex flex-col gap-3">
                      <BigButton
                        onClick={() => {
                          setEpoch((e) => e + 1);
                          setPaused(false);
                          setFlash(null);
                        }}
                      >
                        {t("quick.resume")}
                      </BigButton>
                      <BigButton tone="quiet" onClick={() => begin("warmup")}>
                        {t("quick.restart")}
                      </BigButton>
                      <BigButton tone="quiet" onClick={() => void navigate({ to: "/brain" })}>
                        {t("quick.exit")}
                      </BigButton>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="t-title-lg">{t(`quick.tip.${tip as Tip}`)}</p>
                    <BigButton
                      onClick={() => {
                        setEpoch((e) => e + 1);
                        setTip(null);
                        setFlash(null);
                      }}
                    >
                      {t("quick.gotIt")}
                    </BigButton>
                  </>
                )}
              </div>
            )}
          </main>
        </HintContext.Provider>
      )}
    </div>
  );
}
